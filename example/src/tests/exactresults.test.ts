// Fixes what each kind of statement returns today: counts, column names and which statement's
// result comes back when there are several.
import { TestRegistry } from '../testing/TestRegistry'
import { Checks, errorFrom, show } from '../testing/expect'
import { HybridDuckDB, streamChunks } from 'react-native-duckdb'
import type { DuckDBValue, QueryResult } from 'react-native-duckdb'

type Database = ReturnType<typeof HybridDuckDB.open>

function registerResults(
  name: string,
  run: (db: Database, checks: Checks) => void | Promise<void>
) {
  TestRegistry.registerTest('Exact Results', name, async () => {
    const db = HybridDuckDB.open(':memory:', {})
    const checks = new Checks()
    try {
      await run(db, checks)
    } finally {
      db.close()
    }
    checks.throwIfDifferent()
  })
}

// One line with everything a result says about itself.
function describe(result: QueryResult): string {
  const columns = result.columnNames.map((name, i) => `${name} ${result.columnTypes[i]}`)
  return (
    `${columns.join(', ') || 'no columns'} | rowCount ${result.rowCount}` +
    ` | rowsChanged ${result.rowsChanged} | ${show(result.toRows())}`
  )
}

registerResults('Each kind of statement', async (db, checks) => {
  const statements: [sql: string, expected: string][] = [
    [
      'CREATE TABLE t (id INTEGER PRIMARY KEY, name VARCHAR)',
      'Count BIGINT | rowCount 0 | rowsChanged 0 | []',
    ],
    [
      "INSERT INTO t VALUES (1, 'a'), (2, 'b'), (3, 'c')",
      'Count BIGINT | rowCount 1 | rowsChanged 3 | [{Count: 3n}]',
    ],
    [
      "INSERT INTO t VALUES (4, 'd') RETURNING id, name",
      'id INTEGER, name VARCHAR | rowCount 1 | rowsChanged 0 | [{id: 4, name: "d"}]',
    ],
    [
      "INSERT INTO t VALUES (4, 'd') ON CONFLICT DO NOTHING",
      'Count BIGINT | rowCount 1 | rowsChanged 0 | [{Count: 0n}]',
    ],
    [
      "UPDATE t SET name = 'x' WHERE id < 3",
      'Count BIGINT | rowCount 1 | rowsChanged 2 | [{Count: 2n}]',
    ],
    [
      "UPDATE t SET name = 'y' WHERE id > 100",
      'Count BIGINT | rowCount 1 | rowsChanged 0 | [{Count: 0n}]',
    ],
    ['DELETE FROM t WHERE id = 1', 'Count BIGINT | rowCount 1 | rowsChanged 1 | [{Count: 1n}]'],
    [
      'CREATE TABLE copied AS SELECT * FROM t',
      'Count BIGINT | rowCount 1 | rowsChanged 3 | [{Count: 3n}]',
    ],
    ['SELECT * FROM t WHERE false', 'id INTEGER, name VARCHAR | rowCount 0 | rowsChanged 0 | []'],
    [
      'SELECT count(*) FROM t',
      'count_star() BIGINT | rowCount 1 | rowsChanged 0 | [{count_star(): 3n}]',
    ],
    ['SELECT 5 AS "Count"', 'Count INTEGER | rowCount 1 | rowsChanged 0 | [{Count: 5}]'],
    [
      'SELECT NULL AS nothing, [] AS empty',
      'nothing INTEGER, empty INTEGER[] | rowCount 1 | rowsChanged 0 | [{empty: "[]", nothing: null}]',
    ],
    ['SELECT 1 AS a, 2 AS a', 'a INTEGER, a INTEGER | rowCount 1 | rowsChanged 0 | [{a: 2}]'],
    ['BEGIN', 'Success BOOLEAN | rowCount 0 | rowsChanged 0 | []'],
    ['COMMIT', 'Success BOOLEAN | rowCount 0 | rowsChanged 0 | []'],
    ['SET threads = 2', 'Success BOOLEAN | rowCount 0 | rowsChanged 0 | []'],
    ['CREATE VIEW v AS SELECT 1', 'Count BIGINT | rowCount 0 | rowsChanged 0 | []'],
    ['DROP TABLE copied', 'Success BOOLEAN | rowCount 0 | rowsChanged 0 | []'],
    ['', 'no columns | rowCount 0 | rowsChanged 0 | []'],
    ['-- only a comment', 'no columns | rowCount 0 | rowsChanged 0 | []'],
  ]
  for (const [sql, expected] of statements) {
    checks.equal(sql, describe(db.executeSync(sql)), expected)
  }
})

