# Baseline

How big, how fast and how slow to build the library is on DuckDB 1.4.4. Later changes, such as the C API port and DuckDB 2.0, are compared with these numbers.

Measured three times on Android:

- **26/12/2026, commit `43c8c08`:** the library as we took it over.
- **27/12/2026, commit `99743fb`:** just before the C API port, after the fixes and the update to React Native 0.89. **The port is compared with these numbers.**
- **28/12/2026, commit `abad23f`:** after the C API port, once with the phone charging and once unplugged.

**What the port changed:** reading results is faster and needs less memory, most of all with `toRows()` and for nested values. The size of the app is practically the same. One thing got slower, [`execute` for text](#what-got-slower).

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

On 28/12/2026, after the C API port:

| | arm64-v8a, all | arm64-v8a, default | x86_64, all | x86_64, default |
|---|---:|---:|---:|---:|
| Example app (APK) | 83.4 (32.5) | 68.7 (26.9) | 87.0 (34.2) | 72.2 (28.4) |
| `libRNDuckDB.so`, our library with DuckDB in it | 50.2 (17.0) | 35.5 (11.4) | 53.0 (18.3) | 38.3 (12.5) |

The port adds about 0.1 MB, and nothing worth mentioning to the download.

## Build time

On a standard GitHub runner with 4 cores, one processor type per build.

| Build | Extensions | arm64-v8a | x86_64 |
|---|---|---:|---:|
| Release, nothing cached | all | 23 min 11 s | 23 min 10 s |
| Release, nothing cached | default | 24 min 23 s | 23 min 37 s |
| Debug, compiled code and Gradle cached | all | 3 min 55 s | 3 min 48 s |

The first builds are not precise. An earlier run of the same four took between 17 min 53 s and 22 min 46 s, so the extensions make less difference than the choice of runner. On 27/12/2026 they took between 15 min 27 s and 20 min 53 s, and on 28/12/2026 between 17 min 54 s and 23 min 34 s.

## Speed

Release build with all extensions, on a Samsung Galaxy Z Fold6 (SM-F956B) with Android 17. The benchmarks ran 3 times in a row. The table shows the middle value, with the lowest and highest in brackets.

The phone was unplugged on 26/12/2026 and charging over USB on 27/12/2026, just before the port. So on 28/12/2026 the benchmarks ran both ways. **Compare the two charging columns to see what the port changed**, and use the unplugged column for later runs that follow the steps below.

Charging makes less difference than we expected: most results were up to 20% slower than unplugged, and some faster. Queries that run almost entirely inside DuckDB, the first group, were 14 to 23% faster after the port with the phone charging both times. We do not know why, because the port hardly touches them, so do not count that as a gain of the port. Several rounds overlap with those of the day before.

| Benchmark | 26/12, unplugged (ms) | 27/12, charging (ms) | After the port, 28/12, charging (ms) | After the port, 28/12, unplugged (ms) |
|---|---:|---:|---:|---:|
| **Queries on 1 million rows** | | | | |
| Filter and aggregate | 1.9 (1.9 to 2.0) | 2.1 (1.8 to 2.1) | 1.8 (1.6 to 2.1) | 1.3 (1.3 to 1.4) |
| Group by text | 13.4 (12.7 to 14.4) | 12.8 (12.5 to 12.9) | 10.8 (9.4 to 13.6) | 9.7 (9.6 to 9.8) |
| Join and group | 5.1 (5.0 to 5.3) | 4.7 (4.6 to 5.1) | 4.0 (3.7 to 5.0) | 3.8 (3.5 to 3.9) |
| Window | 132.9 (131.9 to 137.0) | 145.3 (133.8 to 151.5) | 111.9 (107.8 to 139.3) | 114.1 (108.8 to 144.2) |
| Sort, top 100 | 6.3 (6.2 to 6.5) | 6.3 (6.3 to 6.4) | 5.3 (4.4 to 6.3) | 4.8 (4.7 to 5.1) |
| Scan Parquet | 5.2 (5.2 to 5.9) | 5.1 (4.7 to 6.3) | 4.2 (4.1 to 5.3) | 4.6 (4.4 to 4.9) |
| **Vector search in 5,000 vectors** | | | | |
| Without an index | 21.4 (18.7 to 22.4) | 21.5 (16.9 to 23.3) | 16.5 (15.8 to 22.4) | 14.7 (12.8 to 15.1) |
| With an HNSW index | 15.0 (13.4 to 16.5) | 13.1 (12.5 to 15.2) | 13.0 (11.9 to 16.4) | 11.0 (10.9 to 12.9) |
| **Insert 10,000 rows, one at a time** | | | | |
| `executeSync` | 16,040 (14,417 to 16,246) | 14,267 (14,152 to 14,784) | 11,032 (10,324 to 12,077) | 10,674 (10,514 to 10,960) |
| `execute` | 23,280 (23,026 to 24,175) | 20,168 (19,834 to 20,583) | 19,026 (18,918 to 19,600) | 19,822 (19,199 to 20,150) |
| `appendRow` | 14.1 (13.2 to 16.3) | 12.2 (11.0 to 13.1) | 9.6 (8.4 to 9.9) | 8.0 (7.8 to 8.6) |
| **Insert 10,000 rows, 1,000 at a time** | | | | |
| `executeBatchSync` | 12,224 (12,053 to 12,677) | 11,075 (10,918 to 11,242) | 9,896 (8,674 to 10,309) | 8,441 (8,412 to 8,892) |
| `executeBatch` | 12,794 (12,486 to 13,353) | 11,369 (10,700 to 13,287) | 9,159 (8,475 to 10,427) | 8,841 (8,825 to 9,345) |
| `appendRows` | 18.5 (18.3 to 18.8) | 12.4 (11.9 to 13.6) | 9.1 (9.1 to 10.4) | 8.8 (8.2 to 9.5) |
| **Read 200,000 rows** | | | | |
| `execute`, without converting the rows to JavaScript objects | 40.6 (38.8 to 50.8) | 35.6 (34.2 to 39.6) | 23.7 (22.8 to 26.9) | 22.8 (20.7 to 38.0) |
| Streaming, with every row converted | 440.8 (429.3 to 450.1) | 332.6 (327.9 to 355.5) | 129.2 (117.4 to 149.8) | 118.8 (87.5 to 156.7) |

The two ways of reading 200,000 rows cannot be compared with each other, because only one of them includes converting the rows. Compare each with its own later result.

## Reading results

What it costs to read a result into JavaScript, on the same phone, before the C API port (27/12/2026, charging) and after it (28/12/2026, charging and unplugged). The time is the middle of the 3 rounds, with the lowest and highest in brackets.

Memory is what native code allocated, not what JavaScript objects take up. "Peak" is the most in use during the step, and "kept" is what stays in use while the app holds the result. Both are the middle of the 3 rounds. For 28/12 they are from the unplugged run, and the charging run was within about 1 MB of them.

| | Time (ms), 27/12 | Time (ms), 28/12, charging | Time (ms), 28/12, unplugged | Peak (MB), 27/12 | 28/12 | Kept (MB), 27/12 | 28/12 |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Integers, 500,000 rows** | | | | | | | |
| `execute` | 7.6 (6.9 to 12.5) | 7.2 (5.5 to 7.9) | 6.7 (5.3 to 8.1) | 20.2 | 8.6 | 16.0 | 2.5 |
| `execute` + `getColumn()` | 10.5 (9.1 to 15.0) | 6.5 (6.1 to 8.4) | 6.4 (2.8 to 7.3) | 20.5 | 8.9 | 20.5 | 2.5 |
| `execute` + `toRows()` | 320.1 (303.6 to 323.0) | 104.8 (96.4 to 111.1) | 88.4 (86.5 to 91.6) | 100.0 | 9.1 | 16.0 | 2.5 |
| `stream` + `getColumn()` | 115.3 (98.6 to 118.6) | 68.4 (57.4 to 86.6) | 65.6 (53.4 to 76.2) | 7.4 | 2.2 | 3.3 | 1.5 |
| **BIGINT with NULLs, 500,000 rows** | | | | | | | |
| `execute` | 13.0 (7.6 to 16.5) | 12.6 (10.2 to 14.9) | 11.7 (10.3 to 14.1) | 23.3 | 16.1 | 16.0 | 4.5 |
| `execute` + `getColumn()` | 13.3 (10.0 to 14.3) | 11.4 (9.7 to 11.6) | 9.5 (9.3 to 10.3) | 23.3 | 15.1 | 20.5 | 4.5 |
| `execute` + `toRows()` | 344.0 (335.3 to 349.9) | 121.2 (108.7 to 140.4) | 110.0 (105.5 to 111.8) | 100.0 | 15.9 | 16.0 | 4.5 |
| `stream` + `getColumn()` | 124.7 (79.5 to 145.7) | 107.1 (86.6 to 111.5) | 72.8 (61.5 to 92.4) | 7.7 | 2.8 | 3.3 | 1.4 |
| **Repeated text, 500,000 rows** | | | | | | | |
| `execute` | 13.4 (13.2 to 20.9) | 23.6 (18.9 to 23.6) | 19.8 (16.7 to 19.8) | 27.5 | 21.8 | 16.0 | 6.3 |
| `execute` + `getColumn()` | 87.6 (73.7 to 88.5) | 79.3 (68.5 to 88.2) | 70.6 (69.6 to 73.6) | 48.0 | 22.3 | 32.0 | 6.3 |
| `execute` + `toRows()` | 328.2 (324.3 to 354.1) | 129.9 (119.8 to 134.3) | 115.6 (113.8 to 117.5) | 100.0 | 22.7 | 16.0 | 6.3 |
| `stream` + `getColumn()` | 163.0 (156.4 to 168.3) | 119.0 (110.1 to 139.0) | 112.3 (106.7 to 113.7) | 7.9 | 2.8 | 5.5 | 0.7 |
| **Mixed, 200,000 rows** | | | | | | | |
| `execute` | 17.0 (15.9 to 18.5) | 13.5 (12.5 to 17.8) | 14.9 (13.2 to 15.0) | 32.8 | 17.4 | 25.6 | 6.5 |
| `execute` + `getColumn()` | 52.6 (46.4 to 54.8) | 43.4 (38.2 to 49.5) | 39.7 (38.1 to 41.9) | 40.3 | 17.8 | 36.1 | 6.5 |
| `execute` + `toRows()` | 312.8 (310.5 to 338.5) | 98.0 (94.6 to 107.4) | 92.9 (92.3 to 95.2) | 120.0 | 17.7 | 25.6 | 6.5 |
| `stream` + `getColumn()` | 145.2 (96.4 to 166.1) | 59.2 (58.1 to 61.0) | 53.6 (51.5 to 61.4) | 10.5 | 2.9 | 8.6 | 2.1 |
| **Timestamps, decimals and UUIDs, 100,000 rows** | | | | | | | |
| `execute` | 308.2 (297.8 to 311.6) | 151.8 (139.5 to 159.3) | 136.5 (126.7 to 138.8) | 20.3 | 16.1 | 16.0 | 7.7 |
| `execute` + `getColumn()` | 382.9 (363.9 to 396.8) | 213.6 (201.4 to 226.0) | 189.7 (171.1 to 193.0) | 41.6 | 17.3 | 32.0 | 7.7 |
| `execute` + `toRows()` | 495.6 (456.9 to 499.2) | 203.0 (190.6 to 214.3) | 177.2 (174.9 to 181.5) | 60.0 | 16.3 | 16.0 | 7.7 |
| `stream` + `getColumn()` | 400.8 (397.8 to 418.6) | 380.9 (216.5 to 393.7) | 370.4 (339.0 to 376.5) | 11.6 | 3.8 | 5.9 | 3.3 |
| **Nested, 50,000 rows** | | | | | | | |
| `execute` | 286.9 (277.6 to 300.0) | 22.6 (21.0 to 24.0) | 18.8 (14.4 to 21.6) | 10.5 | 8.9 | 6.1 | 3.1 |
| `execute` + `getColumn()` | 331.3 (325.0 to 350.4) | 46.3 (40.3 to 51.9) | 39.2 (34.0 to 42.8) | 16.8 | 9.0 | 12.3 | 3.1 |
| `execute` + `toRows()` | 366.7 (361.1 to 388.9) | 43.2 (40.8 to 47.5) | 36.9 (33.0 to 40.7) | 22.3 | 9.1 | 6.1 | 3.1 |
| `stream` + `getColumn()` | 331.3 (321.7 to 344.1) | 67.4 (59.9 to 75.8) | 76.3 (50.3 to 97.4) | 7.3 | 2.8 | 6.9 | 0.7 |

`stream` + `getColumn()` reads every column in chunks and does not hold on to them. What it still keeps is probably chunks that were not freed yet.

### What got slower

`execute` for 500,000 repeated texts took 23.6 ms instead of 13.4 with the phone charging both times, and 19.8 ms unplugged. We looked further with DuckDB 1.4.4 on a Linux computer, and timed only the step that copies the rows out of DuckDB, with our code of today and a small program that does it the old way:

| 500,000 texts | Before the port (ms) | After (ms) |
|---|---:|---:|
| Short, such as `line 42` | 6.0 | 5.1 |
| Longer, such as `a longer line of text number 42` | 13.3 | 21.1 |

- **Longer text really is slower to copy.** The cause is an extra copy inside DuckDB. The old code read the text where DuckDB had it. `duckdb_fetch_chunk` copies it first, so that a chunk can outlive the result, and then our code copies it again. The extra copy takes 7.9 ms for the longer texts and 1.6 ms for the short ones, and almost nothing without it. The C API v1 has no way to turn it off.
- **Every text takes calls into DuckDB** for its length and its bytes. Without them, copying was about 1 ms faster in both cases.
- **In the benchmark on the phone, reading the text as well is still faster than before**, as the rows for `getColumn()` and `toRows()` show, because later steps no longer handle each text as an object of its own.

## Measure again

1. Run the **Release build** workflow with **measure** ticked, so that it builds every variant from scratch. The sizes are in its summary, and the build times in its logs.
2. Install the `example-arm64-v8a-all` app on the same phone. Charge the phone, unplug it, turn off battery saver and close other apps.
3. In the **Tests** tab, tap **Run the benchmarks 3 times and share the results**. This takes about 6 minutes. With a cable connected, the numbers are also in the output of `adb logcat`.

Do not compare numbers from an emulator or a debug build with these.
