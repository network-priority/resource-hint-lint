// src/rules.js
//
// The rules engine. Given parsed HTML tags and a config, it produces an array
// of findings. Each rule has a stable id, a default severity and a human
// message. Severities can be overridden (or turned off) via config.

/**
 * @typedef {Object} Finding
 * @property {string} rule       Rule id.
 * @property {'error'|'warn'} severity
 * @property {string} message    Human-readable description.
 * @property {number} line       1-based line number (0 if unknown).
 */

/** Allowed values for the `as` attribute of <link rel=preload>. */
export const VALID_AS_VALUES = new Set([
  'style', 'script', 'image', 'font', 'fetch', 'document',
  'audio', 'video', 'track', 'worker', 'embed', 'object',
]);

/** Allowed values for the `fetchpriority` attribute. */
export const VALID_FETCHPRIORITY = new Set(['high', 'low', 'auto']);

/**
 * Rule metadata. `severity` is the built-in default; config can override it.
 * `what` / `why` power the README table and are useful documentation in code.
 */
export const RULES = {
  'preload-missing-as': {
    severity: 'error',
    what: '<link rel=preload> without an as attribute',
    why: 'Without `as` the browser cannot set the correct priority or request headers, and may double-fetch.',
  },
  'preload-invalid-as': {
    severity: 'error',
    what: 'preload as value outside the allowed set',
    why: 'An unrecognized `as` value is ignored, so the preload is wasted.',
  },
  'preload-font-missing-crossorigin': {
    severity: 'error',
    what: 'preload as=font missing crossorigin',
    why: 'Fonts are always fetched in CORS mode; without crossorigin the preload is discarded and the font is fetched twice.',
  },
  'preload-missing-type': {
    severity: 'warn',
    what: 'preload as=font or as=image without a type',
    why: 'A `type` lets the browser skip preloads for formats it cannot use.',
  },
  'unused-preload': {
    severity: 'warn',
    what: 'preloaded URL never referenced in the document',
    why: 'An unused preload wastes bandwidth and delays other downloads.',
  },
  'preconnect-unused': {
    severity: 'warn',
    what: 'preconnect origin never used by a subresource',
    why: 'A preconnect that is never used holds open an idle connection for nothing.',
  },
  'preconnect-too-many': {
    severity: 'warn',
    what: 'too many preconnect/dns-prefetch hints',
    why: 'Each early connection competes for bandwidth; too many cause connection contention.',
  },
  'preconnect-missing-crossorigin-font': {
    severity: 'warn',
    what: 'preconnect to a known font origin without crossorigin',
    why: 'Font files need a CORS connection; without crossorigin a second connection is opened anyway.',
  },
  'prefetch-same-as-preload': {
    severity: 'warn',
    what: 'same URL both preloaded and prefetched',
    why: 'preload (current navigation) and prefetch (next navigation) send conflicting priority signals for one URL.',
  },
  'duplicate-hint': {
    severity: 'warn',
    what: 'identical hint declared more than once',
    why: 'Duplicate hints add parser work and clutter without benefit.',
  },
  'fetchpriority-invalid': {
    severity: 'error',
    what: 'fetchpriority value outside {high, low, auto}',
    why: 'An invalid value is ignored, so the intended prioritization never happens.',
  },
  'preload-not-in-head': {
    severity: 'warn',
    what: 'preload/preconnect placed in <body>',
    why: 'Hints in the body are discovered late, defeating the purpose of an early hint.',
  },
  'multiple-fetchpriority-high-images': {
    severity: 'warn',
    what: 'more than N images with fetchpriority=high',
    why: 'Marking many images high dilutes prioritization and creates LCP contention.',
  },
};

/**
 * Resolve the effective severity of a rule given a config, or null if off.
 * @param {string} id
 * @param {import('./config.js').Config} config
 * @returns {'error'|'warn'|null}
 */
function severityOf(id, config) {
  const override = config.rules[id];
  if (override === 'off') return null;
  if (override === 'error' || override === 'warn') return override;
  return RULES[id].severity;
}

/** Return the origin (scheme://host:port) of a URL, or null if not absolute. */
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Normalize a rel token list: rel can contain multiple space-separated tokens.
 * @param {string} rel
 * @returns {Set<string>}
 */
function relTokens(rel) {
  return new Set((rel || '').toLowerCase().trim().split(/\s+/).filter(Boolean));
}

/**
 * Collect every subresource URL referenced by the document (used to decide
 * whether a preload / preconnect is actually consumed).
 * @param {import('./parser.js').Tag[]} tags
 * @returns {{ urls: Set<string>, origins: Set<string> }}
 */
