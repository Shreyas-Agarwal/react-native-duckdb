import { TestRegistry } from '../testing/TestRegistry'
import { HybridDuckDB, withAppender, streamChunks } from 'react-native-duckdb'
import type { QueryResult } from 'react-native-duckdb'
import HeapMemory from '../specs/NativeHeapMemory'

const ROW_COUNT = 10_000
const BATCH_SIZE = 1_000
const STREAM_ROW_COUNT = 200_000

function generateRow(i: number): [number, string, number, boolean] {
  return [i, `row_${i}`, i * 1.1, i % 2 === 0]
}

function populateTable(db: ReturnType<typeof HybridDuckDB.open>, table: string, count: number) {
  return withAppender(db, table, (appender) => {
    for (let offset = 0; offset < count; offset += BATCH_SIZE) {
      const end = Math.min(offset + BATCH_SIZE, count)
      const batch: [number, string, number, boolean][] = []
      for (let i = offset; i < end; i++) {
        batch.push(generateRow(i))
      }
      appender.appendRows(batch)
    }
  })
}

// Verify row content at specific positions — not just count
function verifyContent(
  db: ReturnType<typeof HybridDuckDB.open>,
  table: string,
  totalRows: number,
  label: string
) {
  const count = Number(db.executeSync(`SELECT count(*) as cnt FROM ${table}`).toRows()[0].cnt)
  if (count !== totalRows) throw new Error(`${label}: expected ${totalRows} rows, got ${count}`)

  // Check first row
  const first = db.executeSync(`SELECT * FROM ${table} WHERE id = 0`).toRows()
  if (first.length !== 1) throw new Error(`${label}: first row missing`)
  if (first[0].name !== 'row_0')
    throw new Error(`${label}: first row name=${first[0].name}, expected row_0`)
  if (first[0].flag !== true)
    throw new Error(`${label}: first row flag=${first[0].flag}, expected true`)

  // Check last row
  const lastId = totalRows - 1
  const last = db.executeSync(`SELECT * FROM ${table} WHERE id = ?`, [lastId]).toRows()
  if (last.length !== 1) throw new Error(`${label}: last row missing (id=${lastId})`)
  if (last[0].name !== `row_${lastId}`)
    throw new Error(`${label}: last row name=${last[0].name}, expected row_${lastId}`)

  // Check middle row
  const midId = Math.floor(totalRows / 2)
  const mid = db.executeSync(`SELECT * FROM ${table} WHERE id = ?`, [midId]).toRows()
  if (mid.length !== 1) throw new Error(`${label}: mid row missing (id=${midId})`)
  if (mid[0].name !== `row_${midId}`)
    throw new Error(`${label}: mid row name=${mid[0].name}, expected row_${midId}`)
  const expectedVal = midId * 1.1
  if (Math.abs((mid[0].value as number) - expectedVal) > 0.01) {
    throw new Error(`${label}: mid row value=${mid[0].value}, expected ~${expectedVal}`)
  }

  // Checksum: verify min/max id range covers expected span
  const minMax = db.executeSync(`SELECT min(id) as lo, max(id) as hi FROM ${table}`).toRows()[0]
  const lo = Number(minMax.lo)
  const hi = Number(minMax.hi)
  if (lo !== 0) throw new Error(`${label}: min id=${lo}, expected 0`)
  if (hi !== totalRows - 1) throw new Error(`${label}: max id=${hi}, expected ${totalRows - 1}`)

  // Sum check (available via core_functions extension)
  const sumResult = db.executeSync(`SELECT sum(id) as total FROM ${table}`).toRows()[0]
  const expectedSum = ((totalRows - 1) * totalRows) / 2 // sum of 0..n-1
  if (Number(sumResult.total) !== expectedSum) {
    throw new Error(`${label}: sum(id)=${sumResult.total}, expected ${expectedSum}`)
  }
}

