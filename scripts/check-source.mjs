import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const pureLibraries = new Set(['src/lib/constants', 'src/lib/date', 'src/lib/validation']);
const domainGlobals = new Set(['window', 'document', 'localStorage', 'sessionStorage', 'fetch', 'XMLHttpRequest', 'crypto', 'navigator', 'process']);

function modulePath(file, spec) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)).replace(/\.[cm]?[jt]sx?$/, '');
}

export function inspect(file, content) {
  const problems = [];
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  const domain = file.startsWith('src/domain/') && !/\.(test|spec)\.tsx?$/.test(file);
  const component = file.startsWith('src/components/');
  const library = file.startsWith('src/lib/') && !/\.(test|spec)\.tsx?$/.test(file);
  function fail(node, message) {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    problems.push(file + ':' + line + ': ' + message);
  }
  function checkImport(node, spec, typeOnly = false) {
    const relative = spec.startsWith('.');
    const target = relative ? modulePath(file, spec) : spec;
    if (domain && (!relative || !(target === 'src/types' || target.startsWith('src/domain/') || pureLibraries.has(target)))) {
      fail(node, 'Domain cannot depend on ' + spec);
    }
    if (component && relative && (target === 'src/lib/storage' || target === 'src/lib/csv' || target === 'src/lib/pdf' || target === 'src/App' || (target.startsWith('src/domain/') && !typeOnly))) {
      fail(node, 'Presentation cannot bypass command orchestration: ' + spec);
    }
    if (library && relative && (target.startsWith('src/components/') || target === 'src/App' || (pureLibraries.has(file.replace(/\.ts$/, '')) && target.startsWith('src/domain/')))) {
      fail(node, 'Invalid library dependency: ' + spec);
    }
  }
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      checkImport(node, node.moduleSpecifier.text, ts.isImportDeclaration(node) ? !!node.importClause?.isTypeOnly : !!node.isTypeOnly);
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      if (domain) fail(node, 'Domain cannot dynamically load dependencies');
      else if (node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) checkImport(node, node.arguments[0].text);
      else if (component) fail(node, 'Presentation dependencies must be statically identifiable');
    }
    if (domain && ts.isIdentifier(node) && domainGlobals.has(node.text)) fail(node, 'Domain cannot use ambient I/O or randomness: ' + node.text);
    if (domain && ts.isPropertyAccessExpression(node) && ['Date.now', 'Math.random'].includes(node.getText(source))) fail(node, 'Inject clock and randomness through context');
    if (domain && ts.isNewExpression(node) && node.expression.getText(source) === 'Date' && !node.arguments?.length) fail(node, 'Inject the clock through context');
    if (domain && ts.isCallExpression(node) && node.expression.getText(source) === 'validateDraft' && node.arguments.length !== 4) fail(node, 'Pass the explicit domain clock');
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'eval') fail(node, 'Do not execute dynamic source');
    ts.forEachChild(node, visit);
  }
  visit(source);
  // Enforce a small existing-style subset, not a wholesale formatter rewrite.
  if (domain) {
    for (const [i, line] of content.split('\n').entries()) {
      if (/[ \t]+$/.test(line) || /^\t/.test(line)) problems.push(file + ':' + (i + 1) + ': use spaces and no trailing whitespace');
    }
    if (!content.endsWith('\n')) problems.push(file + ': missing final newline');
  }
  return problems;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [file] : [];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const issues = walk(path.join(root, 'src')).flatMap(file => inspect(path.relative(root, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')));
  if (issues.length) {
    console.error(issues.join('\n'));
    process.exitCode = 1;
  } else console.log('Source lint and architecture checks passed');
}