function collectReferencedResources(tags) {
  const urls = new Set();
  const origins = new Set();

  const add = (value) => {
    if (!value) return;
    urls.add(value);
    const o = originOf(value);
    if (o) origins.add(o);
  };

  const addSrcset = (value) => {
    if (!value) return;
    // srcset entries are "url descriptor, url descriptor, ..."
    for (const part of value.split(',')) {
      const url = part.trim().split(/\s+/)[0];
      add(url);
    }
  };

  for (const tag of tags) {
    const a = tag.attrs;
    switch (tag.name) {
      case 'link': {
        const rels = relTokens(a.rel);
        // A stylesheet / icon / manifest counts as "using" the URL, but the
        // hint rels themselves (preload/prefetch/...) do not.
        const isHint = rels.has('preload') || rels.has('prefetch') ||
          rels.has('preconnect') || rels.has('dns-prefetch') ||
          rels.has('modulepreload');
        if (!isHint) add(a.href);
        break;
      }
      case 'script':
        add(a.src);
        break;
      case 'img':
        add(a.src);
        addSrcset(a.srcset);
        break;
      case 'source':
        add(a.src);
        addSrcset(a.srcset);
        break;
      case 'video':
      case 'audio':
        add(a.src);
        add(a.poster);
        break;
      case 'a':
        add(a.href);
        break;
      default:
        break;
    }
  }

  return { urls, origins };
}

/**
 * Run every enabled rule against a parsed document.
 * @param {import('./parser.js').Tag[]} tags
 * @param {import('./config.js').Config} config
 * @returns {Finding[]}
 */