TestRegistry.registerTest('Benchmarks', 'Row-by-row: appendRow vs INSERT — 10K rows', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    // --- INSERT one-by-one (sync) ---
    db.executeSync('CREATE TABLE bench_ins (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)')
    const insStart = performance.now()
    for (let i = 0; i < ROW_COUNT; i++) {
      db.executeSync('INSERT INTO bench_ins VALUES (?, ?, ?, ?)', [
        i,
        `row_${i}`,
        i * 1.1,
        i % 2 === 0,
      ])
    }
    const insSyncMs = performance.now() - insStart
    verifyContent(db, 'bench_ins', ROW_COUNT, 'INSERT sync')

    // --- INSERT one-by-one (async) ---
    db.executeSync('DROP TABLE bench_ins')
    db.executeSync(
      'CREATE TABLE bench_ins_async (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)'
    )
    const insAsyncStart = performance.now()
    for (let i = 0; i < ROW_COUNT; i++) {
      await db.execute('INSERT INTO bench_ins_async VALUES (?, ?, ?, ?)', [
        i,
        `row_${i}`,
        i * 1.1,
        i % 2 === 0,
      ])
    }
    const insAsyncMs = performance.now() - insAsyncStart
    verifyContent(db, 'bench_ins_async', ROW_COUNT, 'INSERT async')

    // --- appendRow one-by-one ---
    db.executeSync('DROP TABLE bench_ins_async')
    db.executeSync('CREATE TABLE bench_app (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)')
    const appStart = performance.now()
    await withAppender(db, 'bench_app', (appender) => {
      for (let i = 0; i < ROW_COUNT; i++) {
        appender.appendRow([i, `row_${i}`, i * 1.1, i % 2 === 0])
      }
    })
    const appMs = performance.now() - appStart
    verifyContent(db, 'bench_app', ROW_COUNT, 'appendRow')

    const syncSpeedup = insSyncMs / Math.max(appMs, 1)
    const asyncSpeedup = insAsyncMs / Math.max(appMs, 1)
    console.debug(`=== Row-by-row (${ROW_COUNT} rows) ===`)
    console.debug(`  INSERT sync:    ${insSyncMs.toFixed(2)}ms`)
    console.debug(`  INSERT async:   ${insAsyncMs.toFixed(2)}ms`)
    console.debug(`  appendRow:      ${appMs.toFixed(2)}ms`)
    console.debug(`  vs sync:  ${syncSpeedup.toFixed(1)}x faster`)
    console.debug(`  vs async: ${asyncSpeedup.toFixed(1)}x faster`)
    console.debug(`  Content: verified (first/mid/last rows + id checksum)`)
  } finally {
    db.close()
  }
})

TestRegistry.registerTest(
  'Benchmarks',
  'Batch: appendRows vs batch INSERT — 10K rows',
  async () => {
    const db = HybridDuckDB.open(':memory:', {})
    try {
      // --- Batch INSERT using executeBatchSync ---
      db.executeSync(
        'CREATE TABLE bench_batch_ins (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)'
      )
      const insSyncStart = performance.now()
      for (let offset = 0; offset < ROW_COUNT; offset += BATCH_SIZE) {
        const end = Math.min(offset + BATCH_SIZE, ROW_COUNT)
        const commands: { query: string; params: (number | string | boolean)[] }[] = []
        for (let i = offset; i < end; i++) {
          commands.push({
            query: 'INSERT INTO bench_batch_ins VALUES (?, ?, ?, ?)',
            params: [i, `row_${i}`, i * 1.1, i % 2 === 0],
          })
        }
        db.executeBatchSync(commands)
      }
      const insSyncMs = performance.now() - insSyncStart
      verifyContent(db, 'bench_batch_ins', ROW_COUNT, 'Batch INSERT sync')

      // --- Batch INSERT using executeBatch (async) ---
      db.executeSync('DROP TABLE bench_batch_ins')
      db.executeSync(
        'CREATE TABLE bench_batch_ins_async (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)'
      )
      const insAsyncStart = performance.now()
      for (let offset = 0; offset < ROW_COUNT; offset += BATCH_SIZE) {
        const end = Math.min(offset + BATCH_SIZE, ROW_COUNT)
        const commands: { query: string; params: (number | string | boolean)[] }[] = []
        for (let i = offset; i < end; i++) {
          commands.push({
            query: 'INSERT INTO bench_batch_ins_async VALUES (?, ?, ?, ?)',
            params: [i, `row_${i}`, i * 1.1, i % 2 === 0],
          })
        }
        await db.executeBatch(commands)
      }
      const insAsyncMs = performance.now() - insAsyncStart
      verifyContent(db, 'bench_batch_ins_async', ROW_COUNT, 'Batch INSERT async')

      // --- Batch appendRows ---
      db.executeSync('DROP TABLE bench_batch_ins_async')
      db.executeSync(
        'CREATE TABLE bench_batch_app (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)'
      )
      const appStart = performance.now()
      await withAppender(db, 'bench_batch_app', (appender) => {
        for (let offset = 0; offset < ROW_COUNT; offset += BATCH_SIZE) {
          const end = Math.min(offset + BATCH_SIZE, ROW_COUNT)
          const batch: [number, string, number, boolean][] = []
          for (let i = offset; i < end; i++) {
            batch.push(generateRow(i))
          }
          appender.appendRows(batch)
        }
      })
      const appMs = performance.now() - appStart
      verifyContent(db, 'bench_batch_app', ROW_COUNT, 'Batch appendRows')

      const syncSpeedup = insSyncMs / Math.max(appMs, 1)
      const asyncSpeedup = insAsyncMs / Math.max(appMs, 1)
      console.debug(`=== Batch (${ROW_COUNT} rows, ${BATCH_SIZE}/batch) ===`)
      console.debug(`  executeBatchSync:  ${insSyncMs.toFixed(2)}ms`)
      console.debug(`  executeBatch:      ${insAsyncMs.toFixed(2)}ms`)
      console.debug(`  appendRows:        ${appMs.toFixed(2)}ms`)
      console.debug(`  vs sync:  ${syncSpeedup.toFixed(1)}x faster`)
      console.debug(`  vs async: ${asyncSpeedup.toFixed(1)}x faster`)
      console.debug(`  Content: verified (first/mid/last rows + id checksum)`)
    } finally {
      db.close()
    }
  }
)

