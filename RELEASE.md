# Release Process

Releases from this fork are paused. Nothing is published to npm yet.

The release workflow inherited from upstream has been removed: it published to
npm on any `v*` tag push and relied on an `npm` environment and token that only
exist in the upstream repository. It will be replaced by a workflow that uses
npm trusted publishing with provenance, and checks the tarball contains
everything the native build needs (issue #22).

The package name and versioning rules are in
[decision 0005](docs/decisions/0005-package-name-and-versions.md). Nothing is
published until the DuckDB Foundation has confirmed the name.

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
