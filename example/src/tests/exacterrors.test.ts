// Fixes the text of today's errors, because apps show them and check for them.
//
// Errors from the appender contain JSON, because our code passes on DuckDB's internal text. That is
// a bug (#98), and goes away when the appender moves to DuckDB's C API (#94).
import { TestRegistry } from '../testing/TestRegistry'
import { Checks, errorFrom } from '../testing/expect'
import { DEFAULT_PATH, HybridDuckDB, streamChunks, withAppender } from 'react-native-duckdb'

type Database = ReturnType<typeof HybridDuckDB.open>
type ErrorCase = [what: string, call: () => unknown, expected: string]

function registerErrors(name: string, cases: (db: Database) => ErrorCase[]) {
  TestRegistry.registerTest('Exact Errors', name, async () => {
    const db = HybridDuckDB.open(':memory:', {})
    const checks = new Checks()
    try {
      for (const [what, call, expected] of cases(db)) {
        checks.equal(what, await errorFrom(call), expected)
      }
    } finally {
      db.close({ force: true })
    }
    checks.throwIfDifferent()
  })
}

registerErrors('SQL', (db) => {
  const place = '\n\nLINE 1: SELEC 1\n        ^'
  const syntax = `[DuckDB] Parser Error: syntax error at or near "SELEC"${place}`
  const missing =
    '[DuckDB] Catalog Error: Table with name missing does not exist!\nDid you mean "pg_settings"?'
  const statements: { sql: string; error: string; prepared?: string; streamed?: string }[] = [
    // Where DuckDB prepares the text itself, it adds the place of a syntax error twice.
    { sql: 'SELEC 1', error: syntax, prepared: syntax + place, streamed: syntax + place },
    {
      sql: 'SELECT * FROM missing',
      error: `${missing}\n\nLINE 1: SELECT * FROM missing\n                      ^`,
    },
    {
      sql: "SELECT 'abc'::INTEGER",
      error:
        "[DuckDB] Conversion Error: Could not convert string 'abc' to INT32" +
        "\n\nLINE 1: SELECT 'abc'::INTEGER\n                    ^",
    },
    {
      sql: 'SELECT 1; SELECT * FROM missing',
      error: missing,
      prepared: '[DuckDB] Invalid Input Error: Cannot prepare multiple statements at once!',
      streamed: '[DuckDB] A stream can only run one statement. Use execute() to run several.',
    },
  ]
  // The error of a synchronous call starts with the name of the method.
  const withoutMethod = async (call: () => unknown) =>
    (await errorFrom(call)).replace(/^\w+\.\w+\(\.\.\.\): /, '')
  const rethrow = (call: () => unknown) => async () => {
    throw new Error(await withoutMethod(call))
  }
  return statements.flatMap(({ sql, error, prepared = error, streamed = error }): ErrorCase[] => [
    [`${sql}, executeSync`, () => db.executeSync(sql), `Database.executeSync(...): ${error}`],
    [`${sql}, execute`, () => db.execute(sql), error],
    [
      `${sql}, stream`,
      async () => {
        for await (const chunk of streamChunks(await db.stream(sql))) chunk.toRows()
      },
      streamed,
    ],
    // This one fails in prepare() or in executeSync(), depending on the error.
    [`${sql}, prepare`, rethrow(() => db.prepare(sql).executeSync()), prepared],
    [
      `${sql}, executeBatchSync`,
      () => db.executeBatchSync([{ query: sql }]),
      `Database.executeBatchSync(...): ${error}`,
    ],
  ])
})

