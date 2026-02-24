// =============================================================================
// PageWhisper — HTML Cleaner
//
// Transforms raw extracted HTML into clean, portable, AI-prompt-ready markup.
//
// Pipeline (applied in order):
//   1. Strip <script>, <style>, <noscript> tags and their content
//   2. Remove all event handler attributes (on*)
//   3. Remove dangerous / non-portable attributes
//   4. Strip auto-generated IDs (React useId, Ember, etc.)
//   5. Resolve relative URLs to absolute (when baseUrl provided)
//   6. Normalise whitespace (collapse runs, trim)
//   7. Remove empty attribute values
//   8. Optional: strip data-* attributes not needed for rendering
//
// Does NOT use DOM APIs. Pure string/regex transformations.
// Runs identically in: Chrome extension, Node.js, Deno, tests.
// =============================================================================

import type { ExtractedComponent, CleanedComponent, CleaningStats } from '../types';

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

export interface HTMLCleanerOptions {
  /** Base URL for resolving relative hrefs and srcs. Default: undefined */
  baseUrl?: string;

  /**
   * Strip data-* attributes from the output.
   * Useful for privacy (removes tracking attributes).
   * Preserves: data-testid, data-cy, data-qa, data-id (structural ones).
   * Default: false.
   */
  stripDataAttributes?: boolean;

  /**
   * Strip HTML comments from output.
   * Default: true.
   */
  stripComments?: boolean;

  /**
   * Maximum length of any single attribute value.
   * Values longer than this are truncated with "[…truncated]".
   * Prevents enormous base64 or JSON blobs in the prompt.
   * Default: 200.
   */
  maxAttrValueLength?: number;
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Cleans a raw HTML string using the full cleaning pipeline.
 * Returns cleaned HTML and a stats object describing what was changed.
 *
 * @example
 * const { html, stats } = cleanHTML(
 *   '<div onclick="alert(1)" id="ember42" class="card">Hello</div>',
 *   { baseUrl: 'https://example.com' }
 * );
 * // html  → '<div class="card">Hello</div>'
 * // stats → { removedEventHandlers: 1, removedAttributes: ['id'], ... }
 */
export function cleanHTML(
  rawHTML:  string,
  opts:     HTMLCleanerOptions = {},
): { html: string; stats: Omit<CleaningStats, 'cssPropertiesKept' | 'cssPropertiesDropped'> } {
  const options = applyDefaults(opts);
  const stats: Omit<CleaningStats, 'cssPropertiesKept' | 'cssPropertiesDropped'> = {
    removedAttributes:    [],
    removedEventHandlers: 0,
    resolvedUrls:         0,
  };

  let html = rawHTML;

  // Step 1 — Remove embedded scripts, styles, and noscript blocks
  html = removeEmbeddedTags(html);

  // Step 2 — Remove event handler attributes
  const { result: afterHandlers, count: handlersRemoved } = removeEventHandlers(html);
  html = afterHandlers;
  stats.removedEventHandlers = handlersRemoved;

  // Step 3 — Remove dangerous / non-portable attributes
  const { result: afterDangerous, removed: dangerousRemoved } = removeDangerousAttributes(html);
  html = afterDangerous;
  stats.removedAttributes.push(...dangerousRemoved);

  // Step 4 — Strip auto-generated IDs
  const { result: afterIds, removed: idsRemoved } = stripUnstableIds(html);
  html = afterIds;
  if (idsRemoved > 0) stats.removedAttributes.push(`id (×${idsRemoved} auto-generated)`);

  // Step 5 — Resolve relative URLs
  if (options.baseUrl) {
    const { result: afterUrls, count: urlsResolved } = resolveRelativeUrls(html, options.baseUrl);
    html = afterUrls;
    stats.resolvedUrls = urlsResolved;
  }

  // Step 6 — Strip data-* attributes (optional)
  if (options.stripDataAttributes) {
    html = stripNonStructuralDataAttributes(html);
  }

  // Step 7 — Strip HTML comments
  if (options.stripComments) {
    html = html.replace(/<!--[\s\S]*?-->/g, '');
  }

  // Step 8 — Truncate long attribute values
  html = truncateLongAttributes(html, options.maxAttrValueLength);

  // Step 9 — Normalise whitespace
  html = normaliseWhitespace(html);

  return { html, stats };
}

/**
 * Full pipeline: ExtractedComponent → CleanedComponent.
 * Orchestrates HTML cleaning and delegates CSS to the CSSCleaner.
 * The `scopedCSS` field is left empty here; populate it via CSSCleaner.
 */
export function buildCleanedComponent(
  component: ExtractedComponent,
  opts:       HTMLCleanerOptions = {},
): CleanedComponent {
  const { html, stats } = cleanHTML(component.rawHTML, opts);

  return {
    sourceId:       component.id,
    sourceSelector: component.selector,
    cleanedHTML:    html,
    scopedCSS:      '', // populated by CSSCleaner
    classNames:     component.styles.classNames,
    cleaningStats: {
      ...stats,
      cssPropertiesKept:    0, // populated by CSSCleaner
      cssPropertiesDropped: 0, // populated by CSSCleaner
    },
  };
}

// -----------------------------------------------------------------------------
// Pipeline steps (each is a pure function)
// -----------------------------------------------------------------------------

/** Removes <script>, <style>, and <noscript> tags including their inner content */
function removeEmbeddedTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi,   '')
    .replace(/<style[\s\S]*?<\/style>/gi,     '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '');
}

