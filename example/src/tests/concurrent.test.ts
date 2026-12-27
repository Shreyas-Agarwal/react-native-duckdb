import { TestRegistry } from '../testing/TestRegistry'
import { HybridDuckDB, executeTransaction } from 'react-native-duckdb'
import type { Database } from 'react-native-duckdb'

// Calls that are made on one connection while others are still running. They take turns.
// Many rounds, because without that the outcome depends on which thread is faster.
const ROUNDS = 40
const CATEGORY = 'Calls at the Same Time'

// Takes minutes if nothing stops it.
const ENDLESS_QUERY = 'SELECT sum(i + 0.0) AS total FROM range(100000000000) t(i)'
// About half a second on an emulator.
const LONG_QUERY = 'SELECT sum(i + 0.0) AS total FROM range(30000000) t(i)'

function expectEqual(actual: unknown, expected: unknown, what: string) {
  if (actual !== expected) throw new Error(`${what}: expected ${expected}, got ${actual}`)
}

async function expectInterrupted(call: Promise<unknown>) {
  let error = 'none'
  try {
    await call
  } catch (e) {
    error = String(e)
  }
  if (!error.includes('INTERRUPT')) throw new Error(`Expected an interrupt, got: ${error}`)
}

const count = (db: Database, table = 't') =>
  db.executeSync(`SELECT count(*)::INTEGER AS n FROM ${table}`).toRows()[0].n

TestRegistry.registerTest(CATEGORY, 'Every kind of call works next to the others', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    const first = db.prepare('SELECT $1::INTEGER AS n')
    const second = db.prepare('SELECT $n::INTEGER AS n')
    const onProgress = () => {}
    for (let i = 0; i < ROUNDS; i++) {
      const batches = [1, 2].map((n) =>
        db.executeBatch([
          { query: `INSERT INTO t VALUES (${n})` },
          { query: 'INSERT INTO t VALUES ($1)', params: [n] },
        ])
      )
      const queries = [
        db.execute('SELECT 0::INTEGER AS n'),
        db.execute('SELECT $1::INTEGER AS n', [1]),
        db.executeNamed('SELECT $n::INTEGER AS n', { n: 2 }),
        db.execute('SELECT 3::INTEGER AS n', undefined, { onProgress }),
        db.execute('SELECT $1::INTEGER AS n', [4], { onProgress }),
        db.executeNamed('SELECT $n::INTEGER AS n', { n: 5 }, { onProgress }),
        first.execute([6]),
        second.executeNamed({ n: 7 }),
        first.execute([8]),
      ]
      const results = await Promise.all(queries)
      results.forEach((result, n) => expectEqual(result.toRows()[0].n, n, 'n'))
      for (const batch of await Promise.all(batches)) expectEqual(batch.rowsAffected, 2, 'rows')
    }
    expectEqual(count(db), ROUNDS * 4, 'rows in the table')
    first.finalize()
    second.finalize()
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'Calls run in the order they were made', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    for (let i = 0; i < ROUNDS; i++) {
      const writes: Promise<unknown>[] = []
      for (let n = 0; n < 10; n++) {
        writes.push(db.execute(`INSERT INTO t SELECT count(*) FROM t`))
      }
      // A synchronous call waits for the ones before it.
      expectEqual(count(db), 10, 'rows seen by a synchronous call')
      const last = db.prepare('SELECT max(n)::INTEGER AS n FROM t')
      const clear = db.execute('DELETE FROM t')
      expectEqual(last.executeSync().toRows()[0].n, null, 'max after deleting')
      last.finalize()
      await Promise.all([...writes, clear])
    }
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'Waiting calls do not hold up other connections', async () => {
  const db = HybridDuckDB.open(':memory:', { threads: '2' })
  const other = db.connect()
  try {
    // More than the 10 threads that Nitro has.
    const waiting = Array.from({ length: 30 }, () => db.execute(ENDLESS_QUERY).catch(String))
    const start = performance.now()
    expectEqual((await other.execute('SELECT 1 AS n')).toRows()[0].n, 1, 'n')
    const ms = performance.now() - start
    console.debug(`The other connection took ${ms.toFixed(1)} ms`)
    // One cancel() for each: it only stops the call whose turn it is.
    for (const call of waiting) {
      db.cancel()
      const error = await call
      if (!String(error).includes('INTERRUPT')) throw new Error(`Not interrupted: ${error}`)
    }
    if (ms > 2000) throw new Error(`The other connection took ${ms} ms`)
  } finally {
    db.close({ force: true })
  }
})

