# Bare Workflow Setup

This guide covers setup for bare React Native projects (no Expo managed workflow). For Expo projects, see [expo.md](expo.md).

## Installation

```bash
# npm
npm install zugvogel@alpha react-native-nitro-modules

# yarn
yarn add zugvogel@alpha react-native-nitro-modules

# bun
bun add zugvogel@alpha react-native-nitro-modules
```

Then install iOS pods:

```bash
cd ios && pod install
```

## Configure extensions

Extensions are configured in your app's `package.json` under the `zugvogel` key:

```json
{
  "name": "my-app",
  "dependencies": { ... },
  "zugvogel": {
    "build": {
      "extensions": ["core_functions", "parquet", "json"]
    }
  }
}
```

`core_functions` is always included, even if you do not list it: basics such as `sum()` and `avg()` are in it. List every other extension you need. Invalid names cause a build error with a clear message.

### Available extensions

| Extension | Description | Prebuilt on Android |
|-----------|-------------|---|
| `core_functions` | Essential SQL functions -- **always included** | Yes |
| `parquet` | Apache Parquet file format | Yes |
| `json` | JSON file format | Yes |
| `icu` | Time zones, calendars and sorting by language | Yes |
| `sqlite_scanner` | Read/write SQLite databases via ATTACH | Yes |
| `httpfs` | Remote file access over HTTPS ([details](remote-data.md)) | Yes |
| `fts` | BM25 full-text search ([details](fts.md)) | Yes |
| `vss` | HNSW vector similarity search ([details](vss.md)) | Yes |
| `autocomplete` | SQL autocomplete suggestions | No, [compile it](#compile-duckdb-yourself) |
| `tpch` | TPC-H benchmark data generator | No, [compile it](#compile-duckdb-yourself) |
| `tpcds` | TPC-DS benchmark data generator | No, [compile it](#compile-duckdb-yourself) |

## iOS build

### What happens during `pod install`

1. CocoaPods runs the `prepare_command` in `RNDuckDB.podspec`
2. The prepare command executes `scripts/build-duckdb-ios.sh`
3. The build script reads extensions from your `package.json` (via `scripts/configure-extensions.js`)
4. `configure-extensions.js` writes the list of extensions for DuckDB's build
5. CMake compiles DuckDB from source with selected extensions statically linked
6. The script builds for both device (`arm64`) and simulator (`arm64`), then creates a combined `DuckDB.xcframework`
7. The xcframework is vendored into the pod as a static library

The first build takes several minutes due to DuckDB compilation. Subsequent builds are cached unless the extension config changes.

### iOS-specific notes

- DuckDB is compiled with `-DCMAKE_BUILD_TYPE=Release` regardless of your app's debug/release scheme
- iOS prohibits dynamic loading (`dlopen`) -- all extensions are statically linked
- If `httpfs` is included, OpenSSL and libcurl are also compiled from source and linked into the xcframework. The podspec automatically adds `Security.framework`, `SystemConfiguration.framework`, and `libz` linker flags.

## Android build

### What happens during Gradle build

1. `scripts/fetch-prebuilt.js` reads the extensions from your `package.json`.
2. It downloads DuckDB and those extensions, already compiled, from [this project's releases on GitHub](prebuilt.md), and checks every file against a checksum in the npm package.
3. CMake compiles only this library's own C++ code, and links everything into one `.so` library.
4. This happens for each processor type, normally `arm64-v8a` and `x86_64`.

A wrong checksum or a failed download stops the build with an error that says what to do. The build never compiles DuckDB instead without being told to.

### The shared download folder

Downloads are kept for all projects on the computer, so later builds need no connection, even after `node_modules` is deleted:

| System | Folder |
|---|---|
| Linux | `~/.cache/zugvogel` |
| macOS | `~/Library/Caches/zugvogel` |
| Windows | `%LOCALAPPDATA%\zugvogel` |

Set the environment variable `RNDUCKDB_CACHE_DIR` to use another folder. **In CI, cache this folder** so that builds do not download the files each time. With GitHub Actions:

```yaml
- uses: actions/cache@v6
  with:
    path: ~/.cache/zugvogel
    key: zugvogel-${{ hashFiles('package-lock.json') }}
```

Use the name of your own lockfile in the key.

### Use another download address

If your network blocks GitHub, copy the files of the release to a server of your own, in a folder with the name of the release, such as `duckdb-2.0.1-r1`. Then set the address without that name:

```json
"zugvogel": {
  "build": {
    "extensions": ["core_functions", "parquet"],
    "downloadUrl": "https://files.example.com/zugvogel"
  }
}
```

The checksums still have to match, so the files cannot be changed.

### Compile DuckDB yourself

You need this only for an extension that is not prebuilt, or if you do not want to use prebuilt files. The first build then takes 20 minutes or more:

```json
"zugvogel": {
  "build": {
    "extensions": ["core_functions", "autocomplete"],
    "buildFromSource": true
  }
}
```

Both settings also work in the [Expo plugin](expo.md#duckdbpluginprops). They are for Android only: iOS always compiles DuckDB.

DuckDB is always compiled like a release build (`-O3 -DNDEBUG -UDEBUG`), also in debug app builds, via a CMake wrapper subdirectory. Without this, debug builds would be ~30x slower, and DuckDB's internal checks could stop the database on ordinary queries. Its compiler warnings are hidden.

### Required NDK version

> **NDK 28.2.13676358 or newer is required.** Older versions are not supported: the build can fail, or the app can break. We do not fix problems that only happen with an older NDK.

**React Native 0.87 and 0.88 use NDK 27.1 by default, so you have to change it there.** React Native 0.89 already uses the right one. Set it in `android/build.gradle`:

```groovy
buildscript {
    ext {
        ndkVersion = "28.2.13676358"
    }
}
```

### Android-specific notes

- Only 64-bit processors are supported: `arm64-v8a` for phones, and `x86_64` for emulators. React Native's app template also lists 32-bit ones, so set this in `android/gradle.properties`:

  ```properties
  reactNativeArchitectures=arm64-v8a,x86_64
  ```

  With Expo, see [expo.md](expo.md#64-bit-android-only).
- If `vss` is enabled, an `aligned_alloc` workaround is applied for Android API levels below 28.

## Changing extensions

After changing the `extensions` array in `package.json`, you must do a clean rebuild:

### iOS

```bash
# Remove cached DuckDB builds
rm -rf node_modules/zugvogel/vendor/duckdb-build-ios

# Remove the cached xcframework
rm -rf node_modules/zugvogel/DuckDB.xcframework

# Reinstall pods (triggers rebuild)
cd ios && pod install
```

### Android

```bash
# Remove CMake build cache
rm -rf android/build android/app/build android/app/.cxx

# Rebuild
npx react-native run-android
```

### Both platforms (nuclear option)

```bash
rm -rf node_modules/zugvogel/vendor/duckdb-build-ios
rm -rf node_modules/zugvogel/DuckDB.xcframework
rm -rf android/build android/app/build android/app/.cxx
cd ios && pod install
```

## Verify extensions

After building, verify which extensions are available at runtime:

```sql
SELECT extension_name, loaded, installed FROM duckdb_extensions();
```

Extensions in your build config will show `installed = true`. Use `LOAD 'extension_name'` as a no-op to confirm availability (it succeeds silently for statically-linked extensions, throws for missing ones).

## Troubleshooting

### "Cannot download DuckDB"

The build downloads files from GitHub once and keeps them in [the shared folder](#the-shared-download-folder). If your network blocks GitHub, download the file from the address in the error and save it under the name in the error, or [use another download address](#use-another-download-address).

### "Not prebuilt" build error

Your list has an extension that we do not publish for Android. Remove it, or [compile DuckDB yourself](#compile-duckdb-yourself).

### "Unknown extension" build error

Check for typos in your `package.json` extension list. Run `configure-extensions.js --help` to see valid names.

### iOS build takes too long

The first build compiles DuckDB from C++ source (~2-5 minutes depending on hardware). Builds are cached automatically. Only changing extensions triggers a recompilation.

### "supports only arm64-v8a and x86_64" build error

The app also builds for `armeabi-v7a` or `x86`. Set `reactNativeArchitectures=arm64-v8a,x86_64` in `android/gradle.properties`.

---

*Part of [Zugvogel](../README.md) -- see [expo.md](expo.md) for Expo managed workflow setup.*
