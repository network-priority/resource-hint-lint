// src/cli.js
//
// Argument parsing and the CLI entry point. Kept dependency-free: a small
// hand-rolled option parser rather than a library.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { resolveInputs } from './glob.js';
import { lintFiles } from './linter.js';
import { makeColors, renderPretty, renderJson, summarize } from './reporters.js';
import { RULES } from './rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const HELP = `resource-hint-lint — audit browser resource hints in built HTML

Usage:
  resource-hint-lint <glob-or-paths...> [options]

Examples:
  resource-hint-lint "dist/**/*.html"
  resource-hint-lint public/index.html --json
  resource-hint-lint site --max-preconnect 4 --strict
  resource-hint-lint "build/**/*.html" --ignore "build/vendor/**"

Options:
  --json                 Output machine-readable JSON (for CI).
  --quiet                Only report error-severity findings.
  --strict               Exit non-zero on warnings too (not just errors).
  --max-preconnect <n>   Threshold for the preconnect-too-many rule (default 6).
  --config <path>        Path to a JSON config file.
  --ignore <glob>        Glob to exclude (repeatable).
  --no-color             Disable ANSI colors.
  --list-rules           Print all rule ids and exit.
  --version              Print version and exit.
  --help                 Show this help and exit.

Exit codes:
  0  no errors (warnings allowed unless --strict)
  1  one or more error findings (or warnings under --strict)
  2  usage / configuration error
`;

/**
 * Parse argv (excluding node + script) into structured options.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const opts = {
    inputs: [],
    json: false,
    quiet: false,
    strict: false,
    color: true,
    maxPreconnect: undefined,
    config: undefined,
    ignore: [],
    help: false,
    version: false,
    listRules: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--json': opts.json = true; break;
      case '--quiet': opts.quiet = true; break;
      case '--strict': opts.strict = true; break;
      case '--no-color': opts.color = false; break;
      case '--help': case '-h': opts.help = true; break;
      case '--version': case '-v': opts.version = true; break;
      case '--list-rules': opts.listRules = true; break;
      case '--max-preconnect': {
        const val = Number(argv[++i]);
        if (!Number.isFinite(val)) throw new UsageError('--max-preconnect requires a number');
        opts.maxPreconnect = val;
        break;
      }
      case '--config': {
        opts.config = argv[++i];
        if (!opts.config) throw new UsageError('--config requires a path');
        break;
      }
      case '--ignore': {
        const val = argv[++i];
        if (!val) throw new UsageError('--ignore requires a glob');
        opts.ignore.push(val);
        break;
      }
      default:
        if (arg.startsWith('--')) throw new UsageError(`Unknown option: ${arg}`);
        opts.inputs.push(arg);
    }
  }

  return opts;
}

/** A usage error that maps to exit code 2. */
export class UsageError extends Error {}

/**
 * Run the CLI.
 * @param {string[]} argv  process.argv.slice(2)
 * @param {Object} [io]    Injectable streams for testing.
 * @param {(s: string) => void} [io.stdout]
 * @param {(s: string) => void} [io.stderr]
 * @returns {number} exit code
 */
export function run(argv, io = {}) {
  const out = io.stdout || ((s) => process.stdout.write(s + '\n'));
  const err = io.stderr || ((s) => process.stderr.write(s + '\n'));

  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    err(e.message);
    return 2;
  }

  if (opts.help) {
    out(HELP);
    return 0;
  }
  if (opts.version) {
    out(readVersion());
    return 0;
  }
  if (opts.listRules) {
    for (const [id, meta] of Object.entries(RULES)) {
      out(`${id}  [${meta.severity}]  ${meta.what}`);
    }
    return 0;
  }

  // Respect NO_COLOR and non-TTY output.
  const colorEnabled = opts.color && !process.env.NO_COLOR && !opts.json;
  const colors = makeColors(colorEnabled);

  if (opts.inputs.length === 0) {
    err('No input files or globs provided. See --help.');
    return 2;
  }

  let config;
  try {
    config = loadConfig(opts.config, { maxPreconnect: opts.maxPreconnect });
  } catch (e) {
    err(e.message);
    return 2;
  }

  const files = resolveInputs(opts.inputs, { ignore: opts.ignore });

  if (files.length === 0) {
    if (opts.json) {
      out(renderJson([]));
    } else {
      err(colors.yellow('No HTML files matched the given paths/globs.'));
    }
    return 0;
  }

  const { results, readErrors } = lintFiles(files, config);

  for (const re of readErrors) {
    err(colors.red(`Could not read ${re.file}: ${re.error}`));
  }

  if (opts.json) {
    out(renderJson(results));
  } else {
    out(renderPretty(results, { colors, quiet: opts.quiet }));
  }

  const totals = summarize(results);
  if (totals.errors > 0) return 1;
  if (opts.strict && totals.warnings > 0) return 1;
  return 0;
}
