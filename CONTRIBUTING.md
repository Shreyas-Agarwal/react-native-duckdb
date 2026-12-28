# Contributing

Thanks for your interest. This fork is early: the plan, milestones and open decisions are in the [roadmap](https://github.com/Shreyas-Agarwal/zugvogel/issues/25). Reading it first is the quickest way to see where help is useful.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a bug** with the bug report form. Native problems depend on platform, OS version and build setup, so the form asks for them.
- **Weigh in on a decision.** Issues labelled `status: needs-decision` are open questions, such as the lowest supported OS versions or how we test on devices. Evidence and experience help most there.
- **Pick up an issue.** Comment on it first so work is not duplicated.
- **Security problems:** report them privately, as described in [SECURITY.md](SECURITY.md), never in a public issue.

## Setting up

### Prerequisites

- [Bun](https://bun.sh) 1.3.1 (the version pinned in `packageManager`) and Node.js 22.22, 24.15 or 26 and newer. With [mise](https://mise.jdx.dev), `mise install` gets both.
- **iOS:** macOS with Xcode, Ruby with Bundler (for CocoaPods), and CMake.
- **Android:** the Android SDK, NDK 28.2.13676358, CMake 3.22.1 and JDK 17. Android Studio has them, or see [Android without Android Studio](#android-without-android-studio).

### Getting the code

```bash
git clone https://github.com/Shreyas-Agarwal/zugvogel.git
cd zugvogel
bun install
```

A build that compiles DuckDB first downloads its source to `package/vendor/duckdb`. The version is set in `package/scripts/duckdb-source.json`.

### Running the example app

The repository is a Bun workspace: the library is in `package/` and the example app in `example/`.

```bash
# iOS
bun example bundle-install
bun example pods
bun example ios

# Android
bun example android
```

On Android, the build downloads DuckDB already compiled. On iOS, the first build compiles DuckDB and its extensions from source and can take a long time. Later builds reuse the result. See [docs/bare-workflow.md](docs/bare-workflow.md) for what the build does and how to force a rebuild.

### Android without Android Studio

With [mise](https://mise.jdx.dev), the `android` profile in `mise.android.toml` provides the JDK, `sdkmanager` and ccache. The SDK goes to `ANDROID_HOME`, or `~/Android/Sdk` if that is not set, and takes about 2.5 GB, or 5 GB with the emulator.

```bash
export MISE_ENV=android
mise install
mise run android:setup   # once; asks you to accept Google's licences
mise run android:test    # builds for the connected phone or emulator, then runs the tests
```

Without a phone, run `mise run android:emulator` in another terminal first, or `mise run android:emulator 7` for Android 7, the oldest supported version. It uses an x86_64 image, so it needs an Intel or AMD computer. It takes up to 4 GB of memory, next to what Gradle uses.

To compile DuckDB instead of downloading it, as CI does, add `RNDuckDB_buildFromSource=true` to `~/.gradle/gradle.properties`. You need this if you change how DuckDB is built. It is compiled only the first time. After that, Gradle rebuilds what changed, and ccache keeps DuckDB even after a clean build.

The Gradle settings in the example app allow it 8 GB of memory. On a smaller computer, set a lower `org.gradle.jvmargs` in `~/.gradle/gradle.properties`, which wins over the project's file.

### Changing the app icon

The example app's icon is drawn in `example/icon/icon.svg`, with a version for 40 px and below in `icon-small.svg`. After a change, write every size for Android and iOS again. This needs Google Chrome:

```bash
node example/icon/export.mjs
```

### Changing the native interface

The native API is described by the Nitro specs in `package/src/specs/`. After changing a spec, regenerate the C++ bindings:

```bash
bun package specs
```

## Checks and tests

CI runs these on every pull request:

- **Type check:** `bun run typecheck` across both workspaces.
- **Lint:** `bun run lint`, or `bun run lint:fix` to apply fixes.
- **DuckDB headers:** `bun run lint:cpp`. Our C++ code only uses DuckDB's C API, see [record 0007](docs/decisions/0007-c-api-port.md).
- **Format:** `bun run format:check`, or `bun run format` to apply it.
- **Unit tests:** `bun run test` covers the library's TypeScript helpers and the Expo plugin, in Node.
- **Expo plugin build:** if you change `package/plugin/src/`, run `bun run --cwd package build:plugin` and commit the result.

Changes to native code or behaviour also need the on-device suite:

- **On-device tests:** the real test suite runs inside the example app. Open the **Tests** tab and run the categories your change touches, on every platform it affects. The tests live in `example/src/tests/`.
- **On-device tests, without tapping:** with the example app installed on a running Android emulator or phone, or an iOS simulator, run `bun run --cwd example test:device android` (or `ios`). It writes `results.json` and the device log to `example/device-test-results/`. A debug build needs Metro running (`bun run --cwd example start`), unless it was built with `-PembedBundle`. Add `--internet` for the tests that use other people's servers, and `--benchmarks` for the benchmarks.
- **Benchmarks on a phone:** start the **Release build** workflow and install the `example-arm64-v8a-all` app it builds. That takes a few minutes if DuckDB has not changed. In the **Tests** tab, run the benchmarks 3 times and share the results. Do not use a debug build: it includes DuckDB's internal checks and is slower.

If a pull request changes code, CI also builds the app for Android and runs the on-device tests on an emulator with Android 17, and after merging with Android 7 too. It skips this if exactly the same app and library files passed before, for example after a push that only changes docs. iOS is not covered yet ([#12](https://github.com/Shreyas-Agarwal/zugvogel/issues/12), [#41](https://github.com/Shreyas-Agarwal/zugvogel/issues/41)), so say in your pull request what you ran there.

## Making a change

1. Branch from `main`. `main` is protected: every change goes through a pull request, and only the maintainer merges.
2. Keep one logical change per commit, with a [Conventional Commits](https://www.conventionalcommits.org) prefix: `feat`, `fix`, `docs`, `chore`, `ci`, `refactor`, `perf` or `test`.
3. Open a pull request using the template, link the issue it closes, and say how you tested it.
4. Resolve review comments before merging.

### Decisions

Significant design choices, such as changing the supported versions, the build system or the public API, start as an issue labelled `status: needs-decision`. Once agreed, the outcome is written up as a short record in `docs/decisions/` (context, options, decision, consequences) and merged with a pull request. Implementation issues follow from it.

### Labels

Issues carry one label from each group that applies:

- `type:` what kind of work (bug, feature, docs, ci, refactor, perf, chore, security).
- `area:` which part of the code (cpp-core, js-api, ios, android, build, extensions, example-app, release).
- `priority:` P0 critical, P1 high, P2 normal, relative to the issue's milestone.
- `status:` needs-decision, blocked or needs-repro, when one applies.

## Licence

The original library is MIT-licensed. Work in this fork is licensed under either the MIT License or the Apache License 2.0, at your option; see the [README](README.md#credits-and-licence).

Unless you explicitly state otherwise, any contribution you intentionally submit for inclusion in this project, as defined in the Apache-2.0 license, is dual-licensed as above, without any additional terms or conditions.
