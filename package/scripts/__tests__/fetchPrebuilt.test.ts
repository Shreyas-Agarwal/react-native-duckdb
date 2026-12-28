import { afterEach, beforeEach, expect, test } from '@jest/globals'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fetchPrebuilt, readSettings, toCMake } from '../fetch-prebuilt.js'

const PLATFORM = 'android-arm64-v8a'
const PIECES = ['duckdb', 'core_functions', 'parquet', 'json']

let dir: string
let cache: string
let server: Server
let archives: Record<string, Buffer>
let requests: string[]
/** Answers a request itself, and returns true, to stand in for a server with a problem. */
let trouble: (count: number) => number | undefined

const file = (piece: string) => `${PLATFORM}-${piece}.tar.gz`

function pack(name: string) {
  const folder = path.join(dir, 'pack', name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, 'library.a'), name)
  const archive = `${folder}.tar.gz`
  spawnSync('tar', ['-czf', archive, '-C', folder, '.'])
  return readFileSync(archive)
}

function manifest(release = 'duckdb-2.0.1-r1') {
  const files = Object.entries(archives).map(([name, content]) => [
    name,
    createHash('sha256').update(content).digest('hex'),
  ])
  return { release, versions: { ndk: '28.2.13676358' }, files: Object.fromEntries(files) }
}

