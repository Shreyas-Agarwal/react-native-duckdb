import { TestRegistry } from '../testing/TestRegistry'
import { HybridDuckDB } from 'react-native-duckdb'

TestRegistry.registerTest('Query Cancellation', 'Cancel running async query', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    // Use a very heavy cross join that cannot complete quickly
    const promise = db.execute(
      'SELECT count(*) FROM generate_series(1, 10000000) t1, generate_series(1, 100) t2'
    )
    // Small delay to ensure query has started on native thread
    await new Promise((resolve) => setTimeout(resolve, 10))
    db.cancel()
    let threw = false
    try {
      await promise
    } catch (e: any) {
      threw = true
      const msg = String(e.message || e).toLowerCase()
      console.debug(`cancel error: ${msg}`)
      if (!msg.includes('interrupt') && !msg.includes('cancel')) {
        throw new Error(`Expected error containing "interrupt" or "cancel", got: ${msg}`, {
          cause: e,
        })
      }
    }
    if (!threw) throw new Error('Expected cancelled query to reject')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest('Query Cancellation', 'Cancel when idle — no-op', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.cancel()
    const result = db.executeSync('SELECT 42 AS val')
    const rows = result.toRows()
    if (rows[0].val !== 42) throw new Error(`Expected val=42, got ${rows[0].val}`)
  } finally {
    db.close()
  }
})

TestRegistry.registerTest('Query Cancellation', 'Connection reusable after cancel', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    const promise = db.execute(
      'SELECT count(*) FROM generate_series(1, 10000000) t1, generate_series(1, 100) t2'
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
    db.cancel()
    try {
      await promise
    } catch (_) {
      // expected
    }
    const result = db.executeSync("SELECT 'alive' AS status")
    const rows = result.toRows()
    if (rows[0].status !== 'alive')
      throw new Error(`Expected status='alive', got ${rows[0].status}`)
  } finally {
    db.close()
  }
})

// DuckDB forgets an interrupt that comes just before a query starts.
TestRegistry.registerTest('Query Cancellation', 'Cancel while the query starts', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  const heavy = 'SELECT count(*) FROM range(100000000000)'
  const starts: [string, () => Promise<unknown>][] = [
    ['one statement', () => db.execute(heavy)],
    ['several statements', () => db.execute(`SELECT 1; ${heavy}`)],
    ['with a parameter', () => db.execute(`${heavy} WHERE range > ?`, [1])],
    ['with progress', () => db.execute(heavy, undefined, { onProgress: () => {} })],
  ]
  try {
    for (const [name, start] of starts) {
      for (let round = 0; round < 40; round++) {
        const query = start()
        // From 0 to 2 milliseconds later, without letting other JavaScript run.
        const from = performance.now()
        while (performance.now() - from < round / 20);
        db.cancel()
        const error = await query.then(
          () => 'no error',
          (e: Error) => e.message
        )
        if (!error.includes('Interrupted')) throw new Error(`${name}, round ${round}: ${error}`)
      }
    }
    const [row] = db.executeSync('SELECT 42 AS v').toRows()
    if (row!.v !== 42) throw new Error('Expected the connection to work after cancel()')
  } finally {
    db.close()
  }
})