export function runRules(tags, config) {
  /** @type {Finding[]} */
  const findings = [];
  const fontOrigins = new Set(config.fontOrigins);

  const push = (id, line, message) => {
    const severity = severityOf(id, config);
    if (!severity) return; // rule disabled
    findings.push({ rule: id, severity, message, line });
  };

  const { urls: referencedUrls, origins: referencedOrigins } =
    collectReferencedResources(tags);

  // Gather hint links up front for cross-hint rules.
  const preloads = []; // { href, line, tag }
  const prefetches = []; // { href, line }
  const preconnects = []; // { origin, href, line, crossorigin }
  const dnsPrefetches = []; // { line }
  const seenHints = new Map(); // key -> firstLine, for duplicate detection
  const highPriorityImages = []; // { line }

  for (const tag of tags) {
    const a = tag.attrs;

    // ---- fetchpriority (any element) ----
    if ('fetchpriority' in a) {
      const value = (a.fetchpriority || '').toLowerCase();
      if (!VALID_FETCHPRIORITY.has(value)) {
        push('fetchpriority-invalid', tag.line,
          `Invalid fetchpriority="${a.fetchpriority}" on <${tag.name}> (expected high, low or auto).`);
      } else if (tag.name === 'img' && value === 'high') {
        highPriorityImages.push({ line: tag.line });
      }
    }

    if (tag.name !== 'link') continue;

    const rels = relTokens(a.rel);
    const href = a.href || '';
    const inHead = tag.section === 'head';

    // ---- duplicate-hint (identical rel+href+as) ----
    const isAnyHint = rels.has('preload') || rels.has('prefetch') ||
      rels.has('preconnect') || rels.has('dns-prefetch') || rels.has('modulepreload');
    if (isAnyHint) {
      const key = `${[...rels].sort().join(' ')}|${href}|${a.as || ''}`;
      if (seenHints.has(key)) {
        push('duplicate-hint', tag.line,
          `Duplicate resource hint (rel="${a.rel}"${href ? ` href="${href}"` : ''}) already declared on line ${seenHints.get(key)}.`);
      } else {
        seenHints.set(key, tag.line);
      }
    }

    // ---- preload / modulepreload ----
    if (rels.has('preload') || rels.has('modulepreload')) {
      if (!inHead) {
        push('preload-not-in-head', tag.line,
          `<link rel="${a.rel}"> is in <body>; move it into <head> for early discovery.`);
      }
    }

    if (rels.has('preload')) {
      const asValue = (a.as || '').toLowerCase();
      preloads.push({ href, line: tag.line, as: asValue });

      if (!('as' in a) || asValue === '') {
        push('preload-missing-as', tag.line,
          `<link rel="preload"${href ? ` href="${href}"` : ''}> is missing an "as" attribute.`);
      } else if (!VALID_AS_VALUES.has(asValue)) {
        push('preload-invalid-as', tag.line,
          `Invalid as="${a.as}" on preload (allowed: ${[...VALID_AS_VALUES].join(', ')}).`);
      }

      if (asValue === 'font' && !('crossorigin' in a)) {
        push('preload-font-missing-crossorigin', tag.line,
          `preload as="font"${href ? ` href="${href}"` : ''} is missing "crossorigin" (fonts double-fetch without it).`);
      }

      if ((asValue === 'font' || asValue === 'image') && !a.type) {
        push('preload-missing-type', tag.line,
          `preload as="${asValue}"${href ? ` href="${href}"` : ''} has no "type"; add one so unsupported formats are skipped.`);
      }
    }

    // ---- prefetch ----
    if (rels.has('prefetch')) {
      prefetches.push({ href, line: tag.line });
    }

    // ---- preconnect / dns-prefetch ----
    if (rels.has('preconnect') || rels.has('dns-prefetch')) {
      if (!inHead) {
        push('preload-not-in-head', tag.line,
          `<link rel="${a.rel}"> is in <body>; connection hints belong in <head>.`);
      }
      const origin = originOf(href) || href;
      if (rels.has('preconnect')) {
        preconnects.push({ origin, href, line: tag.line, crossorigin: 'crossorigin' in a });
      }
      dnsPrefetches.push({ line: tag.line });

      // Known font origin without crossorigin.
      if (rels.has('preconnect') && fontOrigins.has(origin) && !('crossorigin' in a)) {
        push('preconnect-missing-crossorigin-font', tag.line,
          `preconnect to font origin ${origin} is missing "crossorigin".`);
      }
    }
  }

  // ---- unused-preload ----
  // `as=font` and `as=fetch` are consumed by CSS/JS (e.g. @font-face, fetch()),
  // not by an HTML attribute, so they are never "referenced" in the markup and
  // must be exempt to avoid false positives.
  const UNREFERENCEABLE_IN_HTML = new Set(['font', 'fetch']);
  for (const p of preloads) {
    if (UNREFERENCEABLE_IN_HTML.has(p.as)) continue;
    if (p.href && !isReferenced(p.href, referencedUrls)) {
      push('unused-preload', p.line,
        `Preloaded URL "${p.href}" is never referenced in the document.`);
    }
  }

  // ---- preconnect-unused ----
  // Known font origins are exempt: their connection is consumed by font files
  // requested from CSS @font-face, which never appear as an HTML subresource.
  for (const p of preconnects) {
    const origin = originOf(p.href);
    if (origin && !referencedOrigins.has(origin) && !fontOrigins.has(origin)) {
      push('preconnect-unused', p.line,
        `preconnect to ${origin} is never used by any subresource.`);
    }
  }

  // ---- preconnect-too-many ----
  if (dnsPrefetches.length > config.maxPreconnect) {
    // Attribute the finding to the last offending hint for a stable location.
    const line = dnsPrefetches[dnsPrefetches.length - 1].line;
    push('preconnect-too-many', line,
      `${dnsPrefetches.length} preconnect/dns-prefetch hints exceed the limit of ${config.maxPreconnect}.`);
  }

  // ---- prefetch-same-as-preload ----
  const preloadedHrefs = new Set(preloads.map((p) => p.href).filter(Boolean));
  for (const pf of prefetches) {
    if (pf.href && preloadedHrefs.has(pf.href)) {
      push('prefetch-same-as-preload', pf.line,
        `"${pf.href}" is both preloaded and prefetched (conflicting priorities).`);
    }
  }

  // ---- multiple-fetchpriority-high-images ----
  if (highPriorityImages.length > config.maxHighPriorityImages) {
    const line = highPriorityImages[highPriorityImages.length - 1].line;
    push('multiple-fetchpriority-high-images', line,
      `${highPriorityImages.length} images use fetchpriority="high" (limit ${config.maxHighPriorityImages}); this dilutes prioritization.`);
  }

  // Stable ordering: by line, then rule id.
  findings.sort((x, y) => x.line - y.line || x.rule.localeCompare(y.rule));
  return findings;
}

/**
 * Is a preloaded href referenced elsewhere? Compares raw values plus a couple
 * of light normalizations (trailing/leading whitespace, ignoring the query on
 * an exact-path match is intentionally NOT done to stay conservative).
 * @param {string} href
 * @param {Set<string>} referenced
 * @returns {boolean}
 */
function isReferenced(href, referenced) {
  if (referenced.has(href)) return true;
  const trimmed = href.trim();
  if (referenced.has(trimmed)) return true;
  // Compare by resolved pathname for absolute URLs.
  const targetOrigin = originOf(href);
  for (const ref of referenced) {
    if (ref === href) return true;
    if (targetOrigin && originOf(ref) === targetOrigin) {
      try {
        if (new URL(ref).pathname === new URL(href).pathname) return true;
      } catch {
        /* ignore */
      }
    }
  }
  return false;
}
