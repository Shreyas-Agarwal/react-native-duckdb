<img src="https://raw.githubusercontent.com/Shreyas-Agarwal/zugvogel/main/docs/assets/banner.png" alt="Zugvogel: DuckDB for React Native" width="100%" />

# Zugvogel

**DuckDB for React Native.** Query Parquet, CSV and JSON files with SQL on the device, without a server.

> **Early alpha, for Android only.** Try it, but do not build on it yet: anything can still change. iOS is experimental and untested. The first build of an app takes long, because it compiles DuckDB from source.

## Install

```bash
npm install zugvogel@alpha react-native-nitro-modules
```

You need:

- React Native 0.87 or newer, with the New Architecture
- Android 7.0 or newer, 64-bit only
- Android NDK 28.2.13676358 or newer

React Native 0.87 and 0.88 use an older NDK by default, and React Native's app template also builds for 32-bit processors. The setup guides show how to change both: [bare React Native](https://github.com/Shreyas-Agarwal/zugvogel/blob/main/docs/bare-workflow.md) and [Expo](https://github.com/Shreyas-Agarwal/zugvogel/blob/main/docs/expo.md).

List the DuckDB extensions you need in your app's `package.json`:

```json
"zugvogel": {
  "build": { "extensions": ["core_functions", "parquet", "json"] }
}
```

## Use

```ts
import { HybridDuckDB } from 'zugvogel'

const db = HybridDuckDB.open(':memory:', {})
const result = await db.execute('SELECT 42 AS answer')
result.toRows() // [{ answer: 42 }]
db.close()
```

## More

- [Documentation](https://github.com/Shreyas-Agarwal/zugvogel#readme) and [API reference](https://github.com/Shreyas-Agarwal/zugvogel/blob/main/docs/API.md)
- [Report a problem](https://github.com/Shreyas-Agarwal/zugvogel/issues)

A fork of [react-native-duckdb](https://github.com/pranshuchittora/react-native-duckdb) by Pranshu Chittora, maintained by Shreyas Agarwal. Licensed under MIT or Apache-2.0, at your option; the original code is under MIT.

DuckDB is a trademark of the DuckDB Foundation. This is an independent project, not affiliated with or endorsed by the Foundation.
