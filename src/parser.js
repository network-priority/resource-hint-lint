// src/parser.js
//
// A small, dependency-free HTML tag scanner. It is intentionally NOT a full
// DOM implementation — it is a robust tag/attribute tokenizer that is good
// enough to extract the elements resource-hint-lint cares about
// (<link>, <script>, <img>, <source>, <a>, <video>, <audio>) together with
// their attributes.
//
// The scanner:
//   * is case-insensitive for tag and attribute names,
//   * understands double-quoted, single-quoted and unquoted attribute values,
//   * understands boolean (value-less) attributes,
//   * tolerates self-closing tags (`<link ... />`),
//   * skips the raw text content of <script> and <style> elements,
//   * skips HTML comments (<!-- ... -->),
//   * tracks whether each tag appeared inside <head> or <body>,
//   * records a 1-based line number for nicer diagnostics.

/**
 * @typedef {Object} Tag
 * @property {string} name        Lower-cased tag name (e.g. "link").
 * @property {Object<string,string>} attrs  Lower-cased attribute name -> value.
 *                                           Boolean attributes map to "".
 * @property {number} line        1-based line where the tag starts.
 * @property {'head'|'body'|'unknown'} section  Where the tag lives.
 */

const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

// Tags whose inner content must be treated as raw text (not markup).
const RAWTEXT_ELEMENTS = new Set(['script', 'style']);

/**
 * Parse an attribute string (the part after the tag name) into a map.
 * Handles: name="value", name='value', name=value, and bare `name`.
 * @param {string} src
 * @returns {Object<string,string>}
 */
function parseAttributes(src) {
  const attrs = {};
  let i = 0;
  const len = src.length;

  while (i < len) {
    // Skip whitespace (and stray slashes from self-closing tags).
    while (i < len && (/\s/.test(src[i]) || src[i] === '/')) i++;
    if (i >= len) break;

    // Read the attribute name.
    let name = '';
    while (i < len && !/\s/.test(src[i]) && src[i] !== '=' && src[i] !== '/') {
      name += src[i++];
    }
    if (!name) {
      i++;
      continue;
    }

    // Skip whitespace before a possible '='.
    while (i < len && /\s/.test(src[i])) i++;

    let value = '';
    if (src[i] === '=') {
      i++; // consume '='
      while (i < len && /\s/.test(src[i])) i++;
      const quote = src[i];
      if (quote === '"' || quote === "'") {
        i++; // consume opening quote
        while (i < len && src[i] !== quote) value += src[i++];
        i++; // consume closing quote
      } else {
        // Unquoted value: read until whitespace or end.
        while (i < len && !/\s/.test(src[i])) value += src[i++];
      }
    }

    attrs[name.toLowerCase()] = value;
  }

  return attrs;
}

/**
 * Tokenize an HTML string into the tags we care about.
 * @param {string} html
 * @returns {{ tags: Tag[] }}
 */
export function parseHtml(html) {
  /** @type {Tag[]} */
  const tags = [];
  const len = html.length;
  let i = 0;

  // Precompute line starts so we can map an index -> line number cheaply.
  const lineStarts = [0];
  for (let k = 0; k < len; k++) {
    if (html[k] === '\n') lineStarts.push(k + 1);
  }
  const lineAt = (index) => {
    // Binary search for the greatest lineStart <= index.
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  let section = 'unknown'; // 'head' | 'body' | 'unknown'

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;

    // HTML comment.
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // Doctype / other declarations (<!doctype ...>).
    if (html[lt + 1] === '!') {
      const end = html.indexOf('>', lt);
      i = end === -1 ? len : end + 1;
      continue;
    }

    const isClosing = html[lt + 1] === '/';
    const nameStart = lt + (isClosing ? 2 : 1);

    // Read the tag name.
    let j = nameStart;
    let rawName = '';
    while (j < len && /[a-zA-Z0-9:-]/.test(html[j])) {
      rawName += html[j++];
    }
    if (!rawName) {
      // A stray '<' that is not really a tag.
      i = lt + 1;
      continue;
    }
    const name = rawName.toLowerCase();

    // Find the end of the tag ('>').
    const gt = html.indexOf('>', j);
    if (gt === -1) break;
    const attrSrc = html.slice(j, gt);

    if (isClosing) {
      if (name === 'head') section = 'body'; // after </head> we are effectively in body
      if (name === 'body') section = 'unknown';
      i = gt + 1;
      continue;
    }

    // Track section transitions on opening tags.
    if (name === 'head') section = 'head';
    else if (name === 'body') section = 'body';

    const attrs = parseAttributes(attrSrc);
    tags.push({ name, attrs, line: lineAt(lt), section });

    // Skip raw-text element content so its inner text is not misparsed.
    const selfClosing = attrSrc.trimEnd().endsWith('/');
    if (RAWTEXT_ELEMENTS.has(name) && !selfClosing) {
      const closeTag = `</${name}`;
      const closeIdx = indexOfCaseInsensitive(html, closeTag, gt + 1);
      if (closeIdx === -1) {
        i = len;
      } else {
        const closeGt = html.indexOf('>', closeIdx);
        i = closeGt === -1 ? len : closeGt + 1;
      }
      continue;
    }

    i = gt + 1;
    void VOID_ELEMENTS; // (documented set; tokenizer does not need to enforce it)
  }

  return { tags };
}

/**
 * Case-insensitive indexOf for a lowercase needle.
 * @param {string} haystack
 * @param {string} lowerNeedle  Must already be lower-case.
 * @param {number} from
 * @returns {number}
 */
function indexOfCaseInsensitive(haystack, lowerNeedle, from) {
  const hay = haystack.toLowerCase();
  return hay.indexOf(lowerNeedle, from);
}
