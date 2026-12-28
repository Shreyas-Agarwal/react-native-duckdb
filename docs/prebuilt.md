# Prebuilt DuckDB

DuckDB takes 20 minutes or more to compile, so we publish it already compiled, as decided in [record 0008](decisions/0008-prebuilt-binaries.md). This page is about making, publishing and checking these files. So far they are for Android.

## What is in a release

A release is named after the DuckDB version and a number, such as `duckdb-2.0.1-r2`. Its files are:

| File | Contains |
|------|----------|
| `android-arm64-v8a-duckdb.tar.gz` | DuckDB, for phones |
| `android-arm64-v8a-parquet.tar.gz`, and one for each other extension | That extension, and what only it needs, such as OpenSSL and curl for `httpfs` |
| `android-x86_64-….tar.gz` | The same for emulators |
| `headers.tar.gz` | DuckDB's headers, and its template for the list of built-in extensions |
| `duckdb-prebuilt.json` | The versions of everything, and the checksum of every file |

- **The extensions are those of the example app**, in `example/package.json`, because our on-device tests cover them. An app that lists another one has to [compile DuckDB](bare-workflow.md#compile-duckdb-yourself).
- **Every file has a `licenses` folder** with the licences of what is in it.
- **None of our own code is in them.** An app always compiles that itself, so several npm versions can use the same release.

## Check a file

GitHub signs a record of which workflow and commit made each file. To check one, with a recent version of the [`gh` command](https://cli.github.com):

```bash
gh release download duckdb-2.0.1-r1 --repo Shreyas-Agarwal/zugvogel --pattern headers.tar.gz
gh attestation verify headers.tar.gz --repo Shreyas-Agarwal/zugvogel \
  --signer-workflow Shreyas-Agarwal/zugvogel/.github/workflows/prebuilt.yml
```

It fails if the file was changed, or if anything else than our workflow made it.

## Publish a release

A new release is needed when the version of DuckDB, an extension, OpenSSL, curl or the NDK changes, or how they are compiled. A test fails while the versions in `package/scripts/duckdb-prebuilt.json` are not those of the checkout.

1. Start the **Prebuilt DuckDB** workflow on the branch with the change. For a new DuckDB version the number is 1, otherwise one more than the last:

   ```bash
   gh workflow run prebuilt.yml --ref my-branch -f number=1
   ```

   It compiles everything from scratch, unlike in a pull request, which reuses files that did not change. It then builds the example app with the result, runs the on-device tests on Android 17 and 7, and only then publishes.

2. Let apps use it, on the same branch:

   ```bash
   gh release download duckdb-2.0.1-r1 --pattern duckdb-prebuilt.json --dir package/scripts --clobber
   ```

**Published files never change.** The workflow stops if the release exists, so a fix gets the next number.

CI has no `arm64` emulator, so it only checks that the `arm64` app builds. Run the on-device tests on a phone before you merge step 2.

## Try it on your own computer

This makes the files for one processor type in `/tmp/build` and `/tmp/release`, without publishing anything:

```bash
scripts/prebuilt/android/build.sh arm64-v8a /tmp/build
node scripts/prebuilt/pack.mjs android-arm64-v8a /tmp/release /tmp/build
node scripts/prebuilt/pack.mjs headers /tmp/release
node scripts/prebuilt/manifest.mjs /tmp/release 1 28.2.13676358
```

Packing needs GNU tar, so it does not work on a Mac.

---

*Part of [zugvogel](../README.md) -- see [Bare workflow](bare-workflow.md) for how an app builds.*
