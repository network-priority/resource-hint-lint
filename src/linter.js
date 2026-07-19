// src/linter.js
//
// Orchestration: read files, parse, run rules, and shape per-file results.

import fs from 'node:fs';
import { parseHtml } from './parser.js';
import { runRules } from './rules.js';
import { computeScore } from './reporters.js';

/**
 * Lint a single HTML string.
 * @param {string} html
 * @param {import('./config.js').Config} config
 * @returns {{ findings: import('./rules.js').Finding[], errors: number, warnings: number, score: number }}
 */
export function lintHtml(html, config) {
  const { tags } = parseHtml(html);
  const findings = runRules(tags, config);
  let errors = 0;
  let warnings = 0;
  for (const f of findings) {
    if (f.severity === 'error') errors++;
    else warnings++;
  }
  return { findings, errors, warnings, score: computeScore(errors, warnings) };
}

/**
 * Lint a list of files.
 * @param {string[]} files
 * @param {import('./config.js').Config} config
 * @param {Object} [options]
 * @param {string} [options.cwd]  For producing relative file labels.
 * @returns {{ results: import('./reporters.js').FileResult[], readErrors: {file:string, error:string}[] }}
 */
export function lintFiles(files, config, options = {}) {
  const cwd = options.cwd || process.cwd();
  const results = [];
  const readErrors = [];

  for (const file of files) {
    let html;
    try {
      html = fs.readFileSync(file, 'utf8');
    } catch (err) {
      readErrors.push({ file, error: err.message });
      continue;
    }
    const label = relativeLabel(file, cwd);
    const res = lintHtml(html, config);
    results.push({ file: label, ...res });
  }

  return { results, readErrors };
}

function relativeLabel(file, cwd) {
  if (file.startsWith(cwd)) {
    const rel = file.slice(cwd.length).replace(/^[/\\]/, '');
    return rel || file;
  }
  return file;
}
