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
- Business-day duration calculation excludes weekends and configured company holidays.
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
npm test
```

### End-to-End Test (Playwright)

```bash
npx --no-install playwright install chromium
npm run test:e2e:build
```

## Unit Tests

Tests are included for:

- Date utilities in [src/lib/date.test.ts](/Users/Leo/Documents/LeaveRequest/src/lib/date.test.ts)
  - floor-to-2-decimal behavior
  - business-day duration behavior (weekends/holidays excluded)
- Validation logic in [src/lib/validation.test.ts](/Users/Leo/Documents/LeaveRequest/src/lib/validation.test.ts)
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

- [tests/e2e/user-flow.spec.ts](/Users/Leo/Documents/LeaveRequest/tests/e2e/user-flow.spec.ts)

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

- [.github/workflows/deploy.yml](/Users/Leo/Documents/LeaveRequest/.github/workflows/deploy.yml)
- [.github/workflows/lighthouse.yml](/Users/Leo/Documents/LeaveRequest/.github/workflows/lighthouse.yml)

The [quality and deployment workflow](.github/workflows/deploy.yml) runs on every pull request, main push and manual dispatch. It installs locked dependencies, checks coverage, builds once for release, tests the production artifact in Chromium, and runs the Lighthouse assertion job. The stable `leave-request-quality` aggregate check succeeds only when both verification jobs pass. Only main can deploy, and deployment consumes the exact artifact verified by Playwright.

Lighthouse reports remain available in Actions artifacts and the run summary. Accessibility, SEO and best-practice scores must be at least 0.90; performance below 0.85 is warning-only. The separate Lighthouse workflow can also be dispatched manually. Report generation does not turn an assertion failure into success.

See [CI verification and release gates](docs/quality-gates.md) for commands, coverage scope, pinned versions and repository settings.

## Maintainability Notes

- Main dashboard UI is split into focused components:
  - [Toolbar.tsx](/Users/Leo/Documents/LeaveRequest/src/components/Toolbar.tsx)
  - [Filters.tsx](/Users/Leo/Documents/LeaveRequest/src/components/Filters.tsx)
  - [RequestTable.tsx](/Users/Leo/Documents/LeaveRequest/src/components/RequestTable.tsx)
  - [DetailsDrawer.tsx](/Users/Leo/Documents/LeaveRequest/src/components/DetailsDrawer.tsx)

## Notes

- Local storage key: `leave-requests-v1`. Empty arrays stay empty; corrupt data is preserved and writes are blocked. See [runtime contracts](docs/runtime-contracts.md).
- Company holidays are configured in [src/lib/constants.ts](/Users/Leo/Documents/LeaveRequest/src/lib/constants.ts).
- SEO metadata and social tags are set in [index.html](/Users/Leo/Documents/LeaveRequest/index.html).
- Search crawler rules are set in [public/robots.txt](/Users/Leo/Documents/LeaveRequest/public/robots.txt).
- Privacy/security policy page: [public/privacy-security.html](/Users/Leo/Documents/LeaveRequest/public/privacy-security.html).
