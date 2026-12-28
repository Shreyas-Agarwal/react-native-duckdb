# Expo Config Plugin Guide

This guide covers the Zugvogel Expo config plugin -- how it works internally, how to configure it, and how to troubleshoot common issues.

For bare React Native projects (no Expo), see [bare-workflow.md](bare-workflow.md).

## Quick Start

You need Expo SDK 59 or newer. Older ones use an Android NDK that is too old for this library.

Add the plugin to your `app.json` (or `app.config.js`):

```json
{
  "expo": {
    "plugins": [
      ["zugvogel", { "extensions": ["core_functions", "parquet"] }]
    ]
  }
}
```

Then run:

```bash
npx expo prebuild --clean
```

That's it. The plugin writes extension configuration into native property files, and the build pipeline picks them up automatically.

## How It Works

The plugin bridges Expo's JavaScript config with the native DuckDB build pipeline. Here's the full flow:

1. **User configures** extensions in `app.json` (or `app.config.js`)
2. **Plugin runs** during `expo prebuild`, writing extension names to platform-specific property files
3. **Build scripts read** the property files and pass extensions to `configure-extensions.js`
4. **`configure-extensions.js` generates** `extension_config_local.cmake` for DuckDB's build system
5. **The extensions are linked** into the app. Android downloads DuckDB already compiled, and iOS compiles it

The plugin uses only safe Expo mods (`withGradleProperties` and `createBuildPodfilePropsConfigPlugin`) -- no dangerous modifications to native files.

## Configuration

### `DuckDBPluginProps`

