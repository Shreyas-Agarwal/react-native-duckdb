# 0008: Ship DuckDB prebuilt, in one piece per extension

Status: Accepted, 27/12/2026. Issue: #20.

## Context

Every app that uses this library compiles DuckDB itself. That takes [20 minutes or more](../baseline.md#build-time) on a GitHub runner when nothing is cached, and `httpfs` also needs OpenSSL and curl to be built. We want to ship DuckDB already compiled, without losing the choice of extensions, which an app makes with a list in its `package.json` or `app.json`.

Three other forks ship prebuilt files, all on DuckDB 1.4.4:

| Fork | What it ships | For other extension lists |
|---|---|---|
| CrunchyMonkies | The finished Android library, in two variants | Builds from source |
| mongrov | DuckDB for iOS, for two extension lists | Builds from source |
| Shane98c | DuckDB for Android and iOS, for one extension list | Stops with an error |

**DuckDB's build already makes one static library per extension.** To see whether an app could combine them freely, we took the files from one Android build and linked them with three different extension lists. Each took about 4 seconds, loaded exactly the extensions on its list and ran a query.

The files are small once debug information is removed. Compressed, for one processor type:

| | Download |
|---|---:|
| DuckDB without extensions | 17 MB |
| With the default extensions, `core_functions` and `parquet` | 22 MB |
| With the eight extensions of the example app | 35 MB |

This was a small test program for `x86_64` on DuckDB 1.4.4. A real app, `arm64`, iOS and DuckDB 2.0 have not been tried.

## Options

**What we prebuild**

1. **Our finished library.** Nothing to compile in the app, but it contains our React Native code, so it can break with another version of React Native or Nitro. Each extension list needs its own build.
2. **DuckDB as one file per extension list.** Does not depend on React Native, but any list we did not think of needs a source build.
3. **DuckDB in pieces, one per extension.** Any mix works. The app compiles our small C++ layer and links the pieces, and we maintain that linking on both platforms.

**Where the files live**

1. **GitHub releases.** An app downloads only what it needs, but we maintain a downloader.
2. **Inside our npm package.** No downloader, but everyone downloads every platform and extension: about 70 MB for Android alone.
3. **One npm package per extension.** npm does the downloading, but an app would have to install a package and also list the extension, and the two can disagree.

**When a file cannot be downloaded**

1. **Stop with an error.** Clear within seconds, but a GitHub outage blocks a first build.
2. **Build from source instead.** Can still succeed, but turns a network problem into a build of 20 minutes or more, and needs DuckDB's source, which is usually another download.

**How people can check the files**

1. **Checksums only.** They show that a file is the one we published, not what it was built from.
2. **Checksums and a signed build record.** GitHub signs which commit and workflow made each file, and anyone can check it.
3. **Builds that anyone can repeat byte for byte.** The strongest proof, but a lot of work to reach and keep on both platforms.

## Decision

1. **Ship DuckDB in pieces**: DuckDB itself, and one library per extension, for each platform and processor type in [0003](0003-supported-versions.md). An app keeps choosing extensions with the same list as today, and the build links the matching pieces.
2. **Host them on GitHub releases, with the checksums in our npm package.**
   - One Node script downloads and checks the files, for both Gradle and CocoaPods.
   - Downloads are kept in a shared folder outside `node_modules`, so reinstalling packages does not repeat them.
   - A setting changes the download address, for networks that block GitHub.
3. **Stop the build if a file cannot be downloaded or its checksum is wrong.** The error says what to do. Nothing skips the checksum. Building from source stays possible, but only when an app turns it on.
4. **Prebuild the extensions that our on-device suite tests.** Today those are `core_functions`, `parquet`, `json`, `icu`, `sqlite_scanner`, `httpfs`, `fts` and `vss`. An app that lists any other extension has to build everything from source, and the error says so.
5. **Publish checksums and GitHub's signed build record.**
   - Only our CI builds the files.
   - Published files never change. A fix gets a new release, such as `duckdb-2.0.1-r2`.
   - Each release lists its versions of DuckDB, the extensions, OpenSSL, curl, the NDK and Xcode.
6. **Give these files their own releases, separate from our npm versions.** They contain none of our code, so a new npm version can keep using the same files.
7. **Build this in M4, after the upgrade to DuckDB 2.0.** The port to the C API ([0007](0007-c-api-port.md)) changes how our code connects to DuckDB, and 2.0 changes how extensions are registered, so work done earlier would be repeated.

## Consequences

- **Three things are checked first in M4**, before the downloader and the release workflow. If the pieces do not work in a real app, this decision has to be reconsidered.
  - The example app links the pieces and passes the on-device suite on `arm64` and `x86_64`.
  - The pieces work in an app that uses another NDK version than the one they were built with. If not, we have to require a matching version. Tried on 28/12/2026: pieces built with NDK 28.2 do not link in an app that uses 27.1. So NDK 28.2 or newer is required, which apps on React Native 0.87 and 0.88 have to set themselves.
  - The same works on iOS through CocoaPods.
- **DuckDB's list of built-in extensions cannot be prebuilt.** DuckDB generates it for one fixed set, so it has to be left out of the pieces and generated for each app.
- **Apps still need the NDK or Xcode**, because our own C++ code is compiled in the app.
- **A first build needs access to GitHub**, or to the address set instead. CI can cache the shared folder.
- **The same source does not guarantee the same bytes.** The signed record shows where a file came from, not that someone else can rebuild it exactly. This can be added later.
- **The docs have to change.** [Extensions](../extensions.md) lists twelve extensions as equally available. `autocomplete`, `tpch`, `tpcds` and `delta` are not covered by our tests, and will need a source build.