TestRegistry.registerTest('Benchmarks', 'Streaming vs materialized — 200K rows', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    // 200K rows — at small scale both finish instantly. At scale, materialized
    // must allocate all rows at once while streaming processes 2048-row chunks.
    db.executeSync(
      'CREATE TABLE bench_stream (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)'
    )
    await populateTable(db, 'bench_stream', STREAM_ROW_COUNT)

    // --- Materialized: loads all rows into memory at once ---
    const matStart = performance.now()
    const matResult = await db.execute('SELECT * FROM bench_stream ORDER BY id')
    const matRows = matResult.rowCount
    const matMs = performance.now() - matStart

    if (matRows !== STREAM_ROW_COUNT)
      throw new Error(`Materialized: expected ${STREAM_ROW_COUNT}, got ${matRows}`)

    // Verify materialized content via toRows spot check
    const matData = matResult.toRows()
    if (matData[0].id !== 0 || matData[0].name !== 'row_0') {
      throw new Error(
        `Materialized: first row wrong — id=${matData[0].id}, name=${matData[0].name}`
      )
    }
    const matLastIdx = matData.length - 1
    if (matData[matLastIdx].id !== STREAM_ROW_COUNT - 1) {
      throw new Error(
        `Materialized: last row id=${matData[matLastIdx].id}, expected ${STREAM_ROW_COUNT - 1}`
      )
    }

    // --- Streaming: processes 2048-row chunks, bounded memory ---
    const streamStart = performance.now()
    const stream = await db.stream('SELECT * FROM bench_stream ORDER BY id')
    let streamRows = 0
    let chunkCount = 0
    let firstRow: Record<string, any> | null = null
    let lastRow: Record<string, any> | null = null
    for await (const chunk of streamChunks(stream)) {
      streamRows += chunk.rowCount
      chunkCount++
      // Spot-check first and last chunks only (don't toRows all 200K — defeats the point)
      if (!firstRow) {
        const rows = chunk.toRows()
        if (rows.length > 0) firstRow = rows[0]
      }
      // Always keep last chunk's last row
      if (chunkCount > 0) {
        const rows = chunk.toRows()
        if (rows.length > 0) lastRow = rows[rows.length - 1]
      }
    }
    const streamMs = performance.now() - streamStart

    if (streamRows !== STREAM_ROW_COUNT)
      throw new Error(`Streaming: expected ${STREAM_ROW_COUNT}, got ${streamRows}`)

    // Verify streaming content
    if (!firstRow || firstRow.id !== 0 || firstRow.name !== 'row_0') {
      throw new Error(`Streaming: first row wrong — ${JSON.stringify(firstRow)}`)
    }
    if (!lastRow || lastRow.id !== STREAM_ROW_COUNT - 1) {
      throw new Error(`Streaming: last row id=${lastRow?.id}, expected ${STREAM_ROW_COUNT - 1}`)
    }

    console.debug(`=== Streaming vs Materialized (${STREAM_ROW_COUNT} rows) ===`)
    console.debug(`  Materialized: ${matMs.toFixed(2)}ms (all ${matRows} rows in memory)`)
    console.debug(`  Streaming:    ${streamMs.toFixed(2)}ms (${chunkCount} chunks of ≤2048 rows)`)
    console.debug(`  Content: verified (first/last rows on both)`)
    console.debug(`  Note: Streaming wins on memory, not speed — bounded vs unbounded allocation`)
  } finally {
    db.close()
  }
})

