// src/config.js
//
// Configuration loading and normalization. Config is plain JSON so it needs no
// dependencies. A config file may:
//   * disable/enable individual rules,
//   * override a rule's severity ("error" | "warn" | "off"),
//   * set thresholds (maxPreconnect, maxHighPriorityImages),
//   * extend the set of known font origins.

import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {Object} Config
 * @property {number} maxPreconnect            Threshold for preconnect-too-many.
 * @property {number} maxHighPriorityImages    Threshold for multiple-fetchpriority-high-images.
 * @property {string[]} fontOrigins            Known font-hosting origins.
 * @property {Object<string,('error'|'warn'|'off')>} rules  Per-rule severity overrides.
 */

/** Default set of well-known font origins (used by crossorigin checks). */
export const DEFAULT_FONT_ORIGINS = [
  'https://fonts.gstatic.com',
  'https://fonts.googleapis.com',
  'https://use.typekit.net',
  'https://p.typekit.net',
  'https://use.fontawesome.com',
  'https://kit.fontawesome.com',
];

/** @returns {Config} */
export function defaultConfig() {
  return {
    maxPreconnect: 6,
    maxHighPriorityImages: 2,
    fontOrigins: [...DEFAULT_FONT_ORIGINS],
    rules: {}, // empty => every rule uses its built-in default severity
  };
}

/**
 * Load and merge a JSON config file over the defaults.
 * @param {string|undefined} configPath
 * @param {Object} [overrides]  CLI overrides (e.g. { maxPreconnect }).
 * @returns {Config}
 */
export function loadConfig(configPath, overrides = {}) {
  const config = defaultConfig();

  if (configPath) {
    const abs = path.resolve(configPath);
    let raw;
    try {
      raw = fs.readFileSync(abs, 'utf8');
    } catch {
      throw new Error(`Cannot read config file: ${configPath}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Invalid JSON in config file ${configPath}: ${err.message}`);
    }

    if (typeof parsed.maxPreconnect === 'number') config.maxPreconnect = parsed.maxPreconnect;
    if (typeof parsed.maxHighPriorityImages === 'number') {
      config.maxHighPriorityImages = parsed.maxHighPriorityImages;
    }
    if (Array.isArray(parsed.fontOrigins)) {
      config.fontOrigins = [...DEFAULT_FONT_ORIGINS, ...parsed.fontOrigins];
    }
    if (parsed.rules && typeof parsed.rules === 'object') {
      for (const [id, value] of Object.entries(parsed.rules)) {
        // Accept either "off"/"warn"/"error" or a boolean shorthand.
        if (value === false) config.rules[id] = 'off';
        else if (value === true) continue; // keep default severity
        else if (value === 'off' || value === 'warn' || value === 'error') {
          config.rules[id] = value;
        }
      }
    }
  }

  // CLI overrides win over the file.
  if (typeof overrides.maxPreconnect === 'number') {
    config.maxPreconnect = overrides.maxPreconnect;
  }
  if (typeof overrides.maxHighPriorityImages === 'number') {
    config.maxHighPriorityImages = overrides.maxHighPriorityImages;
  }

  return config;
}
