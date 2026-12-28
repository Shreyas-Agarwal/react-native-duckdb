# 0005: Publish as `@shreyas-agarwal/react-native-duckdb`, with our own version numbers

Status: Accepted, 24/12/2026. Issue: #3. The name is superseded by [0009](0009-name-zugvogel.md). The order of the first releases is superseded by [0010](0010-android-first-releases.md). The rules for version numbers and branding still apply.

## Context

`react-native-duckdb` on npm belongs to the original author, so this fork needs its own name. It also needs a rule for how its version numbers relate to DuckDB's.

**DuckDB's trademark rules apply to the name.** The [guidelines](https://duckdb.org/trademark_guidelines) say:

- "DuckDB" and "Duck" may not be used as the brand name of a product, or in a way that makes it look official. Variations on "Duck" are not allowed either.
- Describing a product as being "for DuckDB" is allowed, if our own brand comes first and it is clearly independent.
- DuckDB's logo may not be altered or combined with other logos.

They do not say how this applies to a package name that describes what the package connects.

## Options for the name

1. **`@shreyas-agarwal/react-native-duckdb`.** The scope shows who publishes it, so it does not look official, and the rest says what it is. People searching for DuckDB and React Native will find it. pietgk's project names its package the same way.
2. **A new name without a scope, such as `react-native-nitro-duckdb`.** Free on npm and follows a common pattern, but nothing in it says it is unofficial.
3. **Our own brand name, with no "duck" in it.** Safest under the guidelines, but harder to find, and we would need a good name.

## Options for the version numbers

1. **Our own semantic versions.** A version says what changed for apps that use this library.
2. **Copy DuckDB's version.** Shows the engine version at a glance, but leaves no room for our own fixes and breaking changes.

## Decision

**Name: option 1, once the DuckDB Foundation has confirmed it is acceptable.** We ask before publishing anything. If they object, we use option 3.

**Versions: our own**, following these rules:

| Change | Our version |
|---|---|
| DuckDB patch release, such as 2.0.1 to 2.0.2 | Patch |
| New feature, or dropping an old React Native version | Minor |
| New DuckDB LTS version, or a breaking change to our API | Major |

- A new DuckDB LTS is a major version because it can change SQL behaviour, and older versions may not be able to read the files it creates.
- The first releases are `1.0.0-beta.1` and onwards, published under npm's `beta` tag. `1.0.0` comes after the suite has passed on a real iPhone ([0004](0004-device-testing.md)).
- The README and release notes state the DuckDB version for each release, and apps can read it at runtime from `HybridDuckDB`.

**Branding:** we do not use DuckDB's logo, and the README says that DuckDB is a trademark of the DuckDB Foundation and that this project is independent.

## Consequences

- The npm scope has to be registered before the first release. No package is published under it today.
- Import paths, docs, the Expo plugin name and the `react-native-duckdb` key in an app's `package.json` all contain the current name. They change together, shortly before the first release, so the code stays easy to compare with upstream until then.
- The old banner and logo are removed, because they combined DuckDB's logo with React's.
- If the project ever moves to an organisation, the package needs a new name.
