# 0001: Keep Bun workspaces and the `package/` layout

Status: Accepted, 24/12/2026. Issue: #8.

## Context

The repository is a Bun workspace: the library is in `package/`, the example app in `example/`, and the build scripts and the DuckDB submodule are at the root. CI (#11, #12) needs the install steps settled.

Two things are wrong with the current setup:

- **The published package cannot build.** The podspec, `CMakeLists.txt` and the release wrapper reach outside `package/`, to `../scripts` and `../duckdb`. Upstream's `react-native-duckdb@1.0.0` on npm contains neither, although `package.json` lists `scripts` in `files`.
- **The lockfile is in the wrong format.** The repository tracks the binary `bun.lockb`, while `.gitignore` excludes the text `bun.lock` that `bun.md` says we use. Changes to a binary lockfile cannot be reviewed.

One fork moved the library to the repository root because installing it with pnpm from a Git subdirectory failed. pnpm documents this as supported (`#<ref>&path:/package`), but we have not tested it here.

## Options

1. **Keep Bun and the layout, and fix those two problems.** The example app keeps using the local library through the workspace. Nothing else moves.
2. **Move to pnpm or Yarn.** More widely known, but all scripts and docs change, and neither problem is solved by it.
3. **Move the library to the repository root.** Makes Git installs simpler and puts the scripts inside the package. The example app then sits inside the published package's folder, and every path changes.

## Decision

Option 1.

- Keep Bun, at the version pinned in `packageManager`, and keep `package/` and `example/` as workspaces.
- Move the build scripts into `package/scripts/`, so that nothing the build needs is outside the published package except DuckDB's source.
- Replace `bun.lockb` with the text `bun.lock`, and stop ignoring it.

How a published package gets DuckDB, whether as source or prebuilt, is not decided here. That belongs to #16 and #20.

## Consequences

- Only contributors need Bun. Apps can install the package with any package manager.
- CI installs with `bun install --frozen-lockfile`, using the pinned Bun version.
- Installing from Git is not a supported route; npm is (#22).
- Moving the scripts touches the podspec, Gradle and CMake paths, so it needs the CI builds (#12) first. The lockfile change comes with or before #11.
