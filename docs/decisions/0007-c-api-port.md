# 0007: Port to C API v1 in one thin layer, with typed column buffers

Status: Accepted, 27/12/2026. Issue: #15. Follows [0002](0002-duckdb-upgrade-path.md).

## Context

[0002](0002-duckdb-upgrade-path.md) decided to move our C++ code from DuckDB's internal classes to its C API while still on 1.4.4. It left open which version of the C API to use, how to stream, and what to do where the C API has no equivalent.

This record is based on reading DuckDB 1.4.4 and 2.0.1, and on small test programs run against DuckDB's official Linux builds of both. Nothing has been tested on a phone yet.

What we found:

- **C API v2 is not ready.** In 2.0.1, 614 of the 632 functions in `duckdb_v2.h` are marked unstable, including the ones that run queries. DuckDB's docs [say v2 is not yet stable](https://duckdb.org/docs/2.0/clients/c/v2/overview) and give no date.
- **v1 can stream only through a deprecated function**, `duckdb_pending_prepared_streaming`. Streaming, an error partway through and cancelling worked on both versions.
- **v1 cannot fully replace profiling.** On 2.0.1 it returns groups of metrics without their names, so DuckDB's JSON cannot be rebuilt reliably.
- **Our results use more memory than they need.** Every cell becomes a general-purpose value of 32 bytes on Android, and `getColumn()` copies the column again.

## Options

**Which API**

1. **C API v1 (`duckdb.h`).** Stable, and the same functions exist in 1.4.4 and 2.0.1. It has the gaps listed below.
2. **C API v2.** Covers streaming properly, but it does not exist in 1.4.4 and can still change.

**How our code uses it**

1. **One layer of concrete C++ classes.** Little code, and one place to change later.
2. **An abstract interface with v1 behind it, and v2 later.** v2 has no way to convert v1 handles, so the two could not be mixed, and we would be guessing at what v2 needs.

**How results are stored**

1. **Keep one general-purpose value per cell.** The smallest change, but it keeps the memory use and the extra copy.
2. **Typed column buffers.** More work, but the port rewrites this code anyway.

## Decision

1. **Use C API v1.**
2. **Stream with `duckdb_pending_prepared_streaming`.** It stays in one file, and a build flag blocks deprecated functions everywhere else.
3. **Keep one small C++ file for `getProfilingInfo()`.** This is the only exception to using the C API.
4. **Turn on progress tracking once, when a connection opens.** The C API can only do this with SQL `SET`, which would otherwise add statements to every query.
5. **Keep today's behaviour, including known bugs.** Bugs are fixed separately (#82, #83), so that a changed result always points at the port.
6. **Put all C API calls in one thin layer of concrete C++ classes**, for the database, connection, statement, result and chunk.
7. **Store results in typed column buffers that we own.**
   - Each column is one continuous buffer, with one byte per row to mark NULLs, as JavaScript gets today.
   - Text is stored as offsets and bytes. Nested values stay JSON text.
   - Conversion stays on the background thread for async calls.
   - `getColumn()` returns number and boolean buffers without a copy.

**Gaps in v1, and how we close them**

| Gap | Plan |
|---|---|
| No function for the full name of a type, such as `DECIMAL(10,2)` | Build the name ourselves |
| `TIME_NS` is not recognised on 1.4.4 | An error that says to convert it to text, until 2.0.1, which recognises it |
| No message for a bad config value or an extra parameter | Write our own |
| `duckdb_row_count` is deprecated | Count the rows while reading the chunks |
| The appender writes by itself at 204,800 rows, outside our connection queue | Write earlier, in our own turn |
| Closing an appender tries again to write rows that failed | `duckdb_appender_clear` on 2.0.1; 1.4.4 needs a workaround |

**Order**

Each step is its own pull request and has to pass the full on-device suite.

1. Tests on today's code: exact values, type names, NULLs, error messages and buffer lifetimes. Known bugs are marked in the tests.
2. Opening, connections and config.
3. Results, with the typed column buffers.
4. Statements, parameters and progress.
5. Streaming.
6. Appender.
7. Remove DuckDB's C++ headers everywhere except the profiling file, with a CI check that keeps them out.

On both versions, a C connection is DuckDB's C++ connection object underneath, so old and new code can work side by side until step 7.

## Consequences

- **The JavaScript API stays the same**, with two differences an app could notice:
  - Arrays from `getColumn()` must be treated as read-only, because a change would also show up in `toRows()`. The docs have to say so.
  - `enable_progress_bar` reads as `true`, and an app that turns it off gets no progress callbacks.
