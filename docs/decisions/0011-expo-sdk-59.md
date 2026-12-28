# 0011: Support Expo from SDK 59

Status: Accepted, 29/12/2026. Issue: #130. Replaces the Expo versions in [0003](0003-supported-versions.md). The rest of it still applies.

## Context

[0003](0003-supported-versions.md) supports every Expo SDK built on a React Native version that we support. That includes SDK 58, which uses React Native 0.88.

- **We require Android NDK 28.2 or newer.** SDK 58 uses 27.1 and has no simple setting to change it.
- **SDK 59 uses React Native 0.89**, which already comes with NDK 28.2. A new app with a preview of SDK 59 (59.0.7) built and worked on Android 7 and 17 without any NDK setting.
- **We have never tested SDK 58.**

## Options

1. **Set the NDK for SDK 58 from our config plugin.** More people can use the library, but the plugin has to change build files that Expo generates, for a version that is about to be replaced.
2. **Start with SDK 59.** Nothing to work around, but apps on SDK 58 have to upgrade first.

## Decision

**Option 2.** The oldest supported Expo version is SDK 59. After that the rule in 0003 applies again.

## Consequences

- Installing the library in an Expo SDK 58 app gives a warning or an error about the `expo` version, depending on the package manager.
- React Native 0.87 and 0.88 stay supported in apps without Expo, where the NDK version is one line in `android/build.gradle`.
