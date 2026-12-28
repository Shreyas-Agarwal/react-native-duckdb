// Fixes what every DuckDB type looks like in JavaScript today, so that a change in the native code
// cannot alter it unnoticed. A few of these are bugs. They are marked, and stay until they are
// fixed on purpose.
import { TestRegistry } from '../testing/TestRegistry'
import { Checks } from '../testing/expect'
import { HybridDuckDB, streamChunks } from 'react-native-duckdb'
import type { ColumnData, QueryResult } from 'react-native-duckdb'

type Database = ReturnType<typeof HybridDuckDB.open>

const TYPED_ARRAYS = {
  int8: Int8Array,
  int16: Int16Array,
  int32: Int32Array,
  uint8: Uint8Array,
  uint16: Uint16Array,
  uint32: Uint32Array,
  float32: Float32Array,
  float64: Float64Array,
  bigint64: BigInt64Array,
  biguint64: BigUint64Array,
}
type Column = keyof typeof TYPED_ARRAYS | 'text'

interface TypeCase {
  type: string
  // The name in columnTypes, if it differs from `type`.
  name?: string
  column: Column
  setup?: string[]
  // SQL, the value in toRows(), and the value in getColumn() if it differs.
  values: [sql: string, inRows: unknown, inColumn?: unknown][]
}

const bytes = (...values: number[]) => new Uint8Array(values).buffer

function readColumn(column: ColumnData): { kind: string; values: unknown[] } {
  if (Array.isArray(column)) return { kind: 'text', values: column }
  const data = new TYPED_ARRAYS[column.dtype as keyof typeof TYPED_ARRAYS](column.data)
  const validity = new Uint8Array(column.validity)
  // The number in place of a NULL is part of the behaviour too, so it is kept.
  const values = Array.from(data as ArrayLike<unknown>, (value, i) =>
    validity[i] === 1 ? value : `NULL as ${value}, marked ${validity[i]}`
  )
  return { kind: column.dtype, values }
}

function columnValue(inRows: unknown): unknown {
  if (typeof inRows === 'boolean') return inRows ? 1 : 0
  return inRows
}

const nullInColumn = (column: Column) => (column === 'text' ? null : 'NULL as 0, marked 0')

async function checkType(db: Database, checks: Checks, testCase: TypeCase) {
  const { type, name = type, column, setup = [], values } = testCase
  for (const sql of setup) db.executeSync(sql)

  const rows = [...values.map(([sql]) => sql), 'NULL'].map((sql, i) => `(${i}, (${sql})::${type})`)
  const sql = `SELECT v FROM (VALUES ${rows.join(', ')}) t(i, v) ORDER BY i`
  const inRows = [...values.map((value) => value[1]), null]
  const inColumn = [
    ...values.map((value) => (value.length > 2 ? value[2] : columnValue(value[1]))),
    nullInColumn(column),
  ]

  const check = (how: string, result: QueryResult) => {
    checks.equal(`${type}, ${how}, columnTypes`, result.columnTypes, [name])
    const actualRows = result.toRows().map((row) => row.v)
    const actualColumn = readColumn(result.getColumn(0))
    checks.equal(`${type}, ${how}, kind of column`, actualColumn.kind, column)
    checks.equal(`${type}, ${how}, number of rows`, actualRows.length, inRows.length)
    checks.equal(`${type}, ${how}, length of column`, actualColumn.values.length, inRows.length)
    for (const [i, expected] of inRows.entries()) {
      const label = values[i]?.[0] ?? 'NULL'
      checks.equal(`${type}, ${how}, toRows, ${label}`, actualRows[i], expected)
      checks.equal(`${type}, ${how}, getColumn, ${label}`, actualColumn.values[i], inColumn[i])
    }
  }

  check('executeSync', db.executeSync(sql))
  check('execute', await db.execute(sql))
  // Streaming converts values in its own code.
  const stream = await db.stream(sql)
  checks.equal(`${type}, stream, columnTypes of the stream`, stream.columnTypes, [name])
  for await (const chunk of streamChunks(stream)) check('stream', chunk)
}

