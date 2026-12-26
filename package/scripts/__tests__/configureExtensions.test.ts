import { afterEach, beforeEach, expect, test } from '@jest/globals'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const SCRIPT = path.join(__dirname, '..', 'configure-extensions.js')

let dir: string

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'configure-extensions-'))
  mkdirSync(path.join(dir, 'duckdb', 'extension'), { recursive: true })
  writeFileSync(path.join(dir, 'duckdb', 'CMakeLists.txt'), '')
})

afterEach(() => rmSync(dir, { recursive: true }))

type Source = { inPackageJson?: string[]; asArgument?: string }

/** Runs the script for an app with these extensions in its package.json, or as an argument. */
function configure({ inPackageJson, asArgument }: Source) {
  const pkg: Record<string, unknown> = { dependencies: { 'react-native-duckdb': '*' } }
  if (inPackageJson) pkg['react-native-duckdb'] = { build: { extensions: inPackageJson } }
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))

  const args = [SCRIPT, '--duckdb-path', path.join(dir, 'duckdb'), '--app-root', dir]
  if (asArgument) args.push('--extensions', asArgument)
  const { status, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' })
  const output = path.join(dir, 'duckdb', 'extension', 'extension_config_local.cmake')
  const cmake = status === 0 ? readFileSync(output, 'utf8') : ''
  return {
    status,
    stderr,
    cmake,
    loaded: [...cmake.matchAll(/^duckdb_extension_load\((\w+)/gm)].map((match) => match[1]),
    skipped: cmake.match(/SKIP_EXTENSIONS "(.*)"/)?.[1] ?? '',
  }
}

test('adds core_functions to a list without it, and says so', () => {
  for (const source of [{ inPackageJson: ['parquet', 'json'] }, { asArgument: 'parquet,json' }]) {
    const result = configure(source)
    expect(result.loaded).toEqual(['core_functions', 'parquet', 'json'])
    expect(result.skipped).toEqual('')
    // On stderr, because Gradle does not show what a CMake script prints to stdout.
    expect(result.stderr).toMatch(/Added core_functions/)
  }
})

test('gives the same build with and without core_functions in the list', () => {
  const without = configure({ inPackageJson: ['json'] })
  const named = configure({ inPackageJson: ['core_functions', 'json'] })
  expect(without.cmake).toEqual(named.cmake)
  expect(named.stderr).toEqual('')
})

test('includes only core_functions if nothing is configured, and says so', () => {
  for (const source of [{}, { inPackageJson: [] }]) {
    const result = configure(source)
    expect(result.loaded).toEqual(['core_functions'])
    expect(result.skipped).toEqual('parquet')
    expect(result.stderr).toMatch(/No extensions configured/)
  }
})

test('still leaves out parquet if the list does not name it', () => {
  expect(configure({ inPackageJson: ['core_functions', 'icu'] }).skipped).toEqual('parquet')
})

test('stops on an unknown name', () => {
  const result = configure({ inPackageJson: ['parket'] })
  expect(result.status).toEqual(1)
  expect(result.stderr).toMatch(/Unknown extension 'parket'/)
})
