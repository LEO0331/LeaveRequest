# CI verification and release gates

Use Node 22.23.5 and npm 10.9.9, as recorded in `.node-version` and `.npm-version`. CI uses Ubuntu 24.04 and direct GitHub Actions pinned to commit SHAs. Browser and test-tool versions are resolved by the committed npm lockfile (Playwright 1.59.1, Vitest 4.1.11 at the initial baseline). Hosted runner images, OS packages and Lighthouse/Chrome availability are not fully hermetic.

## Local verification

```sh
npm ci
npm ci --prefix tooling/advanced --ignore-scripts
npm run check:static
npm run test:coverage
npm run test:mutation
npm run build
npx --no-install playwright install chromium
npm run test:e2e
```

Alternatively, use `npm run test:e2e:build` to rebuild before running the browser tests. Playwright serves the built `dist/` with Vite preview at `/LeaveRequest/`, not the development server. Browser scenarios use UTC, a fixed clock and seeded isolated storage. CI installs Chromium with its OS dependencies and retries transient installation failures up to three times; persistent failure remains blocking.

## Coverage

All Vitest tests run, with aggregate floors on seven modules (`app-layer.ts`, `constants.ts`, `csv.ts`, `date.ts`, `validation.ts`, `storage.ts`, `domain/commands.ts`): lines 80%, statements 80%, branches 75%, functions 85%. These conservative starting floors are based on the older scoped report, not fresh whole-application coverage. PDF generation and UI remain outside the coverage threshold scope. Never treat excluded files as covered. Reports are generated in `coverage-ci/` and uploaded to Actions, not committed. The old tracked coverage report was removed.

## Release gates

- Every pull request runs the stable `leave-request-quality` aggregate check. It requires successful static/architecture/hygiene checks, tests/coverage, targeted mutation testing, typechecking/build, built-artifact browser tests and Lighthouse assertions. No path filters can leave this check permanently pending.
- The main build uploads its verified `dist/` artifact only after browser tests pass; deployment requires the aggregate check and consumes that same artifact.
- Lighthouse builds the same revision separately and reports accessibility, SEO and best-practice assertions (0.90 minimum); performance (0.85) remains warning-only. Diagnostic reporting is followed by an explicit outcome check, including when Lighthouse fails. Reports remain in artifacts and the run summary; PR comments are no longer required, so fork PRs do not need write access. Temporary public Lighthouse reports concern the synthetic demo only.
- PR and non-main dispatches never deploy. Pages write and identity-token permissions are restricted to the main deployment job.

## Repository administrator setup

In Settings > Pages, retain GitHub Actions as the source. In Settings > Branches or Rulesets, require pull requests and require `leave-request-quality` to pass on main; require branches to be up to date. Do not require the main-only deployment job. Branch protection is a repository setting and cannot be established just by merging this workflow.

## Advanced verification

See [advanced-testing.md](advanced-testing.md). Install the additional pinned mutation tooling with `npm ci --prefix tooling/advanced --ignore-scripts`, then run `npm run test:mutation`. The existing aggregate coverage and release checks are unchanged; the targeted mutation threshold is 80%. The verification job allows 30 minutes overall and 10 minutes for mutation testing; persistent failures block release.

Repository hygiene is enforced within `check:static`; see [repository-hygiene.md](repository-hygiene.md) for scope and limitations.
