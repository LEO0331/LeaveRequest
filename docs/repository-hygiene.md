# Repository hygiene and agent governance

[AGENTS.md](../AGENTS.md) records the engineering boundary and mandatory review/verification rules. The existing TypeScript compiler API is reused for a focused AST hygiene checker; no new package is required.

```sh
npm run check:hygiene
npm run check:static
```

The first command runs checker regression tests and inspects the current repository; the second includes it alongside strict TypeScript, source lint and architecture tests. CI runs it before behavioral tests. Run from a Git checkout, because the generated-path guard checks `git ls-files` rather than filesystem presence.

## Scope

- Direct named/default exports in `src/` and `scripts/` are checked for consumers. Named/aliased imports, type imports and explicit re-exports count. Tests count as consumers. Literal dynamic imports and whole-module imports conservatively count all exports of that module. Framework configuration defaults are excluded. Star re-exports in checked modules are unsupported; use explicit names. The checker does not prove whole-program reachability, analyze computed loading, detect arbitrary dead files or inspect CSS/HTML.
- Static, literal dynamic and type import references in source, scripts, browser tests and the Vite/Playwright configs are compared with direct dependencies. Executables and config-driven packages are credited only via specific script/config references. Emotion packages are credited through actual MUI use and its locked peer declarations; Node/React type packages via actual configuration/imports. The separate mutation tooling declaration is matched to the root script invocation. This is not a transitive security scanner or a replacement for npm lockfile validation.
- Tracked coverage, agent runtime state, build output, installed dependencies and generated diagnostics are rejected; locally generated ignored files are allowed. CSV golden files and UI snapshots remain reviewed fixtures.

## Initial cleanup

Removed historical generated coverage and local `.omx/` session/state files from the current tree, without inspecting their potentially sensitive contents. Added ignore rules and a tracked-path guard. Four internal result/interface declarations no longer expose unused public exports; their definitions and behavior remain. The unused direct `axe-core` declaration was removed, while `vitest-axe` continues to resolve the existing locked transitive dependency. No existing runtime dependency was removed.

Deleting current-tree files does not erase prior Git commits, forks or cached copies. The repository is public; separately review historical exposure and rotate any credentials if found. History rewriting and repository setting changes require explicit authorization.

See the current [quality gates](quality-gates.md), [domain contracts](domain-contracts.md), and [runtime contracts](runtime-contracts.md) for implementation details.