const options = (extensions = ['core_functions', 'parquet']) => ({
  manifest: manifest(),
  platform: PLATFORM,
  extensions,
  downloadUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/files`,
  cache,
})

/** The one folder of the release in the shared folder. */
const release = () => path.join(cache, readdirSync(cache)[0])

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'fetch-prebuilt-'))
  cache = path.join(dir, 'cache')
  archives = { 'headers.tar.gz': pack('headers') }
  for (const piece of PIECES) archives[file(piece)] = pack(`${PLATFORM}-${piece}`)
  requests = []
  trouble = () => undefined
  server = createServer((request, response) => {
    requests.push(request.url!)
    const content = archives[path.basename(request.url!)]
    response.statusCode = trouble(requests.length) ?? (content ? 200 : 404)
    response.end(response.statusCode === 200 ? content : 'no')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true })
})

test('downloads only what the app lists, from the folder of the release', async () => {
  const { folder, markers } = await fetchPrebuilt(options())
  expect(requests.sort()).toEqual(
    [file('core_functions'), file('duckdb'), file('parquet'), 'headers.tar.gz'].map(
      (name) => `/files/duckdb-2.0.1-r1/${name}`
    )
  )
  expect(readFileSync(path.join(folder, `${PLATFORM}-parquet`, 'library.a'), 'utf8')).toEqual(
    `${PLATFORM}-parquet`
  )
  expect(markers.every((marker: string) => existsSync(marker))).toBe(true)
  // No archives or temporary files are left behind.
  expect(readdirSync(folder).sort()).toEqual([
    ...['core_functions', 'duckdb', 'parquet'].map((piece) => `${PLATFORM}-${piece}`),
    'headers',
  ])
})

test('works without a connection the second time, and only gets what is new', async () => {
  await fetchPrebuilt(options())
  requests = []
  await fetchPrebuilt({ ...options(), downloadUrl: 'http://127.0.0.1:1' })
  await fetchPrebuilt(options(['core_functions', 'json']))
  expect(requests).toEqual([`/files/duckdb-2.0.1-r1/${file('json')}`])
})

test('stops on a wrong checksum, and keeps nothing of that file', async () => {
  const wrong = options()
  wrong.manifest.files[file('parquet')] = '0'.repeat(64)
  await expect(fetchPrebuilt(wrong)).rejects.toThrow(
    /Cannot download android-arm64-v8a-parquet.*its checksum is/
  )
  expect(readdirSync(release()).filter((name) => name.includes('parquet'))).toEqual([])
  // Also the next time.
  await expect(fetchPrebuilt(wrong)).rejects.toThrow(/its checksum is/)
})

test('never uses files of another release with the same name', async () => {
  await fetchPrebuilt(options())
  archives[file('parquet')] = pack('another')
  const { folder } = await fetchPrebuilt(options())
  expect(readFileSync(path.join(folder, `${PLATFORM}-parquet`, 'library.a'), 'utf8')).toEqual(
    'another'
  )
})

test('tries again if the server has a problem', async () => {
  trouble = (count) => (count <= 2 ? 503 : undefined)
  await fetchPrebuilt(options())
  expect(requests).toHaveLength(6)
})

test('gives up after three tries, and says how to continue', async () => {
  trouble = () => 503
  const failed = fetchPrebuilt(options(['core_functions']))
  await expect(failed).rejects.toThrow(/the server answered 503/)
  await expect(failed).rejects.toThrow(
    /download http.*headers\.tar\.gz yourself and save it as .*headers\.tar\.gz/
  )
  expect(requests).toHaveLength(9)
})

test('does not try again if the file does not exist', async () => {
  trouble = () => 404
  await expect(fetchPrebuilt(options(['core_functions']))).rejects.toThrow(/answered 404/)
  expect(requests).toHaveLength(3)
})

test('uses a file that was saved by hand, if it is the right one', async () => {
  await fetchPrebuilt(options(['core_functions']))
  const saved = path.join(release(), file('parquet'))
  const offline = { ...options(), downloadUrl: 'http://127.0.0.1:1' }
  writeFileSync(saved, 'something else')
  await expect(fetchPrebuilt(offline)).rejects.toThrow(/its checksum is wrong. Delete it/)
  writeFileSync(saved, archives[file('parquet')])
  await fetchPrebuilt(offline)
  expect(existsSync(path.join(release(), `${PLATFORM}-parquet`, 'library.a'))).toBe(true)
})

test('names an extension that is not prebuilt, and the setting to build it', async () => {
  const failed = fetchPrebuilt(options(['core_functions', 'tpch']))
  await expect(failed).rejects.toThrow(/Not prebuilt: tpch\. .*core_functions, parquet, json/)
  await expect(failed).rejects.toThrow(/"buildFromSource": true/)
  expect(requests).toEqual([])
})

test('works when two builds start at the same time', async () => {
  await Promise.all([fetchPrebuilt(options()), fetchPrebuilt(options())])
  expect(readdirSync(release())).toHaveLength(4)
})

test('writes paths that CMake does not change', () => {
  const cmake = toCMake({
    manifest: manifest(),
    extensions: ['core_functions', 'json'],
    folder: 'C:\\Users\\a $b\\cache',
    markers: ['/a b/.complete', '/c/.complete'],
  })
  expect(cmake).toContain('set(RNDUCKDB_PREBUILT_DIR [==[C:/Users/a $b/cache]==])')
  expect(cmake).toContain('set(RNDUCKDB_PREBUILT_EXTENSIONS core_functions json)')
  expect(cmake).toContain('[==[/a b/.complete]==] [==[/c/.complete]==]')
})

function settings(build: Record<string, unknown>, fromPlugin = {}) {
  const pkg = { dependencies: { zugvogel: '*' }, zugvogel: { build } }
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))
  return readSettings({ appRoot: dir, ...fromPlugin })
}

test('reads the settings from package.json, and from the Expo plugin before that', () => {
  expect(settings({ extensions: ['json'] })).toEqual({
    extensions: ['json'],
    buildFromSource: false,
    downloadUrl: 'https://github.com/Shreyas-Agarwal/zugvogel/releases/download',
  })
  const build = { buildFromSource: true, downloadUrl: 'https://files.example.com/duckdb/' }
  expect(settings(build)).toMatchObject({
    buildFromSource: true,
    downloadUrl: 'https://files.example.com/duckdb',
  })
  const plugin = { buildFromSource: 'false', downloadUrl: 'https://b.example.com', extensions: 'a' }
  expect(settings(build, plugin)).toEqual({
    extensions: 'a',
    buildFromSource: false,
    downloadUrl: 'https://b.example.com',
  })
})

test('stops on a setting that cannot be right', () => {
  expect(() => settings({ buildFromSource: 'yes' })).toThrow(/can be true or false/)
  expect(() => settings({ downloadUrl: 'files.example.com' })).toThrow(/has to start with https/)
})
