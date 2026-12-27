import { TestRegistry } from '../testing/TestRegistry'
import { HybridDuckDB } from 'react-native-duckdb'

// Progress is reported between steps of about 100,000 rows, and with more threads the others
// can finish the query first. So one thread, and tables of a million rows.
const ONE_THREAD = { threads: '1' }

TestRegistry.registerTest(
  'Progress Callbacks',
  'Per-query onProgress callback fires during long query',
  async () => {
    const db = HybridDuckDB.open(':memory:', ONE_THREAD)
    try {
      db.executeSync(
        'CREATE TABLE prog_test AS SELECT range a, mod(range,10) b FROM range(1000000)'
      )
      const percentages: number[] = []
      await db.execute(
        'SELECT count(*) FROM prog_test t1 INNER JOIN prog_test t2 ON (t1.a = t2.a)',
        undefined,
        { onProgress: (pct) => percentages.push(pct) }
      )
      console.debug(
        `progress callbacks received: ${percentages.length}, values: ${percentages.slice(0, 5).join(', ')}...`
      )
      if (percentages.length === 0) throw new Error('Expected at least one progress callback')
      for (const p of percentages) {
        if (p < 0 || p > 100) throw new Error(`Progress value ${p} out of range [0, 100]`)
      }
    } finally {
      db.close()
    }
  }
)

TestRegistry.registerTest(
  'Progress Callbacks',
  'Per-connection setProgressCallback fires for all queries',
  async () => {
    const db = HybridDuckDB.open(':memory:', ONE_THREAD)
    try {
      db.executeSync('CREATE TABLE prog2 AS SELECT range a FROM range(1000000)')
      const allPcts: number[] = []
      db.setProgressCallback((pct) => allPcts.push(pct))
      await db.execute('SELECT count(*) FROM prog2 t1 INNER JOIN prog2 t2 ON (t1.a = t2.a)')
      const firstCallCount = allPcts.length
      console.debug(`first query progress callbacks: ${firstCallCount}`)
      if (firstCallCount === 0)
        throw new Error('Expected at least one progress callback from first query')
      await db.execute('SELECT count(*) FROM prog2 t1 INNER JOIN prog2 t2 ON (t1.a = t2.a)')
      console.debug(`total progress callbacks after second query: ${allPcts.length}`)
      if (allPcts.length <= firstCallCount)
        throw new Error('Expected second query to also fire progress callbacks')
      db.removeProgressCallback()
    } finally {
      db.close()
    }
  }
)

TestRegistry.registerTest(
  'Progress Callbacks',
  'Per-query overrides per-connection callback',
  async () => {
    const db = HybridDuckDB.open(':memory:', ONE_THREAD)
    try {
      db.executeSync('CREATE TABLE prog3 AS SELECT range a FROM range(1000000)')
      const connPcts: number[] = []
      const queryPcts: number[] = []
      db.setProgressCallback((pct) => connPcts.push(pct))
      await db.execute(
        'SELECT count(*) FROM prog3 t1 INNER JOIN prog3 t2 ON (t1.a = t2.a)',
        undefined,
        { onProgress: (pct) => queryPcts.push(pct) }
      )
      console.debug(
        `per-query callbacks: ${queryPcts.length}, per-connection callbacks: ${connPcts.length}`
      )
      if (queryPcts.length === 0) throw new Error('Expected per-query callback to fire')
      if (connPcts.length !== 0)
        throw new Error(
          `Expected per-connection callback to NOT fire when per-query is set, got ${connPcts.length} calls`
        )
      db.removeProgressCallback()
    } finally {
      db.close()
    }
  }
)

TestRegistry.registerTest(
  'Progress Callbacks',
  'removeProgressCallback stops callbacks',
  async () => {
    const db = HybridDuckDB.open(':memory:', ONE_THREAD)
    try {
      db.executeSync('CREATE TABLE prog4 AS SELECT range a FROM range(1000000)')
      const pcts: number[] = []
      db.setProgressCallback((pct) => pcts.push(pct))
      await db.execute('SELECT count(*) FROM prog4 t1 INNER JOIN prog4 t2 ON (t1.a = t2.a)')
      const firstCount = pcts.length
      console.debug(`callbacks before remove: ${firstCount}`)
      if (firstCount === 0) throw new Error('Expected at least one callback before remove')
      db.removeProgressCallback()
      pcts.length = 0
      await db.execute('SELECT count(*) FROM prog4 t1 INNER JOIN prog4 t2 ON (t1.a = t2.a)')
      console.debug(`callbacks after remove: ${pcts.length}`)
      if (pcts.length !== 0)
        throw new Error(`Expected no callbacks after remove, got ${pcts.length}`)
    } finally {
      db.close()
    }
  }
)