registerErrors('Parameters', (db) => {
  const one = db.prepare('SELECT ?::INTEGER AS v')
  const named = db.prepare('SELECT $a::INTEGER AS v')
  return [
    [
      'none given',
      () => db.executeSync('SELECT ? AS v'),
      'Database.executeSync(...): [DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: 1',
    ],
    [
      'one missing',
      () => db.executeSync('SELECT ? AS a, ? AS b', [1]),
      'Database.executeSync(...): [DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: 2',
    ],
    [
      'one too many',
      () => db.executeSync('SELECT ? AS a', [1, 2]),
      'Database.executeSync(...): [DuckDB] Invalid Input Error: Parameter argument/count mismatch, identifiers of the excess parameters: 2',
    ],
    [
      'not expected',
      () => db.executeSync('SELECT 1 AS a', [1]),
      'Database.executeSync(...): [DuckDB] Invalid Input Error: Parameter argument/count mismatch, identifiers of the excess parameters: 1',
    ],
    [
      'wrong type',
      () => db.executeSync('SELECT ?::INTEGER AS a', ['x']),
      "Database.executeSync(...): [DuckDB] Conversion Error: Could not convert string 'x' to INT32\n\nLINE 1: SELECT ?::INTEGER AS a\n                ^",
    ],
    [
      'several statements',
      () => db.executeSync('SELECT ?; SELECT 2', [1]),
      'Database.executeSync(...): [DuckDB] Invalid Input Error: Cannot prepare multiple statements at once!',
    ],
    [
      'statement, missing',
      () => one.executeSync(),
      'PreparedStatement.executeSync(...): [DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: 1',
    ],
    [
      'statement, one too many',
      () => one.executeSync([1, 2]),
      'PreparedStatement.executeSync(...): [DuckDB] Invalid Input Error: Parameter argument/count mismatch, identifiers of the excess parameters: 2',
    ],
    [
      'statement, wrong type',
      () => one.execute(['x']),
      "[DuckDB] Conversion Error: Could not convert string 'x' to INT32\n\nLINE 1: SELECT ?::INTEGER AS v\n                ^",
    ],
    [
      'named, missing',
      () => db.executeSyncNamed('SELECT $a, $b', { a: 1 }),
      'Database.executeSyncNamed(...): [DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: b',
    ],
    [
      'named, one too many',
      () => db.executeSyncNamed('SELECT $a', { a: 1, b: 2 }),
      'Database.executeSyncNamed(...): [DuckDB] Invalid Input Error: Parameter argument/count mismatch, identifiers of the excess parameters: b',
    ],
    [
      'named, wrong name',
      () => named.executeSyncNamed({ b: 2 }),
      'PreparedStatement.executeSyncNamed(...): [DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: a',
    ],
    [
      'a number is skipped',
      () => db.executeSyncNamed('SELECT $2 AS v', { 2: 5 }),
      'Database.executeSyncNamed(...): [DuckDB] The parameters skip a number. Use $1, $2 and so on, without gaps.',
    ],
    [
      // Nitro refuses it before our code sees it. The rest of its text is a list of C++ types.
      'bigint of 2^64',
      async () => {
        const error = await errorFrom(() =>
          db.executeSync('SELECT ? AS v', [BigInt('18446744073709551616')])
        )
        throw new Error(error.replace(/ to any type in .*/s, ''))
      },
      'Database.executeSync(...): Cannot convert "18446744073709551616"',
    ],
    [
      'stream, missing',
      () => db.stream('SELECT ? AS a, ? AS b', [1]),
      '[DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: 2',
    ],
    [
      'streamNamed, wrong name',
      () => db.streamNamed('SELECT $a', { b: 1 }),
      '[DuckDB] Invalid Input Error: Values were not provided for the following prepared statement parameters: a',
    ],
  ]
})

const badSetting = (name: string, value: string) =>
  `DuckDB.open(...): [DuckDB] Cannot open a database with the setting ${name} = '${value}'. ` +
  'Either the value is not valid, or this setting can only be changed with SET after opening.'

