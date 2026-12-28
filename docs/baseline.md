# Baseline

How big, how fast and how slow to build the library is. The first numbers are from DuckDB 1.4.4, and later changes are compared with them: the C API port, and [DuckDB 2.0.1](#duckdb-201).

Measured on Android:

- **26/12/2026, commit `43c8c08`:** the library as we took it over.
- **27/12/2026, commit `99743fb`:** just before the C API port, after the fixes and the update to React Native 0.89. **The port is compared with these numbers.**
- **28/12/2026, commit `abad23f`:** after the C API port, once with the phone charging and once unplugged.
- **28/12/2026, commit `55f5fbc`:** with [DuckDB 2.0.1](#duckdb-201), with the phone charging. All other sections are about 1.4.4.

**What the port changed:** reading results is faster and needs less memory, most of all with `toRows()` and for nested values. The size of the app is practically the same. One thing got slower, [`execute` for text](#what-got-slower).

iOS follows once the app builds there ([#12](https://github.com/Shreyas-Agarwal/zugvogel/issues/12)).

## Size

From the **Release build** workflow. "All" is the list in `example/package.json`: core_functions, parquet, json, icu, sqlite_scanner, httpfs, fts and vss. "Default" is core_functions and parquet.

The example app in these tables was also our demo. The demo is now [an app of its own](https://github.com/Shreyas-Agarwal/querfold), so the app here got smaller. The sizes of `libRNDuckDB.so` can still be compared.

Sizes are in MB (1 MB = 1,000,000 bytes), with the size after gzip in brackets. The compressed size is an estimate of the download.

On 26/12/2026:

| | arm64-v8a, all | arm64-v8a, default | x86_64, all | x86_64, default |
|---|---:|---:|---:|---:|
| Example app (APK) | 151.7 (53.3) | 116.0 (40.0) | 159.6 (56.6) | 123.5 (42.8) |
| `libRNDuckDB.so`, our library with DuckDB in it | 62.0 (19.9) | 44.2 (13.2) | 65.8 (21.4) | 47.8 (14.5) |
| `libduckdb.so`, which nothing uses ([#30](https://github.com/Shreyas-Agarwal/zugvogel/issues/30)) | 61.2 (19.7) | 43.3 (13.0) | 64.9 (21.2) | 46.9 (14.3) |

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

With DuckDB downloaded [already compiled](prebuilt.md), a debug build for **both** processor types together took 6 min 34 s on 28/12/2026, with all extensions and Gradle cached. Our own C++ code was still compiled, and took about 1 minute of it. Most of the rest was the app and its other native libraries.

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

## DuckDB 2.0.1

Measured on 28/12/2026, commit `55f5fbc`, on the same phone and compared with the library after the C API port, which still had DuckDB 1.4.4. The phone was charging both times.

- **Reading results is about as fast as before**, 6% faster on average. Compared with the library before the port it is 2.2 times as fast, and almost all of that comes from the port.
- **One `INSERT` per row takes 46 to 76% longer.** `appendRows()` is not slower. See [below](#why-inserts-got-slower).
- **The join got slower**, from 4.0 to 5.7 ms, and the window query faster, from 111.9 to 93.2 ms. We have not looked into why.
- **The app got bigger**, by 13 to 16 MB, or 5 to 6 MB compressed.

### Size with 2.0.1

In MB, with the size after gzip in brackets, as above.

| | arm64-v8a, all | arm64-v8a, default | x86_64, all | x86_64, default |
|---|---:|---:|---:|---:|
| Example app (APK) | 96.8 (37.6) | 84.5 (32.5) | 101.0 (39.7) | 88.6 (34.4) |
| `libRNDuckDB.so`, our library with DuckDB in it | 63.6 (22.1) | 51.3 (17.0) | 67.1 (23.8) | 54.7 (18.6) |

CI fails if `libRNDuckDB.so` with all extensions gets bigger than 66.8 MB on arm64-v8a or 70.5 MB on x86_64, about 5% above these sizes. The limits are in `.github/workflows/android.yml`.

Building these from scratch took between 21 min 11 s and 24 min 51 s.

### Speed with 2.0.1

| Benchmark | 1.4.4, after the port (ms) | 2.0.1 (ms) |
|---|---:|---:|
| **Queries on 1 million rows** | | |
| Filter and aggregate | 1.8 (1.6 to 2.1) | 2.0 (1.9 to 2.0) |
| Group by text | 10.8 (9.4 to 13.6) | 10.8 (10.7 to 10.9) |
| Join and group | 4.0 (3.7 to 5.0) | 5.7 (5.4 to 5.8) |
| Window | 111.9 (107.8 to 139.3) | 93.2 (91.2 to 94.8) |
| Sort, top 100 | 5.3 (4.4 to 6.3) | 6.1 (5.8 to 6.6) |
| Scan Parquet | 4.2 (4.1 to 5.3) | 5.4 (4.9 to 5.5) |
| **Vector search in 5,000 vectors** | | |
| Without an index | 16.5 (15.8 to 22.4) | 16.7 (13.3 to 19.7) |
| With an HNSW index | 13.0 (11.9 to 16.4) | 10.7 (9.9 to 11.2) |
| **Insert 10,000 rows, one at a time** | | |
| `executeSync` | 11,032 (10,324 to 12,077) | 16,652 (16,041 to 18,292) |
| `execute` | 19,026 (18,918 to 19,600) | 33,561 (32,522 to 36,328) |
| `appendRow` | 9.6 (8.4 to 9.9) | 12.1 (8.4 to 15.1) |
| **Insert 10,000 rows, 1,000 at a time** | | |
| `executeBatchSync` | 9,896 (8,674 to 10,309) | 14,432 (14,209 to 14,549) |
| `executeBatch` | 9,159 (8,475 to 10,427) | 14,504 (14,152 to 15,038) |
| `appendRows` | 9.1 (9.1 to 10.4) | 9.5 (7.9 to 9.6) |
| **Read 200,000 rows** | | |
| `execute`, without converting the rows to JavaScript objects | 23.7 (22.8 to 26.9) | 25.2 (22.2 to 28.5) |
| Streaming, with every row converted | 129.2 (117.4 to 149.8) | 115.2 (112.5 to 125.6) |

### Reading results with 2.0.1

The peak for 1.4.4 is from the unplugged run.

| | Time (ms), 1.4.4 | Time (ms), 2.0.1 | Peak (MB), 1.4.4 | Peak (MB), 2.0.1 |
|---|---:|---:|---:|---:|
| **Integers, 500,000 rows** | | | | |
| `execute` | 7.2 (5.5 to 7.9) | 7.0 (5.9 to 8.1) | 8.6 | 8.9 |
| `execute` + `getColumn()` | 6.5 (6.1 to 8.4) | 6.5 (5.9 to 7.1) | 8.9 | 8.6 |
| `execute` + `toRows()` | 104.8 (96.4 to 111.1) | 96.7 (95.3 to 98.8) | 9.1 | 9.2 |
| `stream` + `getColumn()` | 68.4 (57.4 to 86.6) | 58.1 (54.2 to 65.9) | 2.2 | 2.8 |
| **BIGINT with NULLs, 500,000 rows** | | | | |
| `execute` | 12.6 (10.2 to 14.9) | 12.3 (11.3 to 12.6) | 16.1 | 16.3 |
| `execute` + `getColumn()` | 11.4 (9.7 to 11.6) | 10.7 (9.6 to 11.5) | 15.1 | 15.6 |
| `execute` + `toRows()` | 121.2 (108.7 to 140.4) | 108.1 (104.2 to 112.4) | 15.9 | 15.6 |
| `stream` + `getColumn()` | 107.1 (86.6 to 111.5) | 78.4 (63.9 to 85.3) | 2.8 | 3.3 |
| **Repeated text, 500,000 rows** | | | | |
| `execute` | 23.6 (18.9 to 23.6) | 21.1 (17.8 to 23.4) | 21.8 | 22.2 |
| `execute` + `getColumn()` | 79.3 (68.5 to 88.2) | 70.8 (69.0 to 75.4) | 22.3 | 22.7 |
| `execute` + `toRows()` | 129.9 (119.8 to 134.3) | 120.5 (115.9 to 121.0) | 22.7 | 22.7 |
| `stream` + `getColumn()` | 119.0 (110.1 to 139.0) | 114.6 (107.0 to 118.5) | 2.8 | 2.7 |
| **Mixed, 200,000 rows** | | | | |
| `execute` | 13.5 (12.5 to 17.8) | 17.3 (16.2 to 20.2) | 17.4 | 17.8 |
| `execute` + `getColumn()` | 43.4 (38.2 to 49.5) | 41.8 (41.1 to 49.0) | 17.8 | 17.8 |
| `execute` + `toRows()` | 98.0 (94.6 to 107.4) | 95.6 (95.1 to 100.3) | 17.7 | 17.1 |
| `stream` + `getColumn()` | 59.2 (58.1 to 61.0) | 55.8 (54.6 to 56.4) | 2.9 | 3.3 |
| **Timestamps, decimals and UUIDs, 100,000 rows** | | | | |
| `execute` | 151.8 (139.5 to 159.3) | 150.9 (142.9 to 159.9) | 16.1 | 15.5 |
| `execute` + `getColumn()` | 213.6 (201.4 to 226.0) | 211.1 (208.8 to 215.4) | 17.3 | 17.4 |
| `execute` + `toRows()` | 203.0 (190.6 to 214.3) | 204.1 (193.8 to 205.0) | 16.3 | 16.1 |
| `stream` + `getColumn()` | 380.9 (216.5 to 393.7) | 252.7 (210.5 to 391.5) | 3.8 | 4.1 |
| **Nested, 50,000 rows** | | | | |
| `execute` | 22.6 (21.0 to 24.0) | 24.4 (21.8 to 31.0) | 8.9 | 8.8 |
| `execute` + `getColumn()` | 46.3 (40.3 to 51.9) | 47.7 (47.6 to 49.5) | 9.0 | 8.8 |
| `execute` + `toRows()` | 43.2 (40.8 to 47.5) | 43.7 (42.5 to 45.5) | 9.1 | 9.2 |
| `stream` + `getColumn()` | 67.4 (59.9 to 75.8) | 58.5 (49.3 to 59.0) | 2.8 | 2.9 |

### Why inserts got slower

The cause is inside DuckDB. A small C program without our library shows the same on a Linux computer. It inserts one row at a time into a table with an `INTEGER` column, on one thread:

| Time per insert (µs) | 1.4.4 | 2.0.1 |
|---|---:|---:|
| Prepare each time, number bound as a double (what `execute` and batches do) | 230 | 492 |
| Prepare each time, matching type | 157 | 323 |
| Reuse the statement, number bound as a double | 164 | 253 |
| Reuse the statement, matching type | 56 | 58 |

- **Preparing a statement costs more**, because DuckDB 2.0 runs a complete internal `PREPARE` query for it, and planning got slower.
- **A value of another type than the column makes DuckDB plan the statement again** on every run. We bind every JavaScript number as a double, so this always happens for integer columns.

[#126](https://github.com/Shreyas-Agarwal/zugvogel/issues/126) and [#127](https://github.com/Shreyas-Agarwal/zugvogel/issues/127) are about avoiding both. To insert many rows, use [`appendRows()`](streaming.md#appender).

### The stream buffer

We keep DuckDB's stream buffer at 1 MB, although 2.0 has 10 MB by default. The benchmarks ran once more with 10 MB, right after the run above. Streaming was not faster in any case that stands out from the spread between rounds, and the peak was up to three times as high: 8.4 MB instead of 2.7 for repeated text. The phone was slightly warmer in that run and most other benchmarks were slower too, so the times do not say exactly how much the buffer matters.

## Measure again

1. Run the **Release build** workflow with **measure** ticked, so that it builds every variant from scratch. The sizes are in its summary, and the build times in its logs.
2. Install the `example-arm64-v8a-all` app on the same phone. Charge the phone, unplug it, turn off battery saver and close other apps.
3. In the app, tap **Run the benchmarks 3 times and share the results**. This takes about 6 minutes. With a cable connected, the numbers are also in the output of `adb logcat`.

Do not compare numbers from an emulator or a debug build with these.