function registerTypes(name: string, cases: TypeCase[]) {
  TestRegistry.registerTest('Exact Values', name, async () => {
    // Streams have their own connection, so types from setup have to be visible there too.
    const db = HybridDuckDB.open(':memory:', {})
    const checks = new Checks()
    try {
      for (const testCase of cases) await checkType(db, checks, testCase)
    } finally {
      db.close()
    }
    checks.throwIfDifferent()
  })
}

registerTypes('Numbers and booleans', [
  {
    type: 'BOOLEAN',
    column: 'uint8',
    values: [
      ['true', true],
      ['false', false],
    ],
  },
  {
    type: 'TINYINT',
    column: 'int8',
    values: [
      ['-128', -128],
      ['0', 0],
      ['127', 127],
    ],
  },
  {
    type: 'SMALLINT',
    column: 'int16',
    values: [
      ['-32768', -32768],
      ['32767', 32767],
    ],
  },
  {
    type: 'INTEGER',
    column: 'int32',
    values: [
      ['-2147483648', -2147483648],
      ['2147483647', 2147483647],
    ],
  },
  {
    type: 'UTINYINT',
    column: 'uint8',
    values: [
      ['0', 0],
      ['255', 255],
    ],
  },
  { type: 'USMALLINT', column: 'uint16', values: [['65535', 65535]] },
  { type: 'UINTEGER', column: 'uint32', values: [['4294967295', 4294967295]] },
  {
    type: 'FLOAT',
    column: 'float32',
    values: [
      ['0.1', 0.10000000149011612],
      ["'-0.0'", -0],
      ["'nan'", NaN],
      ["'infinity'", Infinity],
      ["'-infinity'", -Infinity],
    ],
  },
  {
    type: 'DOUBLE',
    column: 'float64',
    values: [
      ['0.1', 0.1],
      ["'-0.0'", -0],
      ['1.7976931348623157e308', 1.7976931348623157e308],
      ['5e-324', 5e-324],
      ["'nan'", NaN],
      ["'infinity'", Infinity],
      ["'-infinity'", -Infinity],
    ],
  },
])

registerTypes('Large integers and decimals', [
  {
    type: 'BIGINT',
    column: 'bigint64',
    values: [
      ['-9223372036854775808', BigInt('-9223372036854775808')],
      ['0', BigInt(0)],
      ['9223372036854775807', BigInt('9223372036854775807')],
    ],
  },
  {
    type: 'UBIGINT',
    column: 'biguint64',
    values: [
      ['9223372036854775807', BigInt('9223372036854775807')],
      ['9223372036854775808', BigInt('9223372036854775808')],
      ['18446744073709551615', BigInt('18446744073709551615')],
    ],
  },
  {
    type: 'HUGEINT',
    column: 'text',
    values: [
      ["'-170141183460469231731687303715884105728'", '-170141183460469231731687303715884105728'],
      ['0', '0'],
      ["'170141183460469231731687303715884105727'", '170141183460469231731687303715884105727'],
    ],
  },
  {
    type: 'UHUGEINT',
    column: 'text',
    values: [
      ['0', '0'],
      ["'340282366920938463463374607431768211455'", '340282366920938463463374607431768211455'],
    ],
  },
  {
    type: 'BIGNUM',
    column: 'text',
    values: [
      ['0', '0'],
      [
        "'-1000000000000000000000000000000000000000000000001'",
        '-1000000000000000000000000000000000000000000000001',
      ],
    ],
  },
  // DuckDB stores decimals in 2, 4, 8 or 16 bytes, depending on the width.
  {
    type: 'DECIMAL(4,1)',
    column: 'text',
    values: [
      ['-999.9', '-999.9'],
      ['0', '0.0'],
      ['0.1', '0.1'],
    ],
  },
  {
    type: 'DECIMAL(9,4)',
    column: 'text',
    values: [
      ['12345.6789', '12345.6789'],
      ['-0.0001', '-0.0001'],
    ],
  },
  {
    type: 'DECIMAL(18,0)',
    column: 'text',
    values: [["'999999999999999999'", '999999999999999999']],
  },
  {
    // Without room for digits before the point, there is no 0 either.
    type: 'DECIMAL(18,18)',
    column: 'text',
    values: [["'-0.123456789012345678'", '-.123456789012345678']],
  },
  {
    type: 'DECIMAL(38,10)',
    column: 'text',
    values: [
      ["'-9999999999999999999999999999.9999999999'", '-9999999999999999999999999999.9999999999'],
      ["'1.5'", '1.5000000000'],
    ],
  },
])

