# Streaming & Appender

## Why Streaming Matters on Mobile

Standard `executeSync()` / `execute()` materialize all rows into memory before returning. For large result sets, this can exhaust mobile device memory. Streaming processes rows in chunks — each chunk is a `QueryResult` with a subset of rows, allowing you to process data incrementally.

## StreamingResult

Create a stream with `db.stream()`:

```ts
const stream = await db.stream('SELECT * FROM large_table')
```

A stream runs one statement. Several statements in one call are an error, because the results of the others would be lost. Use `execute()` for those.

DuckDB prepares up to 1 MB of rows before you ask for them. This library sets that limit, because DuckDB's own is 10 MB, which takes more memory and makes the first chunk slower. `SET streaming_buffer_size` does not change it, because every stream has its own connection.

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `isDone` | `boolean` | Whether all chunks have been consumed |
| `columnCount` | `number` | Number of columns |
| `columnNames` | `string[]` | Column name array |
| `columnTypes` | `string[]` | Column type strings |

### fetchChunk()

Streaming is pull-based: DuckDB hands over the next chunk when you ask for it, so your code sets the pace. Call `fetchChunk()` in a loop, or use [`streamChunks()`](#streamchunks). Returns `undefined` when all rows are consumed.

```ts
const stream = await db.stream('SELECT * FROM large_table')
while (true) {
  const chunk = await stream.fetchChunk()
  if (!chunk) break
  // chunk is a QueryResult — same API as execute() results
  const rows = chunk.toRows()
  processRows(rows)
}
```

### Errors

A query can fail after it has already returned rows. `fetchChunk()` then rejects, `streamChunks()` throws, and `isDone` stays `false`. Treat the rows you received as incomplete. Every later `fetchChunk()` rejects with the same error until you close the stream.

### Closing Early

```ts
stream.close()
// After close, fetchChunk() returns undefined
```

### Named Parameters

```ts
const stream = await db.streamNamed(
  'SELECT * FROM events WHERE type = $type',
  { type: 'click' }
)
```

---

## streamChunks()

Async iterator wrapper over `StreamingResult`. Automatically closes the stream when iteration completes or breaks early.

```ts
import { streamChunks } from 'react-native-duckdb'

const stream = await db.stream('SELECT * FROM large_table')
for await (const chunk of streamChunks(stream)) {
  console.log(chunk.toRows())
}
// stream is auto-closed here
```

Early exit is safe:

```ts
const stream = await db.stream('SELECT * FROM large_table')
for await (const chunk of streamChunks(stream)) {
  if (foundEnough(chunk)) break // stream auto-closes
}
```

### Signature

```ts
function streamChunks(stream: StreamingResult): AsyncIterableIterator<QueryResult>
```

---

## Appender

> **To insert many rows, use `appendRows()`, not `execute()`, `executeSync()` or `executeBatch()`.** DuckDB is built to write many rows at once, and plans every single `INSERT` anew. On a Galaxy Z Fold6, 10,000 rows took about 10 ms with `appendRows()`, and 14 to 34 seconds with one `INSERT` per row.

The Appender is DuckDB's native bulk insert interface. It bypasses the SQL parser and writes directly to DuckDB's column storage.

An appender only adds rows. To update existing rows as well, append to a second table, and then run one `INSERT INTO ... SELECT ... ON CONFLICT ...` from it.

### Creating an Appender

```ts
const appender = db.createAppender('measurements')
```

The target table must already exist. Optionally pass `flushEvery` to auto-flush after every N rows:

```ts
const appender = db.createAppender('measurements', { flushEvery: 10000 })
```

### appendRow()

Appends a single row. Values must match the table's column order and types.

```ts
appender.appendRow([1, 'sensor_a', 23.5, true])
```

### appendRows()

Appends multiple rows at once.

```ts
appender.appendRows([
  [1, 'alice', 95.5],
  [2, 'bob', 87.3],
  [3, 'carol', 91.0],
])
```

### appendColumns()

Appends data in columnar format. Each inner array is one column. All arrays must have the same length.

```ts
appender.appendColumns([
  [1, 2, 3],           // id column
  ['a', 'b', 'c'],     // name column
  [true, false, true],  // flag column
])
```

Throws if column arrays have different lengths.

### flush() and close()

```ts
// Manual flush — makes buffered rows visible to queries
appender.flush()

// Close — flushes remaining rows and releases resources
appender.close()
```

> **Pitfall:** If `flush()` fails (e.g., type mismatch), the appender becomes **permanently invalidated**. Subsequent calls to any method will throw. You must create a new appender to continue.

`close()` throws if the remaining rows cannot be written. An appender that is never closed cannot report this, so always close it, or use [`withAppender()`](#withappender).

### Full Example

```ts
db.executeSync('CREATE TABLE readings (sensor_id INTEGER, value DOUBLE, ts VARCHAR)')

const appender = db.createAppender('readings', { flushEvery: 5000 })

// Bulk insert from a data source
for (const batch of dataSource) {
  appender.appendRows(batch)
}

appender.close()

// Verify
const count = db.executeSync('SELECT count(*) AS n FROM readings')
console.log(count.toRows()[0].n)
```

---

## withAppender()

Convenience wrapper that creates an appender, runs a callback, and auto-closes. If the callback throws, or the last rows cannot be written, the appender is still closed and the error is wrapped in `DuckDBError`.

```ts
import { withAppender } from 'react-native-duckdb'

await withAppender(db, 'users', (appender) => {
  appender.appendRows(userData)
})
```

With options:

```ts
await withAppender(db, 'users', (appender) => {
  appender.appendRows(userData)
}, { flushEvery: 10000 })
```

### Signature

```ts
function withAppender<T>(
  db: Database,
  table: string,
  callback: (appender: Appender) => T | Promise<T>,
  options?: AppenderOptions
): Promise<T>
```

---

## Progress Callbacks

Track progress of long-running async queries. Progress is reported as a percentage (0-100).

### Per-Connection Callback

Set once, fires for all async queries on the connection:

```ts
db.setProgressCallback((pct) => {
  updateProgressBar(pct)
})

await db.execute('SELECT * FROM huge_table')    // fires progress
await db.executeNamed('SELECT ...', { ... })     // also fires progress

db.removeProgressCallback()
```

### Per-Query Callback

Pass `onProgress` in the options parameter. Overrides any per-connection callback for that query.

```ts
const result = await db.execute(
  'SELECT count(*) FROM large_table t1 JOIN large_table t2 ON t1.id = t2.id',
  undefined,
  { onProgress: (pct) => console.log(`${Math.round(pct)}% complete`) }
)
```

### Supported Methods

Progress callbacks fire only on async methods:

| Method | Progress Support |
|--------|-----------------|
| `execute()` | Yes |
| `executeNamed()` | Yes |
| `stream()` | Yes |
| `streamNamed()` | Yes |
| `executeSync()` | No — blocks JS thread |
| `executeSyncNamed()` | No — blocks JS thread |

### Priority

When both per-query and per-connection callbacks are set, the **per-query callback takes priority**.

### DuckDB Settings

DuckDB only knows the progress of a query while its `enable_progress_bar` setting is on, so the library turns it on for every connection. Nothing is printed. There are no progress callbacks if:

- you turn it off with `SET enable_progress_bar = false`, which affects only that connection
- the settings were locked with `lock_configuration` before the connection was opened. That includes the connection that `stream()` opens for itself.
