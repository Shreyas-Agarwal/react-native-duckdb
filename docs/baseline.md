# Baseline

How big, how fast and how slow to build the library is on DuckDB 1.4.4. Later changes, such as the C API port and DuckDB 2.0, are compared with these numbers.

Measured twice on Android:

- **26/12/2026, commit `43c8c08`:** the library as we took it over.
- **27/12/2026, commit `99743fb`:** just before the C API port, after the fixes and the update to React Native 0.89. **The port is compared with these numbers.**

iOS follows once the app builds there ([#12](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/12)).

## Size

From the **Release build** workflow. "All" is the list in `example/package.json`: core_functions, parquet, json, icu, sqlite_scanner, httpfs, fts and vss. "Default" is core_functions and parquet.

Sizes are in MB (1 MB = 1,000,000 bytes), with the size after gzip in brackets. The compressed size is an estimate of the download.

On 26/12/2026:

| | arm64-v8a, all | arm64-v8a, default | x86_64, all | x86_64, default |
|---|---:|---:|---:|---:|
| Example app (APK) | 151.7 (53.3) | 116.0 (40.0) | 159.6 (56.6) | 123.5 (42.8) |
| `libRNDuckDB.so`, our library with DuckDB in it | 62.0 (19.9) | 44.2 (13.2) | 65.8 (21.4) | 47.8 (14.5) |
| `libduckdb.so`, which nothing uses ([#30](https://github.com/Shreyas-Agarwal/react-native-duckdb/issues/30)) | 61.2 (19.7) | 43.3 (13.0) | 64.9 (21.2) | 46.9 (14.3) |

On 27/12/2026:

| | arm64-v8a, all | arm64-v8a, default | x86_64, all | x86_64, default |
|---|---:|---:|---:|---:|
| Example app (APK) | 83.3 (32.5) | 68.6 (26.9) | 86.8 (34.2) | 72.1 (28.4) |
| `libRNDuckDB.so`, our library with DuckDB in it | 50.1 (17.0) | 35.5 (11.4) | 52.9 (18.3) | 38.2 (12.5) |

`libduckdb.so` is no longer in the app.

## Build time

On a standard GitHub runner with 4 cores, one processor type per build.

| Build | Extensions | arm64-v8a | x86_64 |
|---|---|---:|---:|
| Release, nothing cached | all | 23 min 11 s | 23 min 10 s |
| Release, nothing cached | default | 24 min 23 s | 23 min 37 s |
| Debug, compiled code and Gradle cached | all | 3 min 55 s | 3 min 48 s |

The first builds are not precise. An earlier run of the same four took between 17 min 53 s and 22 min 46 s, so the extensions make less difference than the choice of runner. On 27/12/2026 they took between 15 min 27 s and 20 min 53 s.

## Speed

Release build with all extensions, on a Samsung Galaxy Z Fold6 (SM-F956B) with Android 17. The benchmarks ran 3 times in a row. The table shows the middle value, and the lowest and highest.

On 27/12/2026 the phone was charging over USB, unlike in the steps below. Window queries got slower in each of those three rounds, which heat could explain. Take small differences between the two days with care.

| Benchmark | 26/12: middle (ms) | Lowest to highest | 27/12: middle (ms) | Lowest to highest |
|---|---:|---:|---:|---:|
| **Queries on 1 million rows** | | | | |
| Filter and aggregate | 1.9 | 1.9 to 2.0 | 2.1 | 1.8 to 2.1 |
| Group by text | 13.4 | 12.7 to 14.4 | 12.8 | 12.5 to 12.9 |
| Join and group | 5.1 | 5.0 to 5.3 | 4.7 | 4.6 to 5.1 |
| Window | 132.9 | 131.9 to 137.0 | 145.3 | 133.8 to 151.5 |
| Sort, top 100 | 6.3 | 6.2 to 6.5 | 6.3 | 6.3 to 6.4 |
| Scan Parquet | 5.2 | 5.2 to 5.9 | 5.1 | 4.7 to 6.3 |
| **Vector search in 5,000 vectors** | | | | |
| Without an index | 21.4 | 18.7 to 22.4 | 21.5 | 16.9 to 23.3 |
| With an HNSW index | 15.0 | 13.4 to 16.5 | 13.1 | 12.5 to 15.2 |
| **Insert 10,000 rows, one at a time** | | | | |
| `executeSync` | 16,040 | 14,417 to 16,246 | 14,267 | 14,152 to 14,784 |
| `execute` | 23,280 | 23,026 to 24,175 | 20,168 | 19,834 to 20,583 |
| `appendRow` | 14.1 | 13.2 to 16.3 | 12.2 | 11.0 to 13.1 |
| **Insert 10,000 rows, 1,000 at a time** | | | | |
| `executeBatchSync` | 12,224 | 12,053 to 12,677 | 11,075 | 10,918 to 11,242 |
| `executeBatch` | 12,794 | 12,486 to 13,353 | 11,369 | 10,700 to 13,287 |
| `appendRows` | 18.5 | 18.3 to 18.8 | 12.4 | 11.9 to 13.6 |
| **Read 200,000 rows** | | | | |
| `execute`, without converting the rows to JavaScript objects | 40.6 | 38.8 to 50.8 | 35.6 | 34.2 to 39.6 |
| Streaming, with every row converted | 440.8 | 429.3 to 450.1 | 332.6 | 327.9 to 355.5 |

The two ways of reading 200,000 rows cannot be compared with each other, because only one of them includes converting the rows. Compare each with its own later result.

## Reading results

What it costs to read a result into JavaScript, on the same phone on 27/12/2026. The time is the middle of the 3 rounds, with the lowest and highest in brackets.

Memory is what native code allocated, not what JavaScript objects take up. "Peak" is the most in use during the step, and "kept" is what stays in use while the app holds the result. Both are the middle of the 3 rounds.

| | Time (ms) | Peak (MB) | Kept (MB) |
|---|---:|---:|---:|
| **Integers, 500,000 rows** | | | |
| `execute` | 7.6 (6.9 to 12.5) | 20.2 | 16.0 |
| `execute` + `getColumn()` | 10.5 (9.1 to 15.0) | 20.5 | 20.5 |
| `execute` + `toRows()` | 320.1 (303.6 to 323.0) | 100.0 | 16.0 |
| `stream` + `getColumn()` | 115.3 (98.6 to 118.6) | 7.4 | 3.3 |
| **BIGINT with NULLs, 500,000 rows** | | | |
| `execute` | 13.0 (7.6 to 16.5) | 23.3 | 16.0 |
| `execute` + `getColumn()` | 13.3 (10.0 to 14.3) | 23.3 | 20.5 |
| `execute` + `toRows()` | 344.0 (335.3 to 349.9) | 100.0 | 16.0 |
| `stream` + `getColumn()` | 124.7 (79.5 to 145.7) | 7.7 | 3.3 |
| **Repeated text, 500,000 rows** | | | |
| `execute` | 13.4 (13.2 to 20.9) | 27.5 | 16.0 |
| `execute` + `getColumn()` | 87.6 (73.7 to 88.5) | 48.0 | 32.0 |
| `execute` + `toRows()` | 328.2 (324.3 to 354.1) | 100.0 | 16.0 |
| `stream` + `getColumn()` | 163.0 (156.4 to 168.3) | 7.9 | 5.5 |
| **Mixed, 200,000 rows** | | | |
| `execute` | 17.0 (15.9 to 18.5) | 32.8 | 25.6 |
| `execute` + `getColumn()` | 52.6 (46.4 to 54.8) | 40.3 | 36.1 |
| `execute` + `toRows()` | 312.8 (310.5 to 338.5) | 120.0 | 25.6 |
| `stream` + `getColumn()` | 145.2 (96.4 to 166.1) | 10.5 | 8.6 |
| **Timestamps, decimals and UUIDs, 100,000 rows** | | | |
| `execute` | 308.2 (297.8 to 311.6) | 20.3 | 16.0 |
| `execute` + `getColumn()` | 382.9 (363.9 to 396.8) | 41.6 | 32.0 |
| `execute` + `toRows()` | 495.6 (456.9 to 499.2) | 60.0 | 16.0 |
| `stream` + `getColumn()` | 400.8 (397.8 to 418.6) | 11.6 | 5.9 |
| **Nested, 50,000 rows** | | | |
| `execute` | 286.9 (277.6 to 300.0) | 10.5 | 6.1 |
| `execute` + `getColumn()` | 331.3 (325.0 to 350.4) | 16.8 | 12.3 |
| `execute` + `toRows()` | 366.7 (361.1 to 388.9) | 22.3 | 6.1 |
| `stream` + `getColumn()` | 331.3 (321.7 to 344.1) | 7.3 | 6.9 |

`stream` + `getColumn()` reads every column in chunks and does not hold on to them. What it still keeps is probably chunks that were not freed yet.

## Measure again

1. Run the **Release build** workflow with **measure** ticked, so that it builds every variant from scratch. The sizes are in its summary, and the build times in its logs.
2. Install the `example-arm64-v8a-all` app on the same phone. Charge the phone, unplug it, turn off battery saver and close other apps.
3. In the **Tests** tab, tap **Run the benchmarks 3 times and share the results**. This takes about 6 minutes. With a cable connected, the numbers are also in the output of `adb logcat`.

Do not compare numbers from an emulator or a debug build with these.
