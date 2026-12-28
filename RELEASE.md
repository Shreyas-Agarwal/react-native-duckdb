# Release Process

The first releases are for Android only:
[decision 0010](docs/decisions/0010-android-first-releases.md) lists them, with the
npm tag of each, and says what has to pass before a release. The rules for version
numbers are in [decision 0005](docs/decisions/0005-package-name-and-versions.md),
and the name `zugvogel` is explained in
[decision 0009](docs/decisions/0009-name-zugvogel.md).

## Publishing to npm

[release.yml](.github/workflows/release.yml) publishes a version when you push its tag.
npm trusts that workflow (trusted publishing), so there is no token to keep, and npm
shows where each version was built (provenance). The workflow only *stages* a version:
nobody can install it until you approve it with two-factor authentication.

1. Set the new version in `package/package.json`, and merge it to `main`. Only versions
   such as `1.0.0-alpha.1`, `1.0.0-beta.1` and `1.0.0` are published. Their npm tag is
   `alpha`, `beta` and `latest`, as decision 0010 gives it.
2. When the **Checks** and **Android** workflows have passed on `main`, push the tag:

   ```sh
   git fetch origin
   git tag v1.0.0-beta.1 origin/main
   git push origin v1.0.0-beta.1
   ```

3. The workflow packs the library, checks that nothing is missing, stages it on npm and
   drafts a GitHub release.
4. Get the staged package, and test it as decision 0010 requires: install it in a new
   app, outside this repository, and from the beta on, run the on-device tests on a real
   phone.

   ```sh
   npm stage list zugvogel
   npm stage download <stage-id>
   ```

5. Approve it with `npm stage approve <stage-id>`, or on npmjs.com. If something is
   wrong, use `npm stage reject <stage-id>` and delete the draft release and the tag.
6. Until `1.0.0`, also point `latest` to the new version. Otherwise people who install
   `zugvogel` without a tag keep getting the first alpha, because npm gave it `latest`:

   ```sh
   npm dist-tag add zugvogel@1.0.0-beta.1 latest
   ```

7. Read the notes of the draft release, and publish it.

A version number can be used only once, even if the version is removed from npm. A fix
always gets a new number.

This repository still has the tag `v1.0.0` of the original library. Delete it before the
first stable release, which needs that name.

### One-time setup

- **On npmjs.com**, in the settings of the package, add a trusted publisher: GitHub
  Actions, user `Shreyas-Agarwal`, repository `zugvogel`, workflow `release.yml`,
  environment `npm`. Allow only `npm stage publish`. npm drops a new publisher
  without a successful publish within 2 days, so do this just before a release, and approve
  the staged version in that time.
- **After the first release this way**, under *Publishing access*, require two-factor
  authentication and disallow tokens.
- **On GitHub**, create the environment `npm` and allow only tags `v*` to use it.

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
