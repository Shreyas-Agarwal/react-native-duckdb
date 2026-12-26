import { TestRegistry } from '../testing/TestRegistry'
import { HybridDuckDB } from 'react-native-duckdb'
import type { Database } from 'react-native-duckdb'

// Each of these closes or finalizes something while a background thread still uses it.
// Many rounds, because the outcome depends on which thread is faster.
const ROUNDS = 40
const CATEGORY = 'Closing While Busy'

// About a second of work on an emulator. The sum of 0 to n - 1, so the result can be checked.
const N = 60_000_000
const LONG_QUERY = `SELECT sum(i + 0.0)::DOUBLE AS total FROM range(${N}) t(i)`
const LONG_TOTAL = (N * (N - 1)) / 2

function expectEqual(actual: unknown, expected: unknown, what: string) {
  if (actual !== expected) throw new Error(`${what}: expected ${expected}, got ${actual}`)
}

TestRegistry.registerTest(CATEGORY, 'close() does not wait for a running query', async () => {
  const db = HybridDuckDB.open(':memory:', { threads: '1' })
  const start = performance.now()
  const query = db.execute(LONG_QUERY)
  await new Promise((resolve) => setTimeout(resolve, 50))
  const closing = performance.now()
  db.close()
  const closeMs = performance.now() - closing
  const total = (await query).toRows()[0].total
  const queryMs = performance.now() - start
  console.debug(`close: ${closeMs.toFixed(1)} ms, query: ${queryMs.toFixed(0)} ms`)
  expectEqual(total, LONG_TOTAL, 'total')
  if (queryMs < 150) throw new Error(`The query took only ${queryMs} ms, too short for this test`)
  if (closeMs > queryMs / 4) throw new Error(`close() took ${closeMs} of ${queryMs} ms`)
})

TestRegistry.registerTest(CATEGORY, 'Queries started before close() finish', async () => {
  for (let i = 0; i < ROUNDS; i++) {
    // One database each, so that this only tests closing and not several queries at once.
    const start = <T>(run: (db: Database) => Promise<T>) => {
      const db = HybridDuckDB.open(':memory:', {})
      const result = run(db)
      db.close()
      return result
    }
    const onProgress = () => {}
    const queries = [
      start((db) => db.execute('SELECT 1 AS n')),
      start((db) => db.execute('SELECT $1::INTEGER AS n', [1])),
      start((db) => db.executeNamed('SELECT $n::INTEGER AS n', { n: 1 })),
      start((db) => db.execute('SELECT 1 AS n', undefined, { onProgress })),
      start((db) => db.executeNamed('SELECT $n::INTEGER AS n', { n: 1 }, { onProgress })),
    ]
    for (const result of await Promise.all(queries)) expectEqual(result.toRows()[0].n, 1, 'n')
  }
})

TestRegistry.registerTest(CATEGORY, 'Streams started before close() can be read', async () => {
  for (let i = 0; i < ROUNDS; i++) {
    const db = HybridDuckDB.open(':memory:', {})
    const streams = [
      db.stream('SELECT 1 AS n'),
      db.streamNamed('SELECT $n::INTEGER AS n', { n: 1 }),
      db.stream('SELECT 1 AS n', undefined, { onProgress: () => {} }),
    ]
    db.close()
    for (const stream of await Promise.all(streams)) {
      const chunk = await stream.fetchChunk()
      expectEqual(chunk?.toRows()[0].n, 1, 'n')
      stream.close()
    }
  }
})

