# Baseline

How big, how fast and how slow to build the library was on DuckDB 1.4.4, before we changed the native code. Later changes, such as the C API port and DuckDB 2.0, are compared with these numbers.

Measured on 26/12/2026 at commit `43c8c08`. iOS follows once the app builds there ([#12](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/12)).

## Size

From the **Release build** workflow. "All" is the list in `example/package.json`: core_functions, parquet, json, icu, sqlite_scanner, httpfs, fts and vss. "Default" is core_functions and parquet.

Sizes are in MB (1 MB = 1,000,000 bytes), with the size after gzip in brackets. The compressed size is an estimate of the download.

| | arm64-v8a, all | arm64-v8a, default | x86_64, all | x86_64, default |
|---|---:|---:|---:|---:|
| Example app (APK) | 151.7 (53.3) | 116.0 (40.0) | 159.6 (56.6) | 123.5 (42.8) |
| `libRNDuckDB.so`, our library with DuckDB in it | 62.0 (19.9) | 44.2 (13.2) | 65.8 (21.4) | 47.8 (14.5) |
| `libduckdb.so`, which nothing uses ([#30](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/30)) | 61.2 (19.7) | 43.3 (13.0) | 64.9 (21.2) | 46.9 (14.3) |

## Build time

On a standard GitHub runner with 4 cores, one processor type per build.

| Build | Extensions | arm64-v8a | x86_64 |
|---|---|---:|---:|
| Release, nothing cached | all | 23 min 11 s | 23 min 10 s |
| Release, nothing cached | default | 24 min 23 s | 23 min 37 s |
| Debug, compiled code and Gradle cached | all | 3 min 55 s | 3 min 48 s |

The first builds are not precise. An earlier run of the same four took between 17 min 53 s and 22 min 46 s, so the extensions make less difference than the choice of runner.

## Speed

Release build with all extensions, on a Samsung Galaxy Z Fold6 (SM-F956B) with Android 17. The benchmarks ran 3 times in a row. The table shows the middle value, and the lowest and highest.

| Benchmark | Middle (ms) | Lowest to highest (ms) |
|---|---:|---:|
| **Queries on 1 million rows** | | |
| Filter and aggregate | 1.9 | 1.9 to 2.0 |
| Group by text | 13.4 | 12.7 to 14.4 |
| Join and group | 5.1 | 5.0 to 5.3 |
| Window | 132.9 | 131.9 to 137.0 |
| Sort, top 100 | 6.3 | 6.2 to 6.5 |
| Scan Parquet | 5.2 | 5.2 to 5.9 |
| **Vector search in 5,000 vectors** | | |
| Without an index | 21.4 | 18.7 to 22.4 |
| With an HNSW index | 15.0 | 13.4 to 16.5 |
| **Insert 10,000 rows, one at a time** | | |
| `executeSync` | 16,040 | 14,417 to 16,246 |
| `execute` | 23,280 | 23,026 to 24,175 |
| `appendRow` | 14.1 | 13.2 to 16.3 |
| **Insert 10,000 rows, 1,000 at a time** | | |
| `executeBatchSync` | 12,224 | 12,053 to 12,677 |
| `executeBatch` | 12,794 | 12,486 to 13,353 |
| `appendRows` | 18.5 | 18.3 to 18.8 |
| **Read 200,000 rows** | | |
| `execute`, without converting the rows to JavaScript objects | 40.6 | 38.8 to 50.8 |
| Streaming, with every row converted | 440.8 | 429.3 to 450.1 |

The two ways of reading 200,000 rows cannot be compared with each other, because only one of them includes converting the rows. Compare each with its own later result.

## Measure again

1. Run the **Release build** workflow with **measure** ticked, so that it builds every variant from scratch. The sizes are in its summary, and the build times in its logs.
2. Install the `example-arm64-v8a-all` app on the same phone. Charge the phone, unplug it, turn off battery saver and close other apps.
3. In the **Tests** tab, tap **Run the benchmarks 3 times and share the results**.

Do not compare numbers from an emulator or a debug build with these.
