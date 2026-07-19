import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, defaultConfig, DEFAULT_FONT_ORIGINS } from '../src/config.js';

test('defaultConfig has sane defaults', () => {
  const c = defaultConfig();
  assert.equal(c.maxPreconnect, 6);
  assert.equal(c.maxHighPriorityImages, 2);
  assert.ok(c.fontOrigins.includes('https://fonts.gstatic.com'));
  assert.deepEqual(c.rules, {});
});

test('loadConfig merges a JSON file over defaults', () => {
  const tmp = path.join(os.tmpdir(), `rhl-cfg-${Date.now()}.json`);
  fs.writeFileSync(tmp, JSON.stringify({
    maxPreconnect: 3,
    maxHighPriorityImages: 1,
    fontOrigins: ['https://my.fonts.example'],
    rules: { 'unused-preload': 'off', 'preload-missing-type': 'error', 'duplicate-hint': false },
  }));
  try {
    const c = loadConfig(tmp);
    assert.equal(c.maxPreconnect, 3);
    assert.equal(c.maxHighPriorityImages, 1);
    assert.ok(c.fontOrigins.includes('https://my.fonts.example'));
    assert.ok(c.fontOrigins.includes(DEFAULT_FONT_ORIGINS[0]));
    assert.equal(c.rules['unused-preload'], 'off');
    assert.equal(c.rules['preload-missing-type'], 'error');
    assert.equal(c.rules['duplicate-hint'], 'off');
  } finally {
    fs.unlinkSync(tmp);
  }
});

test('CLI overrides win over the config file', () => {
  const tmp = path.join(os.tmpdir(), `rhl-cfg2-${Date.now()}.json`);
  fs.writeFileSync(tmp, JSON.stringify({ maxPreconnect: 3 }));
  try {
    const c = loadConfig(tmp, { maxPreconnect: 9 });
    assert.equal(c.maxPreconnect, 9);
  } finally {
    fs.unlinkSync(tmp);
  }
});

test('loadConfig throws a helpful error on bad JSON', () => {
  const tmp = path.join(os.tmpdir(), `rhl-cfg3-${Date.now()}.json`);
  fs.writeFileSync(tmp, '{ not valid json');
  try {
    assert.throws(() => loadConfig(tmp), /Invalid JSON/);
  } finally {
    fs.unlinkSync(tmp);
  }
});

test('loadConfig throws on a missing file', () => {
  assert.throws(() => loadConfig('/no/such/config.json'), /Cannot read config/);
});
