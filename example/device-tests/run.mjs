// Runs the example app's test suite on a running Android emulator, Android phone or iOS
// simulator, and writes the results as JSON. The app must be installed, or passed with --app.
//
//   node example/device-tests/run.mjs android [--app app.apk]
//   node example/device-tests/run.mjs ios [--app RNDuckDBExample.app]
//
// The app reports to a server in this script before and after every test, so a crash or a
// hang is pinned to the test that caused it. The server also serves fixtures/ to the app.
import { execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'

const APP_ID = 'com.rnduckdbexample'
const FIXTURES = path.join(import.meta.dirname, 'fixtures')

const { positionals, values: options } = parseArgs({
  allowPositionals: true,
  options: {
    app: { type: 'string' },
    out: { type: 'string', default: 'device-test-results' },
    port: { type: 'string', default: '8099' },
    internet: { type: 'boolean', default: false },
    benchmarks: { type: 'boolean', default: false },
    'start-timeout': { type: 'string', default: '180' },
    'test-timeout': { type: 'string', default: '120' },
  },
})

const exec = promisify(execFile)
const run = async (command, ...args) =>
  (await exec(command, args, { maxBuffer: 256 * 1024 * 1024 })).stdout
const succeeds = (promise) =>
  promise.then(
    () => true,
    () => false
  )

const android = {
  // -g grants permissions. On Android 17, React Native's debug builds ask for access to the local
  // network before they load any JavaScript, and nobody is there to answer.
  install: (app) => run('adb', 'install', '-r', '-g', app),
  async launch(port) {
    await run('adb', 'reverse', `tcp:${port}`, `tcp:${port}`)
    await run('adb', 'logcat', '-c')
    await run('adb', 'shell', 'am', 'force-stop', APP_ID)
    const url = `http://127.0.0.1:${port}`
    const activity = `${APP_ID}/.MainActivity`
    await run('adb', 'shell', 'am', 'start', '-W', '-n', activity, '--es', 'testServer', url)
  },
  isRunning: () => succeeds(run('adb', 'shell', 'pidof', APP_ID)),
  stop: () => run('adb', 'shell', 'am', 'force-stop', APP_ID),
  log: () => run('adb', 'logcat', '-d', '-b', 'main,system,crash'),
}

let iosPid
const ios = {
  install: (app) => run('xcrun', 'simctl', 'install', 'booted', app),
  async launch(port) {
    const url = `http://127.0.0.1:${port}`
    const launch = ['launch', '--terminate-running-process', 'booted', APP_ID, '-testServer', url]
    iosPid = (await run('xcrun', 'simctl', ...launch)).trim().split(' ').pop()
  },
  // An app in the simulator is an ordinary process on the Mac.
  isRunning: () => succeeds(run('kill', '-0', iosPid)),
  stop: () => run('xcrun', 'simctl', 'terminate', 'booted', APP_ID),
  log: () =>
    run(
      ...['xcrun', 'simctl', 'spawn', 'booted', 'log', 'show', '--last', '30m'],
      ...['--predicate', 'process == "RNDuckDBExample"']
    ),
}

const device = { android, ios }[positionals[0]]
if (!device) {
  console.error('Usage: node example/device-tests/run.mjs <android|ios> [--app <path>]')
  process.exit(2)
}

const results = {
  outcome: 'running',
  platform: positionals[0],
  osVersion: null,
  duckdbVersion: null,
  counts: { planned: 0, passed: 0, failed: 0, skipped: 0 },
  failures: [],
  skipped: [],
  tests: [],
}
let started = false
let current = null
let lastEvent

function finish(outcome, error) {
  if (results.outcome !== 'running') return
  results.outcome = outcome
  if (error) results.error = error
}

function onEvent(event) {
  lastEvent = Date.now()
  if (event.type === 'start') {
    if (started) return finish('crashed', 'The app restarted during the run')
    started = true
    results.osVersion = event.osVersion
    results.duckdbVersion = event.duckdbVersion
    results.counts.planned = event.planned
    results.counts.skipped = event.skipped.length
    results.skipped = event.skipped
    console.log(
      `${results.platform} ${event.osVersion}, DuckDB ${event.duckdbVersion}: ${event.planned} tests`
    )
  } else if (event.type === 'test-start') {
    current = `${event.category}: ${event.name}`
  } else if (event.type === 'test-end') {
    current = null
    const { category, name, status, durationMs, error, timings } = event
    results.tests.push({ category, name, status, durationMs, error, timings })
    results.counts[status === 'pass' ? 'passed' : 'failed']++
    if (status !== 'pass') results.failures.push({ category, name, error })
    console.log(`${status === 'pass' ? 'PASS' : 'FAIL'}  ${category}: ${name} (${durationMs} ms)`)
    if (error) console.log(`      ${error}`)
  } else if (event.type === 'done') {
    const { planned, passed, failed } = results.counts
    if (planned === 0 || passed + failed !== planned) {
      finish('failed', `${passed + failed} of ${planned} planned tests ran`)
    } else {
      finish(failed === 0 ? 'passed' : 'failed')
    }
  } else if (event.type === 'error') {
    finish('failed', event.error)
  }
}

// How often each file was downloaded, in whole or in part.
const downloads = {}

// DuckDB reads Parquet over HTTP in ranges, so the server has to support them.
async function serveFixture(request, response) {
  const file = path.join(FIXTURES, path.basename(new URL(request.url, 'http://x').pathname))
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) return response.writeHead(404).end()

  const headers = { 'Accept-Ranges': 'bytes', 'Last-Modified': info.mtime.toUTCString() }
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '')
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1
  if (start > end) {
    return response.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end()
  }
  headers['Content-Length'] = end - start + 1
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`
  response.writeHead(range ? 206 : 200, headers)
  if (request.method === 'HEAD') return response.end()
  const name = path.basename(file)
  downloads[name] = (downloads[name] ?? 0) + 1
  createReadStream(file, { start, end }).pipe(response)
}

const server = createServer(async (request, response) => {
  if (request.url === '/config') {
    const { internet, benchmarks } = options
    response.end(JSON.stringify({ internet, benchmarks }))
  } else if (request.url === '/events' && request.method === 'POST') {
    let body = ''
    for await (const chunk of request) body += chunk
    onEvent(JSON.parse(body))
    response.end('{}')
  } else if (request.url === '/downloads') {
    response.end(JSON.stringify(downloads))
  } else if (request.url.startsWith('/fixtures/')) {
    await serveFixture(request, response)
  } else {
    response.writeHead(404).end()
  }
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(Number(options.port), '127.0.0.1', resolve)
})

try {
  if (options.app) await device.install(options.app)
  await device.launch(options.port)
  lastEvent = Date.now()

  while (results.outcome === 'running') {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const where = current ? `during "${current}"` : started ? 'between tests' : 'before the tests'
    const limit = Number(options[started ? 'test-timeout' : 'start-timeout'])
    if (!(await device.isRunning())) {
      finish('crashed', `The app stopped ${where}`)
    } else if (Date.now() - lastEvent > limit * 1000) {
      finish('timed out', `Nothing was reported for ${limit} s, ${where}`)
    }
  }
} catch (error) {
  finish('failed', `Could not run the app: ${error.stderr || error.message}`)
}

await mkdir(options.out, { recursive: true })
await writeFile(path.join(options.out, 'results.json'), JSON.stringify(results, null, 2) + '\n')
const log = await device.log().catch((error) => `Could not read the device log: ${error.message}`)
await writeFile(path.join(options.out, 'device.log'), log)
await device.stop().catch(() => {})

const { passed, failed, skipped } = results.counts
console.log(`\n${results.outcome}: ${passed} passed, ${failed} failed, ${skipped} skipped`)
if (results.error) console.log(results.error)
for (const { category, name, error } of results.failures) {
  console.log(`FAIL  ${category}: ${name}\n      ${error}`)
}
process.exit(results.outcome === 'passed' ? 0 : 1)
