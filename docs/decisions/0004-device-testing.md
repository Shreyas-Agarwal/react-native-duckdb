# 0004: Test every code change on an emulator and a simulator, and every release on real phones

Status: Accepted, 24/12/2026. Issue: #10. The requirement to pass on a real iPhone before a release is superseded by [0010](0010-android-first-releases.md).

## Context

The example app contains a good on-device test suite, but it only runs when someone taps through the app, and its results only appear on screen. Jest is set up but has no tests.

What we have to work with:

- **An Android phone.** There is no iPhone or Mac available, so all iOS building and testing happens in CI.
- **Free CI.** Standard GitHub runners cost nothing for a public repository, but native builds are slow and the build cache is limited to 10 GB (#12).

Emulators and simulators leave real gaps:

- The Android emulator on GitHub's Linux runners is `x86_64`, while phones are ARM.
- The iOS simulator uses the Mac's certificates and memory, so it cannot prove that HTTPS works on an iPhone or that large queries stay within an iPhone's memory limit.

## Options

1. **Build only in CI, test by hand.** Cheap, but nobody would test iOS at all.
2. **Emulator and simulator in CI, real phones before a release.** Catches most problems on the pull request, and leaves the rest to a short release check.
3. **Real phones on every pull request.** Best coverage, but it depends on a paid or sponsored service for everyday work.

## Decision

Option 2.

| When | What runs |
|---|---|
| Every pull request | Type check, lint, Jest |
| Pull requests that change code | The on-device suite on one Android emulator and one iOS simulator |
| Weekly, and on demand | The suite on the oldest and newest testable versions from [0003](0003-supported-versions.md), plus tests that use the internet |
| Before every release | The suite on a real Android phone and a real iPhone |

**Update, 25/12/2026:** iOS runs nightly and on demand instead of on every pull request. GitHub often has no free Mac, and cancels the job after 15 minutes in the queue. A pull request that changes iOS code needs an iOS run started by hand.

**Update, 26/12/2026:** instead of nightly, iOS is tried every 3 hours until a Mac has run the latest commit on `main`. The three runs before this change never got one.

**Update, 26/12/2026:** pull requests test on Android 17, and every merge to `main` also tests on Android 7, the minimum. See [0006](0006-android-test-versions.md).

**How the suite runs in CI**

- The example app gets a test mode: started with a flag, it runs every test without any tapping and writes the results as JSON.
- CI fails if any test fails, if the app crashes, if it times out, or if fewer tests ran than expected.
- We prove the setup can fail: a deliberately failing test must turn CI red. pietgk/react-native-duckdb does the same check.
- Pull request tests use files served locally, not other people's websites, which `remote.test.ts` relies on today.
- Failed tests are not retried silently. A flaky test gets an issue.

**Real iPhone**

- We use a device testing service, and never rely on someone's personal phone.
- First choice is BrowserStack, which runs a free programme for open-source projects and supports Maestro on real iPhones. We still need to confirm that we are eligible and that it accepts our app without a paid Apple developer account.
- The fallback is AWS Device Farm, with 1,000 free minutes once and $0.17 a minute after that.
- **Until the suite has passed on a real iPhone, every release is marked as a pre-release**, and the README says iOS is tested on the simulator only.

## Consequences

- Building the test mode is the first piece of work, and the CI test jobs depend on it.
- iOS problems have to be diagnosed from CI, so the jobs must keep crash logs and simulator logs, and there must be a way to start an iOS run by hand.
- Device services need a script that drives the app. A small Maestro flow that starts the test mode and waits for the result is enough; the JSON stays the source of truth.
- The first stable release depends on getting access to a real iPhone. We should apply early.