TestRegistry.registerTest(CATEGORY, 'Closing a stream does not wait for a chunk', async () => {
  const db = HybridDuckDB.open(':memory:', { threads: '1' })
  try {
    // Enough rows to fill the first buffer, then one more that takes minutes to find.
    const stream = await db.stream(
      `SELECT i FROM range(100000000000) t(i) WHERE i < 1000000 OR i = 99999999999`
    )
    let closed = false
    const reading = (async () => {
      while (!closed && (await stream.fetchChunk()));
    })()
    await new Promise((resolve) => setTimeout(resolve, 100))
    const closing = performance.now()
    closed = true
    stream.close()
    const closeMs = performance.now() - closing
    await reading
    console.debug(`close: ${closeMs.toFixed(1)} ms`)
    if (closeMs > 100) throw new Error(`close() took ${closeMs} ms`)
    expectEqual(stream.isDone, true, 'isDone')
    expectEqual(await stream.fetchChunk(), undefined, 'chunk after close')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'A batch started before close() is complete', async () => {
  for (let i = 0; i < ROUNDS; i++) {
    const db = HybridDuckDB.open(':memory:', {})
    const connection = db.connect()
    db.executeSync('CREATE TABLE t (n INTEGER)')
    const batch = connection.executeBatch([
      { query: 'INSERT INTO t VALUES (1)' },
      { query: 'INSERT INTO t VALUES ($1)', params: [2] },
    ])
    connection.close()
    expectEqual((await batch).rowsAffected, 2, 'rowsAffected')
    expectEqual(db.executeSync('SELECT sum(n)::INTEGER AS n FROM t').toRows()[0].n, 3, 'sum')
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'Statements started before finalize() finish', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    for (let i = 0; i < ROUNDS; i++) {
      const positional = db.prepare('SELECT $1::INTEGER AS n')
      const first = positional.execute([1])
      positional.finalize()
      expectEqual((await first).toRows()[0].n, 1, 'n')

      const named = db.prepare('SELECT $n::INTEGER AS n')
      const second = named.executeNamed({ n: 1 })
      named.finalize()
      expectEqual((await second).toRows()[0].n, 1, 'n')
    }
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(CATEGORY, 'close({ force: true }) lets connections finish', async () => {
  for (let i = 0; i < ROUNDS; i++) {
    const db = HybridDuckDB.open(':memory:', {})
    const connections = [db.connect(), db.connect(), db.connect()]
    const queries = connections.map((c) => c.execute('SELECT 1 AS n'))
    db.close({ force: true })
    for (const connection of connections) expectEqual(connection.isOpen, false, 'isOpen')
    for (const result of await Promise.all(queries)) expectEqual(result.toRows()[0].n, 1, 'n')
  }
})

TestRegistry.registerTest(CATEGORY, 'The file is closed once the last query is done', async () => {
  const name = 'test_close.db'
  const observer = HybridDuckDB.open(':memory:', {})
  // DuckDB removes the write-ahead log when it closes the file.
  const logs = () =>
    observer
      .executeSync(
        `SELECT count(*)::INTEGER AS n FROM glob('${HybridDuckDB.defaultPath}/${name}.wal')`
      )
      .toRows()[0].n
  try {
    for (let i = 0; i < ROUNDS; i++) {
      const db = HybridDuckDB.open(name, {})
      const write = db.execute('CREATE OR REPLACE TABLE t AS SELECT 1 AS n')
      if (i % 2 === 0) {
        await write
        expectEqual(logs(), 1, 'logs while open')
        db.close()
      } else {
        db.close()
        await write
      }
      expectEqual(logs(), 0, `logs after closing, round ${i}`)
    }
  } finally {
    observer.close()
    HybridDuckDB.deleteDatabase(name)
  }
})

TestRegistry.registerTest(CATEGORY, 'New calls after close() are refused', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  const running = db.execute('SELECT 1 AS n')
  db.close()
  let error = ''
  try {
    await db.execute('SELECT 1')
  } catch (e) {
    error = String(e)
  }
  if (!error.includes('closed')) throw new Error(`Expected a closed error, got "${error}"`)
  await running
})

TestRegistry.registerTest(
  CATEGORY,
  'Queries finish after JavaScript drops the database',
  async () => {
    const gc = (globalThis as { gc?: () => void }).gc
    if (!gc) {
      console.debug('No gc() in this JavaScript engine, so nothing is checked')
      return
    }
    // In a function of its own, so that no reference to the objects is left when gc() runs.
    const start = () => [
      HybridDuckDB.open(':memory:', {}).execute('SELECT 1 AS n'),
      HybridDuckDB.open(':memory:', {})
        .stream('SELECT 1 AS n')
        .then((stream) => stream.fetchChunk()),
      HybridDuckDB.open(':memory:', {}).prepare('SELECT $1::INTEGER AS n').execute([1]),
    ]
    for (let i = 0; i < ROUNDS; i++) {
      const queries = start()
      gc()
      for (const result of await Promise.all(queries)) expectEqual(result?.toRows()[0].n, 1, 'n')
    }
  }
)
