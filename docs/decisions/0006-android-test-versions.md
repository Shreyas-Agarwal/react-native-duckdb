# 0006: Test on the oldest and the newest supported Android version

Status: Accepted, 26/12/2026. Adds to [0004](0004-device-testing.md).

## Context

[0003](0003-supported-versions.md) sets the minimum at Android 7, but nothing tested it. The CI emulator ran only Android 15, for no recorded reason.

We considered raising the minimum to Android 10. It would leave out about 6% of active devices in [Google's figures](https://dl.google.com/android/studio/metadata/distributions.json) of 01/10/2026, and every app that uses the library would have to raise its own minimum to match. All it would save us is a small replacement for `aligned_alloc`, which Android has only had since version 9.

## Decision

- **The minimum stays at Android 7 (API 24)**, the same as React Native.
- **Pull requests test on Android 17**, the newest version, where new restrictions appear first.
- **Every merge to `main` also tests on Android 7.** Problems there are rarer, so they do not slow down every pull request.
- Versions in between are not tested, because problems mostly appear at the ends.

## Consequences

- A problem on Android 7 shows up only after merging. A manual run of the workflow on a branch tests both versions.
- An emulator does not show how Android 17 limits an app's memory on a real phone. That is part of the check before a release.