registerErrors('Opening a database', () => [
  [
    'unknown setting',
    () => HybridDuckDB.open(':memory:', { no_such_setting: '1' }),
    'DuckDB.open(...): [DuckDB] Invalid Input Error: The following options were not recognized: no_such_setting',
  ],
  [
    'wrong value',
    () => HybridDuckDB.open(':memory:', { threads: 'many' }),
    badSetting('threads', 'many'),
  ],
  [
    'wrong memory limit',
    () => HybridDuckDB.open(':memory:', { memory_limit: '1 boat' }),
    badSetting('memory_limit', '1 boat'),
  ],
  [
    'wrong choice',
    () => HybridDuckDB.open(':memory:', { access_mode: 'sometimes' }),
    badSetting('access_mode', 'sometimes'),
  ],
  [
    'setting of a connection',
    () => HybridDuckDB.open(':memory:', { enable_progress_bar: 'false' }),
    badSetting('enable_progress_bar', 'false'),
  ],
])

registerErrors('Results, statements and connections', (db) => {
  const closed = HybridDuckDB.open(':memory:', {})
  closed.close()
  const finalized = db.prepare('SELECT 1')
  finalized.finalize()
  const connection = db.connect()
  return [
    [
      'getColumn, out of range',
      () => db.executeSync('SELECT 1').getColumn(1),
      'QueryResult.getColumn(...): [DuckDB] Column index 1 out of bounds (have 1 columns)',
    ],
    [
      'closed database',
      () => closed.executeSync('SELECT 1'),
      'Database.executeSync(...): [DuckDB] Database is closed',
    ],
    [
      'closed database, execute',
      () => closed.execute('SELECT 1'),
      'Database.execute(...): [DuckDB] Database is closed',
    ],
    [
      'finalized statement',
      () => finalized.executeSync(),
      'PreparedStatement.executeSync(...): [DuckDB] PreparedStatement is finalized',
    ],
    [
      'connect on a connection',
      () => connection.connect(),
      'Database.connect(...): [DuckDB] connect() can only be called on the primary database, not on a connection',
    ],
    [
      'close with a connection open',
      () => db.close(),
      'Database.close(...): [DuckDB] Cannot close database: 1 connection(s) still open. Use close({ force: true }) to force.',
    ],
    [
      'profiling is off',
      () => db.getProfilingInfo(),
      "Database.getProfilingInfo(...): [DuckDB] Profiling is not enabled. Run: PRAGMA enable_profiling = 'json'",
    ],
    [
      'attach, missing file',
      () => db.attach('no/such/file.db', 'x', { readOnly: true }),
      `Database.attach(...): [DuckDB] IO Error: Cannot open database "${DEFAULT_PATH}/no/such/file.db" in read-only mode: database does not exist`,
    ],
    [
      'detach, unknown name',
      () => db.detach('nobody'),
      'Database.detach(...): [DuckDB] Binder Error: Failed to detach database with name "nobody": database not found',
    ],
  ]
})

