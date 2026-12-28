import { afterEach, beforeEach, expect, test } from '@jest/globals'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import { createServer as createRawServer, type AddressInfo, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { download } from '../download.js'

const content = randomBytes(20_000_000)
const sha256 = createHash('sha256').update(content).digest('hex')

let dir: string
let file: string
let server: Server

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'download-'))
  file = path.join(dir, 'file')
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true })
})

async function listen(started: Server) {
  server = started
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/file`
}
const serve = (answer: RequestListener) => listen(createServer({ keepAliveTimeout: 1 }, answer))
const get = (url: string) => download({ what: 'the file', url, sha256, file, waitMs: 1 })

test('gets several large files from a server that closes every connection', async () => {
  const url = await listen(
    createRawServer((socket) => {
      socket.once('data', () => {
        socket.write(`HTTP/1.0 200 OK\r\nContent-Length: ${content.length}\r\n\r\n`)
        socket.end(content)
      })
    })
  )
  const files = Array.from({ length: 6 }, (_, index) => `${file}-${index}`)
  await Promise.all(
    files.map((name) => download({ what: 'the file', url, sha256, file: name, waitMs: 1 }))
  )
  expect(files.every((name) => readFileSync(name).equals(content))).toBe(true)
})

// GitHub sends every download of a release to another server.
test('follows redirects, but not forever', async () => {
  const url = await serve((request, response) => {
    if (request.url === '/file') response.writeHead(302, { Location: '/other' }).end()
    else if (request.url === '/other') response.end(content)
    else response.writeHead(302, { Location: request.url }).end()
  })
  await get(url)
  expect(readFileSync(file).equals(content)).toBe(true)
  await expect(get(url.replace('/file', '/loop'))).rejects.toThrow(/answered 302/)
})

test('tries again if the connection breaks, and never keeps half a file', async () => {
  let requests = 0
  const url = await serve((_, response) => {
    requests++
    response.writeHead(200, { 'Content-Length': content.length })
    response.write(content.subarray(0, 1_000_000), () => response.destroy())
  })
  await expect(get(url)).rejects.toThrow(/Cannot download the file/)
  expect(requests).toBe(3)
  expect(existsSync(file)).toBe(false)
  expect(readdirSync(dir)).toEqual([])
})
