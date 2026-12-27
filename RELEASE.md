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

The DuckDB update workflow has also been removed. It downloaded the DuckDB
amalgamation, which the iOS and Android builds do not use, and it read a version file that does not exist. Its
replacement will bump the pinned DuckDB source and run the full build and test
suite on the resulting pull request (issue #19).

Until then, DuckDB is updated by hand:

1. Change the version, commit, address and checksum in
   [package/scripts/duckdb-source.json](package/scripts/duckdb-source.json).
2. Set the versions of `sqlite_scanner`, `httpfs`, `fts` and `vss` in
   [package/scripts/configure-extensions.js](package/scripts/configure-extensions.js)
   to the ones in `.github/config/extensions` of that DuckDB release.
3. Run the on-device tests.
