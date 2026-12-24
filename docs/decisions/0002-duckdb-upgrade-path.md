# 0002: Port to the C API on DuckDB 1.4.4, then upgrade to 2.0

Status: Accepted, 24/12/2026. Issue: #4.

## Context

The library is on DuckDB 1.4.4 and uses DuckDB's internal C++ classes, which can change in any release. Two changes are planned: move the native code to the C API (#15), and upgrade to DuckDB 2.0 (#16). This record settles the order, and how we follow DuckDB afterwards.

DuckDB's support dates:

| Version | Type | Supported until |
|---|---|---|
| 1.4 | LTS | 17/11/2026, already ended |
| 1.5 | Extended support | March 2027 |
| 2.0 | LTS, latest is 2.0.1 | October 2027 |
| 2.1 | Not LTS | Planned for the first half of 2027 |

Every other DuckDB version is an LTS.

We compared `duckdb.h` in 1.4.4 and 2.0.1. All 459 functions in 1.4.4 are still in 2.0.1, and the only signature changes are `()` becoming `(void)`. Code written against the C API on 1.4.4 should therefore compile against 2.0.1. Behaviour can still differ.

## Options

1. **Port on 1.4.4, then upgrade.** The port is checked against tests that already pass on 1.4.4, so a failure points at the port. The upgrade that follows is mostly build work. The cost is some time spent on a version that is out of support.
2. **Upgrade the C++ code, then port.** Reaches 2.0 sooner. pietgk/react-native-duckdb shows it is feasible: its upgrade changed about 500 lines, mostly result handling. We would then replace most of that code in the port.
3. **Do both at once.** Fewest steps, but a failure could come from either change.

We also considered Rust as the target instead of the C API. DuckDB's Rust crate, `duckdb-rs`, is a wrapper around the same C API, so it is no more stable and has the same streaming limitation described below. Nitro generates bindings for C++, Swift and Kotlin only, so Rust would need its own bridge to C++ and a Rust toolchain for every iOS and Android target.

## Decision

Option 1, in this order:

1. Get CI green on 1.4.4 (#11, #12) and record the baseline (#14).
2. Port to the stable C API (`duckdb.h`) on 1.4.4 (#15).
3. Upgrade to the latest 2.0.x release (#16, #17). We skip 1.5.

**No release is published on 1.4.** The first release (M5) is on 2.0.

**After that, we follow LTS releases:**

- Patch releases of the LTS version we are on are taken as they come out.
- We skip versions that are not LTS, such as 2.1, unless we need something in them.
- We move to the next LTS before support for the current one ends.
- Every bump is a pull request that must pass the full build and the on-device tests (#10, #19).

**Removals are handled before they land.** Single-arrow lambdas are off by default in 2.0 and removed in 2.1, so tests, docs and examples use only the `lambda x:` form (#17), and we do not use the setting that turns the old syntax back on.

## Consequences

- **Streaming is the main risk in the port.** In 1.4.4, the C API can only stream results through functions deprecated since 1.0, such as `duckdb_pending_prepared_streaming`. They are still in 2.0.1 but are marked for removal. The new C API v2 supports streaming, but it is not stable yet. #15 must decide how streaming works and how we would replace these functions.
- Linking extensions changes in 2.0: they must be registered with `duckdb_register_static_extensions()`, which is not part of `duckdb.h`. That is upgrade work (#16), not part of the port.
- Users wait longer for 2.0 than with option 2. Anyone who needs it now can use pietgk/react-native-duckdb.
- Following LTS releases means new DuckDB features can reach users a version late.
