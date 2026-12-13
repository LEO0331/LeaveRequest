import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from './check-source.mjs';

test('domain permits pure modules but rejects I/O, adapter imports and ambient time', () => {
  const file = 'src/domain/commands.ts';
  assert.deepEqual(inspect(file, "import { validateDraft } from '../lib/validation';\nvalidateDraft(a, b, c, now);\nnew Date(now);\n"), []);
  for (const source of ["import x from '../lib/storage';", "import React from 'react';", "localStorage.setItem('x', 'y');", "Date.now();", "new Date();", "Math.random();", "import('x');", "validateDraft(a,b,c);"]) {
    assert.ok(inspect(file, source + '\n').length > 0, source);
  }
});

test('presentation and library imports respect boundaries', () => {
  assert.deepEqual(inspect('src/components/Panel.tsx', "import type { ActionType } from '../domain/commands';\n"), []);
  assert.ok(inspect('src/components/Panel.tsx', "import { executeCommand } from '../domain/commands';\n").length);
  assert.ok(inspect('src/components/Panel.tsx', "import '../lib/storage';\n").length);
  assert.ok(inspect('src/lib/validation.ts', "import '../domain/commands';\n").length);
  assert.ok(inspect('src/lib/date.ts', "import '../App';\n").length);
});

test('checks formatting and does not mistake comments for dependencies', () => {
  assert.deepEqual(inspect('src/domain/commands.ts', "// localStorage and Date.now() are not used\nconst x = 'window';\n"), []);
  assert.ok(inspect('src/domain/commands.ts', '\tconst x = 1;  \n').length);
});
