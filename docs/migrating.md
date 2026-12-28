# Migrating from react-native-duckdb 1.0.0

This guide is for apps that use [react-native-duckdb](https://github.com/pranshuchittora/react-native-duckdb) 1.0.0 and want to move to Zugvogel, a fork of it. The JavaScript API is almost the same, but DuckDB goes from 1.4.4 to 2.0.1, and some results are different.

> [!IMPORTANT]
> Zugvogel is an early alpha, for Android only. iOS is experimental and untested, so keep an iOS app on react-native-duckdb for now.

**Look out for these.** They can change what your app does without any error:

- [`getColumn()` returns other typed arrays](#getcolumn-returns-other-typed-arrays)
- [`close()` no longer waits for running queries](#connections-and-closing)
- [A database file made by DuckDB 2.0 cannot be opened by 1.x](#duckdb-20)

## 1. Check what your app needs

| | react-native-duckdb 1.0.0 | Zugvogel |
|---|---|---|
| DuckDB | 1.4.4 | 2.0.1 |
| React Native | 0.76 or newer | 0.87 or newer, with the New Architecture |
| React | 17 or newer | 19.2.3 or newer |
| Nitro Modules | 0.33 or newer | 0.37.2 or newer |
| Expo | SDK 51 or newer | SDK 58 or newer |
| Node.js | 18 or newer | 22.13 or newer |
| Android | 32-bit and 64-bit | 7.0 or newer, **64-bit only** |
| Android NDK | 27.1 by default | **28.2.13676358 or newer** |

If your app is on an older React Native or Expo, upgrade that first, while you are still on react-native-duckdb.

## 2. Change the package

```bash
npm uninstall react-native-duckdb
npm install zugvogel@alpha react-native-nitro-modules@latest
```

Change the imports. The exported names are the same:

```ts
// Before
import { HybridDuckDB } from 'react-native-duckdb'
// After
import { HybridDuckDB } from 'zugvogel'
```

## 3. Change the settings

The list of extensions moves to a new key. The names of the extensions are the same.

**Bare React Native**, in your app's `package.json`. The build stops with an error if it only finds the old key:

```diff
- "react-native-duckdb": {
+ "zugvogel": {
    "build": { "extensions": ["core_functions", "parquet", "json"] }
  }
```

**Expo**, in `app.json` or `app.config.js`:

```diff
  "plugins": [
-   ["react-native-duckdb", { "extensions": ["core_functions", "parquet"] }]
+   ["zugvogel", { "extensions": ["core_functions", "parquet"] }]
  ]
```

As before, an app can only use the extensions it lists, such as `icu` for time zones. What works differently:

- `core_functions`, with `sum()`, `avg()`, `date_trunc()` and other basics, is now always included.
- **On Android, `autocomplete`, `tpch` and `tpcds` are not prebuilt.** To use them, let the app [compile DuckDB](bare-workflow.md#compile-duckdb-yourself).
- The `delta` extension is gone. It needs Rust, and does not support Android or iOS.

**Android** also needs two changes, if your app does not have them yet. In `android/gradle.properties`:

```properties
reactNativeArchitectures=arm64-v8a,x86_64
```

and, with React Native 0.87 or 0.88, in `android/build.gradle`:

```groovy
buildscript {
    ext {
        ndkVersion = "28.2.13676358"
    }
}
```

With Expo, set the processors with [`expo-build-properties`](expo.md#64-bit-android-only) instead.

## 4. Build from scratch

```bash
# Expo
npx expo prebuild --clean

# Bare React Native
rm -rf android/build android/app/build android/app/.cxx
```

On Android, the build now downloads DuckDB already compiled, instead of compiling it.

## 5. Change your code

### `getColumn()` returns other typed arrays

Each number type now has its own array. Before, all the smaller types came as `float64`.

| Column type | 1.0.0 `dtype` | Zugvogel `dtype` | Read `data` with |
|---|---|---|---|
| `TINYINT` | `float64` | `int8` | `Int8Array` |
| `SMALLINT` | `float64` | `int16` | `Int16Array` |
| `INTEGER` | `float64` | `int32` | `Int32Array` |
| `UTINYINT` | `float64` | `uint8` | `Uint8Array` |
| `USMALLINT` | `float64` | `uint16` | `Uint16Array` |
| `UINTEGER` | `float64` | `uint32` | `Uint32Array` |
| `FLOAT` | `float64` | `float32` | `Float32Array` |
| `DOUBLE` | `float64` | `float64` | `Float64Array` |
| `BIGINT` | `bigint64` | `bigint64` | `BigInt64Array` |
| `UBIGINT` | `bigint64` | `biguint64` | `BigUint64Array` |
| `BOOLEAN` | `uint8` | `uint8` | `Uint8Array` |

> [!WARNING]
> `new Float64Array(col.data)` on an `INTEGER` column **reads wrong values, without an error**. Search your code for `Float64Array`, and choose the array from `col.dtype`:

```ts
const arrays = {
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

const col = result.getColumn(0)
if ('data' in col) {
  const values = new arrays[col.dtype as keyof typeof arrays](col.data)
}
```

Also:

- **The buffers are read-only.** They are not a copy, so a change also shows up in `toRows()`. Copy an array before you change or sort it, with `values.slice()`.
- **A `BLOB` column returns `(ArrayBuffer | null)[]`.** Before, it returned an empty string for every value. `ColumnData` has this third form, so TypeScript may ask you to say which array you expect. `result.columnTypes` tells you.

### Streaming

`onChunk()` and `start()` are gone. Use [`streamChunks()`](streaming.md#streamchunks) or `fetchChunk()`:

```ts
// Before
stream.onChunk((chunk) => handle(chunk))
await stream.start()

// After
for await (const chunk of streamChunks(stream)) {
  handle(chunk)
}
```

- **A query that fails partway now rejects.** Before, it looked like the end of the data. Catch the error, and treat the rows you already have as incomplete.
- `stream()` and `streamNamed()` **refuse several statements** in one call. Run the others with `execute()` first.

### Connections and closing

- **`close()` returns right away.** Calls that are already running finish afterwards, and the last one closes the file. Before you delete or reopen the file, await them.
- **Calls on one connection take turns**, in the order you made them. To run queries at the same time, give each one its own connection with [`connect()`](API.md#connect).
- **A synchronous call waits for its turn too**, and blocks the JavaScript thread until the calls before it are done. Use `execute()` instead of `executeSync()` while others may be running.

### Appender and batches

- **`appender.close()` throws** if it cannot write the last rows, for example because a key already exists. Before, the rows were lost without an error. `withAppender()` fails too.
- A `bigint` that does not fit in 64 bits is now an error. Before, it was cut off.
- `rowsChanged` and `rowsAffected` now count the rows that `CREATE TABLE ... AS` writes, and no longer count a `SELECT` with a column named `Count`.

### Values and parameters

- `UBIGINT` values from 2^63 on are no longer negative.
- In lists, structs, maps and unions, `NaN` and infinity are now `null`, so that `JSON.parse()` works.
- A statement cannot skip a parameter number: `$2` needs a `$1`.
- The keys of a row from `toRows()` are now in the order of the columns.

### Errors

Error messages are readable text, where some were JSON before, and some are worded differently. If your code parses or compares them, check it.

## DuckDB 2.0

[Upgrading from DuckDB 1.x](upgrading-duckdb.md) has the details. In short:

- **Your database files still open.** A file keeps its format, so 1.x can still read it. A file that 2.0 *creates* cannot be opened by 1.x, which matters if your app sends database files somewhere, or if you might go back. To avoid that, create it with [`storage_compatibility_version: 'v1.4.0'`](upgrading-duckdb.md#database-files).
- **Lambdas:** write `lambda x: x + 1`, not `x -> x + 1`.
- **Full-text search:** to filter on the score, calculate it in a [subquery](fts.md#search-with-bm25).
- **Time zones** are DuckDB's own code now, and a few results differ.
- **HTTPS:** certificates are now checked, so a server with one that the phone does not trust is [refused](remote-data.md#certificate-validation). The setting to control this is `enable_curl_server_cert_verification`. The one in the 1.0.0 docs, `enable_server_cert_verification`, still exists but has no effect on these requests.
