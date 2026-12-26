import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

const SCRIPT = path.join(import.meta.dirname, 'configure-extensions.js')

let dir

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'configure-extensions-'))
  mkdirSync(path.join(dir, 'duckdb', 'extension'), { recursive: true })
  writeFileSync(path.join(dir, 'duckdb', 'CMakeLists.txt'), '')
})

afterEach(() => rmSync(dir, { recursive: true }))

/** Runs the script for an app with these extensions in its package.json, or as an argument. */
function configure({ inPackageJson, asArgument }) {
  const pkg = { dependencies: { 'react-native-duckdb': '*' } }
  if (inPackageJson) pkg['react-native-duckdb'] = { build: { extensions: inPackageJson } }
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))

  const args = [SCRIPT, '--duckdb-path', path.join(dir, 'duckdb'), '--app-root', dir]
  if (asArgument) args.push('--extensions', asArgument)
  const { status, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' })
  if (status !== 0) return { status, stderr }

  const cmake = readFileSync(
    path.join(dir, 'duckdb', 'extension', 'extension_config_local.cmake'),
    'utf8'
  )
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
    assert.deepEqual(result.loaded, ['core_functions', 'parquet', 'json'])
    assert.equal(result.skipped, '')
    // On stderr, because Gradle does not show what a CMake script prints to stdout.
    assert.match(result.stderr, /Added core_functions/)
  }
})

test('gives the same build with and without core_functions in the list', () => {
  const without = configure({ inPackageJson: ['json'] })
  const named = configure({ inPackageJson: ['core_functions', 'json'] })
  assert.equal(without.cmake, named.cmake)
  assert.equal(named.stderr, '')
})

test('includes only core_functions if nothing is configured, and says so', () => {
  for (const source of [{}, { inPackageJson: [] }]) {
    const result = configure(source)
    assert.deepEqual(result.loaded, ['core_functions'])
    assert.equal(result.skipped, 'parquet')
    assert.match(result.stderr, /No extensions configured/)
  }
})

test('still leaves out parquet if the list does not name it', () => {
  assert.equal(configure({ inPackageJson: ['core_functions', 'icu'] }).skipped, 'parquet')
})

test('stops on an unknown name', () => {
  const result = configure({ inPackageJson: ['parket'] })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Unknown extension 'parket'/)
})
