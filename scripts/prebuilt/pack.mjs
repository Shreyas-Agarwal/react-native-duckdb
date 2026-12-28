#!/usr/bin/env node
// Packs DuckDB's prebuilt libraries into the files of a release, with their licences.
//
//   node scripts/prebuilt/pack.mjs headers <output folder>
//   node scripts/prebuilt/pack.mjs android-arm64-v8a <output folder> <build folder>
//
// The build folder is the one of scripts/prebuilt/android. See docs/prebuilt.md.
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = import.meta.dirname
const VENDOR = path.join(HERE, '../../package/vendor')
const DUCKDB = path.join(VENDOR, 'duckdb')
const LICENCE = /^(licen[sc]e|copying|notices?|copyright)(\.(txt|md))?$/i
// Not in our libraries. The repositories of extensions also contain DuckDB itself.
const NOT_INCLUDED = ['test', 'tools', 'tpch', 'tpcds', 'duckdb', 'extension-ci-tools', '.git']

function run(command, args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { maxBuffer: 2 ** 28 })
  if (status !== 0) throw new Error(`${command} ${args.join(' ')}: ${error?.message ?? stderr}`)
  return stdout
}

/** Every licence file below a folder, as paths in that folder. */
export function findLicences(root, folder = '') {
  return readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(folder, entry.name)
    if (entry.isDirectory()) {
      // Only at the top: DuckDB's headers are in a folder called duckdb too.
      const skipped = NOT_INCLUDED.includes(entry.name) && !folder.startsWith('src')
      return skipped ? [] : findLicences(root, name)
    }
    return LICENCE.test(entry.name) ? [name] : []
  })
}

function copyLicences(source, target) {
  const found = findLicences(source)
  if (found.length === 0) throw new Error(`There is no licence in ${source}`)
  for (const file of found) cpSync(path.join(source, file), path.join(target, file))
}

/** Copies the licence of OpenSSL or curl out of its source archive. */
function copyLicenceFromArchive(name, member, target) {
  const folder = path.join(VENDOR, 'src')
  const archive = readdirSync(folder).find((file) => file.startsWith(`${name}-`))
  if (!archive) throw new Error(`The source of ${name} is not in ${folder}`)
  const top = archive.replace(/\.tar\.gz$/, '')
  mkdirSync(path.join(target, name), { recursive: true })
  const text = run('tar', ['-xzOf', path.join(folder, archive), `${top}/${member}`])
  writeFileSync(path.join(target, name, member), text)
}

function addLicences(piece, build, target) {
  // DuckDB's own licence is with every extension that lives in DuckDB's repository.
  const source = path.join(build, '_deps', `${piece}_extension_fc-src`)
  if (piece === 'duckdb') copyLicences(DUCKDB, path.join(target, 'duckdb'))
  else if (existsSync(source)) copyLicences(source, path.join(target, piece))
  else cpSync(path.join(DUCKDB, 'LICENSE'), path.join(target, 'duckdb', 'LICENSE'))

  // Its time zones and sorting rules are made from Unicode's data, which DuckDB does not mention.
  if (piece === 'icu')
    cpSync(path.join(HERE, 'licenses/unicode.txt'), path.join(target, 'unicode/LICENSE'))
  if (piece === 'httpfs') {
    copyLicenceFromArchive('openssl', 'LICENSE.txt', target)
    copyLicenceFromArchive('curl', 'COPYING', target)
  }
}

/** Makes an archive that is the same every time, whoever makes it and whenever. */
export function pack(folder, file) {
  const tar = file.replace(/\.gz$/, '')
  const same = ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner']
  run('tar', [...same, '--mode=u=rwX,go=rX', '-cf', tar, '-C', folder, '.'])
  run('gzip', ['-9nf', tar])
}

function main([platform, output, build]) {
  if (!platform || !output || (platform !== 'headers' && !build)) {
    throw new Error(
      'Usage: pack.mjs headers <output folder>, or <platform> <output folder> <build folder>'
    )
  }
  mkdirSync(output, { recursive: true })
  const temporary = mkdtempSync(path.join(tmpdir(), 'pack-prebuilt-'))
  try {
    if (platform === 'headers') {
      cpSync(path.join(DUCKDB, 'src/include'), path.join(temporary, 'include'), { recursive: true })
      const loader = 'static_extension_loader.c.in'
      cpSync(path.join(DUCKDB, 'extension/loader', loader), path.join(temporary, loader))
      cpSync(path.join(DUCKDB, 'LICENSE'), path.join(temporary, 'licenses/duckdb/LICENSE'))
      pack(temporary, path.join(output, 'headers.tar.gz'))
      return
    }
    for (const piece of readdirSync(path.join(build, 'pieces'))) {
      const folder = path.join(temporary, piece)
      cpSync(path.join(build, 'pieces', piece), folder, { recursive: true })
      addLicences(piece, build, path.join(folder, 'licenses'))
      pack(folder, path.join(output, `${platform}-${piece}.tar.gz`))
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
