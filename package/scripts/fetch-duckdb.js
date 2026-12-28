#!/usr/bin/env node
// Puts the DuckDB source that duckdb-source.json names in vendor/duckdb, for both the Android and
// the iOS build. The download is kept in a folder that all projects on this computer share.

const { spawnSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pipeline } = require('stream/promises')

// Large, and only used by DuckDB's own tests and benchmarks.
const NOT_UNPACKED = ['benchmark', 'data', 'test']
const MARKER = '.react-native-duckdb-source'

function cacheDir() {
  if (process.env.RNDUCKDB_CACHE_DIR) return path.resolve(process.env.RNDUCKDB_CACHE_DIR)
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Caches', 'react-native-duckdb')
  if (process.platform === 'win32' && process.env.LOCALAPPDATA)
    return path.join(process.env.LOCALAPPDATA, 'react-native-duckdb')
  return path.join(
    process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'),
    'react-native-duckdb'
  )
}

async function sha256(file) {
  const hash = crypto.createHash('sha256')
  await pipeline(fs.createReadStream(file), hash)
  return hash.digest('hex')
}

async function download(source, archive) {
  console.log(`react-native-duckdb: Downloading DuckDB ${source.version} from ${source.url}`)
  // Under another name until it is checked, so a stopped download is never used.
  const partial = `${archive}.${crypto.randomUUID()}.partial`
  try {
    const response = await fetch(source.url)
    if (!response.ok) throw new Error(`the server answered ${response.status}`)
    await pipeline(response.body, fs.createWriteStream(partial))
    const actual = await sha256(partial)
    if (actual !== source.sha256) {
      throw new Error(`its checksum is ${actual}, but it should be ${source.sha256}`)
    }
    fs.renameSync(partial, archive)
  } catch (error) {
    const reason = error.cause?.message
      ? `${error.message} (${error.cause.message})`
      : error.message
    throw new Error(
      `Cannot download DuckDB ${source.version}: ${reason}.\n` +
        `   You can also download ${source.url} yourself and save it as ${archive}`,
      { cause: error }
    )
  } finally {
    fs.rmSync(partial, { force: true })
  }
}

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

  fs.mkdirSync(cache, { recursive: true })
  if (!fs.existsSync(archive)) {
    await download(source, archive)
  } else if ((await sha256(archive)) !== source.sha256) {
    throw new Error(`${archive} is damaged: its checksum is wrong. Delete it and build again.`)
  }

  fs.mkdirSync(path.dirname(target), { recursive: true })
  try {
    unpack(archive, target)
  } catch (error) {
    // Another build was faster.
    if (!isUnpacked(archive, target)) throw error
  }
  console.log(`react-native-duckdb: DuckDB ${source.version} is in ${target}`)
}

module.exports = { fetchDuckDB }

if (require.main === module) {
  fetchDuckDB({
    source: require('./duckdb-source.json'),
    target: path.join(__dirname, '..', 'vendor', 'duckdb'),
  }).catch((error) => {
    console.error(`❌ react-native-duckdb: ${error.message}`)
    process.exit(1)
  })
}
