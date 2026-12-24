<h1 align="center">react-native-duckdb</h1>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--release-orange.svg" alt="Status: pre-release" />
  <a href="#license"><img src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg" alt="License: MIT OR Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/platform-iOS%20%7C%20Android-lightgrey.svg" alt="Platform" />
  <img src="https://img.shields.io/badge/DuckDB-v1.4.4-FFF100.svg" alt="DuckDB Version" />
</p>

---

The analytical database for React Native. Run OLAP queries, full-text search, and vector similarity search on iOS and Android with native C++ performance via [Nitro Modules](https://nitro.margelo.com/).

- Columnar OLAP engine (not row-based OLTP like SQLite)
- Full-text search with BM25 ranking and 27 language stemmers
- Vector similarity search with HNSW indexing for on-device RAG/AI
- Remote data queries over HTTPS (Parquet, CSV, JSON, Hugging Face datasets)
- Streaming results for large datasets without OOM
- Bulk insert via Appender API
- Columnar typed array access (Float64Array, BigInt64Array)
- 30+ DuckDB types including HUGEINT, DECIMAL, ARRAY, MAP, STRUCT
- Query cancellation, progress callbacks, JSON profiling
- Expo config plugin for managed workflow

## About this fork

This is a maintained fork of [react-native-duckdb](https://github.com/pranshuchittora/react-native-duckdb) by Pranshu Chittora. The original library had its last commit on 22/02/2026 and is built on DuckDB 1.4, whose long-term support ended on 17/11/2026.

The aim of this fork is a binding that keeps up with DuckDB and is proven to work on real devices:

- **DuckDB 2.0 LTS**, built from source.
- **DuckDB's stable C API** instead of its internal C++ API, so future DuckDB upgrades are rebuilds rather than rewrites.
- **CI that builds and tests on Android and iOS**, using the on-device test suite in the example app.
- **Prebuilt native binaries**, so apps don't compile DuckDB from source on every install.
- **A documented support matrix** of iOS, Android, React Native and Nitro versions.

The plan, milestones and open decisions are in the [roadmap](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/25).

### Status

Pre-release. The library code is still the same as upstream 1.0.0 on DuckDB 1.4.4; so far this fork has only changed licensing and repository housekeeping. Nothing from this fork is published to npm yet. It will be published under [a different name](docs/decisions/0005-package-name-and-versions.md); until then, the examples below still use `react-native-duckdb`.

### Supported platforms

To be decided and then tested in CI ([#9](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/9)). Until then, this is what the inherited code declares:

| | Declared today |
|---|---|
| Android | minSdk 24, NDK 27.1.12297006 |
| iOS | React Native's minimum (`min_ios_version_supported`) |
| React Native | 0.76 or newer (example app on 0.82.1) |
| Nitro Modules | 0.33 or newer |
| Expo | SDK 51 or newer (optional) |

### Credit

The library, its API and most of the documentation here are Pranshu Chittora's work. Other forks have fixed problems this fork will learn from; that work is being reviewed in [#7](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/7), and anything adopted will be credited to its authors.

## Installation

This fork is not on npm yet (see [Status](#status)). Once it is published, installation will look like this, with the final package name:

```bash
npm install react-native-duckdb react-native-nitro-modules
```

For iOS, run `pod install` after installation. To work on the library itself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Quick Start

```ts
import { HybridDuckDB } from 'react-native-duckdb'

const db = HybridDuckDB.open(':memory:', {})

db.executeSync('CREATE TABLE users (id INTEGER, name VARCHAR, score DOUBLE)')
db.executeSync("INSERT INTO users VALUES (1, 'Alice', 95.5), (2, 'Bob', 87.3)")

const result = db.executeSync('SELECT * FROM users ORDER BY score DESC')
const rows = result.toRows()
// [{ id: 1, name: 'Alice', score: 95.5 }, { id: 2, name: 'Bob', score: 87.3 }]

db.close()
```

## Features

### Configuration

```ts
const db = HybridDuckDB.open(':memory:', {
  threads: '2',
  memory_limit: '256MB',
  default_order: 'DESC',
})
```

### Async Execution

```ts
const result = await db.execute('SELECT * FROM large_table WHERE category = ?', ['electronics'])
const rows = result.toRows()
```

### Prepared Statements

```ts
const stmt = db.prepare('SELECT * FROM users WHERE age > ?')
stmt.bind([21])
const result = stmt.executeSync()
stmt.finalize()
```

### Named Parameters

```ts
const result = db.executeSyncNamed(
  'SELECT * FROM users WHERE name = $name AND age > $age',
  { $name: 'Alice', $age: 21 }
)
```

### Query Cancellation

```ts
const promise = db.execute('SELECT * FROM generate_series(1, 100000000)')
setTimeout(() => db.cancel(), 50)
```

### Profiling

```ts
db.executeSync("PRAGMA enable_profiling='json'")
db.executeSync('SELECT * FROM large_table ORDER BY score DESC')
const profile = db.getProfilingInfo() // JSON string with timing breakdown
```

### Progress Callbacks

```ts
db.setProgressCallback((percentage) => {
  console.log(`Query progress: ${percentage}%`)
})
const result = await db.execute('SELECT * FROM big_join')
db.removeProgressCallback()
```

### Batch Execution

```ts
const { rowsAffected } = db.executeBatchSync([
  { query: 'INSERT INTO logs VALUES (?, ?)', params: [1, 'start'] },
  { query: 'INSERT INTO logs VALUES (?, ?)', params: [2, 'end'] },
])
```

### Transactions

```ts
import { executeTransaction } from 'react-native-duckdb'

const count = await executeTransaction(db, async (tx) => {
  tx.executeSync('INSERT INTO orders VALUES (1, 99.99)')
  tx.executeSync('UPDATE inventory SET stock = stock - 1 WHERE id = 1')
  return tx.executeSync('SELECT count(*) as n FROM orders').toRows()[0].n
})
// auto-commits on success, auto-rolls-back on error
```

### Multi-Database

```ts
db.attach('/path/to/other.duckdb', 'analytics', { readOnly: true })
const result = db.executeSync('SELECT * FROM analytics.events LIMIT 10')
db.detach('analytics')
```

### Database Paths

```ts
import { DOCUMENTS_PATH, LIBRARY_PATH } from 'react-native-duckdb'

const db = HybridDuckDB.open(`${LIBRARY_PATH}/analytics.duckdb`, {})
// iOS: NSLibraryDirectory (no iCloud backup)
// Android: getFilesDir()
```

See [docs/database-location.md](docs/database-location.md) for all available paths, backup behavior, and platform details.

### Delete Database

```ts
HybridDuckDB.deleteDatabase(`${DOCUMENTS_PATH}/old.duckdb`)
```

## Streaming Large Datasets

Process millions of rows chunk-by-chunk without loading everything into memory.

```ts
import { streamChunks } from 'react-native-duckdb'

const stream = await db.stream('SELECT * FROM large_table')
for await (const chunk of streamChunks(stream)) {
  processChunk(chunk.toRows())
}
```

See [docs/streaming.md](docs/streaming.md) for the Appender API, progress callbacks, and ETL patterns.

## Full-Text Search

BM25-ranked search with 27 language stemmers. Requires the `fts` extension.

```ts
db.executeSync("LOAD 'fts'")
db.executeSync("PRAGMA create_fts_index('docs', 'id', 'title', 'body', stemmer='english')")

const results = db.executeSync(`
  SELECT *, fts_main_docs.match_bm25(id, 'search query') AS score
  FROM docs WHERE score IS NOT NULL ORDER BY score DESC
`)
```

See [docs/fts.md](docs/fts.md) for multi-language stemming, field-specific search, and limitations.

## Vector Similarity Search

HNSW-indexed nearest-neighbor queries for on-device semantic search and RAG. Requires the `vss` extension.

```ts
db.executeSync("LOAD 'vss'")
db.executeSync('CREATE TABLE docs (id INTEGER, vec FLOAT[384])')
db.executeSync("CREATE INDEX idx ON docs USING HNSW (vec) WITH (metric = 'cosine')")

const similar = db.executeSync(`
  SELECT id, array_cosine_distance(vec, $query::FLOAT[384]) AS distance
  FROM docs ORDER BY distance LIMIT 10
`)
```

See [docs/vss.md](docs/vss.md) for distance metrics, use cases, and HNSW tuning.

## Extensions

Extensions are statically linked at build time. Configure in `package.json` (bare) or `app.json` (Expo):

```json
{
  "react-native-duckdb": {
    "build": {
      "extensions": ["core_functions", "parquet", "json"]
    }
  }
}
```

| Extension | Description |
|-----------|-------------|
| `core_functions` | Essential SQL functions (sum, avg, uuid, etc.) — **recommended** |
| `parquet` | Apache Parquet file format |
| `json` | JSON file format |
| `httpfs` | Remote file access over HTTPS |
| `fts` | BM25 full-text search |
| `vss` | HNSW vector similarity search |
| `sqlite_scanner` | Read SQLite databases |
| `icu` | Unicode collation and locale |
| `delta` | Delta Lake table format |
| `autocomplete` | SQL autocomplete |
| `tpch` / `tpcds` | Benchmark data generators |

See [docs/extensions.md](docs/extensions.md) for configuration details and per-extension guides.

**Expo:** Add to `app.json` plugins:

```json
["react-native-duckdb", { "extensions": ["core_functions", "parquet"] }]
```

See [docs/expo.md](docs/expo.md) for the full Expo guide.

## How It Compares

react-native-duckdb is an **OLAP** (Online Analytical Processing) database — optimized for analytical queries over large datasets. The libraries below are **OLTP** (Online Transaction Processing) databases — optimized for many small read/write transactions typical in app state management.

These are complementary paradigms. Use SQLite-based libraries for your app's transactional data (users, settings, state). Use DuckDB for analytics, search, and data processing.

| Feature | react-native-duckdb | nitro-sqlite | op-sqlite | WatermelonDB |
|---------|---------------------|--------------|-----------|--------------|
| **Engine** | DuckDB (columnar OLAP) | SQLite (row OLTP) | SQLite (row OLTP) | SQLite (row OLTP) |
| **Native bridge** | Nitro Modules (JSI) | Nitro Modules (JSI) | JSI | JSI |
| **Parquet/CSV/JSON file queries** | Yes | No | No | No |
| **Remote data (HTTPS)** | Yes (httpfs) | No | No | No |
| **Full-text search** | BM25 with 27 stemmers | FTS5 (compile flag) | FTS5 (compile flag) | No |
| **Vector search (HNSW)** | Yes | No | sqlite-vec plugin | No |
| **Columnar typed arrays** | Yes (Float64Array, etc.) | No | No | No |
| **Streaming results** | Yes (chunk-by-chunk) | No | No | No |
| **Bulk insert (Appender)** | Yes | No | No | Batch insert |
| **Query progress callbacks** | Yes | No | No | No |
| **Reactive queries** | No | No | Yes | Yes |
| **ORM / Model layer** | No (raw SQL) | TypeORM compatible | TypeORM compatible | Built-in |
| **Sync protocol** | No | No | No | Built-in |
| **Encryption** | No | No | SQLCipher | No |
| **Expo plugin** | Yes | No | No | No |

## Documentation

| Guide | Description |
|-------|-------------|
| [API Reference](docs/API.md) | Complete API surface — every method, property, and type |
| [Extensions](docs/extensions.md) | Configuration, available extensions, per-extension usage |
| [Streaming & Appender](docs/streaming.md) | Chunk-by-chunk processing, bulk insert, ETL patterns |
| [Type System](docs/types.md) | DuckDB → JavaScript type mapping for all 30+ types |
| [Transactions](docs/transactions.md) | ACID transactions, batch execution, multi-database |
| [Database Location](docs/database-location.md) | Storage paths, iCloud/Auto Backup, platform defaults |
| [Full-Text Search](docs/fts.md) | BM25 indexing, stemmers, field search, limitations |
| [Vector Search](docs/vss.md) | HNSW indexes, distance metrics, RAG patterns |
| [Remote Data](docs/remote-data.md) | httpfs, Hugging Face datasets, S3, TLS config |
| [Expo Setup](docs/expo.md) | Config plugin, extension flow, migration guide |
| [Bare Workflow](docs/bare-workflow.md) | iOS/Android setup without Expo |

## License

The original library by Pranshu Chittora is licensed under the [MIT License](LICENSE-MIT).

Work in this fork, maintained by Shreyas Agarwal, is licensed under either of

- [Apache License, Version 2.0](LICENSE-APACHE)
- [MIT License](LICENSE-MIT)

at your option. Taking the MIT option covers the whole library; with the Apache-2.0 option, the original code stays under MIT, whose notice is kept in `LICENSE-MIT`.

### Contribution

Unless you explicitly state otherwise, any contribution you intentionally submit for inclusion in this project, as defined in the Apache-2.0 license, is dual-licensed as above, without any additional terms or conditions.

---

DuckDB is a trademark of the DuckDB Foundation. This is an independent project, not affiliated with or endorsed by the Foundation.

<sub>Inspired by [react-native-nitro-sqlite](https://github.com/margelo/react-native-nitro-sqlite) and [op-sqlite](https://github.com/OP-Engineering/op-sqlite). Built with [DuckDB](https://duckdb.org) and [Nitro Modules](https://nitro.margelo.com). See [RELEASE.md](RELEASE.md) for the state of releases.</sub>
