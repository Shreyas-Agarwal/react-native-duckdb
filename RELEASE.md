# Release Process

Releases from this fork are paused. Nothing is published to npm yet.

The release workflow inherited from upstream has been removed: it published to
npm on any `v*` tag push and relied on an `npm` environment and token that only
exist in the upstream repository. It will be replaced by a workflow that uses
npm trusted publishing with provenance, and checks the tarball contains
everything the native build needs (issue #22).

The package name and versioning scheme are still to be decided (issue #3).

The DuckDB update workflow has also been removed. It downloaded the DuckDB
amalgamation, which the iOS and Android builds do not use (they compile the
`duckdb/` submodule), and it read a version file that does not exist. Its
replacement will bump the pinned DuckDB source and run the full build and test
suite on the resulting pull request (issue #19).

Until then, DuckDB is updated by hand as described in
[package/vendor/duckdb/README.md](package/vendor/duckdb/README.md).
