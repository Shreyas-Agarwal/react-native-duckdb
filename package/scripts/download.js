// Downloads files that never change, and keeps them in a folder that all projects on this computer
// share. Used for DuckDB's source and for its prebuilt libraries.

const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const https = require('https')
const os = require('os')
const path = require('path')
const { pipeline } = require('stream/promises')

const TRIES = 3
const STALLED_AFTER_MS = 60_000

function cacheDir() {
  if (process.env.RNDUCKDB_CACHE_DIR) return path.resolve(process.env.RNDUCKDB_CACHE_DIR)
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'zugvogel')
  if (process.platform === 'win32' && process.env.LOCALAPPDATA)
    return path.join(process.env.LOCALAPPDATA, 'zugvogel')
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'zugvogel')
}

async function sha256(file) {
  const hash = crypto.createHash('sha256')
  await pipeline(fs.createReadStream(file), hash)
  return hash.digest('hex')
}

/** Answers with the response of a server, after following its redirects. */
function request(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const { get } = new URL(url).protocol === 'http:' ? http : https
    const sent = get(url, { timeout: STALLED_AFTER_MS }, (response) => {
      const { statusCode, headers } = response
      if (statusCode === 200) return resolve(response)
      response.resume()
      if (statusCode >= 300 && statusCode < 400 && headers.location && redirects > 0) {
        return resolve(request(new URL(headers.location, url).href, redirects - 1))
      }
      const error = new Error(`the server answered ${statusCode}`)
      // Trying again does not help if the file does not exist or needs a password.
      error.permanent = statusCode < 500 && ![408, 429].includes(statusCode)
      reject(error)
    })
    sent.on('timeout', () => sent.destroy(new Error('the server stopped sending')))
    sent.on('error', reject)
  })
}

// Not with fetch(): in Node 24 it can crash if the server closes the connection after a large file.
async function save(url, file) {
  await pipeline(await request(url), fs.createWriteStream(file))
}

/** Downloads a file and checks it. `what` names it in messages. */
async function download({ what, url, sha256: expected, file, waitMs = 1000 }) {
  // Under another name until it is checked, so a stopped download is never used.
  const partial = `${file}.${crypto.randomUUID()}.partial`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        await save(url, partial)
        break
      } catch (error) {
        if (error.permanent || attempt === TRIES) throw error
        await new Promise((resolve) => setTimeout(resolve, waitMs * attempt))
      }
    }
    const actual = await sha256(partial)
    if (actual !== expected) {
      throw new Error(`its checksum is ${actual}, but it should be ${expected}`)
    }
    fs.renameSync(partial, file)
  } catch (error) {
    const reason = error.cause?.message
      ? `${error.message} (${error.cause.message})`
      : error.message
    throw new Error(
      `Cannot download ${what}: ${reason}.\n` +
        `   You can also download ${url} yourself and save it as ${file}`,
      { cause: error }
    )
  } finally {
    fs.rmSync(partial, { force: true })
  }
}

/** Stops if a file that was downloaded earlier, or saved there by hand, is not the right one. */
async function check(file, expected) {
  if ((await sha256(file)) !== expected) {
    throw new Error(`${file} is damaged: its checksum is wrong. Delete it and build again.`)
  }
}

module.exports = { cacheDir, check, download }