TestRegistry.registerTest('Benchmarks', 'Streaming 200K rows stress test', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync(
      'CREATE TABLE bench_stress (id INTEGER, name VARCHAR, value DOUBLE, flag BOOLEAN)'
    )
    await populateTable(db, 'bench_stress', STREAM_ROW_COUNT)

    const start = performance.now()
    const stream = await db.stream('SELECT * FROM bench_stress ORDER BY id')
    let totalRows = 0
    let chunkCount = 0
    let firstRow: Record<string, any> | null = null
    let lastRow: Record<string, any> | null = null
    for await (const chunk of streamChunks(stream)) {
      totalRows += chunk.rowCount
      chunkCount++
      if (!firstRow) {
        const rows = chunk.toRows()
        if (rows.length > 0) firstRow = rows[0]
      }
      // Keep updating last row from final chunk
      const rows = chunk.toRows()
      if (rows.length > 0) lastRow = rows[rows.length - 1]
    }
    const elapsed = performance.now() - start

    if (totalRows !== STREAM_ROW_COUNT)
      throw new Error(`Expected ${STREAM_ROW_COUNT} rows, got ${totalRows}`)
    if (!firstRow || firstRow.id !== 0) throw new Error(`First row id=${firstRow?.id}, expected 0`)
    if (!lastRow || lastRow.id !== STREAM_ROW_COUNT - 1)
      throw new Error(`Last row id=${lastRow?.id}, expected ${STREAM_ROW_COUNT - 1}`)

    console.debug(`=== Streaming Stress Test (${STREAM_ROW_COUNT} rows) ===`)
    console.debug(`  Total rows: ${totalRows}`)
    console.debug(`  Chunks:     ${chunkCount}`)
    console.debug(`  Time:       ${elapsed.toFixed(2)}ms`)
    console.debug(`  First: id=${firstRow.id}, name=${firstRow.name}`)
    console.debug(`  Last:  id=${lastRow.id}, name=${lastRow.name}`)
    console.debug('  Result:     PASSED (no crash, no OOM, data correct)')
  } finally {
    db.close()
  }
})

const QUERY_ROW_COUNT = 1_000_000

// The data comes from arithmetic, so every DuckDB version measures the same rows.
TestRegistry.registerTest('Benchmarks', 'Queries — 1M rows', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  const parquet = `${HybridDuckDB.defaultPath}/benchmark.parquet`
  try {
    db.executeSync(`CREATE TABLE stop_times AS
      SELECT i AS id, (i * 7919) % 1000 AS stop_id, 'line ' || (i * 31) % 200 AS line,
             (i * 104729) % 3600 AS delay
      FROM range(${QUERY_ROW_COUNT}) t(i)`)
    db.executeSync(`CREATE TABLE stops AS
      SELECT i AS stop_id, 'stop ' || i AS name, i % 26 AS canton FROM range(1000) t(i)`)
    db.executeSync(`COPY stop_times TO '${parquet}' (FORMAT parquet)`)

    const queries: [string, string][] = [
      ['Filter and aggregate', 'SELECT sum(delay), avg(delay) FROM stop_times WHERE delay > 1800'],
      ['Group by text', 'SELECT line, count(*), avg(delay) FROM stop_times GROUP BY line'],
      [
        'Join and group',
        'SELECT canton, avg(delay) FROM stop_times JOIN stops USING (stop_id) GROUP BY canton',
      ],
      [
        'Window',
        `SELECT max(late) FROM (
           SELECT sum(delay) OVER (PARTITION BY stop_id ORDER BY id) AS late FROM stop_times)`,
      ],
      ['Sort, top 100', 'SELECT * FROM stop_times ORDER BY delay DESC, id LIMIT 100'],
      ['Scan Parquet', `SELECT line, avg(delay) FROM '${parquet}' GROUP BY line`],
    ]
    for (const [name, sql] of queries) {
      const times = Array.from({ length: 5 }, () => {
        const start = performance.now()
        const { rowCount } = db.executeSync(sql)
        if (rowCount === 0) throw new Error(`${name}: no rows`)
        return performance.now() - start
      })
      times.sort((a, b) => a - b)
      console.debug(`${name}: ${times[2].toFixed(1)}ms (median of 5)`)
    }
  } finally {
    // There is no file API here, so leave a small file behind instead of a large one.
    try {
      db.executeSync(`COPY (SELECT 1) TO '${parquet}' (FORMAT parquet)`)
    } catch {}
    db.close()
  }
})

