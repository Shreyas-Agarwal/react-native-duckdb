// Checks that run.mjs reports crashes, hangs and missing tests as failures. A stand-in for
// adb "runs" the app. Run with: node --test example/device-tests
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const start = { type: 'start', osVersion: '35', duckdbVersion: 'v1.4.4', planned: 2, skipped: [] }
const begin = (name) => ({ type: 'test-start', category: 'Query', name })
const end = (name, status, error) => ({ ...begin(name), type: 'test-end', status, error })
const done = { type: 'done' }

let port = 8200

async function runSuite(events, { alive = true } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'device-tests-'))
  const adb = path.join(directory, 'adb')
  const script = `#!/bin/sh\ncase "$*" in *pidof*) exit ${alive ? 0 : 1};; esac\n`
  await writeFile(adb, script)
  await chmod(adb, 0o755)

  const url = `http://127.0.0.1:${++port}`
  const child = spawn(
    process.execPath,
    [
      ...[path.join(import.meta.dirname, 'run.mjs'), 'android', '--out', directory],
      ...['--port', String(port), '--start-timeout', '2', '--test-timeout', '2'],
    ],
    { env: { ...process.env, PATH: `${directory}:${process.env.PATH}` } }
  )
  const exited = new Promise((resolve) => child.on('exit', resolve))

  // The server is up once it answers.
  while (!(await fetch(`${url}/config`).catch(() => null))) {
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  for (const event of events) {
    await fetch(`${url}/events`, { method: 'POST', body: JSON.stringify(event) })
  }
  const code = await exited
  const results = JSON.parse(await readFile(path.join(directory, 'results.json'), 'utf8'))
  return { code, results }
}

test('passes when every planned test passed', async () => {
  const events = [start, begin('a'), end('a', 'pass'), begin('b'), end('b', 'pass'), done]
  const { code, results } = await runSuite(events)
  assert.equal(code, 0)
  assert.equal(results.outcome, 'passed')
  assert.deepEqual(results.counts, { planned: 2, passed: 2, failed: 0, skipped: 0 })
})

test('fails when a test failed, and keeps its error', async () => {
  const events = [start, begin('a'), end('a', 'pass'), begin('b'), end('b', 'fail', 'boom'), done]
  const { code, results } = await runSuite(events)
  assert.equal(code, 1)
  assert.deepEqual(results.failures, [{ category: 'Query', name: 'b', error: 'boom' }])
})

test('fails when fewer tests ran than planned', async () => {
  const { code, results } = await runSuite([start, begin('a'), end('a', 'pass'), done])
  assert.equal(code, 1)
  assert.equal(results.error, '1 of 2 planned tests ran')
})

test('names the running test when the app crashes', async () => {
  const { code, results } = await runSuite([start, begin('a')], { alive: false })
  assert.equal(code, 1)
  assert.equal(results.outcome, 'crashed')
  assert.match(results.error, /Query: a/)
})

test('names the running test when the app hangs', async () => {
  const { code, results } = await runSuite([start, begin('a')])
  assert.equal(code, 1)
  assert.equal(results.outcome, 'timed out')
  assert.match(results.error, /Query: a/)
})

test('fails when the app never reports', async () => {
  const { code, results } = await runSuite([])
  assert.equal(code, 1)
  assert.equal(results.outcome, 'timed out')
})
