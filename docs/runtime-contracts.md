# Runtime correctness contracts

## Company calendar
All datetime-local inputs, filters and displayed request timestamps use UTC. Offset-qualified ISO timestamps are converted to UTC. Invalid normalized dates are rejected, and leave intervals are bounded to 366 elapsed days. Business duration retains the previous eligible elapsed hours divided by 24 policy, excluding UTC weekends and the configured company holidays, floored to two decimal places. Quota aggregation uses hundredths of a day. Holidays are still a configured 2026 list; no new HR calendar or working-hours policy is implied.

## CSV
Manager import parses records (including quoted CR/LF, commas, escaped quotes, BOM), reports physical starting line numbers, rejects malformed records, duplicate headers/IDs, invalid dates/statuses, overlong reasons and inconsistent audit timestamps. Missing status defaults to Submitted; unknown status does not. Accepted records are validated sequentially against the previous committed collection and earlier accepted rows. Imports can contain historical dates; active rows must satisfy shared overlap and quota checks, inactive rows must still have valid positive duration. Existing IDs preserve original creation timestamp and history. Existing status transitions require the lifecycle commands, terminal records cannot be edited, and unchanged records are no-ops. New historical records can have a supplied status. Valid rows are committed together, invalid rows are reported. Spreadsheet-safe export intentionally prefixes formula-like values; it is not lossless for those cells. The 2MB browser limit remains.

## Storage and concurrency
The existing key is retained. Missing storage seeds 40 valid demo requests; an empty array is a valid committed state. Malformed JSON, invalid record shape and duplicate IDs block writes without overwriting the original. The UI offers an original-data export when available; recovery requires inspecting/restoring the stored data and reloading. Previously valid-shaped legacy demo data is preserved, including zero-day legacy rows, existing overlaps and overdrawn balances; no silent migration or deletion. New requests and imports cannot introduce those defects. Quota calculation ignores negative/nonfinite legacy values defensively.

The app writes before publishing state, retains the last committed snapshot on failure, and checks the raw stored value against its expected snapshot. A changed role, committed mutation or newer file selection invalidates an outstanding file read. This is same-tab revision control and best-effort cross-tab conflict detection, not atomic compare-and-swap across browser tabs or multi-user transaction isolation. Use a server-side transactional store for authoritative multi-user operation. 

The 10,000-record stress generator is explicit, separate from default seeding, with inactive requests so it cannot consume leave balance. Existing stored datasets are not replaced.

No new runtime dependencies. Coverage now includes storage; existing thresholds are retained.
