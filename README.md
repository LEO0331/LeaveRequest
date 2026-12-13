# Leave Management System

Interactive Leave Management System built with React, TypeScript, and MUI to manage, approve, validate, and load-test employee leave requests.

## Features

- 40 invariant-valid demo requests on first use, persisted in browser local storage; a separate 10,000-record stress fixture for testing.
- Role-aware workflow (`Employee` / `Manager`) with statuses:
  - `Submitted`
  - `Approved`
  - `Rejected`
  - `Cancelled`
- Audit trail per request, including create/edit/approve/reject/cancel/import events.
- Dashboard table with:
  - Global keyword search
  - User/date/status filtering
  - Column sorting
  - Optional grouping summary by client
- Request details drawer actions:
  - Edit request
  - Approve request (Manager)
  - Reject request (Manager)
  - Cancel request (Employee)
  - Delete request (Manager)
- Leave balance tracking by leave type quota:
  - Personal: 7 days
  - Sick: 10 days
  - Vacation: 15 days
  - Bereavement: 5 days
- Balance-aware validation blocks requests that exceed remaining quota.
- Business-day duration uses the explicit UTC company calendar, excludes weekends and configured holidays, and retains the eligible-hours-divided-by-24 policy.
- CSV import/export for bulk operations:
  - Export filtered rows to CSV
  - Import CSV (validated inserts and same-status active updates) from Manager role
  - Download CSV template for faster onboarding
  - Row-level import validation error report auto-download (`leave-import-errors-*.csv`)
  - Import guardrails: CSV-only extension and max 2MB file size
  - CSV formula-injection hardening for exported values
- PDF export for reporting:
  - Export filtered rows to a paginated PDF report
  - Includes generated timestamp, active filters, sort mode, role, and table rows
  - PDF libraries are lazy-loaded on demand to reduce initial bundle size
- Build output compression:
  - Gzip (`.gz`) and Brotli (`.br`) assets generated via `vite-plugin-compression`
- Cache strategy:
  - Long-cache rules for static assets provided in `public/_headers`
  - HTML pages are set to `must-revalidate`

## Validation Rules

Validation runs on submit/save and blocks if:

- Request overlaps with another active period for the same user.
- Start date is in the past.
- End date is before start date.
- Reason is empty.
- Calculated duration is zero/negative.
- Leave type or user is missing.
- Requested duration exceeds remaining leave balance.

## Tech Stack

- React + Vite
- TypeScript
- MUI (Material UI)
- Vitest (unit tests)
- jsPDF + jspdf-autotable (PDF reports)

## Engineering contracts

Read [AGENTS.md](AGENTS.md) before modifying this repository. See [domain contracts](docs/domain-contracts.md), [runtime contracts](docs/runtime-contracts.md), [advanced verification](docs/advanced-testing.md), and [repository hygiene](docs/repository-hygiene.md). This is a client-only synthetic HR demo, not an authenticated multi-user HR system.

## Getting Started

### Prerequisites

- Node.js 22.23.5 (see `.node-version`)
- npm 10.9.9 (see `.npm-version`)

### Install

```bash
npm ci
```

### Run Locally

```bash
npm run dev
```

### Build

```bash
npm run build
```

### Test

```bash
npm run check:static
npm run test:coverage
npm run test:properties
npm ci --prefix tooling/advanced --ignore-scripts
npm run test:mutation
```

### End-to-End Test (Playwright)

```bash
npx --no-install playwright install chromium
npm run test:e2e:build
```

## Unit Tests

Tests are included for:

- Date utilities in [src/lib/date.test.ts](src/lib/date.test.ts)
  - floor-to-2-decimal behavior
  - business-day duration behavior (weekends/holidays excluded)
- Validation logic in [src/lib/validation.test.ts](src/lib/validation.test.ts)
  - overlap detection behavior
  - cancelled overlap exclusion
  - required field/date rules
  - leave balance limit enforcement
  - used-balance aggregation logic

## E2E Tests

Playwright E2E coverage now includes:

- Home to dashboard navigation (and return to home)
- Employee creates and cancels a leave request
- Manager approves and deletes a submitted request

Spec file:

- [tests/e2e/user-flow.spec.ts](tests/e2e/user-flow.spec.ts)

Additional browser tests cover persistence across reload, corrupt storage, write failures, conflicting snapshots, stale file reads, and partial imports: [runtime-safety.spec.ts](tests/e2e/runtime-safety.spec.ts).

## CSV Format

Import/export CSV columns:

- `id`
- `userId`
- `leaveType`
- `startDate`
- `endDate`
- `reason`
- `status`
- `createdAt`
- `updatedAt`

Notes:

- Unknown users/leave types are skipped during import.
- Imported rows are validated in file order. Existing statuses cannot be overwritten; unchanged records are no-ops. Historical dates are allowed for imports.
- Import validation issues are exported as a downloadable CSV report.

## Deployment (GitHub Pages)

Workflow file:

- [.github/workflows/deploy.yml](.github/workflows/deploy.yml)
- [.github/workflows/lighthouse.yml](.github/workflows/lighthouse.yml)

The [quality and deployment workflow](.github/workflows/deploy.yml) runs on every pull request, main push and manual dispatch. It installs locked dependencies, enforces static and repository hygiene checks, runs generated/model/golden tests and coverage, enforces targeted mutation testing, builds once for release, tests the production artifact in Chromium, and runs the Lighthouse assertion job. The stable `leave-request-quality` aggregate check succeeds only when both verification jobs pass. Only main can deploy, and deployment consumes the exact artifact verified by Playwright.

Lighthouse reports remain available in Actions artifacts and the run summary. Accessibility, SEO and best-practice scores must be at least 0.90; performance below 0.85 is warning-only. The separate Lighthouse workflow can also be dispatched manually. Report generation does not turn an assertion failure into success.

See [CI verification and release gates](docs/quality-gates.md) for commands, coverage scope, pinned versions and repository settings.

## Maintainability Notes

- Main dashboard UI is split into focused components:
  - [Toolbar.tsx](src/components/Toolbar.tsx)
  - [Filters.tsx](src/components/Filters.tsx)
  - [RequestTable.tsx](src/components/RequestTable.tsx)
  - [DetailsDrawer.tsx](src/components/DetailsDrawer.tsx)

## Notes

- Local storage key: `leave-requests-v1`. Empty arrays stay empty; corrupt data is preserved and writes are blocked. See [runtime contracts](docs/runtime-contracts.md).
- Company holidays are configured in [src/lib/constants.ts](src/lib/constants.ts).
- SEO metadata and social tags are set in [index.html](index.html).
- Search crawler rules are set in [public/robots.txt](public/robots.txt).
- Privacy/security policy page: [public/privacy-security.html](public/privacy-security.html).
