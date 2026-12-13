# Domain commands and architecture

The client-only demo routes create, edit, approve, reject, cancel, delete and parsed CSV import through `src/domain/commands.ts`. The domain accepts a readonly request collection, a discriminated command, and a context containing role, time and ID generator. It returns a discriminated success/error result; it never accesses React or browser storage. The UI uses the same permission function as mutation execution. Validated drafts are branded internally; record construction cannot accept an unrefined form draft. The validation clock is injected at the command boundary.

| Operation | Employee | Manager |
| --- | --- | --- |
| Create | yes | yes |
| Edit | submitted/approved | submitted/approved |
| Approve/reject | no | submitted only |
| Cancel | submitted/approved | no |
| Delete | no | any status |
| Import | no | yes |

These are the existing simulated-role rules, not authentication or authoritative RBAC. Edits retain original ID, creation time, status and history. Submitted and approved requests reserve quota; approval does not reserve twice. The same timestamp is used for each mutation and its audit entry. Deletion intentionally removes local history under the current demo policy. Import now uses shared draft validation with explicit historical-active and historical-inactive policies. Existing statuses cannot change by CSV. See [runtime contracts](runtime-contracts.md) for recovery, UTC calendar, legacy data and concurrency limitations.

## Static checks

Run `npm run check:static`. Strict TypeScript, syntax-aware custom lint and architecture regression checks use the existing locked TypeScript compiler API, with no new dependency. The rules constrain direct imports into the domain, prevent presentation imports of storage or mutation APIs, prevent pure libraries from depending on domain commands, prohibit common ambient I/O/time/randomness in domain code, and enforce whitespace/final newline in the new domain module. This is not a sandbox or whole-program analysis. Full ESLint/Prettier adoption is deferred rather than fabricating lockfile entries; formatting enforcement is a limited source-style check.

The coverage gate includes the command and storage modules without lowering thresholds. PR D adds targeted mutation and generated tests. PR E adds [repository hygiene](repository-hygiene.md) to `check:static`. No change to verified-artifact deployment gating.
