import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { describe, makeManifest, readVersions } from './manifest.mjs'
import { findLicences, pack } from './pack.mjs'

const PACKAGE = path.join(import.meta.dirname, '../../package')

function inTemporaryFolder(run) {
  const dir = mkdtempSync(path.join(tmpdir(), 'prebuilt-'))
  try {
    return run(dir)
  } finally {
    rmSync(dir, { recursive: true })
  }
}

function write(dir, file, content = file) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  writeFileSync(path.join(dir, file), content)
}

test('finds the licences of what is in the libraries', () => {
  inTemporaryFolder((dir) => {
    const included = ['LICENSE', 'src/include/duckdb/alp/LICENSE', 'third_party/tdigest/NOTICES']
    const others = ['tools/shell/LICENSE', 'duckdb/LICENSE', 'src/license.cpp', 'README.md']
    for (const file of [...included, ...others]) write(dir, file)
    assert.deepEqual(findLicences(dir).sort(), included)
  })
})

test('packs the same files into the same bytes', () => {
  inTemporaryFolder((dir) => {
    for (const copy of ['a', 'b']) {
      write(dir, `${copy}/one.a`, 'one')
      write(dir, `${copy}/licenses/LICENSE`, 'text')
      pack(path.join(dir, copy), path.join(dir, `${copy}.tar.gz`))
    }
    assert.deepEqual(
      readFileSync(path.join(dir, 'a.tar.gz')),
      readFileSync(path.join(dir, 'b.tar.gz'))
    )
  })
})

test('describes a release', () => {
  inTemporaryFolder((dir) => {
    write(dir, 'headers.tar.gz', 'abc')
    write(dir, 'notes.txt')
    const manifest = makeManifest(dir, '2', '28.2.13676358')
    assert.equal(manifest.release, `duckdb-${manifest.versions.duckdb}-r2`)
    assert.deepEqual(manifest.files, {
      'headers.tar.gz': 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    })
    const text = describe(manifest, () => 1_500_000)
    for (const part of ['| headers.tar.gz | 1.5 |', manifest.versions.openssl, '28.2.13676358']) {
      assert.ok(text.includes(part), part)
    }
    assert.throws(() => makeManifest(dir, 'r2', '28.2.13676358'), /number of the release/)
  })
})

// Otherwise apps would download another DuckDB than the one that a build from source uses.
test('the release that apps download has the versions of this checkout', (t) => {
  const file = path.join(PACKAGE, 'scripts/duckdb-prebuilt.json')
  if (!existsSync(file)) return t.skip('There is no release yet')
  const { versions } = JSON.parse(readFileSync(file, 'utf8'))
  const ndk = /^RNDuckDB_ndkVersion=(.+)$/m.exec(
    readFileSync(path.join(PACKAGE, 'android/gradle.properties'), 'utf8')
  )[1]
  assert.deepEqual(
    versions,
    { ...readVersions(), ndk },
    'Publish a new release, see docs/prebuilt.md'
  )
})
