// src/index.js
//
// Public programmatic API for resource-hint-lint. Import this to embed the
// linter in your own tooling instead of shelling out to the CLI.

export { parseHtml } from './parser.js';
export { runRules, RULES, VALID_AS_VALUES, VALID_FETCHPRIORITY } from './rules.js';
export { lintHtml, lintFiles } from './linter.js';
export { loadConfig, defaultConfig, DEFAULT_FONT_ORIGINS } from './config.js';
export { resolveInputs, globToRegExp, matchGlob, walkDir } from './glob.js';
export {
  makeColors, renderPretty, renderJson, summarize, computeScore,
} from './reporters.js';
export { run as runCli, parseArgs } from './cli.js';
