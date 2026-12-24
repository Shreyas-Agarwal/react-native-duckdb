import { describe, expect, it, jest } from '@jest/globals'
import { withAppender } from '../appender'
import { DuckDBError } from '../DuckDBError'
import type { Database } from '../specs/Database.nitro'
import type { AppenderOptions } from '../types'

function fakeDatabase(close = jest.fn()) {
  const appender = { appendRow: jest.fn(), close }
  const createAppender = jest.fn((_table: string, _options?: AppenderOptions) => appender)
  return { db: { createAppender } as unknown as Database, appender, createAppender }
}

describe('withAppender', () => {
  it('passes on the table and options, returns the result and closes', async () => {
    const { db, appender, createAppender } = fakeDatabase()
    const result = await withAppender(db, 'trips', async () => 'done', { flushEvery: 100 })

    expect(result).toBe('done')
    expect(createAppender).toHaveBeenCalledWith('trips', { flushEvery: 100 })
    expect(appender.close).toHaveBeenCalledTimes(1)
  })

  it('closes and throws a DuckDBError when the callback fails', async () => {
    const { db, appender } = fakeDatabase()
    const run = withAppender(db, 'trips', () => {
      throw new Error('bad row')
    })

    await expect(run).rejects.toBeInstanceOf(DuckDBError)
    await expect(run).rejects.toThrow('bad row')
    expect(appender.close).toHaveBeenCalledTimes(1)
  })

  it('reports the callback error, not a later close error', async () => {
    const { db } = fakeDatabase(
      jest.fn(() => {
        throw new Error('close failed')
      })
    )
    const run = withAppender(db, 'trips', () => {
      throw new Error('bad row')
    })

    await expect(run).rejects.toThrow('bad row')
  })

  it('fails when the final flush on close fails', async () => {
    const { db } = fakeDatabase(
      jest.fn(() => {
        throw new Error('constraint violated')
      })
    )

    await expect(withAppender(db, 'trips', () => 'done')).rejects.toThrow('constraint violated')
  })
})
