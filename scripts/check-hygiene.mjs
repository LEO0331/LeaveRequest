import fs from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourceExtension = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const generated = /^(?:\.omx|coverage|coverage-ci|dist|node_modules|reports\/mutation|playwright-report|test-results|\.stryker-tmp|\.lighthouseci)(?:\/|$)/;
const isTest = file => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file);

export function trackedIssues(paths) {
  return paths.filter(file => generated.test(file) || /(?:^|\/)node_modules\//.test(file) ||
    /(?:\.tsbuildinfo$|^stryker\.log$|^vite\.config\.(?:js|d\.ts)$)/.test(file))
    .map(file => 'Generated or local file is tracked: ' + file);
}

export function parse(file, content) {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) throw new Error('Cannot inspect ' + file);
  return source;
}

function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, child => visit(child, fn));
}

// Static imports, type imports, re-exports and literal dynamic/require calls.
// A whole-module import conservatively credits all exports.
export function references(source) {
  const refs = [];
  const add = (node, names) => {
    if (node && ts.isStringLiteralLike(node)) refs.push({ spec: node.text, names });
  };
  visit(source, node => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const names = clause?.name ? ['default'] : [];
      if (bindings && ts.isNamespaceImport(bindings)) add(node.moduleSpecifier, null);
      else {
        if (bindings && ts.isNamedImports(bindings)) {
          for (const entry of bindings.elements) names.push((entry.propertyName || entry.name).text);
        }
        add(node.moduleSpecifier, names);
      }
    } else if (ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier, node.exportClause && ts.isNamedExports(node.exportClause)
        ? node.exportClause.elements.map(entry => (entry.propertyName || entry.name).text) : null);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal, node.qualifier && ts.isIdentifier(node.qualifier) ? [node.qualifier.text] : null);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      add(node.arguments[0], null);
    }
  });
  return refs;
}

function bindingNames(node) {
  if (ts.isIdentifier(node)) return [node.text];
  return node.elements.filter(ts.isBindingElement).flatMap(element => bindingNames(element.name));
}

export function exportNames(source) {
  const names = [];
  for (const node of source.statements) {
    if (ts.isExportAssignment(node)) {
      names.push('default');
    } else if (ts.isExportDeclaration(node)) {
      if (!node.exportClause) throw new Error('Use explicit re-export names in ' + source.fileName);
      if (ts.isNamedExports(node.exportClause)) names.push(...node.exportClause.elements.map(entry => entry.name.text));
      else names.push(node.exportClause.name.text);
    } else if (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.getModifiers(node).some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) names.push('default');
      else if (ts.isVariableStatement(node)) names.push(...node.declarationList.declarations.flatMap(decl => bindingNames(decl.name)));
      else if (node.name && ts.isIdentifier(node.name)) names.push(node.name.text);
    }
  }
  return [...new Set(names)];
}

function resolveLocal(from, spec, sources) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const withoutExtension = base.replace(/\.[cm]?[jt]sx?$/, '');
  return [base, ...['.ts', '.tsx', '.mjs', '.js', '.cjs'].map(ext => withoutExtension + ext),
    base + '/index.ts', base + '/index.tsx'].find(candidate => sources.has(candidate));
}

export function unusedExports(sources) {
  const consumed = new Map();
  for (const [file, source] of sources) {
    for (const ref of references(source)) {
      if (!ref.spec.startsWith('.')) continue;
      const target = resolveLocal(file, ref.spec, sources);
      if (!target || target === file) continue;
      if (ref.names === null) consumed.set(target, null);
      else if (consumed.get(target) !== null) {
        const names = consumed.get(target) ?? new Set();
        ref.names.forEach(name => names.add(name));
        consumed.set(target, names);
      }
    }
  }
  const issues = [];
  // The app has no public package API. Tests count as legitimate consumers.
  // Config defaults and entry files are framework-owned, not checked exports.
  for (const [file, source] of sources) {
    if ((!file.startsWith('src/') && !file.startsWith('scripts/')) || isTest(file)) continue;
    const names = consumed.get(file);
    if (names === null) continue;
    for (const name of exportNames(source)) {
      if (!names?.has(name)) issues.push('Unused export: ' + file + ':' + name);
    }
  }
  return issues.sort();
}

