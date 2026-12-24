import { describe, expect, it, jest } from '@jest/globals'
import type { QueryResult } from '../specs/QueryResult.nitro'
import type { StreamingResult } from '../specs/StreamingResult.nitro'
import { streamChunks } from '../streaming'

const chunk = (rowCount: number) => ({ rowCount }) as QueryResult

function fakeStream(chunks: QueryResult[], failAfterChunks = false) {
  const queue = [...chunks]
  const close = jest.fn()
  const fetchChunk = jest.fn(async () => {
    const next = queue.shift()
    if (next === undefined && failAfterChunks) throw new Error('read failed')
    return next
  })
  return { stream: { fetchChunk, close } as unknown as StreamingResult, close, fetchChunk }
}

describe('streamChunks', () => {
  it('yields every chunk in order, then closes the stream', async () => {
    const { stream, close } = fakeStream([chunk(2048), chunk(10)])
    const counts: number[] = []
    for await (const c of streamChunks(stream)) counts.push(c.rowCount)

    expect(counts).toEqual([2048, 10])
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes the stream and stops reading when the loop ends early', async () => {
    const { stream, close, fetchChunk } = fakeStream([chunk(1), chunk(2), chunk(3)])
    for await (const _ of streamChunks(stream)) break

    expect(fetchChunk).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes the stream and passes on the error when a read fails', async () => {
    const { stream, close } = fakeStream([chunk(1)], true)
    const readAll = async () => {
      for await (const _ of streamChunks(stream));
    }

    await expect(readAll()).rejects.toThrow('read failed')
    expect(close).toHaveBeenCalledTimes(1)
  })
})