/** Strips all on* event handler attributes: onclick, onmouseover, etc. */
function removeEventHandlers(html: string): { result: string; count: number } {
  let count = 0;

  // Match on<event>="..." or on<event>='...' or on<event>=value
  const result = html.replace(
    /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    () => { count++; return ''; },
  );

  return { result, count };
}

/**
 * Removes attributes that break portability or pose security risks:
 *   - srcdoc          (embedded HTML)
 *   - formaction      (overrides form target)
 *   - xlink:href      (SVG legacy, often absolute internal links)
 *   - style           (replaced by extracted CSS — avoids inline noise in prompts)
 *   - contenteditable (page-specific behaviour)
 *   - tabindex        (page-specific focus order)
 *   - draggable       (page-specific drag state)
 */
const DANGEROUS_ATTRIBUTES = [
  'srcdoc', 'formaction', 'xlink:href',
  'style',  'contenteditable', 'tabindex', 'draggable',
];

function removeDangerousAttributes(
  html: string,
): { result: string; removed: string[] } {
  const removed: string[] = [];

  let result = html;
  for (const attr of DANGEROUS_ATTRIBUTES) {
    const pattern = new RegExp(
      `\\s+${escapeRegExp(attr)}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`,
      'gi',
    );

    const before = result;
    result = result.replace(pattern, '');
    if (result !== before) removed.push(attr);
  }

  return { result, removed };
}

/**
 * Strips auto-generated id attributes while preserving hand-written ones.
 * Matches the same unstable ID patterns as SelectorEngine.isStableId().
 */
const UNSTABLE_ID_PATTERNS = [
  /^:[a-z0-9]+:$/i,                                          // React useId ":r1:"
  /^radix-:/i,                                                // Radix UI
  /^ember\d+$/,                                              // Ember
  /^react-select-/,                                          // react-select
  /^cdk-/,                                                   // Angular CDK
  /^mui-/,                                                   // Material UI
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // UUID
];

function stripUnstableIds(html: string): { result: string; removed: number } {
  let removed = 0;

  const result = html.replace(
    /\s+id\s*=\s*"([^"]*)"/gi,
    (match, idValue) => {
      if (UNSTABLE_ID_PATTERNS.some(re => re.test(idValue))) {
        removed++;
        return '';
      }
      return match;
    },
  );

  return { result, removed };
}

/** Resolves relative href and src attributes to absolute URLs */
function resolveRelativeUrls(
  html:    string,
  baseUrl: string,
): { result: string; count: number } {
  let count = 0;

  const result = html.replace(
    /((?:href|src|action)\s*=\s*")([^"#][^"]*?)(")/gi,
    (_match, prefix, url, suffix) => {
      if (isRelativeUrl(url)) {
        try {
          const resolved = new URL(url, baseUrl).href;
          count++;
          return `${prefix}${resolved}${suffix}`;
        } catch {
          return _match;
        }
      }
      return _match;
    },
  );

  return { result, count };
}

/** Removes data-* attributes except those with structural / semantic value */
const STRUCTURAL_DATA_ATTRS = new Set([
  'data-testid', 'data-cy', 'data-qa', 'data-id',
  'data-name', 'data-value', 'data-label', 'data-type',
]);

function stripNonStructuralDataAttributes(html: string): string {
  return html.replace(
    /\s+data-[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    (match) => {
      const attrName = match.trim().split('=')[0].toLowerCase();
      return STRUCTURAL_DATA_ATTRS.has(attrName) ? match : '';
    },
  );
}

/** Truncates attribute values exceeding maxLength */
function truncateLongAttributes(html: string, maxLength: number): string {
  return html.replace(
    /=\s*"([^"]*)"/g,
    (_match, value) => {
      if (value.length > maxLength) {
        return `="${value.slice(0, maxLength)}[…truncated]"`;
      }
      return _match;
    },
  );
}

/** Collapses multiple whitespace characters and trims the result */
function normaliseWhitespace(html: string): string {
  return html
    .replace(/\s{2,}/g, ' ')   // Collapse runs of spaces
    .replace(/>\s+</g, '><')   // Remove whitespace between tags
    .trim();
}

// -----------------------------------------------------------------------------
// Utility helpers
// -----------------------------------------------------------------------------

function isRelativeUrl(url: string): boolean {
  return (
    !url.startsWith('http://') &&
    !url.startsWith('https://') &&
    !url.startsWith('//') &&
    !url.startsWith('data:') &&
    !url.startsWith('blob:') &&
    !url.startsWith('mailto:') &&
    !url.startsWith('#')
  );
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function applyDefaults(opts: HTMLCleanerOptions): {
  baseUrl: string | undefined;
  stripDataAttributes: boolean;
  stripComments: boolean;
  maxAttrValueLength: number;
} {
  return {
    baseUrl:             opts.baseUrl,
    stripDataAttributes: opts.stripDataAttributes ?? false,
    stripComments:       opts.stripComments       ?? true,
    maxAttrValueLength:  opts.maxAttrValueLength  ?? 200,
  };
}