function packageName(spec) {
  return spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
}

function declarationNames(manifest) {
  return new Set(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies }));
}

function configProperty(source, name, value) {
  let found = false;
  if (source) visit(source, node => {
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
        node.name.text === name && ts.isStringLiteralLike(node.initializer) && node.initializer.text === value) found = true;
  });
  return found;
}

export function dependencyIssues(sources, manifest, advanced, lock, nodeConfig) {
  const declared = declarationNames(manifest);
  const tools = declarationNames(advanced);
  const used = new Set();
  const usedTools = new Set();
  for (const source of sources.values()) {
    for (const { spec } of references(source)) {
      if (!spec.startsWith('.') && !spec.startsWith('/') && !isBuiltin(spec)) used.add(packageName(spec));
    }
  }
  const scripts = Object.values(manifest.scripts ?? {}).join('\n');
  // The direct CLI and config references are deliberately narrow: dependencies
  // are not considered used just because some transitive package imports them.
  if (/\b(?:vite build|vite preview|vite)(?:\s|$)/m.test(scripts)) used.add('vite');
  if (/\bvitest run\b/.test(scripts)) used.add('vitest');
  if (/\bplaywright test\b/.test(scripts)) used.add('@playwright/test');
  if (/\btsc -b\b/.test(scripts)) used.add('typescript');
  if (configProperty(sources.get('vite.config.ts'), 'environment', 'jsdom')) used.add('jsdom');
  if (configProperty(sources.get('vite.config.ts'), 'provider', 'v8')) used.add('@vitest/coverage-v8');
  if (nodeConfig.compilerOptions?.types?.includes('node')) used.add('@types/node');
  for (const runtime of ['react', 'react-dom']) {
    if (used.has(runtime)) used.add('@types/' + runtime);
  }
  // MUI loads its configured default Emotion engine as peer dependencies.
  // Require actual MUI use and a matching peer declaration in the lockfile.
  for (const peer of ['@emotion/react', '@emotion/styled']) {
    if (used.has('@mui/material') && lock.packages?.['node_modules/@mui/material']?.peerDependencies?.[peer]) used.add(peer);
  }
  if (scripts.includes('tooling/advanced/node_modules/@stryker-mutator/core/bin/stryker.js')) usedTools.add('@stryker-mutator/core');
  const issues = [];
  for (const [scope, expected, actual] of [['root', declared, used], ['tooling/advanced', tools, usedTools]]) {
    for (const name of expected) if (!actual.has(name)) issues.push('Unused dependency: ' + scope + ':' + name);
    for (const name of actual) if (!expected.has(name)) issues.push('Undeclared dependency: ' + scope + ':' + name);
  }
  return issues.sort();
}

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return generated.test(path.relative(root, file).split(path.sep).join('/')) || entry.name === 'node_modules' ? [] : walk(file);
    return entry.isFile() && sourceExtension.test(entry.name) && !entry.name.endsWith('.d.ts') ? [file] : [];
  });
}

export function check() {
  const files = ['src', 'scripts', 'tests/e2e'].flatMap(dir => walk(path.join(root, dir)));
  files.push(path.join(root, 'vite.config.ts'), path.join(root, 'playwright.config.ts'));
  const sources = new Map(files.map(file => {
    const name = path.relative(root, file).split(path.sep).join('/');
    return [name, parse(name, fs.readFileSync(file, 'utf8'))];
  }));
  const json = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  return [...trackedIssues(tracked), ...unusedExports(sources), ...dependencyIssues(sources, json('package.json'),
    json('tooling/advanced/package.json'), json('package-lock.json'), json('tsconfig.node.json'))];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const issues = check();
  if (issues.length) {
    console.error(issues.join('\n'));
    process.exitCode = 1;
  } else console.log('Repository hygiene: tracked paths, static exports and direct dependencies passed');
}
