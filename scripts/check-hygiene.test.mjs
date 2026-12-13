import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, references, exportNames, unusedExports, dependencyIssues, trackedIssues, check } from './check-hygiene.mjs';

const sources = entries => new Map(Object.entries(entries).map(([file, content]) => [file, parse(file, content)]));

test('named, aliased and type imports count, comments and internal-only references do not', () => {
  const code = sources({
    'src/core.ts': 'export const used = 1; export const dead = used; export type Shape = string; export default function f() {}',
    'src/consumer.ts': "import main, { used as value } from './core'; import type { Shape } from './core'; // dead"
  });
  assert.deepEqual(unusedExports(code), ['Unused export: src/core.ts:dead']);
  assert.deepEqual(exportNames(code.get('src/core.ts')), ['used', 'dead', 'Shape', 'default']);
});

test('re-export aliases are tracked and whole-module imports are conservative', () => {
  const code = sources({
    'src/core.ts': 'export const x = 1; export const y = 2;',
    'src/bridge.ts': "export { x as value } from './core';",
    'src/consumer.ts': "import { value } from './bridge';"
  });
  assert.deepEqual(unusedExports(code), ['Unused export: src/core.ts:y']);
  code.set('src/consumer.ts', parse('src/consumer.ts', "import { value } from './bridge'; import * as core from './core';"));
  assert.deepEqual(unusedExports(code), []);
});

test('literal dynamic imports and type references count without reading comments', () => {
  const file = parse('src/a.ts', "// import('fake')\nconst a = import('jspdf'); type T = import('./types').A; const b = require('node:fs');");
  assert.deepEqual(references(file), [{ spec: 'jspdf', names: null }, { spec: './types', names: ['A'] }, { spec: 'node:fs', names: null }]);
});

test('dependencies require explicit use and scoped tool declarations', () => {
  const code = sources({
    'src/a.ts': "import { Button } from '@mui/material'; import 'missing/subpath'; import fs from 'node:fs';",
    'vite.config.ts': "export default { test: { environment: 'jsdom', coverage: { provider: 'v8' } } };"
  });
  const manifest = { dependencies: { '@mui/material': '1', '@emotion/react': '1', dead: '1' }, devDependencies: { jsdom: '1', '@vitest/coverage-v8': '1' },
    scripts: { mutation: 'node tooling/advanced/node_modules/@stryker-mutator/core/bin/stryker.js run' } };
  const advanced = { devDependencies: { '@stryker-mutator/core': '1' } };
  const lock = { packages: { 'node_modules/@mui/material': { peerDependencies: { '@emotion/react': '*' } } } };
  assert.deepEqual(dependencyIssues(code, manifest, advanced, lock, {}), [
    'Undeclared dependency: root:missing', 'Unused dependency: root:dead'
  ]);
});

test('generated files and local agent state are blocked without rejecting reviewed fixtures', () => {
  assert.deepEqual(trackedIssues(['.omx/logs/session.jsonl', 'coverage/index.html', 'tooling/advanced/node_modules/a.js', 'tests/fixtures/export.golden.csv', 'src/__snapshots__/App.ui.test.tsx.snap']), [
    'Generated or local file is tracked: .omx/logs/session.jsonl', 'Generated or local file is tracked: coverage/index.html', 'Generated or local file is tracked: tooling/advanced/node_modules/a.js'
  ]);
});

test('the checker itself is executable', () => {
  assert.equal(typeof check, 'function');
});