- **Two parts can still break when DuckDB is upgraded**: streaming, if the deprecated function is removed, and the profiling file. Each is in one file. A later move to v2 probably replaces the whole layer at once.
- **500,000 integers should take 4.5 MB instead of 20.5 MB.** This is calculated, not measured.
- **Some conversions may get slower.** On a Linux computer, turning timestamps, decimals and UUIDs into text was 7 to 14% slower through the C API.
- **The port is measured against [the baseline](../baseline.md)**: speed, binary size and peak memory, including the cost of progress tracking. The benchmarks need new cases first: 500,000 integers, nullable `BIGINT` values, repeated text, and mixed and nested columns.
- **#86 has to be decided before step 3**, because it decides how `INTEGER` columns are stored.

**Update, 27/12/2026:** #86 is decided. `getColumn()` returns each number type in its own array, such as `Int32Array` for `INTEGER` and `Float32Array` for `FLOAT`. This is part of step 3, and is the one planned change to the JavaScript API in the port.

**Update, 27/12/2026, after step 3:**

- **The API changes in one more way.** `UBIGINT` columns get their own `dtype`, `biguint64`, and values from 2^63 on are no longer negative (#99).
- **Two conversions do not go through DuckDB's value objects**, because that is slow: decimals of up to 18 digits, and UUIDs. We write that text ourselves. On a Linux computer, 4.8 million values of every type were the same as DuckDB's own text.
- **DuckDB's list of keywords is copied into our code**, because a field name that is a keyword gets quotes in the name of a type. A test fails if the list changes.
- **One more gap:** `duckdb_fetch_chunk` returns nothing both at the end and after an error. For a finished result, the only known cause is running out of memory while DuckDB copies up to 2,048 rows. Streaming has to check for an error in step 5.

**Update, 27/12/2026, after step 4:**

- **A single query without parameters and without `onProgress` runs in one step, with `duckdb_query`.** The C API can otherwise only run a statement that was prepared first, and DuckDB then plans it a second time if it reads a file directly. In a test on Linux, a CSV file on a server was downloaded twice, and planning took 15 ms of a 37 ms query on a local one. Several statements in one call and queries with `onProgress` still have this cost. Queries with parameters always had it.
- **`cancel()` interrupts every 5 ms until the call has ended**, because DuckDB forgets an interrupt that comes just before `duckdb_query` starts. On Linux, 1,500 of 1,500 calls stopped, all within 8 ms.
- **One more gap:** the C API cannot give a value to `$2` in a statement without `$1`. That is now an error when the statement is prepared.
- **The loop that reports progress waits 1 ms** if DuckDB has nothing for it to do, because the C API cannot wait for DuckDB's own threads.

**Update, 27/12/2026, after step 5:**

- **A query that streams is always prepared first**, because the C API cannot stream in one step. A CSV file on a server is then downloaded twice, as with parameters or `onProgress`. Streaming itself was as fast as before in a test on Linux with 5 million rows.
- **A stream refuses several statements** (#101). DuckDB makes two statements of a `PIVOT` that has to find its own columns, and that still works.
- **Our code checks every end of the data.** `duckdb_fetch_chunk` returns nothing both at the end and after an error, so we ask DuckDB for the error, and then once more for rows. Only running out of memory on the very last chunk can still go unnoticed.

**Update, 28/12/2026, after step 6:**

- **The appender writes at 200,000 rows in our own turn**, so DuckDB never reaches the 204,800 rows at which it writes by itself.
- **Closing an appender never writes the rows of a failed write again.** DuckDB does not write in the middle of a row, so we start one before we destroy the appender. This also works without `duckdb_appender_clear`, which 1.4.4 does not have.
- **`duckdb_append_varchar_length` is only used for text columns**, where it was about four times as fast on Linux. For a `TIMESTAMPTZ` it ignores the time zone without an error, and it cannot convert text to an `INTERVAL`. Other columns use `duckdb_append_value`, which converts like before.
- **Errors from the appender are readable** (#98). The C API gives the kind of an error as a number, so our code has a list of DuckDB's names for them.

**Update, 28/12/2026, after step 7:** only `profiling.cpp` still includes DuckDB's C++ headers, and only `capi/Streaming.cpp` uses deprecated functions of the C API. `scripts/check-duckdb-headers.sh` checks both in CI.

**Update, 28/12/2026, measured on a phone:** the numbers are in [the baseline](../baseline.md#reading-results).

- **500,000 integers keep 2.5 MB in use instead of 20.5 MB** with `getColumn()`, which is less than calculated above.
- **Turning timestamps, decimals and UUIDs into text got faster**, not slower: about half the time for 100,000 rows of all three.
- **Text got slower to copy out of DuckDB**, which `execute` shows. Reading it with `getColumn()` or `toRows()` is still faster than before.
- **The app is practically the same size.** Our library grew by about 0.1 MB.
