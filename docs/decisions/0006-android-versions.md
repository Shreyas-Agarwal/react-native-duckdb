# 0006: Support Android 10 and newer, and test on the oldest and the newest version

Status: Accepted, 26/12/2026. Replaces the Android minimum in [0003](0003-supported-versions.md).

## Context

[0003](0003-supported-versions.md) took React Native's minimum, Android 7, which nothing tested. The CI emulator ran Android 15, for no recorded reason.

The library should support the phones people really use, including the low-cost ones common in fields such as construction. Phones there are replaced every three to five years, so the oldest should run Android 11.

Share of active devices, from [Google's figures](https://dl.google.com/android/studio/metadata/distributions.json) of 01/10/2026:

| Oldest supported version | Devices covered |
|---|---:|
| Android 7 | 99.4% |
| Android 9 | 97.0% |
| **Android 10** | **93.9%** |
| Android 11 | 88.2% |

## Decision

- **The minimum is Android 10 (API 29)**, one version below the oldest we expect, as a margin.
- **Tests run on both ends of the range.** Pull requests test on Android 17, the newest. Every merge to `main` also tests on Android 10. Versions in between are not tested, because problems mostly appear at the ends.

## Consequences

- About 6% of active devices worldwide are left out.
- Apps that use the library must set their own minimum to Android 10. React Native and Expo default to an older one, so the build stops with a message that says what to change.
- The replacement for `aligned_alloc`, needed before Android 9, is gone.
- An emulator does not show how Android 17 limits an app's memory on a real phone. That is part of the check before a release.
