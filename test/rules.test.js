import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml } from '../src/parser.js';
import { runRules } from '../src/rules.js';
import { defaultConfig } from '../src/config.js';

/** Lint an HTML snippet and return the set of rule ids that fired. */
function rulesFired(html, config = defaultConfig()) {
  const { tags } = parseHtml(html);
  return runRules(tags, config).map((f) => f.rule);
}

function has(html, ruleId, config) {
  return rulesFired(html, config).includes(ruleId);
}

test('preload-missing-as fires without as', () => {
  assert.ok(has(`<head><link rel="preload" href="/a.css"></head>`, 'preload-missing-as'));
});

test('preload-missing-as does not fire with as', () => {
  assert.ok(!has(`<head><link rel="preload" href="/a.css" as="style"></head>`, 'preload-missing-as'));
});

test('preload-invalid-as fires on unknown as value', () => {
  assert.ok(has(`<head><link rel="preload" href="/a.css" as="styles"></head>`, 'preload-invalid-as'));
});

test('preload-font-missing-crossorigin fires for fonts without crossorigin', () => {
  assert.ok(has(`<head><link rel="preload" href="/f.woff2" as="font" type="font/woff2"></head>`, 'preload-font-missing-crossorigin'));
});

test('preload-font-missing-crossorigin does not fire when crossorigin present', () => {
  assert.ok(!has(`<head><link rel="preload" href="/f.woff2" as="font" type="font/woff2" crossorigin></head>`, 'preload-font-missing-crossorigin'));
});

test('preload-missing-type fires for font and image without type', () => {
  assert.ok(has(`<head><link rel="preload" href="/f.woff2" as="font" crossorigin></head>`, 'preload-missing-type'));
  assert.ok(has(`<head><link rel="preload" href="/i.png" as="image"></head>`, 'preload-missing-type'));
});

test('unused-preload fires when the URL is never referenced', () => {
  assert.ok(has(`<head><link rel="preload" href="/nope.js" as="script"></head><body></body>`, 'unused-preload'));
});

test('unused-preload does not fire when the URL is used', () => {
  const html = `<head><link rel="preload" href="/app.js" as="script"></head><body><script src="/app.js"></script></body>`;
  assert.ok(!has(html, 'unused-preload'));
});

test('preconnect-unused fires for an unused origin', () => {
  assert.ok(has(`<head><link rel="preconnect" href="https://unused.example.net"></head><body></body>`, 'preconnect-unused'));
});

test('preconnect-unused does not fire when origin is used', () => {
  const html = `<head><link rel="preconnect" href="https://cdn.example.com"></head><body><script src="https://cdn.example.com/x.js"></script></body>`;
  assert.ok(!has(html, 'preconnect-unused'));
});

test('preconnect-too-many respects the threshold', () => {
  const many = Array.from({ length: 8 }, (_, i) => `<link rel="preconnect" href="https://h${i}.example.com">`).join('');
  assert.ok(has(`<head>${many}</head>`, 'preconnect-too-many'));

  const cfg = defaultConfig();
  cfg.maxPreconnect = 10;
  assert.ok(!has(`<head>${many}</head>`, 'preconnect-too-many', cfg));
});

test('preconnect-missing-crossorigin-font fires for font origins', () => {
  assert.ok(has(`<head><link rel="preconnect" href="https://fonts.gstatic.com"></head>`, 'preconnect-missing-crossorigin-font'));
  assert.ok(!has(`<head><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin></head>`, 'preconnect-missing-crossorigin-font'));
});

test('prefetch-same-as-preload fires when a URL is both', () => {
  const html = `<head><link rel="preload" href="/x.js" as="script"><link rel="prefetch" href="/x.js"></head><body><script src="/x.js"></script></body>`;
  assert.ok(has(html, 'prefetch-same-as-preload'));
});

test('duplicate-hint fires for identical hints', () => {
  const html = `<head><link rel="preload" href="/a.css" as="style"><link rel="preload" href="/a.css" as="style"></head><body><link rel="stylesheet" href="/a.css"></body>`;
  assert.ok(has(html, 'duplicate-hint'));
});

test('fetchpriority-invalid fires on bad value and not on valid ones', () => {
  assert.ok(has(`<body><img src="/a.png" fetchpriority="urgent"></body>`, 'fetchpriority-invalid'));
  assert.ok(!has(`<body><img src="/a.png" fetchpriority="high"></body>`, 'fetchpriority-invalid'));
  assert.ok(!has(`<body><img src="/a.png" fetchpriority="low"></body>`, 'fetchpriority-invalid'));
});

test('preload-not-in-head fires for hints in the body', () => {
  assert.ok(has(`<head></head><body><link rel="preload" href="/x.js" as="script"></body>`, 'preload-not-in-head'));
});

test('multiple-fetchpriority-high-images fires above the threshold', () => {
  const imgs = `<img src="/1.png" fetchpriority="high"><img src="/2.png" fetchpriority="high"><img src="/3.png" fetchpriority="high">`;
  assert.ok(has(`<body>${imgs}</body>`, 'multiple-fetchpriority-high-images'));

  const two = `<img src="/1.png" fetchpriority="high"><img src="/2.png" fetchpriority="high">`;
  assert.ok(!has(`<body>${two}</body>`, 'multiple-fetchpriority-high-images'));
});

test('config can disable a rule', () => {
  const cfg = defaultConfig();
  cfg.rules['preload-missing-as'] = 'off';
  assert.ok(!has(`<head><link rel="preload" href="/a.css"></head>`, 'preload-missing-as', cfg));
});

test('config can change a severity', () => {
  const cfg = defaultConfig();
  cfg.rules['unused-preload'] = 'error';
  const { tags } = parseHtml(`<head><link rel="preload" href="/nope.js" as="script"></head><body></body>`);
  const finding = runRules(tags, cfg).find((f) => f.rule === 'unused-preload');
  assert.equal(finding.severity, 'error');
});

test('a fully clean document produces no findings', () => {
  const html = `
    <head>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link rel="preload" href="/f.woff2" as="font" type="font/woff2" crossorigin>
      <link rel="preload" href="/app.css" as="style">
      <link rel="stylesheet" href="/app.css">
    </head>
    <body>
      <script src="https://fonts.gstatic.com/x.js"></script>
    </body>`;
  assert.deepEqual(rulesFired(html), []);
});
