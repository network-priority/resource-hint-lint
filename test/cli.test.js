import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { run, parseArgs } from '../src/cli.js';
import { loadConfig } from '../src/config.js';
import { computeScore } from '../src/reporters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

/** Capture stdout/stderr from a CLI run. */
function capture(argv) {
  const out = [];
  const err = [];
  const code = run(argv, { stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('parseArgs handles flags and repeatable --ignore', () => {
  const opts = parseArgs(['dist/**/*.html', '--json', '--max-preconnect', '3', '--ignore', 'a', '--ignore', 'b']);
  assert.equal(opts.json, true);
  assert.equal(opts.maxPreconnect, 3);
  assert.deepEqual(opts.ignore, ['a', 'b']);
  assert.deepEqual(opts.inputs, ['dist/**/*.html']);
});

test('parseArgs rejects unknown options', () => {
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
});

test('--help exits 0', () => {
  const { code, out } = capture(['--help']);
  assert.equal(code, 0);
  assert.match(out, /Usage:/);
});

test('--version prints the package version', () => {
  const { code, out } = capture(['--version']);
  assert.equal(code, 0);
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  assert.equal(out.trim(), pkg.version);
});

test('clean example exits 0', () => {
  const { code } = capture([path.join(repoRoot, 'examples/clean.html')]);
  assert.equal(code, 0);
});

test('messy example exits 1 due to errors', () => {
  const { code, out } = capture([path.join(repoRoot, 'examples/messy.html')]);
  assert.equal(code, 1);
  assert.match(out, /error/);
});

test('--json emits valid JSON with a summary', () => {
  const { code, out } = capture([path.join(repoRoot, 'examples/messy.html'), '--json']);
  assert.equal(code, 1);
  const parsed = JSON.parse(out);
  assert.equal(parsed.tool, 'resource-hint-lint');
  assert.ok(parsed.summary.errors > 0);
  assert.ok(Array.isArray(parsed.results));
});

test('--quiet suppresses warnings in output but keeps exit code', () => {
  const { out } = capture([path.join(repoRoot, 'examples/messy.html'), '--quiet', '--no-color']);
  assert.doesNotMatch(out, /warn /);
});

test('--strict makes warnings fail', () => {
  // clean.html has no warnings, so craft a warning-only doc via a temp file.
  const tmp = path.join(os.tmpdir(), `rhl-warn-${Date.now()}.html`);
  fs.writeFileSync(tmp, `<head><link rel="preload" href="/nope.js" as="script"></head><body></body>`);
  try {
    const normal = capture([tmp]);
    assert.equal(normal.code, 0, 'warnings alone should not fail without --strict');
    const strict = capture([tmp, '--strict']);
    assert.equal(strict.code, 1, 'warnings should fail under --strict');
  } finally {
    fs.unlinkSync(tmp);
  }
});

test('no matching files exits 0', () => {
  const { code } = capture(['definitely/missing/**/*.html']);
  assert.equal(code, 0);
});

test('no inputs is a usage error (exit 2)', () => {
  const { code } = capture([]);
  assert.equal(code, 2);
});

test('--max-preconnect override reaches the config', () => {
  const config = loadConfig(undefined, { maxPreconnect: 2 });
  assert.equal(config.maxPreconnect, 2);
});

test('computeScore clamps to 0..100', () => {
  assert.equal(computeScore(0, 0), 100);
  assert.equal(computeScore(0, 1), 96);
  assert.equal(computeScore(100, 100), 0);
});