TestRegistry.registerTest(CATEGORY, 'cancel() right after a call stops it', async () => {
  const db = HybridDuckDB.open(':memory:', { threads: '1' })
  const statement = db.prepare(ENDLESS_QUERY)
  const calls: (() => Promise<unknown>)[] = [
    () => db.execute(ENDLESS_QUERY),
    () => db.execute(`${ENDLESS_QUERY} WHERE i > $1`, [0]),
    () => db.execute(ENDLESS_QUERY, undefined, { onProgress: () => {} }),
    () => db.execute(`SELECT 1; ${ENDLESS_QUERY}`),
    () => statement.execute(),
    () => db.executeBatch([{ query: 'SELECT 1' }, { query: ENDLESS_QUERY }]),
  ]
  try {
    for (let i = 0; i < ROUNDS; i++) {
      for (const call of calls) {
        const running = call()
        const waiting = db.execute('SELECT 1 AS n')
        // A different moment each time: before, while and after DuckDB prepares the query.
        const until = performance.now() + (i % 20) / 10
        while (performance.now() < until);
        db.cancel()
        await expectInterrupted(running)
        // Also fails if a cancelled batch leaves its transaction open.
        expectEqual((await waiting).toRows()[0].n, 1, 'the waiting call')
      }
    }
  } finally {
    statement.finalize()
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'A cancelled batch is rolled back', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    const batch = db.executeBatch([
      { query: 'INSERT INTO t VALUES (1)' },
      { query: ENDLESS_QUERY },
      { query: 'INSERT INTO t VALUES (2)' },
    ])
    const next = db.executeBatch([{ query: 'INSERT INTO t VALUES (3)' }])
    await new Promise((resolve) => setTimeout(resolve, 50))
    db.cancel()
    await expectInterrupted(batch)
    expectEqual((await next).rowsAffected, 1, 'rows of the next batch')
    expectEqual(db.executeSync('SELECT sum(n)::INTEGER AS n FROM t').toRows()[0].n, 3, 'sum')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'A failed batch does not affect the next one', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    for (let i = 0; i < ROUNDS; i++) {
      const failing = db
        .executeBatch([
          { query: 'INSERT INTO t VALUES (1)' },
          { query: "INSERT INTO t VALUES ('no number')" },
        ])
        .then(
          () => 'worked',
          () => 'failed'
        )
      const working = db.executeBatch([{ query: 'INSERT INTO t VALUES (2)' }])
      expectEqual(await failing, 'failed', 'the first batch')
      expectEqual((await working).rowsAffected, 1, 'rowsAffected')
    }
    expectEqual(count(db), ROUNDS, 'rows')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'A transaction commits calls it did not await', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    for (let i = 0; i < ROUNDS; i++) {
      const calls: Promise<unknown>[] = []
      await executeTransaction(db, async (tx) => {
        for (let n = 0; n < 5; n++) calls.push(tx.execute('INSERT INTO t VALUES ($1)', [n]))
      })
      expectEqual(count(db), (i + 1) * 5, 'rows')
      await Promise.all(calls)
    }
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'An appender takes turns with queries', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    db.executeSync('CREATE TABLE other (n INTEGER)')
    const appender = db.createAppender('t', { flushEvery: 5 })
    for (let i = 0; i < ROUNDS; i++) {
      const calls = [1, 2, 3].map((n) =>
        db.executeBatch([{ query: 'INSERT INTO other VALUES ($1)', params: [n] }])
      )
      appender.appendRows(Array.from({ length: 10 }, (_, n) => [n]))
      await Promise.all(calls)
    }
    appender.close()
    expectEqual(count(db), ROUNDS * 10, 'appended rows')
    expectEqual(count(db, 'other'), ROUNDS * 3, 'inserted rows')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'A large appender does not write into a batch', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync('CREATE TABLE t (n INTEGER)')
    db.executeSync('CREATE TABLE other (n INTEGER)')
    // DuckDB writes by itself at 204,800 rows. In a batch that fails, those would be lost.
    const appender = db.createAppender('t')
    const rows = Array.from({ length: 50000 }, (_, n) => [n])
    const calls = []
    for (let i = 0; i < 9; i++) {
      calls.push(
        db
          .executeBatch([
            { query: 'INSERT INTO other SELECT * FROM range(1000000)' },
            { query: "SELECT error('undo')" },
          ])
          .catch((error) => error.message)
      )
      appender.appendRows(rows)
    }
    appender.close()
    for (const error of await Promise.all(calls)) {
      if (!String(error).includes('undo')) throw new Error(`Expected the batch to fail: ${error}`)
    }
    expectEqual(count(db), 450000, 'appended rows')
    expectEqual(count(db, 'other'), 0, 'rows of failed batches')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'Waiting calls still run after close()', async () => {
  const name = 'test_concurrent_close.db'
  try {
    for (let i = 0; i < 5; i++) {
      const db = HybridDuckDB.open(name, {})
      const calls = [
        db.execute(LONG_QUERY),
        db.execute('CREATE OR REPLACE TABLE t AS SELECT 1 AS n'),
        db.executeBatch([{ query: 'INSERT INTO t VALUES (2)' }]),
        db.execute('INSERT INTO t VALUES ($1)', [3]),
      ]
      db.close()
      await Promise.all(calls)
      const reopened = HybridDuckDB.open(name, {})
      expectEqual(count(reopened), 3, 'rows')
      reopened.close()
    }
  } finally {
    HybridDuckDB.deleteDatabase(name)
  }
})
