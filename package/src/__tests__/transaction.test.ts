import { describe, expect, it, jest } from '@jest/globals'
import type { Database } from '../specs/Database.nitro'
import { createWrappedDatabase, executeTransaction } from '../transaction'

/** Records every call on the transaction's own connection, in order. */
function fakeDatabase() {
  const calls: string[] = []
  const connection = {
    executeSync: jest.fn((sql: string) => void calls.push(sql)),
    execute: jest.fn(async (sql: string) => void calls.push(sql)),
    prepare: jest.fn((sql: string) => {
      calls.push(`prepare ${sql}`)
      return { finalize: () => void calls.push(`finalize ${sql}`) }
    }),
    close: jest.fn(() => void calls.push('close')),
  }
  return { db: { connect: () => connection } as unknown as Database, connection, calls }
}

describe('executeTransaction', () => {
  it('commits on a separate connection, then closes it', async () => {
    const { db, calls } = fakeDatabase()
    const result = await executeTransaction(db, async (tx) => {
      tx.executeSync('INSERT 1')
      await tx.execute('INSERT 2')
      return 'done'
    })

    expect(result).toBe('done')
    expect(calls).toEqual(['BEGIN TRANSACTION', 'INSERT 1', 'INSERT 2', 'COMMIT', 'close'])
  })

  it('rolls back, and says how far it got, when the callback fails', async () => {
    const { db, calls } = fakeDatabase()
    const run = executeTransaction(db, async (tx) => {
      tx.executeSync('INSERT 1')
      throw new Error('stop')
    })

    await expect(run).rejects.toMatchObject({
      name: 'DuckDBError',
      message: 'stop',
      transaction: { statementsExecuted: 1, rolledBack: true, depth: 0 },
    })
    expect(calls).toEqual(['BEGIN TRANSACTION', 'INSERT 1', 'ROLLBACK', 'close'])
  })

  it('finalizes prepared statements before closing', async () => {
    const { db, calls } = fakeDatabase()
    await executeTransaction(db, async (tx) => void tx.prepare('SELECT 1'))

    expect(calls).toEqual([
      'BEGIN TRANSACTION',
      'prepare SELECT 1',
      'COMMIT',
      'finalize SELECT 1',
      'close',
    ])
  })

  it('reports the original error when the rollback also fails', async () => {
    const { db, connection } = fakeDatabase()
    connection.executeSync.mockImplementation((sql) => {
      if (sql === 'ROLLBACK') throw new Error('rollback failed')
    })
    const run = executeTransaction(db, async () => {
      throw new Error('stop')
    })

    await expect(run).rejects.toThrow('stop')
    expect(connection.close).toHaveBeenCalledTimes(1)
  })

  it('rejects nested transactions and rolls back the outer one', async () => {
    const { db, calls } = fakeDatabase()
    const run = createWrappedDatabase(db).transaction((tx) => tx.transaction(async () => {}))

    await expect(run).rejects.toThrow('Nested transactions are not supported')
    expect(calls).toEqual(['BEGIN TRANSACTION', 'ROLLBACK', 'close'])
  })
})
