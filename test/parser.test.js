import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHtml } from '../src/parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

test('parses quoted, single-quoted and unquoted attributes', () => {
  const { tags } = parseHtml(`<link rel="preload" href='/a.css' as=style>`);
  assert.equal(tags.length, 1);
  assert.deepEqual(tags[0].attrs, { rel: 'preload', href: '/a.css', as: 'style' });
});

test('tag and attribute names are lower-cased', () => {
  const { tags } = parseHtml(`<LINK REL="Preload" HREF="/x" AS="Style">`);
  assert.equal(tags[0].name, 'link');
  assert.equal(tags[0].attrs.rel, 'Preload'); // value preserved, key lowered
  assert.ok('href' in tags[0].attrs);
  assert.ok('as' in tags[0].attrs);
});

test('boolean attributes map to empty string', () => {
  const { tags } = parseHtml(`<link rel="preload" as="font" crossorigin>`);
  assert.equal(tags[0].attrs.crossorigin, '');
  assert.ok('crossorigin' in tags[0].attrs);
});

test('self-closing tags parse correctly', () => {
  const { tags } = parseHtml(`<link rel="preload" href="/a.js" as="script" />`);
  assert.equal(tags.length, 1);
  assert.equal(tags[0].attrs.as, 'script');
  assert.ok(!('/' in tags[0].attrs));
});

test('content inside <script> and <style> is ignored', () => {
  const html = fixture('parser-basic.html');
  const { tags } = parseHtml(html);
  const hrefs = tags.filter((t) => t.name === 'link').map((t) => t.attrs.href);
  assert.ok(hrefs.includes('/a.css'));
  assert.ok(!hrefs.includes('/ignored.js'), 'link inside <script> should be skipped');
  const imgs = tags.filter((t) => t.name === 'img').map((t) => t.attrs.src);
  assert.ok(imgs.includes('/hero.png'));
  assert.ok(!imgs.includes('ignored.png'));
  assert.ok(!imgs.includes('nope.png'));
});

test('HTML comments are ignored', () => {
  const { tags } = parseHtml(`<!-- <link rel="preload" href="/x"> --><link rel="preconnect" href="/y">`);
  assert.equal(tags.length, 1);
  assert.equal(tags[0].attrs.rel, 'preconnect');
});

test('tracks head vs body section', () => {
  const html = fixture('parser-basic.html');
  const { tags } = parseHtml(html);
  const preload = tags.find((t) => t.name === 'link' && t.attrs.rel === 'preload');
  assert.equal(preload.section, 'head');
  const img = tags.find((t) => t.name === 'img');
  assert.equal(img.section, 'body');
});

test('records 1-based line numbers', () => {
  const { tags } = parseHtml(`line1\n<link rel="preload" href="/a">\nline3`);
  assert.equal(tags[0].line, 2);
});

test('extracts img, source, a, video, audio', () => {
  const { tags } = parseHtml(
    `<img src="/i.png"><source src="/s.webm"><a href="/n"></a><video src="/v.mp4"></video><audio src="/a.mp3"></audio>`,
  );
  const names = tags.map((t) => t.name);
  assert.deepEqual(names, ['img', 'source', 'a', 'video', 'audio']);
});
