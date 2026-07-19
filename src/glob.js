// src/glob.js
//
// Dependency-free file discovery: a recursive directory walker plus a tiny
// "minimatch-lite" glob matcher supporting `**`, `*`, `?` and character
// classes. No external packages.

import fs from 'node:fs';
import path from 'node:path';

/**
 * Convert a glob pattern into a RegExp.
 *
 * Supported syntax:
 *   **      matches any number of path segments (including zero)
 *   *       matches anything except a path separator
 *   ?       matches a single character except a path separator
 *   [...]   a character class (passed through, with `!` -> `^` negation)
 *
 * Paths are normalized to forward slashes before matching.
 *
 * @param {string} glob
 * @returns {RegExp}
 */
export function globToRegExp(glob) {
  const normalized = glob.split(path.sep).join('/');
  let re = '';
  let i = 0;
  const len = normalized.length;

  while (i < len) {
    const c = normalized[i];

    if (c === '*') {
      if (normalized[i + 1] === '*') {
        // `**` — cross directory boundaries.
        // Consume the pair and an optional following slash.
        i += 2;
        if (normalized[i] === '/') i++;
        re += '(?:.*/)?';
        continue;
      }
      // Single `*` — anything but a slash.
      re += '[^/]*';
      i++;
      continue;
    }

    if (c === '?') {
      re += '[^/]';
      i++;
      continue;
    }

    if (c === '[') {
      // Character class — copy through to the closing bracket.
      let cls = '[';
      i++;
      if (normalized[i] === '!') {
        cls += '^';
        i++;
      }
      while (i < len && normalized[i] !== ']') {
        cls += normalized[i++];
      }
      cls += ']';
      i++; // consume ']'
      re += cls;
      continue;
    }

    // Escape regex metacharacters.
    if (/[.+^${}()|\\]/.test(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
    i++;
  }

  return new RegExp('^' + re + '$');
}

/**
 * Does a path match a glob pattern? Comparison is done on forward-slash paths.
 * @param {string} filePath
 * @param {string} glob
 * @returns {boolean}
 */
export function matchGlob(filePath, glob) {
  const normalized = filePath.split(path.sep).join('/');
  return globToRegExp(glob).test(normalized);
}

/**
 * Recursively walk a directory, yielding every file path.
 * @param {string} dir
 * @param {(p: string) => boolean} [filter]  Optional predicate on file paths.
 * @returns {string[]}
 */
export function walkDir(dir, filter) {
  /** @type {string[]} */
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out; // Unreadable directory — skip gracefully.
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip common noise directories.
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      out.push(...walkDir(full, filter));
    } else if (entry.isFile()) {
      if (!filter || filter(full)) out.push(full);
    }
  }
  return out;
}

/**
 * Split a glob into its non-magic base directory and the remaining pattern.
 * e.g. "dist/pages/**\/*.html" -> { base: "dist/pages", pattern: <full glob> }
 * @param {string} glob
 * @returns {{ base: string, hasMagic: boolean }}
 */
function globBase(glob) {
  const parts = glob.split('/');
  const baseParts = [];
  for (const part of parts) {
    if (/[*?[\]]/.test(part)) break;
    baseParts.push(part);
  }
  const base = baseParts.join('/') || '.';
  const hasMagic = /[*?[\]]/.test(glob);
  return { base, hasMagic };
}

/**
 * Resolve a list of input patterns/paths into a de-duplicated, sorted list of
 * .html files. Inputs may be:
 *   * an explicit file path,
 *   * a directory (recursed for .html files),
 *   * a glob pattern (matched against the filesystem).
 *
 * @param {string[]} inputs
 * @param {Object} [options]
 * @param {string[]} [options.ignore]  Glob patterns to exclude.
 * @param {string}   [options.cwd]     Base directory (defaults to process.cwd()).
 * @returns {string[]} Absolute-ish (cwd-relative) file paths.
 */
export function resolveInputs(inputs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const ignore = options.ignore || [];
  const found = new Set();

  const isHtml = (p) => /\.html?$/i.test(p);
  const isIgnored = (p) => {
    const rel = path.relative(cwd, path.resolve(cwd, p)).split(path.sep).join('/');
    return ignore.some((g) => matchGlob(rel, g) || matchGlob(p, g));
  };

  for (const input of inputs) {
    let stat;
    try {
      stat = fs.statSync(path.resolve(cwd, input));
    } catch {
      stat = null;
    }

    if (stat && stat.isFile()) {
      if (!isIgnored(input)) found.add(path.resolve(cwd, input));
      continue;
    }

    if (stat && stat.isDirectory()) {
      for (const f of walkDir(path.resolve(cwd, input), isHtml)) {
        if (!isIgnored(f)) found.add(f);
      }
      continue;
    }

    // Treat as a glob pattern.
    const { base } = globBase(input.split(path.sep).join('/'));
    const baseAbs = path.resolve(cwd, base);
    const re = globToRegExp(input.split(path.sep).join('/'));
    const candidates = walkDir(baseAbs);
    for (const f of candidates) {
      const rel = path.relative(cwd, f).split(path.sep).join('/');
      if (re.test(rel) && !isIgnored(f)) found.add(f);
    }
  }

  return [...found].sort();
}