registerErrors('Appender', (db) => {
  db.executeSync('CREATE TABLE a (id INTEGER PRIMARY KEY, day DATE)')
  db.executeSync('INSERT INTO a VALUES (1, NULL)')
  const append = (...rows: (number | string | null)[][]) => {
    const appender = db.createAppender('a')
    try {
      appender.appendRows(rows)
      appender.flush()
    } finally {
      appender.close()
    }
  }
  const closed = db.createAppender('a')
  closed.close()
  const failed = db.createAppender('a')
  const notWritten = '[DuckDB] Appender is closed, but its last rows were not written: '
  return [
    [
      'unknown table',
      () => db.createAppender('missing'),
      'Database.createAppender(...): {"exception_type":"Catalog","exception_message":"Table \\".main.missing\\" could not be found"}',
    ],
    [
      'too few columns',
      () => append([2]),
      'Exception in HostFunction: {"exception_type":"Invalid Input","exception_message":"Call to EndRow before all columns have been appended to!"}',
    ],
    [
      'too many columns',
      () => append([2, null, 3]),
      'Exception in HostFunction: {"exception_type":"Invalid Input","exception_message":"Too many appends for chunk!"}',
    ],
    [
      'wrong text for a DATE',
      () => append([2, 'someday']),
      'Exception in HostFunction: {"exception_type":"Invalid Input","exception_message":"Failed to cast value: invalid date field format: \\"someday\\", expected format is (YYYY-MM-DD)"}',
    ],
    [
      'number too large',
      () => append([3e9, null]),
      `Exception in HostFunction: {"exception_type":"Invalid Input","exception_message":"Type DOUBLE with value 3000000000.0 can't be cast because the value is out of range for the destination type INT32"}`,
    ],
    [
      'key exists',
      () => append([1, null]),
      'Appender.flush(...): [DuckDB] Appender flush failed — appender is now invalid, create a new one: {"exception_type":"Constraint","exception_message":"Failed to append: Duplicate key \\"id: 1\\" violates primary key constraint."}',
    ],
    [
      'key is NULL',
      () => append([null, null]),
      'Appender.flush(...): [DuckDB] Appender flush failed — appender is now invalid, create a new one: {"exception_type":"Constraint","exception_message":"Failed to append: NOT NULL constraint failed: a.id"}',
    ],
    [
      'columns of different length',
      () => db.createAppender('a').appendColumns([[2, 3], [null]]),
      'Appender.appendColumns(...): [DuckDB] All column arrays must have the same length. Column 0 has 2 rows, but column 1 has 1 rows.',
    ],
    [
      'closed',
      () => closed.appendRow([2, null]),
      'Exception in HostFunction: [DuckDB] Appender is closed',
    ],
    [
      'failed flush',
      () => {
        failed.appendRow([1, null])
        failed.flush()
      },
      'Appender.flush(...): [DuckDB] Appender flush failed — appender is now invalid, create a new one: {"exception_type":"Constraint","exception_message":"Failed to append: Duplicate key \\"id: 1\\" violates primary key constraint."}',
    ],
    [
      'after a failed flush',
      () => failed.appendRow([5, null]),
      'Exception in HostFunction: [DuckDB] Appender is invalidated after a failed flush. Create a new appender.',
    ],
    ['close after a failed flush', () => failed.close(), 'no error'],
    [
      'close with rows that cannot be written',
      () => {
        const appender = db.createAppender('a')
        appender.appendRow([1, null])
        appender.close()
      },
      `Appender.close(...): ${notWritten}Constraint Error: Failed to append: Duplicate key "id: 1" violates primary key constraint.`,
    ],
    [
      'close after a row that could not be appended',
      async () => {
        const appender = db.createAppender('a')
        appender.appendRow([7, null])
        await errorFrom(() => appender.appendRow([8, 'someday']))
        appender.close()
      },
      `Appender.close(...): ${notWritten}a row after them could not be appended`,
    ],
    [
      'close after the only row could not be appended',
      async () => {
        const appender = db.createAppender('a')
        await errorFrom(() => appender.appendRow([8, 'someday']))
        appender.close()
      },
      'no error',
    ],
    [
      'close after the database',
      () => {
        const other = HybridDuckDB.open(':memory:', {})
        other.executeSync('CREATE TABLE a (id INTEGER)')
        const appender = other.createAppender('a')
        appender.appendRow([1])
        other.close()
        appender.close()
      },
      `Appender.close(...): ${notWritten}Invalid Input Error: Appender: Attempting to flush data to a closed connection`,
    ],
    [
      'close again after a failed close',
      async () => {
        const appender = db.createAppender('a')
        appender.appendRow([1, null])
        await errorFrom(() => appender.close())
        appender.close()
      },
      'no error',
    ],
    [
      'withAppender, rows that cannot be written',
      () => withAppender(db, 'a', (appender) => appender.appendRow([1, null])),
      `Appender.close(...): ${notWritten}Constraint Error: Failed to append: Duplicate key "id: 1" violates primary key constraint.`,
    ],
    [
      'nothing was written',
      () => {
        throw new Error(String(db.executeSync('SELECT count(*) AS c FROM a').toRows()[0]!.c))
      },
      '1',
    ],
  ]
})