registerTypes('Text, BLOB, UUID, ENUM and BIT', [
  {
    type: 'VARCHAR',
    column: 'text',
    values: [
      ["''", ''],
      ["'null'", 'null'],
      // DuckDB stores text of up to 12 bytes differently from longer text.
      ["'twelve bytes'", 'twelve bytes'],
      ["'thirteen byte'", 'thirteen byte'],
      ["'Zürich 東京 🚋'", 'Zürich 東京 🚋'],
      ["'a' || chr(0) || 'b'", 'a\0b'],
      ["repeat('long', 2500)", 'long'.repeat(2500)],
    ],
  },
  {
    type: 'BLOB',
    column: 'text',
    values: [
      ["''", bytes()],
      ["'\\x00\\xFF\\x41'", bytes(0, 255, 65)],
      ["repeat('A', 20)", bytes(...Array(20).fill(65))],
    ],
  },
  {
    type: 'UUID',
    column: 'text',
    values: [
      ["'00000000-0000-0000-0000-000000000000'", '00000000-0000-0000-0000-000000000000'],
      ["'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'", 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
      ["'ffffffff-ffff-ffff-ffff-ffffffffffff'", 'ffffffff-ffff-ffff-ffff-ffffffffffff'],
    ],
  },
  {
    type: "ENUM('tram', 'it''s a bus', '')",
    column: 'text',
    values: [
      ["'tram'", 'tram'],
      ["'it''s a bus'", "it's a bus"],
      ["''", ''],
    ],
  },
  {
    type: 'BIT',
    column: 'text',
    values: [
      ["'0'", '0'],
      ["'10110'", '10110'],
      ["'0000000011111111'", '0000000011111111'],
    ],
  },
])

// A type made with CREATE TYPE goes by the type behind it.
registerTypes('Named types', [
  {
    type: 'line_kind',
    name: "ENUM('tram', 'bus')",
    column: 'text',
    setup: ["CREATE TYPE line_kind AS ENUM ('tram', 'bus')"],
    values: [["'bus'", 'bus']],
  },
  {
    type: 'cents',
    name: 'INTEGER',
    column: 'int32',
    setup: ['CREATE TYPE cents AS INTEGER'],
    values: [['5', 5]],
  },
  {
    type: 'JSON',
    column: 'text',
    values: [[`'{"a": [1, null]}'`, '{"a": [1, null]}']],
  },
])

registerTypes('Dates and times', [
  {
    type: 'DATE',
    column: 'text',
    values: [
      ["'2024-02-29'", '2024-02-29'],
      ["'1969-12-31'", '1969-12-31'],
      ["'0001-01-01'", '0001-01-01'],
      ["'0044-03-15 (BC)'", '0044-03-15 (BC)'],
      ["'12345-01-01'", '12345-01-01'],
      ["'infinity'", 'infinity'],
      ["'-infinity'", '-infinity'],
    ],
  },
  {
    type: 'TIME',
    column: 'text',
    values: [
      ["'00:00:00'", '00:00:00'],
      ["'10:30:00.5'", '10:30:00.5'],
      ["'23:59:59.999999'", '23:59:59.999999'],
      ["'24:00:00'", '24:00:00'],
    ],
  },
  {
    type: 'TIME_NS',
    column: 'text',
    values: [
      ["'00:00:00'", '00:00:00'],
      ["'10:30:00.123456789'", '10:30:00.123456789'],
      ["'23:59:59.999999999'", '23:59:59.999999999'],
    ],
  },
  {
    type: 'TIMETZ',
    name: 'TIME WITH TIME ZONE',
    column: 'text',
    values: [
      ["'10:30:00+00'", '10:30:00+00'],
      ["'10:30:00.25-03:30'", '10:30:00.25-03:30'],
      ["'10:30:00+05:45:30'", '10:30:00+05:45:30'],
    ],
  },
  {
    type: 'TIMESTAMP',
    column: 'text',
    values: [
      ["'2024-03-15 10:30:00'", '2024-03-15T10:30:00'],
      ["'2024-03-15 10:30:00.123456'", '2024-03-15T10:30:00.123456'],
      ["'2024-03-15 10:30:00.1'", '2024-03-15T10:30:00.1'],
      ["'1969-12-31 23:59:59.999999'", '1969-12-31T23:59:59.999999'],
      ["'12345-01-01 00:00:00'", '12345-01-01T00:00:00'],
      // The T goes in place of the first space, which here is not the one before the time.
      ["'0044-03-15 (BC) 10:30:00'", '0044-03-15T(BC) 10:30:00'],
      ["'infinity'", 'infinity'],
      ["'-infinity'", '-infinity'],
    ],
  },
  {
    type: 'TIMESTAMP_S',
    column: 'text',
    values: [
      ["'2024-03-15 10:30:00'", '2024-03-15T10:30:00'],
      ["'infinity'", 'infinity'],
    ],
  },
  {
    type: 'TIMESTAMP_MS',
    column: 'text',
    values: [["'2024-03-15 10:30:00.123'", '2024-03-15T10:30:00.123']],
  },
  {
    type: 'TIMESTAMP_NS',
    column: 'text',
    values: [["'2024-03-15 10:30:00.123456789'", '2024-03-15T10:30:00.123456789']],
  },
  {
    // Always in UTC, whatever the time zone of the connection is.
    type: 'TIMESTAMPTZ',
    name: 'TIMESTAMP WITH TIME ZONE',
    column: 'text',
    setup: ["SET GLOBAL TimeZone = 'Europe/Zurich'"],
    values: [
      ["'2024-03-15 10:30:00+00'", '2024-03-15T10:30:00+00'],
      ["'2024-07-15 10:30:00.5+02'", '2024-07-15T08:30:00.5+00'],
      ["'infinity'", 'infinity'],
    ],
  },
  {
    type: 'INTERVAL',
    column: 'text',
    values: [
      ["'0 days'", '00:00:00'],
      ["'1 year 2 months 3 days 04:05:06.789'", '1 year 2 months 3 days 04:05:06.789'],
      ["'-1 month -1 day'", '-1 month -1 day'],
      ["'100 hours'", '100:00:00'],
    ],
  },
])

registerTypes('Nested types', [
  {
    type: 'INTEGER[]',
    column: 'text',
    values: [
      ['[1, NULL, -3]', '[1,null,-3]'],
      ['[]', '[]'],
      ['[NULL]', '[null]'],
    ],
  },
  { type: 'INTEGER[3]', column: 'text', values: [['[4, NULL, 6]', '[4,null,6]']] },
  {
    type: 'VARCHAR[]',
    column: 'text',
    values: [
      [`['a "b" \\ c', '', 'Zürich 🚋']`, '["a \\"b\\" \\\\ c","","Zürich 🚋"]'],
      ['[chr(10), chr(13), chr(9), chr(1)]', '["\\n","\\r","\\t","\\u0001"]'],
    ],
  },
  {
    type: 'BOOLEAN[]',
    column: 'text',
    values: [['[true, false, NULL]', '[true,false,null]']],
  },
  {
    // JSON has no NaN and no infinity.
    type: 'DOUBLE[]',
    column: 'text',
    values: [["[1, 0.1, 1e300, 'nan', '-infinity']", '[1.0,0.1,1e+300,null,null]']],
  },
  { type: 'FLOAT[]', column: 'text', values: [['[0.1, 2]', '[0.1,2.0]']] },
  {
    type: 'UBIGINT[]',
    column: 'text',
    values: [['[18446744073709551615]', '[18446744073709551615]']],
  },
  {
    type: 'HUGEINT[]',
    column: 'text',
    values: [
      ["['170141183460469231731687303715884105727']", '[170141183460469231731687303715884105727]'],
    ],
  },
  { type: 'DECIMAL(10,2)[]', column: 'text', values: [['[1.5, -2]', '[1.50,-2.00]']] },
  {
    type: 'BLOB[]',
    column: 'text',
    values: [["['\\x00\\xFF'::BLOB, ''::BLOB]", '["\\\\x00ff","\\\\x"]']],
  },
  {
    type: 'DECIMAL(2,2)[]',
    column: 'text',
    values: [['[0.5, -0.05, 0]', '[0.50,-0.05,0.00]']],
  },
  { type: 'DATE[]', column: 'text', values: [["['2024-03-15']", '["2024-03-15"]']] },
  {
    // Inside a nested value there is no T between the date and the time.
    type: 'TIMESTAMP[]',
    column: 'text',
    values: [["['2024-03-15 10:30:00']", '["2024-03-15 10:30:00"]']],
  },
  {
    type: 'TIMESTAMPTZ[]',
    name: 'TIMESTAMP WITH TIME ZONE[]',
    column: 'text',
    values: [["['2024-03-15 10:30:00+01']", '["2024-03-15 09:30:00+00"]']],
  },
  { type: 'INTERVAL[]', column: 'text', values: [["['1 day 02:00:00']", '["1 day 02:00:00"]']] },
  {
    type: 'UUID[]',
    column: 'text',
    values: [
      ["['a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11']", '["a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"]'],
    ],
  },
  { type: 'BIT[]', column: 'text', values: [["['101'::BIT]", '["101"]']] },
  {
    type: "ENUM('tram', 'bus')[]",
    column: 'text',
    values: [["['bus', NULL]", '["bus",null]']],
  },
  {
    type: 'STRUCT("name" VARCHAR, "stop id" INTEGER)',
    name: 'STRUCT("name" VARCHAR, "stop id" INTEGER)',
    column: 'text',
    values: [
      ["{'name': 'HB', 'stop id': 1}", '{"name":"HB","stop id":1}'],
      ["{'name': NULL, 'stop id': NULL}", '{"name":null,"stop id":null}'],
    ],
  },
  {
    type: 'MAP(VARCHAR, INTEGER)',
    column: 'text',
    values: [
      ["MAP {'b': 1, 'a': NULL}", '[{"key":"b","value":1},{"key":"a","value":null}]'],
      ['MAP {}', '[]'],
    ],
  },
  {
    type: 'UNION(num INTEGER, str VARCHAR)',
    column: 'text',
    values: [
      ['union_value(num := 2)', '{"tag":"num","value":2}'],
      ["union_value(str := 'x')", '{"tag":"str","value":"x"}'],
      ['union_value(num := NULL::INTEGER)', '{"tag":"num","value":null}'],
    ],
  },
  {
    type: 'STRUCT(stops STRUCT("name" VARCHAR, lines VARCHAR[])[], tags MAP(VARCHAR, INTEGER[]))',
    column: 'text',
    values: [
      [
        "{'stops': [{'name': 'HB', 'lines': ['4', NULL]}, NULL], 'tags': MAP {'a': [1, 2]}}",
        '{"stops":[{"name":"HB","lines":["4",null]},null],"tags":[{"key":"a","value":[1,2]}]}',
      ],
      ["{'stops': NULL, 'tags': NULL}", '{"stops":null,"tags":null}'],
    ],
  },
])

registerTypes('VARIANT', [
  {
    // Always JSON, also for a single number or text.
    type: 'VARIANT',
    column: 'text',
    values: [
      ['true', 'true'],
      ['(-5)::TINYINT', '-5'],
      ['18446744073709551615::UBIGINT', '18446744073709551615'],
      [
        "'-170141183460469231731687303715884105727'::HUGEINT",
        '-170141183460469231731687303715884105727',
      ],
      ['0.1::FLOAT', '0.1'],
      ['1e300::DOUBLE', '1e+300'],
      ["'nan'::DOUBLE", 'null'],
      ['1.5::DECIMAL(4,2)', '1.50'],
      ['-0.05::DECIMAL(2,2)', '-0.05'],
      ['12345.678::DECIMAL(9,3)', '12345.678'],
      ['123456789012.34::DECIMAL(18,2)', '123456789012.34'],
      ['12345678901234567890.12::DECIMAL(38,2)', '12345678901234567890.12'],
      ["'text'", '"text"'],
      ["''", '""'],
      // A text looks different from an object or a number.
      [`'{"a":1}'`, '"{\\"a\\":1}"'],
      ["'42'", '"42"'],
      [`'longer than 12 bytes, "Zürich" 🚋'`, '"longer than 12 bytes, \\"Zürich\\" 🚋"'],
      ["'\\x00\\xFF'::BLOB", '"\\\\x00ff"'],
      ["'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'::UUID", '"a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"'],
      ["DATE '2024-03-15'", '"2024-03-15"'],
      ["TIME '10:30:00.123456'", '"10:30:00.123456"'],
      ["TIMESTAMP '2024-03-15 10:30:00.1'", '"2024-03-15 10:30:00.1"'],
      ["TIMESTAMPTZ '2024-03-15 10:30:00+01'", '"2024-03-15 09:30:00+00"'],
      ["INTERVAL '1 day 02:00:00'", '"1 day 02:00:00"'],
      ["'101'::BIT", '"101"'],
      ['[]', '[]'],
      ['[1, NULL, 3]', '[1,null,3]'],
      [
        "{'a': [{'b': 1.5::DECIMAL(4,1)}, NULL], 'c': {'d': DATE '2024-01-01'}, 'e': NULL}",
        '{"a":[{"b":1.5},null],"c":{"d":"2024-01-01"},"e":null}',
      ],
      [`'{"a": [1, "x", {"b": null}]}'::JSON`, '{"a":[1,"x",{"b":null}]}'],
      // The NULL of JSON is an ordinary NULL.
      ["'null'::JSON", null],
    ],
  },
  { type: 'VARIANT[]', column: 'text', values: [["[1::VARIANT, 'x'::VARIANT]", '[1,"x"]']] },
  {
    type: 'STRUCT(v VARIANT)',
    column: 'text',
    values: [["{'v': {'a': 1}::VARIANT}", '{"v":{"a":1}}']],
  },
])

// DuckDB stores a VARIANT in another way if most rows have the same fields.
TestRegistry.registerTest('Exact Values', 'VARIANT from files', async () => {
  const path = `${HybridDuckDB.documentsPath}/variant`
  const checks = new Checks()
  HybridDuckDB.deleteDatabase(`${path}.duckdb`)
  try {
    let db = HybridDuckDB.open(`${path}.duckdb`, {})
    try {
      db.executeSync(`CREATE TABLE t AS SELECT i, CASE WHEN i % 1000 = 7 THEN 'other'::VARIANT
        ELSE {'id': i, 'name': 'n' || i, 'tags': [i, i + 1]}::VARIANT END AS v FROM range(20000) t(i)`)
      db.executeSync(`COPY t TO '${path}.parquet'`)
    } finally {
      db.close()
    }
    db = HybridDuckDB.open(`${path}.duckdb`, {})
    try {
      for (const source of ['t', `'${path}.parquet'`]) {
        const stream = await db.stream(`SELECT i::INTEGER AS i, v FROM ${source}`)
        let count = 0
        let wrong = 0
        for await (const chunk of streamChunks(stream)) {
          for (const { i, v } of chunk.toRows()) {
            const n = Number(i)
            const object = { id: n, name: `n${n}`, tags: [n, n + 1] }
            const expected = JSON.stringify(n % 1000 === 7 ? 'other' : object)
            if (v !== expected && wrong++ === 0) checks.equal(`${source}, row ${n}`, v, expected)
            count++
          }
        }
        checks.equal(`${source}, rows`, count, 20000)
        checks.equal(`${source}, wrong rows`, wrong, 0)
      }
    } finally {
      db.close()
    }
  } finally {
    HybridDuckDB.deleteDatabase(`${path}.duckdb`)
    HybridDuckDB.deleteDatabase(`${path}.parquet`)
  }
  checks.throwIfDifferent()
})

// We write the names of types ourselves, and DuckDB puts its keywords in quotes.
TestRegistry.registerTest('Exact Values', 'Names of fields in a type', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  const checks = new Checks()
  try {
    const keywords = db.executeSync('SELECT DISTINCT keyword_name AS k FROM duckdb_keywords()')
    const words = keywords.toRows().map((row) => row.k as string)
    const names = [
      ...words,
      ...words.map((word) => word.toUpperCase()),
      ...words.map((word) => `${word}x`),
      ...['Zug', 'zürich', 'a b', 'a""b', 'a1', '1a', '_'],
    ]
    const values = names.map((name) => `NULL::STRUCT("${name}" INTEGER)`)
    const actual = db.executeSync(`SELECT ${values.join(', ')}`).columnTypes
    const [expected] = db
      .executeSync(`SELECT [${values.map((value) => `typeof(${value})`).join(', ')}] AS types`)
      .toRows()
    checks.equal('number of types', actual.length, names.length)
    for (const [i, type] of (JSON.parse(expected!.types as string) as string[]).entries()) {
      checks.equal(names[i]!, actual[i], type)
    }
  } finally {
    db.close()
  }
  checks.throwIfDifferent()
})

