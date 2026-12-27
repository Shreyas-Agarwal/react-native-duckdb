// The httpfs tests that do not need the internet. They read the files in
// example/device-tests/fixtures from the script that runs the suite, so they are only
// registered in test mode.

import { HybridDuckDB } from 'react-native-duckdb'
import type { Database } from 'react-native-duckdb'
import { TestRegistry } from '../testing/TestRegistry'

const CATEGORY = 'Local HTTP'

function withHttpfs(run: (db: Database) => void) {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    db.executeSync("LOAD 'httpfs'")
    db.executeSync('SET http_timeout = 10')
    db.executeSync('SET http_retries = 1')
    run(db)
  } finally {
    db.close()
  }
}

function expectRow(db: Database, sql: string, expected: Record<string, unknown>) {
  const row = db.executeSync(sql).toRows()[0]
  for (const [column, value] of Object.entries(expected)) {
    const actual = typeof value === 'number' ? Number(row[column]) : row[column]
    if (actual !== value) throw new Error(`${column}: expected ${value}, got ${actual}`)
  }
}

export function registerLocalHttpTests(server: string) {
  const fixtures = `${server}/fixtures`
  const summary = 'count(*) AS n, sum(id) AS ids, min(name) AS first, max(name) AS last'
  const expected = { n: 5000, ids: 12502500, first: 'stop 1', last: 'stop 999' }

  for (const codec of ['uncompressed', 'snappy', 'zstd']) {
    TestRegistry.registerTest(CATEGORY, `Parquet: ${codec}`, async () => {
      withHttpfs((db) =>
        expectRow(db, `SELECT ${summary} FROM '${fixtures}/stops-${codec}.parquet'`, expected)
      )
    })
  }

  TestRegistry.registerTest(CATEGORY, 'CSV', async () => {
    withHttpfs((db) =>
      expectRow(db, `SELECT ${summary} FROM read_csv('${fixtures}/stops.csv')`, {
        ...expected,
        n: 100,
        ids: 5050,
        last: 'stop 99',
      })
    )
  })

  // DuckDB would download it twice if we prepared the query before running it.
  TestRegistry.registerTest(CATEGORY, 'CSV is downloaded once', async () => {
    const downloads = async (): Promise<number> => {
      const response = await fetch(`${server}/downloads`)
      return (await response.json())['stops.csv'] ?? 0
    }
    const before = await downloads()
    withHttpfs((db) => db.executeSync(`SELECT count(*) FROM read_csv('${fixtures}/stops.csv')`))
    const count = (await downloads()) - before
    if (count !== 1) throw new Error(`Expected 1 download, got ${count}`)
  })

  TestRegistry.registerTest(CATEGORY, 'JSON', async () => {
    withHttpfs((db) =>
      expectRow(
        db,
        `SELECT count(*) AS n, max(position.lat) AS lat FROM read_json('${fixtures}/stops.json')`,
        { n: 100, lat: 47.1 }
      )
    )
  })

  TestRegistry.registerTest(CATEGORY, 'Missing file: the error names the HTTP status', async () => {
    withHttpfs((db) => {
      let message = ''
      try {
        db.executeSync(`SELECT * FROM '${fixtures}/missing.parquet'`)
      } catch (e) {
        message = e instanceof Error ? e.message : String(e)
      }
      if (!message.includes('404')) throw new Error(`Expected a 404 error, got: "${message}"`)
    })
  })
}
