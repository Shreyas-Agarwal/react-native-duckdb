import { afterEach, beforeEach, expect, test } from '@jest/globals'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const SCRIPT = path.join(__dirname, '..', 'configure-extensions.js')

let dir: string

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'configure-extensions-'))
})

afterEach(() => rmSync(dir, { recursive: true }))

type Source = { inPackageJson?: string[]; asArgument?: string }

/** Runs the script for an app with these extensions in its package.json, or as an argument. */
function configure({ inPackageJson, asArgument }: Source) {
  const pkg: Record<string, unknown> = { dependencies: { zugvogel: '*' } }
  if (inPackageJson) pkg['zugvogel'] = { build: { extensions: inPackageJson } }
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))

  const output = path.join(dir, 'build', 'extensions.cmake')
  const args = [SCRIPT, '--output', output, '--app-root', dir]
  if (asArgument) args.push('--extensions', asArgument)
  const { status, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' })
  const cmake = status === 0 ? readFileSync(output, 'utf8') : ''
  return {
    status,
    stderr,
    cmake,
    loaded: [...cmake.matchAll(/^duckdb_extension_load\((\w+)/gm)].map((match) => match[1]),
    linked: cmake.match(/^duckdb_extension_statically_link\((.*)\)/m)?.[1].split(' '),
    skipped: cmake.match(/SKIP_EXTENSIONS "(.*)"/)?.[1] ?? '',
  }
}

test('adds core_functions to a list without it, and says so', () => {
  for (const source of [{ inPackageJson: ['parquet', 'json'] }, { asArgument: 'parquet,json' }]) {
    const result = configure(source)
    expect(result.loaded).toEqual(['core_functions', 'parquet', 'json'])
    expect(result.skipped).toEqual('icu')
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
    expect(result.skipped).toEqual('parquet;json;icu')
    expect(result.stderr).toMatch(/No extensions configured/)
  }
})

test('leaves out what DuckDB includes by default if the list does not name it', () => {
  expect(configure({ inPackageJson: ['core_functions', 'icu'] }).skipped).toEqual('parquet;json')
})

test('links every extension that it builds', () => {
  const result = configure({ inPackageJson: ['json', 'sqlite_scanner', 'fts'] })
  expect(result.loaded).toEqual(['core_functions', 'json', 'sqlite_scanner', 'fts'])
  expect(result.linked).toEqual(result.loaded)
})

test('stops if the list is under the name of the package this one comes from', () => {
  const pkg = {
    dependencies: { zugvogel: '*' },
    'react-native-duckdb': { build: { extensions: ['json'] } },
  }
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))
  const args = [SCRIPT, '--output', path.join(dir, 'extensions.cmake'), '--app-root', dir]
  const { status, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' })
  expect(status).toEqual(1)
  expect(stderr).toMatch(/Rename "react-native-duckdb" in your package.json to "zugvogel"/)
})

test('stops on an unknown name', () => {
  const result = configure({ inPackageJson: ['parket'] })
  expect(result.status).toEqual(1)
  expect(result.stderr).toMatch(/Unknown extension 'parket'/)
})

test('says why delta is not available', () => {
  const result = configure({ inPackageJson: ['delta'] })
  expect(result.status).toEqual(1)
  expect(result.stderr).toMatch(/'delta' is no longer available: it needs Rust/)
})