TestRegistry.registerTest('Exact Values', 'Nested values are valid JSON', async () => {
  const db = HybridDuckDB.open(':memory:', {})
  const checks = new Checks()
  try {
    const [row] = db
      .executeSync(
        `SELECT {'numbers': ['nan'::FLOAT, '-infinity'::FLOAT, 1.5],
                 'price': 0.25::DECIMAL(2,2),
                 'raw': '\\x00\\xFF'::BLOB,
                 'text': 'a "b" \\ ' || chr(10) || chr(1),
                 'delays': MAP {'nan'::DOUBLE: -0.5::DECIMAL(1,1)}} AS v`
      )
      .toRows()
    checks.equal('parsed', JSON.parse(row!.v as string), {
      numbers: [null, null, 1.5],
      price: 0.25,
      raw: '\\x00ff',
      text: 'a "b" \\ \n\u0001',
      delays: [{ key: null, value: -0.5 }],
    })
  } finally {
    db.close()
  }
  checks.throwIfDifferent()
})

// DuckDB hands over 2,048 rows at a time, and can hand over a column as one repeated value or as
// references to a list of values.
TestRegistry.registerTest('Exact Values', 'More rows than fit in one chunk', async () => {
  const count = 5000
  const queries: Record<string, string> = {
    plain: `SELECT i::INTEGER AS n, CASE WHEN i % 7 = 0 THEN NULL ELSE i END AS b,
                   'stop ' || i AS s, [i, NULL] AS l
            FROM range(${count}) r(i) ORDER BY i`,
    filtered: `SELECT i::INTEGER AS n, CASE WHEN i % 7 = 0 THEN NULL ELSE i END AS b,
                      'stop ' || i AS s, [i, NULL] AS l
               FROM range(${count * 2}) r(i) WHERE i < ${count} ORDER BY i`,
  }
  const db = HybridDuckDB.open(':memory:', {})
  const checks = new Checks()
  try {
    const checkRows = (how: string, result: QueryResult, offset: number) => {
      const rows = result.toRows()
      const columns = [0, 1, 2, 3].map((i) => readColumn(result.getColumn(i)).values)
      for (let i = 0; i < result.rowCount; i++) {
        const n = offset + i
        const isNull = n % 7 === 0
        const expected = {
          n,
          b: isNull ? null : BigInt(n),
          s: `stop ${n}`,
          l: `[${n},null]`,
        }
        checks.equal(`${how}, row ${n}`, rows[i], expected)
        checks.equal(
          `${how}, columns at ${n}`,
          columns.map((column) => column[i]),
          [n, isNull ? 'NULL as 0, marked 0' : BigInt(n), expected.s, expected.l]
        )
      }
    }
    for (const [name, sql] of Object.entries(queries)) {
      const result = db.executeSync(sql)
      checks.equal(`${name}, rowCount`, result.rowCount, count)
      checkRows(name, result, 0)

      let offset = 0
      for await (const chunk of streamChunks(await db.stream(sql))) {
        checkRows(`${name}, stream`, chunk, offset)
        offset += chunk.rowCount
      }
      checks.equal(`${name}, rows in the stream`, offset, count)
    }

    const repeated = db.executeSync(`SELECT 7 AS n, 'same' AS s, NULL::BIGINT AS b
                                     FROM range(${count})`)
    const [n, s, b] = [0, 1, 2].map((i) => readColumn(repeated.getColumn(i)).values)
    checks.equal(
      'repeated values',
      [n, s, b].map((values) => [values!.length, ...new Set(values)]),
      [
        [count, 7],
        [count, 'same'],
        [count, 'NULL as 0, marked 0'],
      ]
    )
  } finally {
    db.close()
  }
  checks.throwIfDifferent()
})

