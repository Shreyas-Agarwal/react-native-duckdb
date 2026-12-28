#!/usr/bin/env node
// Puts the DuckDB source that duckdb-source.json names in vendor/duckdb, for both the Android and
// the iOS build. The download is kept in a folder that all projects on this computer share.

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { cacheDir, check, download } = require('./download')

// Large, and only used by DuckDB's own tests and benchmarks.
const NOT_UNPACKED = ['benchmark', 'data', 'test']
const MARKER = '.zugvogel-source'

function unpack(archive, target) {
  // Next to the target, so that it can be renamed. Two builds can do this at the same time.
  const temporary = fs.mkdtempSync(`${target}-`)
  try {
    const list = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 2 ** 28 })
    const top = list.stdout?.split('/', 1)[0]
    if (list.status !== 0 || !top) throw new Error(`Cannot read ${archive}: ${list.stderr}`)
    const excluded = NOT_UNPACKED.map((name) => `--exclude=${top}/${name}`)
    // -m gives the files the current time. With the times in the archive, a build would not notice
    // that a newer DuckDB replaced the one it compiled.
    const args = ['-xzmf', archive, '-C', temporary, '--strip-components=1', ...excluded]
    const { status, stderr } = spawnSync('tar', args, { encoding: 'utf8' })
    if (status !== 0) throw new Error(`Cannot unpack ${archive}: ${stderr}`)
    fs.writeFileSync(path.join(temporary, MARKER), path.basename(archive))
    fs.rmSync(target, { recursive: true, force: true })
    fs.renameSync(temporary, target)
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
}

function isUnpacked(archive, target) {
  try {
    return fs.readFileSync(path.join(target, MARKER), 'utf8') === path.basename(archive)
  } catch {
    return false
  }
}

async function fetchDuckDB({ source, target, cache = cacheDir() }) {
  // The checksum is part of the name, so a changed pin never finds an old file.
  const name = `duckdb-${source.version}-${source.sha256.slice(0, 12)}.tar.gz`
  const archive = path.join(cache, name)
  if (isUnpacked(archive, target)) return

  if (fs.existsSync(archive)) {
    await check(archive, source.sha256)
  } else {
    console.log(`zugvogel: Downloading DuckDB ${source.version} from ${source.url}`)
    const { url, sha256 } = source
    await download({ what: `DuckDB ${source.version}`, url, sha256, file: archive })
  }

  fs.mkdirSync(path.dirname(target), { recursive: true })
  try {
    unpack(archive, target)
  } catch (error) {
    // Another build was faster.
    if (!isUnpacked(archive, target)) throw error
  }
  console.log(`zugvogel: DuckDB ${source.version} is in ${target}`)
}

module.exports = { fetchDuckDB }

if (require.main === module) {
  fetchDuckDB({
    source: require('./duckdb-source.json'),
    target: path.join(__dirname, '..', 'vendor', 'duckdb'),
  }).catch((error) => {
    console.error(`❌ zugvogel: ${error.message}`)
    process.exit(1)
  })
}
