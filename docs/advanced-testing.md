# Advanced verification

Use the pinned Node/npm toolchain and `npm ci`. The root lockfile pins fast-check 4.11.0, and the separate development-only mutation-tooling manifest pins Stryker 10.1.1 and its transitive dependency overrides. Neither is a runtime dependency.

## Generated and model-based tests

`npm run test:properties` runs five seeded fast-check properties (200 cases each) and a lifecycle model (150 generated command sequences, up to 60 steps each). Failures include seed and shrink path. The properties compare UTC duration to an independent hourly oracle, overlap to half-open interval intersection, balance to integer accounting, and exercise CSV round trips and malformed CSV. The model uses an independent role/status transition table and checks acceptance, identity uniqueness, audit length, edited reason, duration, balance conservation and input immutability after each command. It starts from an empty state and uses three non-overlapping one-day requests; it is bounded executable testing, not exhaustive formal verification.

## Golden files

The reviewed CSV files in tests/fixtures are compared byte-for-byte (LF, no trailing newline). They cover multiline quoted data, spreadsheet formula neutralization and error reports. Never regenerate golden files just to silence a failing check. Formula-safe export deliberately modifies dangerous cells.

## Browser tests

The built Pages artifact is tested with the existing Chromium config. A fixed UTC clock and isolated storage distinguish a valid empty store, corrupted data, successful persistence across reload, quota failure, an external raw storage replacement, a role change during file read, competing file reads and partial imports. File reads and browser storage failures are injected, not dependent on timing or actual disk quota. External storage replacement models a stale tab snapshot; it does not prove atomic concurrent tab writes.

## Mutation testing

```sh
npm ci --prefix tooling/advanced --ignore-scripts
npm run test:mutation
```

Stryker uses isolated sandboxes and runs the focused domain and mutation-guard suites via the locked root Vitest executable. The selected lines cover role/status guards, strict half-open overlap boundaries, the exact quota boundary and the expected-storage comparison. The blocking mutation score is 80%; this is a deliberately targeted score, not repository-wide mutation coverage. Review surviving mutants before broadening scope; update line ranges when the guards move. The JSON report is uploaded by CI. Existing coverage floors (80% lines/statements, 75% branches, 85% functions) remain unchanged.

No production backend, formal proof or transactional cross-tab locking is added by these tests. Legacy invalid-shaped data, actual device failures and multi-user concurrency remain separate concerns.