// Reading results into JavaScript, which is what the storage of results decides. The tables are
// filled beforehand, so that DuckDB itself has little to do.
const READ_CASES: { name: string; rows: number; columns: string }[] = [
  { name: 'Integers', rows: 500_000, columns: 'i::INTEGER AS n' },
  {
    name: 'BIGINT with NULLs',
    rows: 500_000,
    columns: 'CASE WHEN i % 5 = 0 THEN NULL ELSE i END AS b',
  },
  { name: 'Repeated text', rows: 500_000, columns: `'line ' || i % 200 AS s` },
  {
    name: 'Mixed',
    rows: 200_000,
    columns: `i::INTEGER AS id, 'stop ' || i AS name, i * 1.1::DOUBLE AS value, i % 2 = 0 AS flag`,
  },
  {
    name: 'Timestamps, decimals and UUIDs',
    rows: 100_000,
    columns: `TIMESTAMP '2024-01-01' + to_seconds(i) AS at, (i / 100)::DECIMAL(12, 2) AS price,
              md5(i::VARCHAR)::UUID AS id`,
  },
  {
    name: 'Nested',
    rows: 50_000,
    columns: `[i, i + 1, NULL] AS list, {'name': 'stop ' || i, 'delay': i % 60} AS stop`,
  },
]

// A debug build is far slower, and its numbers are not compared with anything.
const READ_ROUNDS = __DEV__ ? 1 : 5
const MEMORY_ROUNDS = __DEV__ ? 1 : 3

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

const inMB = (values: number[]) => `${(median(values) / 1e6).toFixed(1)}MB`

// Frees earlier results. The engine frees native objects a little later than JavaScript ones, so
// this waits until the memory stops going down.
async function freeEarlierResults() {
  let before = Infinity
  for (let round = 0; round < 10; round++) {
    ;(globalThis as { gc?: () => void }).gc?.()
    await new Promise((resolve) => setTimeout(resolve, 30))
    const now = HeapMemory?.allocated() ?? 0
    if (round > 0 && before - now < 100_000) return
    before = now
  }
}

// What a step returns is what an app would hold on to, so that its memory can be measured.
type ReadStep = () => Promise<{ count: number; keep?: unknown }>

// These two are functions of their own so that nothing holds on to the result afterwards.
async function measureTime(run: ReadStep) {
  await freeEarlierResults()
  const start = performance.now()
  const { count } = await run()
  return { count, time: performance.now() - start }
}

async function measureMemory(memory: NonNullable<typeof HeapMemory>, run: ReadStep) {
  await freeEarlierResults()
  const before = memory.allocated()
  memory.startWatching()
  const held = await run()
  const peak = memory.stopWatching() - before
  return { count: held.count, peak, kept: memory.allocated() - before }
}

for (const { name, rows, columns } of READ_CASES) {
  const title = `Read ${rows / 1000}K rows — ${name}`
  TestRegistry.registerTest('Benchmarks', title, async () => {
    const db = HybridDuckDB.open(':memory:', {})
    try {
      db.executeSync(`CREATE TABLE data AS SELECT ${columns} FROM range(${rows}) r(i)`)
      const sql = 'SELECT * FROM data'
      const getColumns = (result: QueryResult) =>
        result.columnNames.map((_, i) => result.getColumn(i))

      const steps: Record<string, ReadStep> = {
        'stream + getColumn': async () => {
          let count = 0
          for await (const chunk of streamChunks(await db.stream(sql))) {
            getColumns(chunk)
            count += chunk.rowCount
          }
          return { count }
        },
        execute: async () => {
          const result = await db.execute(sql)
          return { count: result.rowCount, keep: result }
        },
        'execute + getColumn': async () => {
          const result = await db.execute(sql)
          return { count: result.rowCount, keep: [result, getColumns(result)] }
        },
        'execute + toRows': async () => {
          const result = await db.execute(sql)
          const objects = result.toRows()
          return { count: objects.length, keep: [result, objects] }
        },
      }

      for (const [step, run] of Object.entries(steps)) {
        const check = (count: number) => {
          if (count !== rows) throw new Error(`${step}: expected ${rows} rows, got ${count}`)
        }
        const times: number[] = []
        for (let round = 0; round < READ_ROUNDS; round++) {
          const { count, time } = await measureTime(run)
          check(count)
          times.push(time)
        }

        // In rounds of its own, because watching the memory takes time too.
        const peaks: number[] = []
        const kept: number[] = []
        for (let round = 0; HeapMemory && round < MEMORY_ROUNDS; round++) {
          const memory = await measureMemory(HeapMemory, run)
          check(memory.count)
          peaks.push(memory.peak)
          kept.push(memory.kept)
        }
        const memory = HeapMemory
          ? `${inMB(peaks)} at its peak, ${inMB(kept)} kept`
          : 'memory not measured'
        console.debug(`${step}: ${median(times).toFixed(1)}ms, ${memory}`)
      }
    } finally {
      db.close()
    }
  })
}
