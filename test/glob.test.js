import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { globToRegExp, matchGlob, resolveInputs } from '../src/glob.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('* matches within a segment but not across slashes', () => {
  const re = globToRegExp('dist/*.html');
  assert.ok(re.test('dist/index.html'));
  assert.ok(!re.test('dist/pages/index.html'));
});

test('** matches across directory boundaries', () => {
  assert.ok(matchGlob('dist/a/b/index.html', 'dist/**/*.html'));
  assert.ok(matchGlob('dist/index.html', 'dist/**/*.html'));
  assert.ok(!matchGlob('other/index.html', 'dist/**/*.html'));
});

test('? matches a single character', () => {
  assert.ok(matchGlob('a1.html', 'a?.html'));
  assert.ok(!matchGlob('a12.html', 'a?.html'));
});

test('resolveInputs expands a glob to real html files', () => {
  const files = resolveInputs(['examples/**/*.html'], { cwd: repoRoot });
  const names = files.map((f) => path.basename(f)).sort();
  assert.deepEqual(names, ['clean.html', 'messy.html']);
});

test('resolveInputs accepts an explicit file path', () => {
  const files = resolveInputs(['examples/clean.html'], { cwd: repoRoot });
  assert.equal(files.length, 1);
  assert.ok(files[0].endsWith('clean.html'));
});

test('resolveInputs recurses a directory for html', () => {
  const files = resolveInputs(['examples'], { cwd: repoRoot });
  assert.ok(files.some((f) => f.endsWith('clean.html')));
  assert.ok(files.some((f) => f.endsWith('messy.html')));
});

test('resolveInputs honors --ignore globs', () => {
  const files = resolveInputs(['examples/**/*.html'], {
    cwd: repoRoot,
    ignore: ['examples/messy.html'],
  });
  const names = files.map((f) => path.basename(f));
  assert.ok(names.includes('clean.html'));
  assert.ok(!names.includes('messy.html'));
});

test('resolveInputs returns empty for non-existent paths', () => {
  const files = resolveInputs(['does/not/exist/**/*.html'], { cwd: repoRoot });
  assert.deepEqual(files, []);
});
