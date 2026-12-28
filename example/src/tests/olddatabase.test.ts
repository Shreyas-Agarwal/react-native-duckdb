// Opens a database made by DuckDB 1.4.4, as an app does after an update. Its last changes are only in
// the .wal file, because example/device-tests/make-old-database.py stops without closing it. The files
// come from the script that runs the suite, so the test is only registered in test mode.
import { HybridDuckDB } from 'react-native-duckdb'
import type { Database } from 'react-native-duckdb'
import { TestRegistry } from '../testing/TestRegistry'
import { Checks, errorFrom } from '../testing/expect'

function download(server: string, path: string) {
  const db = HybridDuckDB.open(':memory:', {})
  try {
    for (const suffix of ['', '.wal']) {
      const url = `${server}/fixtures/duckdb-1.4.duckdb${suffix}`
      db.executeSync(
        `COPY (SELECT content FROM read_blob('${url}')) TO '${path}${suffix}' (FORMAT blob)`
      )
    }
  } finally {
    db.close()
  }
}

const valueOf = (db: Database, sql: string) => Object.values(db.executeSync(sql).toRows()[0])[0]

const SEARCH = `SELECT string_agg(id, ' ' ORDER BY id)::VARCHAR FROM (
  SELECT id, fts_main_books.match_bm25(id, 'database') AS score FROM books
) WHERE score IS NOT NULL`
const FORMAT = 'SELECT tags.storage_version::VARCHAR FROM duckdb_databases() WHERE NOT internal'

async function check(db: Database, checks: Checks) {
  const equal = (sql: string, expected: unknown) => checks.equal(sql, valueOf(db, sql), expected)

  equal(FORMAT, 'v1.0.0+')
  equal('SELECT sum(price)::VARCHAR FROM stops', '624367.50')
  equal(
    "SELECT concat_ws(' ', name, opened AT TIME ZONE 'UTC', lines, position, kind, big) FROM stops WHERE id = 7",
    "Zürich 7 2024-01-15 19:00:00 a b7 {'lat': 47.007, 'lon': 8.5} tram 70000000000000000000"
  )
  // These changes are only in the .wal file. The names are found with an index on a sorted column.
  equal("SELECT id::VARCHAR FROM stops WHERE name = 'Genève'", '1000')
  equal("SELECT id::VARCHAR FROM stops WHERE name = 'Bern'", '5')
  equal("SELECT id::VARCHAR FROM stops WHERE name = 'Zürich 777'", '777')
  equal('SELECT count(*)::VARCHAR FROM stops WHERE id = 6', '0')
  // Saved with the arrow that DuckDB 2.0 refuses in new SQL.
  equal('SELECT list::VARCHAR FROM arrow_view', '[2, 3, 4]')
  equal('SELECT arrow_macro([1, 2])::VARCHAR', '[2, 4]')
  equal(SEARCH, '1 3')
}

export function registerOldDatabaseTests(server: string) {
  TestRegistry.registerTest('Old Database', 'Read and change a file from DuckDB 1.4', async () => {
    const path = `${HybridDuckDB.documentsPath}/from_1_4.duckdb`
    HybridDuckDB.deleteDatabase(path)
    download(server, path)
    const checks = new Checks()
    try {
      let db = HybridDuckDB.open(path, {})
      try {
        await check(db, checks)
        const duplicate = await errorFrom(() => db.executeSync('INSERT INTO stops (id) VALUES (7)'))
        checks.equal('duplicate key', duplicate.includes('Duplicate key'), true)
        db.executeSync("INSERT INTO stops (id, name) VALUES (2000, 'Basel')")
        db.executeSync('CREATE TABLE added AS SELECT 1 AS id')
      } finally {
        db.close()
      }

      db = HybridDuckDB.open(path, {})
      try {
        await check(db, checks)
        const sql = "SELECT id::VARCHAR FROM stops WHERE name = 'Basel'"
        checks.equal('added row', valueOf(db, sql), '2000')
        checks.equal('added table', valueOf(db, 'SELECT id::VARCHAR FROM added'), '1')
        db.executeSync("PRAGMA drop_fts_index('books')")
        db.executeSync("PRAGMA create_fts_index('books', 'id', 'title')")
        checks.equal('new search index', valueOf(db, SEARCH), '1 3')
      } finally {
        db.close()
      }
    } finally {
      HybridDuckDB.deleteDatabase(path)
    }
    checks.throwIfDifferent()
  })

  TestRegistry.registerTest('Old Database', 'The format of a new file', async () => {
    const checks = new Checks()
    const formats = { 'v1.4.0+': { storage_compatibility_version: 'v1.4.0' }, 'v2.0.0+': {} }
    for (const [format, config] of Object.entries(formats)) {
      const path = `${HybridDuckDB.documentsPath}/format.duckdb`
      HybridDuckDB.deleteDatabase(path)
      const db = HybridDuckDB.open(path, config as Record<string, string>)
      try {
        db.executeSync('CREATE TABLE t AS SELECT 1 AS id')
        checks.equal(JSON.stringify(config), valueOf(db, FORMAT), format)
      } finally {
        db.close()
        HybridDuckDB.deleteDatabase(path)
      }
    }
    checks.throwIfDifferent()
  })
}
