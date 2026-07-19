// src/reporters.js
//
// Output reporters: a colorized terminal report and a machine-readable JSON
// reporter. Colors respect the NO_COLOR env var and the --no-color flag.

/**
 * Build a tiny ANSI color helper.
 * @param {boolean} enabled
 */
export function makeColors(enabled) {
  const wrap = (open, close) => (s) => (enabled ? `[${open}m${s}[${close}m` : String(s));
  return {
    enabled,
    red: wrap(31, 39),
    green: wrap(32, 39),
    yellow: wrap(33, 39),
    blue: wrap(34, 39),
    gray: wrap(90, 39),
    bold: wrap(1, 22),
    dim: wrap(2, 22),
    underline: wrap(4, 24),
  };
}

/**
 * Compute a 0–100 score for a set of file results.
 * Errors weigh more than warnings; the score is clamped to [0, 100].
 * A file with no hints and no findings scores 100.
 *
 * @param {number} errors
 * @param {number} warnings
 * @returns {number}
 */
export function computeScore(errors, warnings) {
  const penalty = errors * 12 + warnings * 4;
  return Math.max(0, 100 - penalty);
}

/**
 * @typedef {Object} FileResult
 * @property {string} file
 * @property {import('./rules.js').Finding[]} findings
 * @property {number} errors
 * @property {number} warnings
 * @property {number} score
 */

/**
 * Summarize per-file results into totals.
 * @param {FileResult[]} results
 */
export function summarize(results) {
  let errors = 0;
  let warnings = 0;
  for (const r of results) {
    errors += r.errors;
    warnings += r.warnings;
  }
  const score = results.length
    ? Math.round(results.reduce((sum, r) => sum + r.score, 0) / results.length)
    : 100;
  return { errors, warnings, score, files: results.length };
}

/**
 * Pretty terminal reporter.
 * @param {FileResult[]} results
 * @param {Object} options
 * @param {ReturnType<typeof makeColors>} options.colors
 * @param {boolean} [options.quiet]  Only show errors.
 * @returns {string}
 */
export function renderPretty(results, { colors: c, quiet = false } = {}) {
  const lines = [];
  const sevBadge = (sev) =>
    sev === 'error' ? c.red(c.bold('error')) : c.yellow('warn ');

  let shownFiles = 0;
  for (const r of results) {
    const findings = quiet ? r.findings.filter((f) => f.severity === 'error') : r.findings;
    if (findings.length === 0) continue;
    shownFiles++;

    lines.push('');
    lines.push(c.underline(c.bold(r.file)));
    for (const f of findings) {
      const loc = c.gray(`${String(f.line).padStart(4)}:`);
      lines.push(`  ${loc} ${sevBadge(f.severity)}  ${f.message} ${c.gray(f.rule)}`);
    }
    const scoreColor = r.score >= 90 ? c.green : r.score >= 70 ? c.yellow : c.red;
    lines.push(
      c.gray(`  ${r.errors} error(s), ${r.warnings} warning(s) — score `) +
        scoreColor(`${r.score}/100`),
    );
  }

  const totals = summarize(results);

  if (shownFiles === 0) {
    lines.push('');
    lines.push(c.green(c.bold('  All clean — no resource-hint problems found.')));
  }

  lines.push('');
  lines.push(c.bold('Summary'));
  lines.push(
    `  ${c.gray('files:')} ${totals.files}   ` +
      `${c.red('errors:')} ${totals.errors}   ` +
      `${c.yellow('warnings:')} ${totals.warnings}`,
  );
  const overallColor = totals.score >= 90 ? c.green : totals.score >= 70 ? c.yellow : c.red;
  lines.push(`  ${c.gray('overall score:')} ${overallColor(c.bold(`${totals.score}/100`))}`);
  lines.push('');

  return lines.join('\n');
}

/**
 * JSON reporter for CI.
 * @param {FileResult[]} results
 * @returns {string}
 */
export function renderJson(results) {
  const totals = summarize(results);
  const payload = {
    tool: 'resource-hint-lint',
    summary: {
      files: totals.files,
      errors: totals.errors,
      warnings: totals.warnings,
      score: totals.score,
    },
    results: results.map((r) => ({
      file: r.file,
      score: r.score,
      errors: r.errors,
      warnings: r.warnings,
      findings: r.findings,
    })),
  };
  return JSON.stringify(payload, null, 2);
}