TestRegistry.registerTest('Exact Values', 'Columns outlive their result', async () => {
  const count = 100_000
  const checks = new Checks()
  const readColumns = () => {
    const db = HybridDuckDB.open(':memory:', {})
    try {
      const result = db.executeSync(`SELECT i::DOUBLE AS d, i AS b, i % 2 = 0 AS f
                                     FROM range(${count}) r(i) ORDER BY i`)
      return [0, 1, 2].map((i) => result.getColumn(i))
    } finally {
      db.close()
    }
  }
  const columns = readColumns()

  // Drop the result, then reuse the memory it had.
  const collectGarbage = (globalThis as { gc?: () => void }).gc
  for (let round = 0; round < 5; round++) {
    collectGarbage?.()
    await new Promise((resolve) => setTimeout(resolve, 20))
    const other = HybridDuckDB.open(':memory:', {})
    other.executeSync(`SELECT -1::DOUBLE, -1::BIGINT, true FROM range(${count})`).getColumn(0)
    other.close()
  }

  const [d, b, f] = columns.map((column) => readColumn(column).values)
  for (let i = 0; i < count; i++) {
    if (d![i] !== i || b![i] !== BigInt(i) || f![i] !== (i % 2 === 0 ? 1 : 0)) {
      checks.equal(`row ${i}`, [d![i], b![i], f![i]], [i, BigInt(i), i % 2 === 0 ? 1 : 0])
      break
    }
  }
  checks.throwIfDifferent()
})