registerResults('Several statements in one call', async (db, checks) => {
  const run = async (sql: string, expected: string) => {
    checks.equal(`${sql}, executeSync`, describe(db.executeSync(sql)), expected)
    checks.equal(`${sql}, execute`, describe(await db.execute(sql)), expected)
  }
  await run('SELECT 1 AS a; SELECT 2 AS b', 'a INTEGER | rowCount 1 | rowsChanged 0 | [{a: 1}]')
  await run(
    'CREATE OR REPLACE TABLE m (n INTEGER); INSERT INTO m VALUES (1), (2)',
    'Count BIGINT | rowCount 1 | rowsChanged 2 | [{Count: 2n}]'
  )
  await run(
    'INSERT INTO m VALUES (3); SELECT max(n) AS top FROM m; DELETE FROM m',
    'top INTEGER | rowCount 1 | rowsChanged 0 | [{top: 3}]'
  )
  checks.equal(
    'all of them ran',
    describe(db.executeSync('SELECT count(*) AS c FROM m')),
    'c BIGINT | rowCount 1 | rowsChanged 0 | [{c: 0n}]'
  )
})

registerResults('Streams', async (db, checks) => {
  db.executeSync('CREATE TABLE s (n INTEGER)')
  const read = async (sql: string, onProgress?: (percentage: number) => void) => {
    const stream = await db.stream(sql, undefined, onProgress && { onProgress })
    const head = `${stream.columnCount} ${show(stream.columnNames)} ${show(stream.columnTypes)}`
    const chunks: string[] = []
    for await (const chunk of streamChunks(stream)) chunks.push(describe(chunk))
    return [head, ...chunks, `isDone ${stream.isDone}`].join(' / ')
  }
  const several = '[DuckDB] A stream can only run one statement. Use execute() to run several.'
  const statements: [sql: string, expected: string][] = [
    ['SELECT * FROM s', '1 ["n"] ["INTEGER"] / isDone true'],
    [
      'INSERT INTO s VALUES (1), (2)',
      '1 ["Count"] ["BIGINT"] / Count BIGINT | rowCount 1 | rowsChanged 0 | [{Count: 2n}] / isDone true',
    ],
    [
      'SELECT n FROM s ORDER BY n',
      '1 ["n"] ["INTEGER"] / n INTEGER | rowCount 2 | rowsChanged 0 | [{n: 1}, {n: 2}] / isDone true',
    ],
    // DuckDB makes two statements of this one.
    [
      'PIVOT s ON n USING count(*) -- one; statement',
      '2 ["1", "2"] ["BIGINT", "BIGINT"] / 1 BIGINT, 2 BIGINT | rowCount 1 | rowsChanged 0 | [{1: 1n, 2: 1n}] / isDone true',
    ],
    ['-- nothing', '0 [] [] / isDone true'],
    ['SELECT 1 AS a; SELECT 2 AS b', several],
    ["SELECT ';' AS a; SELECT 2 AS b", several],
    ['CREATE TABLE s2 (n INTEGER)', '1 ["Count"] ["BIGINT"] / isDone true'],
  ]
  for (const [sql, expected] of statements) {
    checks.equal(sql, await read(sql).catch((e) => e.message), expected)
  }
  // They run in order: the last one creates a table, so it cannot run twice.
  db.executeSync('DROP TABLE s2; DELETE FROM s')
  for (const [sql, expected] of statements) {
    const withProgress = await read(sql, () => {}).catch((e) => e.message)
    checks.equal(`${sql}, with onProgress`, withProgress, expected)
  }
})

