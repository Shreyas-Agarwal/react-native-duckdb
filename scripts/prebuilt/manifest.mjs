#!/usr/bin/env node
// Describes a release of DuckDB's prebuilt libraries: its files with their checksums, and the
// versions of everything in them.
//
//   node scripts/prebuilt/manifest.mjs <folder with the files> <number of the release> <NDK version>
//
// Writes duckdb-prebuilt.json, which goes in package/scripts, and prints the text of the release.
import { createHash } from 'node:crypto'
import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = path.join(import.meta.dirname, '../../package/scripts')
const REPO = 'Shreyas-Agarwal/zugvogel'

/** The versions this checkout builds. */
export function readVersions() {
  const require = createRequire(import.meta.url)
  const { OUT_OF_TREE_EXTENSIONS } = require(path.join(SCRIPTS, 'configure-extensions.js'))
  const dependencies = readFileSync(path.join(SCRIPTS, 'build-openssl-curl.sh'), 'utf8')
  const version = (name) => new RegExp(`^${name}_VERSION="(.+)"$`, 'm').exec(dependencies)[1]
  return {
    duckdb: require(path.join(SCRIPTS, 'duckdb-source.json')).version.slice(1),
    extensions: Object.fromEntries(
      Object.entries(OUT_OF_TREE_EXTENSIONS).map(([name, { git_tag }]) => [name, git_tag])
    ),
    openssl: version('OPENSSL'),
    curl: version('CURL'),
  }
}

export function makeManifest(folder, number, ndk) {
  if (!/^[1-9]\d*$/.test(number)) throw new Error(`The number of the release is "${number}"`)
  const names = readdirSync(folder).filter((name) => name.endsWith('.tar.gz'))
  const files = names.sort().map((name) => {
    const content = readFileSync(path.join(folder, name))
    return [name, createHash('sha256').update(content).digest('hex')]
  })
  const versions = readVersions()
  return {
    release: `duckdb-${versions.duckdb}-r${number}`,
    versions: { ...versions, ndk },
    files: Object.fromEntries(files),
  }
}

export function describe({ release, versions, files }, sizeOf) {
  const { duckdb, extensions, openssl, curl, ndk } = versions
  const megabytes = (name) => (sizeOf(name) / 1e6).toFixed(1)
  return [
    `DuckDB ${duckdb} and extensions, compiled for React Native. \`zugvogel\` downloads`,
    'what an app needs, so there is nothing to install by hand. The files contain none of its code.',
    '',
    '| Contains | Version |',
    '|---|---|',
    `| DuckDB, with \`core_functions\`, \`parquet\`, \`json\` and \`icu\` | ${duckdb} |`,
    ...Object.entries(extensions).map(([name, commit]) => `| \`${name}\` | \`${commit}\` |`),
    `| OpenSSL, in \`httpfs\` | ${openssl} |`,
    `| curl, in \`httpfs\` | ${curl} |`,
    `| Built with Android NDK | ${ndk} |`,
    '',
    'To check that our workflow built a file, and from which commit:',
    '',
    '```bash',
    `gh release download ${release} --repo ${REPO} --pattern headers.tar.gz`,
    `gh attestation verify headers.tar.gz --repo ${REPO}`,
    '```',
    '',
    '| File | MB | SHA-256 |',
    '|---|---:|---|',
    ...Object.entries(files).map(([name, sha]) => `| ${name} | ${megabytes(name)} | \`${sha}\` |`),
    '',
  ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, number, ndk] = process.argv.slice(2)
  if (!ndk) throw new Error('Usage: manifest.mjs <folder> <number of the release> <NDK version>')
  const manifest = makeManifest(folder, number, ndk)
  writeFileSync(path.join(folder, 'duckdb-prebuilt.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(describe(manifest, (name) => statSync(path.join(folder, name)).size))
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `release=${manifest.release}\n`)
  }
}
