# Decision records

Short records of choices that shape this project: the context, the options, what was decided and what follows from it.

A record under discussion is an open pull request. Merging it accepts the decision. A decision that changes later gets a new record, and the old one is marked as superseded.

| Record | Decision | Date |
|---|---|---|
| [0001](0001-package-manager-and-layout.md) | Keep Bun workspaces and the `package/` layout | 24/12/2026 |
| [0002](0002-duckdb-upgrade-path.md) | Port to the C API on DuckDB 1.4.4, then upgrade to 2.0; follow LTS releases | 24/12/2026 |
| [0003](0003-supported-versions.md) | Support what React Native supports, on 64-bit devices. Partly superseded by 0011 | 24/12/2026 |
| [0004](0004-device-testing.md) | Emulator and simulator tests on code changes, real phones before a release. Partly superseded by 0010 | 24/12/2026 |
| [0005](0005-package-name-and-versions.md) | Publish with our own version numbers. Partly superseded by 0009 and 0010 | 24/12/2026 |
| [0006](0006-android-test-versions.md) | Test on the oldest and the newest supported Android version | 26/12/2026 |
| [0007](0007-c-api-port.md) | Port to C API v1 in one thin layer, with typed column buffers | 27/12/2026 |
| [0008](0008-prebuilt-binaries.md) | Ship DuckDB prebuilt on GitHub releases, in one piece per extension | 27/12/2026 |
| [0009](0009-name-zugvogel.md) | Call the library Zugvogel | 28/12/2026 |
| [0010](0010-android-first-releases.md) | Release for Android first, with iOS as experimental | 28/12/2026 |
| [0011](0011-expo-sdk-59.md) | Support Expo from SDK 59 | 29/12/2026 |
