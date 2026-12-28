# Zugvogel Documentation

## Guides

| Guide | Description |
|-------|-------------|
| [Extensions](extensions.md) | Statically linked extensions, configuration, file queries, full-text search, vector search, and httpfs |
| [Streaming & Appender](streaming.md) | Chunk-based streaming, async iteration, bulk inserts with Appender, and progress callbacks |
| [Type System](types.md) | DuckDB-to-JavaScript type mapping, columnar access, parameter binding, and edge cases |
| [Transactions & Batch](transactions.md) | Transaction execution, wrapped databases, batch commands, multi-connection, and attach/detach |
| [Database Location](database-location.md) | Storage paths, iCloud/Auto Backup, platform defaults |
| [Migrating from react-native-duckdb](migrating.md) | Moving an app from the original library, 1.0.0, to Zugvogel |
| [Upgrading from DuckDB 1.x](upgrading-duckdb.md) | Database files from older versions, and SQL that works differently in 2.0 |
| [Full-Text Search](fts.md) | BM25 indexing, 27 language stemmers, field-specific search, and limitations |
| [Vector Search](vss.md) | HNSW indexes, distance metrics, on-device RAG patterns |
| [Remote Data](remote-data.md) | httpfs extension, Hugging Face datasets, S3, TLS configuration |

## Reference

| Document | Description |
|----------|-------------|
| [API Reference](API.md) | Complete API surface — every method, property, and type definition |
| [Expo Config Plugin](expo.md) | Expo managed workflow setup, internal architecture, migration, and troubleshooting |
| [Bare Workflow](bare-workflow.md) | iOS/Android setup without Expo |
| [How the system fits together](architecture.md) | Diagrams of the parts, the build, the tests, and every version and where it is set |
| [Baseline](baseline.md) | Size, build time and speed on DuckDB 1.4.4, to compare later changes with |
| [Prebuilt DuckDB](prebuilt.md) | How the compiled files are made, published and checked |
| [Decision Records](decisions/README.md) | Why the project is built the way it is |
