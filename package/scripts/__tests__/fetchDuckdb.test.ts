import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fetchDuckDB } from '../fetch-duckdb.js'

const OLD = new Date('2020-01-01')

let dir: string
let cache: string
let target: string
let server: Server
let archive: Buffer
let requests: number

/** Makes an archive like GitHub's, with everything in one folder. */
function pack(version: string) {
  const top = `duckdb-${version}`
  for (const folder of ['src', 'test', 'data', 'extension/json/test']) {
    mkdirSync(path.join(dir, top, folder), { recursive: true })
    writeFileSync(path.join(dir, top, folder, 'file.txt'), version)
  }
  utimesSync(path.join(dir, top, 'src', 'file.txt'), OLD, OLD)
  const file = path.join(dir, `${top}.tar.gz`)
  spawnSync('tar', ['-czf', file, '-C', dir, top])
  return readFileSync(file)
}

const pin = (version = 'v1.0.0', sha256 = createHash('sha256').update(archive).digest('hex')) => ({
  version,
  sha256,
  url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/duckdb.tar.gz`,
})

const read = (file: string) => readFileSync(path.join(target, file), 'utf8')

beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {})
  dir = mkdtempSync(path.join(tmpdir(), 'fetch-duckdb-'))
  cache = path.join(dir, 'cache')
  target = path.join(dir, 'vendor', 'duckdb')
  archive = pack('1.0.0')
  requests = 0
  server = createServer((request, response) => {
    requests++
    response.end(archive)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true })
})

test('downloads once and unpacks what a build needs', async () => {
  await fetchDuckDB({ source: pin(), target, cache })
  expect(read('src/file.txt')).toEqual('1.0.0')
  expect(existsSync(path.join(target, 'test'))).toBe(false)
  expect(existsSync(path.join(target, 'data'))).toBe(false)
  // Only the folder at the top is left out, not others with the same name.
  expect(existsSync(path.join(target, 'extension/json/test/file.txt'))).toBe(true)
  // Otherwise a build would not notice that a newer version replaced the files it compiled.
  expect(statSync(path.join(target, 'src/file.txt')).mtime.getTime()).toBeGreaterThan(OLD.getTime())

  rmSync(target, { recursive: true })
  await fetchDuckDB({ source: pin(), target, cache })
  expect(read('src/file.txt')).toEqual('1.0.0')
  expect(requests).toBe(1)
  // No temporary files are left behind.
  expect(readdirSync(path.dirname(target))).toEqual(['duckdb'])
  expect(readdirSync(cache)).toHaveLength(1)
})

test('leaves the source alone if it is the right version', async () => {
  await fetchDuckDB({ source: pin(), target, cache })
  writeFileSync(path.join(target, 'src/file.txt'), 'changed')
  await fetchDuckDB({ source: pin(), target, cache })
  expect(read('src/file.txt')).toEqual('changed')
})

test('replaces the source when the version changes', async () => {
  await fetchDuckDB({ source: pin(), target, cache })
  archive = pack('2.0.0')
  await fetchDuckDB({ source: pin('v2.0.0'), target, cache })
  expect(read('src/file.txt')).toEqual('2.0.0')
})

test('stops on a wrong checksum, and keeps nothing', async () => {
  const source = pin('v1.0.0', '0'.repeat(64))
  await expect(fetchDuckDB({ source, target, cache })).rejects.toThrow(/its checksum is/)
  expect(existsSync(target)).toBe(false)
  expect(readdirSync(cache)).toEqual([])
})

test('stops if the kept download was damaged', async () => {
  await fetchDuckDB({ source: pin(), target, cache })
  rmSync(target, { recursive: true })
  writeFileSync(path.join(cache, readdirSync(cache)[0]), 'damaged')
  await expect(fetchDuckDB({ source: pin(), target, cache })).rejects.toThrow(/Delete it/)
  expect(existsSync(target)).toBe(false)
})

test('says how to continue without a connection', async () => {
  const source = { ...pin(), url: 'http://127.0.0.1:1/duckdb.tar.gz' }
  await expect(fetchDuckDB({ source, target, cache })).rejects.toThrow(/save it as .*duckdb-v1.0.0/)
})

test('works when two builds start at the same time', async () => {
  const build = () => fetchDuckDB({ source: pin(), target, cache })
  await Promise.all([build(), build()])
  expect(read('src/file.txt')).toEqual('1.0.0')
})
