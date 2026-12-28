// SQL that DuckDB 2.0 treats differently from 1.4, or runs with new code. The expected values for time
// zones and sorting are the same in 1.4.4, unless a comment says otherwise. See docs/upgrading-duckdb.md.
import { TestRegistry } from '../testing/TestRegistry'
import { Checks, errorFrom } from '../testing/expect'
import { HybridDuckDB } from 'react-native-duckdb'
import type { Database } from 'react-native-duckdb'

const registerTest = (name: string, run: (db: Database, checks: Checks) => Promise<void> | void) =>
  TestRegistry.registerTest('SQL Behaviour', name, async () => {
    const db = HybridDuckDB.open(':memory:', {})
    const checks = new Checks()
    try {
      await run(db, checks)
    } finally {
      db.close()
    }
    checks.throwIfDifferent()
  })

const valueOf = (db: Database, expression: string) =>
  db.executeSync(`SELECT ${expression} AS value`).toRows()[0].value

registerTest('Lambdas', async (db, checks) => {
  const list = (sql: string) => valueOf(db, `(${sql})::VARCHAR`)
  checks.equal('transform', list('list_transform([1, 2, 3], lambda x: x + 1)'), '[2, 3, 4]')
  checks.equal('filter', list('list_filter([1, 2, 3], lambda x, i: x > 1 AND i < 3)'), '[2]')
  const error = await errorFrom(() => list('list_transform([1, 2, 3], x -> x + 1)'))
  checks.equal('arrow', error.includes('Deprecated lambda arrow'), true)
  checks.equal('JSON arrow', list(`'{"a": 5}'::JSON -> 'a'`), '5')
})

registerTest('Time zones', (db, checks) => {
  const cases: [string, string, string][] = [
    ['Europe/Zurich', "'2024-01-15 12:00:00+00'", '2024-01-15 13:00:00+01'],
    ['Europe/Zurich', "'2024-07-15 12:00:00+00'", '2024-07-15 14:00:00+02'],
    // The clocks skip this time, and pass the next one twice.
    ['Europe/Zurich', "'2024-03-31 02:30:00'", '2024-03-31 03:30:00+02'],
    ['Europe/Zurich', "'2024-10-27 02:30:00'", '2024-10-27 02:30:00+01'],
    // 1.4.4 leaves out the seconds of the offset.
    ['Europe/Zurich', "'1890-01-01 12:00:00+00'", '1890-01-01 12:29:46+00:29:46'],
    ['America/New_York', "'2024-07-15 12:00:00+00'", '2024-07-15 08:00:00-04'],
    ['Asia/Kolkata', "'2024-07-15 12:00:00+00'", '2024-07-15 17:30:00+05:30'],
    ['Australia/Lord_Howe', "'2024-07-15 12:00:00+00'", '2024-07-15 22:30:00+10:30'],
    ['Pacific/Apia', "'2024-01-15 12:00:00+00'", '2024-01-16 01:00:00+13'],
  ]
  for (const [zone, time, expected] of cases) {
    db.executeSync(`SET TimeZone = '${zone}'`)
    checks.equal(`${time} in ${zone}`, valueOf(db, `(${time}::TIMESTAMPTZ)::VARCHAR`), expected)
  }

  db.executeSync("SET TimeZone = 'Europe/Zurich'")
  const noon = "TIMESTAMPTZ '2024-03-30 12:00:00+00'"
  const text = (expression: string) => valueOf(db, `(${expression})::VARCHAR`)
  checks.equal('one day later', text(`${noon} + INTERVAL 1 DAY`), '2024-03-31 13:00:00+02')
  checks.equal('24 hours later', text(`${noon} + INTERVAL 24 HOUR`), '2024-03-31 14:00:00+02')
  checks.equal('start of the day', text(`date_trunc('day', ${noon})`), '2024-03-30 00:00:00+01')
  checks.equal(
    'time elsewhere',
    text(`${noon} AT TIME ZONE 'America/New_York'`),
    '2024-03-30 08:00:00'
  )
})

registerTest('Sorting by language', (db, checks) => {
  db.executeSync('CREATE TABLE words (word VARCHAR)')
  const words = ['Zürich', 'Zug', 'zebra', 'Äpfel', 'Apfel', 'apfel', 'Öl', 'Oz', 'cote', 'côte']
  words.push('coté', 'chata', 'Čapek', 'cz', 'ñu', 'nz')
  for (const word of words) db.executeSync('INSERT INTO words VALUES (?)', [word])

  const expected = {
    de: 'apfel Apfel Äpfel Čapek chata cote coté côte cz ñu nz Öl Oz zebra Zug Zürich',
    sv: 'apfel Apfel Čapek chata cote coté cz côte ñu nz Oz zebra Zug Zürich Äpfel Öl',
    cs: 'apfel Apfel Äpfel cote coté côte cz Čapek chata ñu nz Öl Oz zebra Zug Zürich',
    es: 'apfel Apfel Äpfel Čapek chata cote coté côte cz nz ñu Öl Oz zebra Zug Zürich',
    fr_CA: 'apfel Apfel Äpfel Čapek chata cote côte coté cz ñu nz Öl Oz zebra Zug Zürich',
  }
  for (const [language, order] of Object.entries(expected)) {
    const sql = `SELECT string_agg(word, ' ' ORDER BY word COLLATE ${language}) AS value FROM words`
    checks.equal(language, db.executeSync(sql).toRows()[0].value, order)
  }
})
