# 0003: Support what React Native supports, on 64-bit devices

Status: Accepted, 24/12/2026. Issue: #9. The Android minimum is superseded by [0006](0006-android-versions.md).

## Context

The inherited code declares Android 7.0 (API 24), React Native's own iOS minimum, React Native 0.76, Nitro 0.33 and Expo SDK 51. Nothing tests those claims, and the example app runs on React Native 0.82.

What the platforms require today:

- **React Native** supports its latest three minor versions, now 0.87, 0.88 and 0.89. All three need Android 7.0 and iOS 15.1 or newer, and Xcode 26 to build.
- **Expo SDK 58** uses React Native 0.88 and needs iOS 16.4.
- **Google Play** requires native libraries to support 16 KB memory pages. Our Android build already passes the NDK flag for this.
- **The App Store** requires apps to be built with Xcode 26 or newer.
- **DuckDB** lists 64-bit ARM as its only Android platform, with partial support.
- **GitHub's runners** have iOS simulators from iOS 18.0. Older ones are not installed.

## Options

1. **Keep the old, wide ranges.** Looks generous, but we cannot test it, and React Native itself no longer fixes bugs in those versions.
2. **Follow React Native's own support window.** The range moves with React Native, is small enough to test, and needs no separate debate each time.
3. **Support only the latest version.** Least work, but it forces apps to upgrade React Native in step with us.

## Decision

Option 2. At each release we support:

| | Supported | Today |
|---|---|---|
| React Native | The three minor versions React Native supports, New Architecture only | 0.87 to 0.89 |
| Expo | SDKs built on those versions | SDK 58 |
| Nitro Modules | From the version our bindings are generated with | Set when we regenerate them |
| Android | Android 10, see [0006](0006-android-versions.md) | 10 (API 29) |
| Android processors | 64-bit only: `arm64-v8a`, and `x86_64` for emulators | |
| iOS | React Native's minimum, or Expo's if higher | 15.1, or 16.4 with Expo |
| iOS simulator | Apple silicon only | |
| Xcode | What React Native and the App Store require | 26 |

**We say what is tested, not only what is allowed.** The README shows the oldest version each platform is tested on next to its minimum. For iOS that is a real gap: the minimum is 15.1, but the oldest version we can test is 18.

**32-bit Android is dropped.** `httpfs` is already left out there without an error, DuckDB does not list it as a platform, and each extra processor type adds a full DuckDB build.

## Consequences

- The example app has to move from React Native 0.82 to a supported version. That happens after the first CI builds are green, so we know what broke if something does.
- Apps that build for 32-bit Android must limit `reactNativeArchitectures` to the 64-bit types. The docs have to say so, and the build should fail with a clear message instead of producing an app that crashes on those devices.
- Contributors on Intel Macs cannot run the iOS example app.
- Dropping an old React Native version is expected in a minor release and is listed in the release notes.
- CI checks that the Android library is aligned for 16 KB pages.