TestRegistry.registerTest('Progress Callbacks', 'Progress values are non-negative', async () => {
  const db = HybridDuckDB.open(':memory:', ONE_THREAD)
  try {
    db.executeSync('CREATE TABLE prog5 AS SELECT range a FROM range(1000000)')
    const pcts: number[] = []
    await db.execute(
      'SELECT count(*) FROM prog5 t1 INNER JOIN prog5 t2 ON (t1.a = t2.a)',
      undefined,
      {
        onProgress: (pct) => pcts.push(pct),
      }
    )
    console.debug(
      `non-negative check: ${pcts.length} callbacks, min=${Math.min(...pcts)}, max=${Math.max(...pcts)}`
    )
    if (pcts.length === 0) throw new Error('Expected at least one progress callback')
    for (const p of pcts) {
      if (p < 0) throw new Error(`Progress value ${p} is negative`)
    }
  } finally {
    db.close()
  }
})

TestRegistry.registerTest('Progress Callbacks', 'Works with several statements', async () => {
  const db = HybridDuckDB.open(':memory:', ONE_THREAD)
  try {
    const sql = `CREATE TABLE prog6 AS SELECT range a FROM range(1000000);
      SELECT count(*)::INTEGER AS n FROM prog6 t1 INNER JOIN prog6 t2 ON (t1.a = t2.a);
      SELECT 2 AS n`
    let calls = 0
    const result = await db.execute(sql, undefined, { onProgress: () => calls++ })
    // The result is that of the first statement that returns rows, as without onProgress.
    const { n } = result.toRows()[0]
    if (n !== 1000000) throw new Error(`Expected 1000000, got ${n}`)
    if (calls === 0) throw new Error('Expected at least one progress callback')
    const plain = db.executeSync('CREATE TABLE prog7 (a INTEGER); SELECT 1 AS n; SELECT 2 AS n')
    if (plain.toRows()[0].n !== 1) throw new Error('Expected the first statement with rows')
  } finally {
    db.close()
  }
})

TestRegistry.registerTest('Progress Callbacks', 'Settings behind the progress', async () => {
  const db = HybridDuckDB.open(':memory:', ONE_THREAD)
  const setting = (on: typeof db) =>
    on.executeSync("SELECT current_setting('enable_progress_bar') AS tracked").toRows()[0]!.tracked
  const countCallbacks = async (on: typeof db) => {
    let count = 0
    await on.execute(
      'SELECT count(*) FROM tracked t1 INNER JOIN tracked t2 ON (t1.a = t2.a)',
      undefined,
      { onProgress: () => count++ }
    )
    return count
  }
  try {
    db.executeSync('CREATE TABLE tracked AS SELECT range a FROM range(1000000)')
    const connection = db.connect()
    if (setting(db) !== true) throw new Error('Expected progress to be tracked')
    if (setting(connection) !== true) throw new Error('Expected it on other connections too')

    db.executeSync('SET enable_progress_bar = false')
    if ((await countCallbacks(db)) !== 0) throw new Error('Expected no callbacks once turned off')
    if ((await countCallbacks(connection)) === 0) {
      throw new Error('Expected the other connection to keep its own setting')
    }

    db.executeSync('SET lock_configuration = true')
    const locked = db.connect()
    if (setting(locked) !== false) throw new Error('Expected locked settings to stay as they are')
    if ((await countCallbacks(locked)) !== 0) throw new Error('Expected no callbacks when locked')
  } finally {
    db.close({ force: true })
  }
})

TestRegistry.registerTest('Progress Callbacks', 'Opening with locked settings', async () => {
  const db = HybridDuckDB.open(':memory:', { lock_configuration: 'true' })
  try {
    const { v } = db.executeSync('SELECT 42 AS v').toRows()[0]!
    if (v !== 42) throw new Error(`Expected 42, got ${v}`)
  } finally {
    db.close()
  }
})
