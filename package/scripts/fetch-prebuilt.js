#!/usr/bin/env node
// Downloads DuckDB's prebuilt libraries for the extensions that an app lists, and writes a CMake
// file that says where they are, or that the app builds DuckDB from source instead.
//
// duckdb-prebuilt.json names the release on GitHub, and the checksum of every file in it.
// scripts/prebuilt/manifest.mjs makes it. Files are unpacked into a folder that all projects on
// this computer share, one folder per file, so that a second build works without a connection.

const { spawnSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { parseArgs } = require('util')
const { readBuildConfig, resolveExtensions } = require('./configure-extensions')
const { cacheDir, check, download } = require('./download')

const MANIFEST = path.join(__dirname, 'duckdb-prebuilt.json')
const DOWNLOAD_URL = 'https://github.com/Shreyas-Agarwal/zugvogel/releases/download'
const MARKER = '.complete'

/** The settings of an app. An argument comes from the Expo plugin and goes before package.json. */
function readSettings({ appRoot, extensions, buildFromSource, downloadUrl }) {
  const config = readBuildConfig(appRoot || process.cwd())

  const fromSource = buildFromSource || config.buildFromSource || false
  if (!['true', 'false'].includes(String(fromSource))) {
    throw new Error(`buildFromSource is ${JSON.stringify(fromSource)}, but can be true or false`)
  }
  const url = downloadUrl || config.downloadUrl || DOWNLOAD_URL
  if (!/^https?:\/\//.test(url)) {
    throw new Error(`downloadUrl is ${JSON.stringify(url)}, but has to start with https://`)
  }
  return {
    extensions: extensions || config.extensions,
    buildFromSource: String(fromSource) === 'true',
    downloadUrl: url.replace(/\/+$/, ''),
  }
}

/** The files of the release that an app needs. */
function selectFiles({ manifest, platform, extensions }) {
  const nameOf = (piece) => `${platform}-${piece}.tar.gz`
  if (!manifest.files[nameOf('duckdb')]) {
    throw new Error(`DuckDB is not prebuilt for ${platform}`)
  }
  const missing = extensions.filter((name) => !manifest.files[nameOf(name)])
  if (missing.length > 0) {
    const available = Object.keys(manifest.files)
      .filter((file) => file.startsWith(`${platform}-`) && file !== nameOf('duckdb'))
      .map((file) => file.slice(platform.length + 1, -'.tar.gz'.length))
    throw new Error(
      `Not prebuilt: ${missing.join(', ')}. Only these extensions are: ${available.join(', ')}.\n` +
        '   To use others, let the app compile DuckDB, which takes 20 minutes or more the first\n' +
        '   time: set "buildFromSource": true next to "extensions", in your package.json under\n' +
        '   "zugvogel".build, or in the Expo config plugin.'
    )
  }
  return ['headers.tar.gz', nameOf('duckdb'), ...extensions.map(nameOf)]
}

/** Puts one file of the release, unpacked, in the shared folder. */
async function fetchFile({ manifest, name, folder, downloadUrl }) {
  const target = path.join(folder, name.slice(0, -'.tar.gz'.length))
  const isComplete = () => fs.existsSync(path.join(target, MARKER))
  if (isComplete()) return target

  const sha256 = manifest.files[name]
  const url = `${downloadUrl}/${manifest.release}/${name}`
  const archive = path.join(folder, name)
  if (fs.existsSync(archive)) {
    // Somebody saved it there by hand, or a build stopped before it was unpacked.
    await check(archive, sha256)
  } else {
    await download({ what: name, url, sha256, file: archive })
  }

  // Next to the target, so that it can be renamed. Two builds can do this at the same time.
  const temporary = fs.mkdtempSync(`${target}-`)
  try {
    const { status, stderr } = spawnSync('tar', ['-xzmf', archive, '-C', temporary], {
      encoding: 'utf8',
    })
    if (status !== 0) throw new Error(`Cannot unpack ${archive}: ${stderr}`)
    fs.writeFileSync(path.join(temporary, MARKER), '')
    fs.rmSync(target, { recursive: true, force: true })
    fs.renameSync(temporary, target)
    fs.rmSync(archive, { force: true })
  } catch (error) {
    // Another build was faster.
    if (!isComplete()) throw error
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
  return target
}

async function fetchPrebuilt({ manifest, platform, extensions, downloadUrl, cache = cacheDir() }) {
  const files = selectFiles({ manifest, platform, extensions })
  // Other checksums never find old files, even if somebody makes a release with the same name.
  const hash = crypto.createHash('sha256').update(JSON.stringify(manifest.files)).digest('hex')
  const folder = path.join(cache, `${manifest.release}-${hash.slice(0, 12)}`)
  const downloads = files.map((name) => fetchFile({ manifest, name, folder, downloadUrl }))
  // Waits for all of them, so that no download is cut off and has to start again.
  const results = await Promise.allSettled(downloads)
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
  return { folder, markers: results.map((result) => path.join(result.value, MARKER)) }
}

/** Quoted so that CMake does not read anything into it. */
const quote = (text) => `[==[${text.replaceAll('\\', '/')}]==]`

function toCMake({ manifest, extensions, folder, markers }) {
  return [
    '# Made by zugvogel fetch-prebuilt.js on every build. Do not edit.',
    `set(RNDUCKDB_PREBUILT_DIR ${quote(folder)})`,
    `set(RNDUCKDB_PREBUILT_NDK ${quote(manifest.versions.ndk)})`,
    `set(RNDUCKDB_PREBUILT_EXTENSIONS ${extensions.join(' ')})`,
    `set(RNDUCKDB_PREBUILT_MARKERS ${markers.map(quote).join(' ')})`,
    '',
  ].join('\n')
}

async function main() {
  const text = { type: 'string', default: '' }
  const { values } = parseArgs({
    options: {
      platform: text,
      output: text,
      'app-root': text,
      extensions: text,
      'build-from-source': text,
      'download-url': text,
    },
  })
  if (!values.platform || !values.output) {
    throw new Error('fetch-prebuilt.js needs --platform and --output')
  }
  const settings = readSettings({
    appRoot: values['app-root'],
    extensions: values.extensions,
    buildFromSource: values['build-from-source'],
    downloadUrl: values['download-url'],
  })

  let cmake = '# The app builds DuckDB from source.\nset(RNDUCKDB_PREBUILT_DIR "")\n'
  // Until the first release is published, there is nothing to download.
  if (!settings.buildFromSource && fs.existsSync(MANIFEST)) {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
    const extensions = resolveExtensions(settings.extensions)
    const { platform } = values
    const { downloadUrl } = settings
    const result = await fetchPrebuilt({ manifest, platform, extensions, downloadUrl })
    cmake = toCMake({ manifest, extensions, ...result })
  }
  fs.mkdirSync(path.dirname(path.resolve(values.output)), { recursive: true })
  fs.writeFileSync(values.output, cmake)
}

module.exports = { fetchPrebuilt, readSettings, toCMake }

if (require.main === module) {
  main().catch((error) => {
    console.error(`❌ zugvogel: ${error.message}`)
    process.exit(1)
  })
}
