<img src="docs/assets/banner.png" alt="Zugvogel: DuckDB for React Native. Analytical SQL that travels with your app. A bird in flight, drawn like a railway map: parallel tracks run through its body and peel off into its wings." width="100%" />

# Zugvogel

**DuckDB for React Native.** Say _TSOOK-foh-gel_, German for [migratory bird](#the-name).

Run [DuckDB](https://duckdb.org) inside a React Native app. Query Parquet, CSV, JSON and SQLite files with SQL on the device, without a server. The native code is C++, connected through [Nitro Modules](https://nitro.margelo.com/).

Read more on the [Zugvogel project page: DuckDB for React Native and Expo](https://agarwal.systems/works/zugvogel).

> [!IMPORTANT]
> **Beta, for Android only.** Please try it and [report problems](https://github.com/Shreyas-Agarwal/zugvogel/issues). Details can still change before `1.0.0`. iOS is experimental and untested. See [where this is going](#where-this-is-going).
>
> ```bash
> npm install zugvogel@beta react-native-nitro-modules
> ```

```ts
import { HybridDuckDB, DOCUMENTS_PATH } from 'zugvogel'

const db = HybridDuckDB.open(':memory:', {})

const result = await db.execute(
  `SELECT route, avg(delay) AS avg_delay
   FROM '${DOCUMENTS_PATH}/trips.parquet'
   WHERE day = ?
   GROUP BY route
   ORDER BY avg_delay DESC`,
  ['monday']
)

result.toRows() // [{ route: '12', avg_delay: 3.8 }, { route: '7', avg_delay: 3.1 }, ...]

db.close()
```

This needs the `parquet` [extension](#extensions).

To see it in an app, look at [Querfold](https://github.com/Shreyas-Agarwal/querfold), our demo.

## When to use it

DuckDB stores and reads data by column, so it is fast at questions that scan many rows and few columns: totals, averages, rankings, joins across files. SQLite works by row and is better at many small reads and writes, such as settings, messages or app state. Many apps can use both: DuckDB can [attach your app's SQLite database](docs/extensions.md#sqlite-scanner) and query it without converting it.

## What it can do

| | |
|---|---|
| **Files** | [Query Parquet, CSV, JSON and SQLite](docs/extensions.md) on the device, or [over HTTPS](docs/remote-data.md) |
| **Large results** | [Stream them in chunks](docs/streaming.md), or read whole columns as typed arrays |
| **Fast inserts** | [Append rows or columns in bulk](docs/streaming.md#appender). **Use this for many rows, not `execute()`** |
| **Search** | [Full-text search](docs/fts.md) and [vector similarity search](docs/vss.md) |
| **Types** | [Over 30 DuckDB types](docs/types.md), including decimals, lists, structs and maps |
| **Transactions** | [Commit and roll back automatically, run batches, attach other databases](docs/transactions.md) |
| **Control** | [Prepared statements, named parameters, cancellation, progress and profiling](docs/API.md) |
| **Expo** | [Config plugin](docs/expo.md), as well as [bare React Native](docs/bare-workflow.md) |

The [API reference](docs/API.md) covers every method. Already using react-native-duckdb? See [how to migrate](docs/migrating.md).

## Extensions

Many DuckDB features come in extensions, which are built into the app. List the ones you need, because each adds to the app's size.

```jsonc
// Expo: app.json, under "plugins"
["zugvogel", { "extensions": ["core_functions", "parquet", "json"] }]
```

```jsonc
// Bare React Native: package.json
"zugvogel": {
  "build": { "extensions": ["core_functions", "parquet", "json"] }
}
```

`core_functions`, with basics such as `sum()` and `avg()`, is always included, even if you do not list it. The [extensions guide](docs/extensions.md) lists all of them.

## Where this is going

The original library's last commit was in February 2026, and DuckDB 1.4 is no longer supported. This fork aims for a version that keeps up with DuckDB and is tested on real devices:

1. **CI that builds and tests the library.** Done for Android.
2. **A move to DuckDB's stable C API**, so that later upgrades are smaller. Done.
3. **DuckDB 2.0**, the current long-term support version. Done.
4. **Prebuilt binaries**, so apps do not have to compile DuckDB. Done for Android.
5. **A beta release on npm.** Done, for Android.
6. **`1.0.0`**, once the beta has been used in real apps.
7. **iOS**, which [follows the first Android releases](docs/decisions/0010-android-first-releases.md).

Progress is on the [roadmap](https://github.com/Shreyas-Agarwal/zugvogel/issues/25), and the reasons behind each choice are in the [decision records](docs/decisions/README.md).

### Planned support

This is what the first release will support, [following React Native's own support window](docs/decisions/0003-supported-versions.md). CI tests on an emulator.

| | Supported | Oldest tested |
|---|---|---|
| React Native | The three latest minor versions, today 0.87 to 0.89 | 0.89 |
| Expo | [SDK 59](docs/decisions/0011-expo-sdk-59.md) or newer | 59 (preview) |
| Android | 7.0 (API 24) or newer, 64-bit only | 7.0, and 17 as the newest |
| Android NDK | **28.2 or newer is required**, [also where React Native uses an older one](docs/bare-workflow.md#required-ndk-version) | 28.2 |
| iOS | [Experimental](docs/decisions/0010-android-first-releases.md): 15.1 or newer, or 16.4 with Expo | Not tested yet |

## The name

**Zugvogel** is German for _migratory bird_: _Zug_ is a journey or a migration, and _Vogel_ is a bird.

- **Say it like this:** TSOOK-foh-gel, or `/ˈtsuːkˌfoːɡl̩/`. The Z is the _ts_ in _cats_, the _oo_ is long as in _food_, and the V sounds like an F.
- **_Zug_ also means train.** This fork began with an app about public transport in Switzerland, so the bird in the banner is drawn like a railway map.
- **Birds take what they need with them**, and so does an app that keeps its data on the phone and queries it there, without a server.

In code it is all lower case: `zugvogel`.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project and run the test app. Bug reports and opinions on open decisions are both useful at this stage. Please report security problems [privately](SECURITY.md).

## Credits and licence

The library, its API and most of its documentation were written by [Pranshu Chittora](https://github.com/pranshuchittora/react-native-duckdb), inspired by [react-native-nitro-sqlite](https://github.com/margelo/react-native-nitro-sqlite) and [op-sqlite](https://github.com/OP-Engineering/op-sqlite). This fork is maintained by Shreyas Agarwal.

### How this fork is built

Shreyas Agarwal leads the project: what it should become, which trade-offs to make, how good it has to be, and what gets merged. The reasoning is in the [decision records](docs/decisions/README.md).

[Claude](https://claude.com), Anthropic's AI model, is the engineer on the team. Working in [Claude Code](https://claude.com/claude-code), it writes most of the code, tests, CI setup and documentation to that direction.

### Licence

The original code is under the [MIT License](LICENSE-MIT). Work in this fork is under either the [MIT License](LICENSE-MIT) or the [Apache License 2.0](LICENSE-APACHE), at your option. Taking the MIT option covers the whole library.

Unless you explicitly state otherwise, any contribution you intentionally submit for inclusion in this project, as defined in the Apache-2.0 license, is dual-licensed as above, without any additional terms or conditions.

DuckDB is a trademark of the DuckDB Foundation. This is an independent project, not affiliated with or endorsed by the Foundation.