registerResults('Keys of rows', async (db, checks) => {
  const keys = async (what: string, sql: string, expected: string) => {
    checks.equal(
      `${what}, execute`,
      show((await db.execute(sql)).toRows().map(Object.entries)),
      expected
    )
    for await (const chunk of streamChunks(await db.stream(sql))) {
      checks.equal(`${what}, stream`, show(chunk.toRows().map(Object.entries)), expected)
    }
  }
  await keys(
    'in the order of the columns',
    'SELECT 1 AS zebra, NULL AS apple, 3 AS mango, 4 AS "Zürich 🚋", 6 AS b, 7 AS a',
    '[[["zebra", 1], ["apple", null], ["mango", 3], ["Zürich 🚋", 4], ["b", 6], ["a", 7]]]'
  )
  await keys(
    'the last one of the same name',
    'SELECT 1 AS a, 2 AS b, 3 AS a',
    '[[["a", 3], ["b", 2]]]'
  )
  checks.equal('no rows', db.executeSync('SELECT 1 AS a WHERE false').toRows(), [])
  checks.equal('no columns', db.executeSync('-- nothing').toRows(), [])

  // Each call creates new objects.
  const result = db.executeSync('SELECT 1 AS a')
  result.toRows()[0]!.a = 2
  checks.equal('called again', result.toRows(), [{ a: 1 }])
})

registerResults('Batches', async (db, checks) => {
  const batch = async (what: string, queries: string[], expected: number) => {
    const commands = queries.map((query) => ({ query }))
    checks.equal(`${what}, executeBatchSync`, db.executeBatchSync(commands).rowsAffected, expected)
    checks.equal(`${what}, executeBatch`, (await db.executeBatch(commands)).rowsAffected, expected)
  }
  db.executeSync('CREATE TABLE b (n INTEGER)')
  await batch(
    'INSERT, UPDATE and DELETE',
    ['INSERT INTO b VALUES (1), (2), (3)', 'UPDATE b SET n = 0 WHERE n < 3', 'DELETE FROM b'],
    8
  )
  await batch('CREATE TABLE AS', ['CREATE OR REPLACE TABLE c AS SELECT * FROM range(4)'], 4)
  await batch('no statements', [], 0)
  // Only statements that change rows count, whatever a column is called.
  await batch('a column named Count', ['SELECT 5 AS "Count"'], 0)
  await batch('RETURNING', ['INSERT INTO b VALUES (7) RETURNING n AS "Count"'], 0)
  await batch('a plain CREATE TABLE', ['CREATE OR REPLACE TABLE d (n INTEGER)'], 0)
  await batch(
    'all of them',
    [
      'CREATE OR REPLACE TABLE d (n INTEGER)',
      'INSERT INTO d VALUES (1), (2)',
      'SELECT count(*) AS "Count" FROM d',
      'CREATE OR REPLACE VIEW v AS SELECT * FROM d',
      'DELETE FROM d WHERE n = 1',
    ],
    3
  )
  checks.equal('the last batch was committed', db.executeSync('SELECT n FROM d').toRows(), [
    { n: 2 },
  ])
})

