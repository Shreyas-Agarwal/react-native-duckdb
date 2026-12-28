# 0009: Call the library Zugvogel

Status: Accepted, 28/12/2026. Issue: #46. Replaces the name in [0005](0005-package-name-and-versions.md). Its version numbers and branding rules still apply.

## Context

[0005](0005-package-name-and-versions.md) chose `@shreyas-agarwal/react-native-duckdb`, once the DuckDB Foundation had confirmed that the name is acceptable. If not, we would use a brand of our own. We had not asked yet, and nothing is published.

A description is also not much of a name: several forks are called some form of `react-native-duckdb`.

## Options

1. **`@shreyas-agarwal/react-native-duckdb`**, as in 0005. Easy to find, but hard to tell apart from other forks, and the first release has to wait for an answer from the Foundation.
2. **`zugvogel`.** German for migratory bird, and _Zug_ also means train, which fits a fork that began with an app about Swiss public transport. Free on npm on 28/12/2026. It does not say what it does, and English speakers may find it hard to pronounce.
3. **Stratum**, the name of an older project of ours. That project is meant to work with any engine, and this library is only for DuckDB. Two other databases already use the name.

## Decision

**Option 2.** The npm package, the import path, the Expo plugin and the key in an app's `package.json` are all `zugvogel`, without a scope.

- **We always say what it is next to the name:** "Zugvogel: DuckDB for React Native". DuckDB's [guidelines](https://duckdb.org/trademark_guidelines) allow this if our own brand comes first and it is clearly independent.
- **The npm description and keywords contain DuckDB and React Native**, because nobody searches for the name.
- **We do not ask the Foundation first**, because its trademark is no longer part of the name.

## Consequences

- An npm account with two-factor authentication is needed before the first release. No scope has to be registered.
- The name is not reserved until the first version is published.
- The package, the imports, the Expo plugin, the settings key and the docs change together (#47).
- An app that comes from upstream's `react-native-duckdb` has to rename its settings key. If it has not, the build stops and says so, because it would otherwise silently lose its extensions.
- Names inside the code that describe DuckDB stay, such as `HybridDuckDB` and `RNDuckDB_extensions`. Changing them would break apps that move from upstream, for no benefit.
- The package can move to an organisation without a new name, which 0005 did not allow.