```ts
type DuckDBPluginProps = {
  extensions?: string[];
  buildFromSource?: boolean;
  downloadUrl?: string;
};
```

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `extensions` | `string[]` | `undefined` | Extensions to statically link into the DuckDB binary |
| `buildFromSource` | `boolean` | `false` | Android only: [compile DuckDB](bare-workflow.md#compile-duckdb-yourself) instead of downloading it |
| `downloadUrl` | `string` | GitHub | Android only: [another address](bare-workflow.md#use-another-download-address) to download DuckDB from |

### Available Extensions

| Extension | Description | Prebuilt on Android |
|-----------|-------------|---|
| `core_functions` | Essential SQL functions (sum, avg, list_value, uuid, etc.) -- **always included** | Yes |
| `parquet` | Apache Parquet file format support | Yes |
| `json` | JSON file format support | Yes |
| `icu` | Time zones, calendars and sorting by language | Yes |
| `sqlite_scanner` | Read and write SQLite databases via ATTACH | Yes |
| `httpfs` | Remote file access over HTTPS ([details](remote-data.md)) | Yes |
| `fts` | BM25 full-text search ([details](fts.md)) | Yes |
| `vss` | HNSW vector similarity search ([details](vss.md)) | Yes |
| `autocomplete` | SQL autocomplete suggestions | No, [compile it](bare-workflow.md#compile-duckdb-yourself) |
| `tpch` | TPC-H benchmark data generator | No, [compile it](bare-workflow.md#compile-duckdb-yourself) |
| `tpcds` | TPC-DS benchmark data generator | No, [compile it](bare-workflow.md#compile-duckdb-yourself) |

### 64-bit Android only

The library supports only 64-bit processors, and Expo also builds for 32-bit ones by default. Install `expo-build-properties` and set:

```json
["expo-build-properties", { "android": { "buildArchs": ["arm64-v8a", "x86_64"] } }]
```

### Example Configurations

**Minimum** (only `core_functions`, which is always included):

```json
["zugvogel"]
```

**Common setup** (analytics + file queries):

```json
["zugvogel", { "extensions": ["core_functions", "parquet", "json"] }]
```

**Full setup** (analytics + files + SQLite interop + locale):

```json
["zugvogel", { "extensions": ["core_functions", "parquet", "json", "icu", "sqlite_scanner"] }]
```

## Extension Flow -- Android

```
app.json
  └─ plugins: [["zugvogel", { extensions: ["core_functions", "parquet"] }]]
       │
       ▼
Expo plugin (withAndroid.ts)
  └─ withGradleProperties → writes RNDuckDB_extensions=core_functions,parquet
       │
       ▼
android/gradle.properties
  └─ RNDuckDB_extensions=core_functions,parquet
       │
       ▼
android/build.gradle
  └─ Reads RNDuckDB_extensions → passes -DDUCKDB_EXTENSIONS=core_functions,parquet to CMake
       │
       ▼
android/CMakeLists.txt
  └─ Passes --extensions "core_functions,parquet" to fetch-prebuilt.js
       │
       ▼
scripts/fetch-prebuilt.js
  └─ Downloads and checks DuckDB and the extensions, already compiled
       │
       ▼
android/prebuilt.cmake
  └─ Statically links them into libRNDuckDB.so
```

## Extension Flow -- iOS

```
app.json
  └─ plugins: [["zugvogel", { extensions: ["core_functions", "parquet"] }]]
       │
       ▼
Expo plugin (withIos.ts)
  └─ createBuildPodfilePropsConfigPlugin → writes zugvogel.extensions=core_functions,parquet
       │
       ▼
ios/Podfile.properties.json
  └─ { "zugvogel.extensions": "core_functions,parquet" }
       │
       ▼
scripts/build-duckdb-ios.sh (runs during pod install)
  └─ Reads Podfile.properties.json → extracts zugvogel.extensions value
       │
       ▼
scripts/configure-extensions.js --extensions "core_functions,parquet"
  └─ Generates duckdb/extension/extension_config_local.cmake
       │
       ▼
DuckDB CMake + xcframework build
  └─ Statically links selected extensions into the iOS binary
```

## Migration Guide

Moving from bare workflow `package.json` config to Expo `app.json` config.

### Step 1: Add the plugin to app.json

```json
{
  "expo": {
    "plugins": [
      ["zugvogel", { "extensions": ["core_functions", "parquet"] }]
    ]
  }
}
```

Use the same extensions you had in `package.json`.

### Step 2: Remove package.json config (optional)

You can remove the `zugvogel` key from your app's `package.json`:

```diff
-  "zugvogel": {
-    "build": {
-      "extensions": ["core_functions", "parquet"]
-    }
-  }
```

This is optional -- when both exist, the `app.json` config takes priority via the `--extensions` flag, which overrides `package.json` discovery in `configure-extensions.js`.

### Step 3: Regenerate native projects

```bash
npx expo prebuild --clean
```

Verify the extensions appear in the generated files:

- **Android:** `grep RNDuckDB_extensions android/gradle.properties`
- **iOS:** `cat ios/Podfile.properties.json | grep zugvogel`

## Bare Workflow Compatibility

The Expo config plugin **only runs during `expo prebuild`**. It has no effect on bare React Native projects.

- **Expo managed workflow:** Extensions configured in `app.json` → plugin writes property files → build scripts read them
- **Bare workflow:** Extensions configured in `package.json` → `configure-extensions.js` reads `package.json` directly. See [bare-workflow.md](bare-workflow.md).
- **Both configured:** `app.json` takes priority (the `--extensions` flag overrides `package.json` discovery)

If you eject from Expo, the property files written by the plugin remain in your native directories and continue to work. You can also switch to `package.json` config after ejecting.

## Troubleshooting

### "Unknown extension" error

The extension name is not in the valid list. Check for typos:

```
Valid: core_functions, parquet, json, icu, sqlite_scanner, autocomplete, tpch, tpcds, httpfs, fts, vss
```

### Extensions not building after prebuild

1. Verify `expo prebuild` ran successfully (no errors)
2. Check `android/gradle.properties` contains `RNDuckDB_extensions=...`
3. Check `ios/Podfile.properties.json` contains `"zugvogel.extensions": "..."`
4. If missing, ensure the plugin is listed in `app.json` plugins array

### Build cache issues

DuckDB caches build artifacts. If extensions seem stale after changing config:

```bash
# Clean iOS build cache
rm -rf duckdb/build-ios*

# Clean Android build cache
rm -rf android/build android/app/build android/app/.cxx

# Regenerate native projects
npx expo prebuild --clean
```

### Monorepo issues

The plugin resolves from the app's `node_modules`. Ensure `zugvogel` is in your app's direct dependencies (not just hoisted to the workspace root):

```bash
# In your app directory
npm install zugvogel
```

### Plugin not found / ERR_PACKAGE_PATH_NOT_EXPORTED

The package exports `./app.plugin.js` explicitly. If you see resolution errors:

1. Delete `node_modules` and reinstall
2. Verify `zugvogel` version includes the plugin (check `node_modules/zugvogel/app.plugin.js` exists)

## For Contributors

### Plugin Source

```
package/plugin/
  src/
    index.ts        — Main plugin entry, composes Android + iOS, wraps with createRunOncePlugin
    withAndroid.ts  — Writes RNDuckDB_extensions to gradle.properties
    withIos.ts      — Writes zugvogel.extensions to Podfile.properties.json
    types.ts        — DuckDBPluginProps type definition
  build/            — Compiled CommonJS output (committed for npm publish)
  tsconfig.json     — Separate CommonJS config targeting Node.js
```

The entry point is `package/app.plugin.js` which requires `./plugin/build`.

### Building the Plugin

```bash
bun run build:plugin
# or
npx tsc --project plugin/tsconfig.json
```

The compiled output in `plugin/build/` is committed to git (despite the `build/` gitignore pattern) because it's needed for npm publish -- consumers don't have TypeScript at prebuild time.

### Testing

Scaffold a temporary Expo app and run prebuild:

```bash
npx create-expo-app /tmp/test-app --template blank-typescript
cd /tmp/test-app
npm install /path/to/zugvogel/package

# Edit app.json to add the plugin with extensions
npx expo prebuild --clean --no-install

# Verify output
grep RNDuckDB_extensions android/gradle.properties
cat ios/Podfile.properties.json

# Clean up
rm -rf /tmp/test-app
```

### Architecture Notes

- Uses only **safe Expo mods** -- `withGradleProperties` (Android) and `createBuildPodfilePropsConfigPlugin` (iOS). No dangerous mods that modify Podfiles, AppDelegates, or build.gradle directly.
- `createRunOncePlugin` wrapper ensures idempotent execution (safe if user accidentally lists plugin twice).
- The `propValueGetter` API on `createBuildPodfilePropsConfigPlugin` returns `undefined` to omit the property (not an empty string), so no extensions = no property file entry.

---

*Part of [Zugvogel](../README.md) -- see [API Reference](API.md) for the full API.*
