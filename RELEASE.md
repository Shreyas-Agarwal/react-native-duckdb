# Release Process

The first releases are for Android only:
[decision 0010](docs/decisions/0010-android-first-releases.md) lists them, with the
npm tag of each, and says what has to pass before a release. The rules for version
numbers are in [decision 0005](docs/decisions/0005-package-name-and-versions.md),
and the name `zugvogel` is explained in
[decision 0009](docs/decisions/0009-name-zugvogel.md).

## Publishing to npm

The first version, `1.0.0-alpha.0`, is published by hand, because npm can only be
connected to a GitHub workflow once the package exists. After that, a workflow will
publish releases with npm trusted publishing and provenance (issue #22).

To publish by hand:

1. Set the new version in `package/package.json`, and merge it to `main`.
2. Install the packed library in a new app, outside this repository, and check that
   the app builds and runs. `npm pack` in `package/` makes the file.
3. In `package/`, with an npm account that has two-factor authentication:

   ```sh
   npm publish --access public --tag alpha
   ```

   Use the tag that decision 0010 gives for the version. Only `1.0.0` and later stable
   versions get `latest`, which is what people install when they name no version. npm
   also gives it to the very first version of a package, whatever its tag.

A version number can be used only once, even if the version is removed from npm. A fix
always gets a new number.

## Updating DuckDB

[duckdb-update.yml](.github/workflows/duckdb-update.yml) looks every Monday for a
new patch release of the DuckDB version we are on. If there is one, it opens a
pull request and starts the checks, with the on-device tests on both Android
versions. The pull request lists what is left to do by hand. If you close it, it
is not opened again.

To move to another version, such as the next long-term support release, start
the workflow by hand and enter the version. To do the same on your computer:

```sh
node scripts/update-duckdb.mjs v2.2.0
```

The script changes the pinned source and its checksum, the versions of
`sqlite_scanner`, `httpfs`, `fts` and `vss`, and the version in the docs.

The workflow needs the repository setting "Allow GitHub Actions to create and
approve pull requests".