registerResults('Types of parameters', async (db, checks) => {
  const buffer = new Uint8Array([1, 0, 255]).buffer
  const parameters: [value: DuckDBValue, type: string][] = [
    [null, '"NULL"'],
    [true, 'BOOLEAN'],
    [1, 'DOUBLE'],
    [0.1, 'DOUBLE'],
    [BigInt('-9223372036854775808') as unknown as DuckDBValue, 'BIGINT'],
    [BigInt('9223372036854775807') as unknown as DuckDBValue, 'BIGINT'],
    [BigInt('9223372036854775808') as unknown as DuckDBValue, 'UBIGINT'],
    [BigInt('18446744073709551615') as unknown as DuckDBValue, 'UBIGINT'],
    ['', 'VARCHAR'],
    ['a\0Zürich 🚋', 'VARCHAR'],
    [buffer, 'BLOB'],
    [new ArrayBuffer(0), 'BLOB'],
  ]
  const sql = 'SELECT typeof(?) AS type, ? AS value'
  const named = 'SELECT typeof($v) AS type, $v AS value'
  const statement = db.prepare(sql)
  const namedStatement = db.prepare(named)
  for (const [value, type] of parameters) {
    const expected = [{ type, value }]
    const check = (how: string, result: QueryResult) =>
      checks.equal(`${show(value)}, ${how}`, result.toRows(), expected)

    check('executeSync', db.executeSync(sql, [value, value]))
    check('execute', await db.execute(sql, [value, value]))
    check('executeSyncNamed', db.executeSyncNamed(named, { v: value }))
    check('executeNamed', await db.executeNamed(named, { v: value }))
    check('statement.executeSync', statement.executeSync([value, value]))
    check('statement.execute', await statement.execute([value, value]))
    check('statement.executeSyncNamed', namedStatement.executeSyncNamed({ v: value }))
    check('statement.executeNamed', await namedStatement.executeNamed({ v: value }))
    for await (const chunk of streamChunks(await db.stream(sql, [value, value]))) {
      check('stream', chunk)
    }
    for await (const chunk of streamChunks(await db.streamNamed(named, { v: value }))) {
      check('streamNamed', chunk)
    }
  }
  statement.finalize()
  namedStatement.finalize()

  const tooLarge = BigInt('18446744073709551616') as unknown as DuckDBValue
  const refused = await errorFrom(() => db.executeSync('SELECT ? AS v', [tooLarge]))
  checks.equal('2^64 is refused', refused === 'no error', false)

  const upper = db.executeSyncNamed('SELECT $Name AS v', { nAME: 'any case' }).toRows()
  checks.equal('names of parameters ignore case', upper, [{ v: 'any case' }])
})

registerResults('Values from an appender', async (db, checks) => {
  db.executeSync(`CREATE TABLE a (i INTEGER, b BIGINT, d DOUBLE, t VARCHAR, f BOOLEAN,
                                   day DATE, price DECIMAL(6,2), raw BLOB, id UUID)`)
  const row: DuckDBValue[] = [
    2,
    BigInt('9223372036854775807') as unknown as DuckDBValue,
    0.1,
    'Zürich 🚋',
    true,
    '2024-02-29',
    12.345,
    new Uint8Array([0, 255]).buffer,
    'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  ]
  // Halves are rounded to the nearest even number, and a number always gets a decimal point as text.
  const mixed: DuckDBValue[] = [2.5, 3.5, '1e3', 7, 1, null, '9.999', 'AB', null]
  const nulls: DuckDBValue[] = row.map(() => null)

  const appender = db.createAppender('a')
  appender.appendRow(row)
  appender.appendRows([mixed, nulls])
  appender.appendColumns(row.map((value, i) => [value, mixed[i]!, null]))
  appender.close()

  const expected = [
    '{b: 9223372036854775807n, d: 0.1, day: "2024-02-29", f: true, i: 2, id: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", price: "12.35", raw: bytes(00 ff), t: "Zürich 🚋"}',
    '{b: 4n, d: 1000, day: null, f: true, i: 2, id: null, price: "10.00", raw: bytes(41 42), t: "7.0"}',
    '{b: null, d: null, day: null, f: null, i: null, id: null, price: null, raw: null, t: null}',
  ]
  const rows = db.executeSync('SELECT * FROM a').toRows()
  checks.equal('number of rows', rows.length, 6)
  rows.forEach((actual, i) => checks.equal(`row ${i}`, show(actual), expected[i % 3]))

  // Text for other types of columns.
  db.executeSync('CREATE TABLE c (moment TIMESTAMPTZ, wait INTERVAL, list INTEGER[], t VARCHAR)')
  const converted = db.createAppender('c')
  converted.appendRow(['2024-01-02 03:04:05+02', '3 days', '[1, 2]', 'a\0b'])
  converted.close()
  checks.equal(
    'converted text',
    db
      .executeSync('SELECT epoch(moment) AS moment, wait::VARCHAR AS wait, list[2] AS n, t FROM c')
      .toRows(),
    [{ moment: 1704157445, wait: '3 days', n: 2, t: 'a\0b' }]
  )
})
