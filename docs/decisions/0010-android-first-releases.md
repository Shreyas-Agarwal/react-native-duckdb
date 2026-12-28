# 0010: Release for Android first

Status: Accepted, 28/12/2026. Issue: #22. Replaces the iPhone requirement in [0004](0004-device-testing.md), and the order of the first releases in [0005](0005-package-name-and-versions.md). The rest of both still applies.

## Context

[0004](0004-device-testing.md) requires the suite to pass on a real iPhone before every release, and marks every release as a pre-release until it has. [0005](0005-package-name-and-versions.md) therefore puts `1.0.0` after that test, and starts with `1.0.0-beta.1`.

- **Android is ready for it.** The suite runs in CI on the oldest and the newest supported version, and has passed on a real phone.
- **iOS cannot be tested.** GitHub rarely has a free Mac for us, we have no Mac or iPhone, and nothing in this fork has passed on iOS yet, not even in the simulator. We cannot say when that changes.
- **The name is not ours yet.** npm only gives a name to a published package ([0009](0009-name-zugvogel.md)).

## Options

1. **Keep waiting for iOS.** One promise for both platforms, but Android users wait for something we do not control.
2. **Release for Android, with iOS marked as experimental.** Android users get a stable version. Some people will install it for iOS anyway and run into problems.
3. **Remove the iOS code until it is tested.** Nobody can misunderstand it, but the code would stop being kept up to date, and bringing it back later is more work.

## Decision

**Option 2.** iOS does not block any release, including `1.0.0`.

- **Android keeps its bar:** before every release from the beta on, the suite passes on a real Android phone.
- **iOS is experimental** until the suite has passed in the simulator and on a real iPhone. Until then the promises of our version numbers cover Android only, and an iOS fix can change anything in a patch release.
- **We say so where people decide:** the README, the npm page and the release notes all state that iOS is experimental and what has been tested.
- **When iOS has passed both tests**, a minor version makes it supported, and from then on the iPhone requirement in 0004 applies again.

**The first releases are:**

| Version | npm tag | What it is for |
|---|---|---|
| `1.0.0-alpha.0` | `alpha` | Gets the name on npm. It compiles DuckDB from source |
| `1.0.0-beta.1` and onwards | `beta` | For people to try, with prebuilt DuckDB on Android |
| `1.0.0` | `latest` | Stable on Android |

## Consequences

- npm also shows the first version as `latest`, whatever its tag, so the alpha's npm page has to say clearly what it is.
- The iOS issues are in a milestone of their own, which no release waits for.
- Changes to the shared C++ code can break iOS without anyone noticing. CI keeps trying to get a Mac, and a broken iOS build does not stop a release.
