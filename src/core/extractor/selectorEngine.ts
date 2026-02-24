// =============================================================================
// PageWhisper — Selector Engine
//
// Generates the most stable CSS selector for a SerializedNode using a
// prioritised strategy chain. "Stable" means unlikely to break when the
// page is rebuilt with minor changes (layout tweaks, reordering, etc.).
//
// Priority chain (highest stability first):
//   1. [data-testid="…"]          — explicit test hook, very stable
//   2. #id                        — stable if not auto-generated
//   3. [aria-label="…"]           — semantic, usually hand-written
//   4. tag.stable-class-chain     — filtered class list (no utility classes)
//   5. tag (tag name only)        — last resort
//
// Platform-agnostic. Zero Chrome API references. Runs in Node.js.
// =============================================================================

import type { SerializedNode } from '../types';

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

export type SelectorStrategy =
  | 'data-testid'
  | 'data-cy'
  | 'data-qa'
  | 'id'
  | 'aria-label'
  | 'aria-labelledby'
  | 'stable-class'
  | 'tag-only';

export interface SelectorResult {
  /** The generated CSS selector string */
  selector: string;

  /** Which strategy produced this selector */
  strategy: SelectorStrategy;

  /**
   * Estimated stability 0–100.
   * Higher = less likely to break on minor DOM/CSS changes.
   */
  stability: number;
}

/**
 * Returns the most stable CSS selector string for a node.
 * Convenience wrapper around generateSelectorWithMeta.
 */
export function generateSelector(node: SerializedNode): string {
  return generateSelectorWithMeta(node).selector;
}

/**
 * Returns full SelectorResult including the strategy used and stability score.
 * Use this when you need to record why a particular selector was chosen.
 */
export function generateSelectorWithMeta(node: SerializedNode): SelectorResult {
  const attrs = node.attributes;
  const tag   = node.tagName.toLowerCase();

  // ── Strategy 1: explicit test / QA hooks ──────────────────────────────────
  for (const attr of TEST_HOOK_ATTRIBUTES) {
    const value = attrs[attr];
    if (value) {
      return {
        selector:  `[${attr}="${escapeAttrValue(value)}"]`,
        strategy:  attr as SelectorStrategy,
        stability: 95,
      };
    }
  }

  // ── Strategy 2: stable HTML id ────────────────────────────────────────────
  const id = attrs['id'];
  if (id && isStableId(id)) {
    return {
      selector:  `#${cssEscapeIdent(id)}`,
      strategy:  'id',
      stability: 90,
    };
  }

  // ── Strategy 3: ARIA label ────────────────────────────────────────────────
  const ariaLabel = attrs['aria-label'];
  if (ariaLabel) {
    return {
      selector:  `${tag}[aria-label="${escapeAttrValue(ariaLabel)}"]`,
      strategy:  'aria-label',
      stability: 75,
    };
  }

  // ── Strategy 4: stable class chain ────────────────────────────────────────
  const stableClasses = extractStableClasses(attrs['class'] ?? '');
  if (stableClasses.length > 0) {
    const classList = stableClasses.map(cssEscapeIdent).join('.');
    return {
      selector:  `${tag}.${classList}`,
      strategy:  'stable-class',
      stability: 55,
    };
  }

  // ── Strategy 5: tag name only (fallback) ──────────────────────────────────
  return {
    selector:  tag,
    strategy:  'tag-only',
    stability: 15,
  };
}

// -----------------------------------------------------------------------------
// Internals
// -----------------------------------------------------------------------------

/** Custom data attributes commonly used as stable test / QA hooks */
const TEST_HOOK_ATTRIBUTES: SelectorStrategy[] = [
  'data-testid',
  'data-cy',
  'data-qa',
];

/**
 * Returns true if an HTML id is hand-written and stable across renders.
 * Auto-generated IDs from React, Ember, Angular, etc. are rejected.
 *
 * Patterns considered unstable:
 *   - React useId:  ":r1:", ":rA:"
 *   - Ember:        "ember123"
 *   - react-select: "react-select-3-option-0"
 *   - Angular CDK:  "cdk-overlay-0"
 *   - Radix UI:     "radix-:r2:"
 *   - Starts with digit (invalid CSS identifier without escaping)
 *   - UUIDs:        "550e8400-e29b-41d4-a716-446655440000"
 */
function isStableId(id: string): boolean {
  const UNSTABLE: RegExp[] = [
    /^:[a-z0-9]+:$/i,                                    // React useId
    /^radix-:/i,                                         // Radix UI
    /^ember\d+$/,                                        // Ember
    /^react-select-/,                                    // react-select
    /^cdk-/,                                             // Angular CDK
    /^\d/,                                               // Starts with digit
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // UUID
    /^mui-/,                                             // Material UI
    /^__[a-z]/i,                                         // Double-underscore prefix
    /[:\s]/,                                             // Contains colon or space
  ];

  return id.length > 0 && !UNSTABLE.some(re => re.test(id));
}

/**
 * Filters a class attribute string down to "stable" classes only.
 *
 * Filtered out:
 *   - Tailwind utility classes (spacing, sizing, colours, variants)
 *   - Bootstrap utility classes (p-, m-, d-, text-, bg-, border-, fw-, etc.)
 *   - BEM modifier classes (__modifier, --variant) when very long
 *   - Single-letter classes
 *   - Classes that are purely numeric
 *
 * Kept:
 *   - Component-level classes (e.g. "card", "navbar__brand", "btn-primary")
 *   - Up to MAX_CLASSES to avoid over-specificity
 */
const MAX_CLASSES = 3;

const TAILWIND_UNSTABLE_PREFIXES = [
  // Spacing
  'p-', 'pt-', 'pr-', 'pb-', 'pl-', 'px-', 'py-',
  'ps-', 'pe-',
  'm-', 'mt-', 'mr-', 'mb-', 'ml-', 'mx-', 'my-',
  'ms-', 'me-',
  'gap-', 'space-x-', 'space-y-',
  // Sizing
  'w-', 'h-', 'min-w-', 'min-h-', 'max-w-', 'max-h-',
  'size-',
  // Typography
  'text-', 'font-', 'leading-', 'tracking-', 'truncate',
  'antialiased', 'italic', 'uppercase', 'lowercase', 'capitalize',
  // Colours / appearance
  'bg-', 'text-', 'border-', 'ring-', 'shadow-', 'opacity-',
  'fill-', 'stroke-',
  // Layout
  'flex', 'grid', 'block', 'inline', 'hidden', 'visible',
  'flex-', 'grid-', 'col-', 'row-', 'justify-', 'items-',
  'place-', 'self-', 'order-',
  // Position
  'static', 'fixed', 'absolute', 'relative', 'sticky',
  'top-', 'right-', 'bottom-', 'left-', 'inset-', 'z-',
  // Rounding / borders
  'rounded', 'rounded-', 'border', 'divide-', 'outline-',
  // Variants (responsive + state)
  'sm:', 'md:', 'lg:', 'xl:', '2xl:',
  'hover:', 'focus:', 'active:', 'disabled:', 'checked:',
  'dark:', 'group-', 'peer-',
  // Transitions / animations
  'transition', 'duration-', 'ease-', 'delay-', 'animate-',
  // Bootstrap utility prefixes
  'd-', 'fw-', 'fs-', 'lh-', 'overflow-',
];

function extractStableClasses(classAttr: string): string[] {
  return classAttr
    .split(/\s+/)
    .filter(cls => cls.length > 1)
    .filter(cls => !/^\d+$/.test(cls))
    .filter(cls => !TAILWIND_UNSTABLE_PREFIXES.some(prefix => cls.startsWith(prefix)))
    .filter(cls => !TAILWIND_UNSTABLE_PREFIXES.includes(cls))
    .slice(0, MAX_CLASSES);
}

// -----------------------------------------------------------------------------
// CSS escaping utilities
// Minimal implementations — no external dependencies.
// -----------------------------------------------------------------------------

/**
 * Escapes a CSS identifier (for use after `#` or `.`).
 * Handles characters that are valid in HTML but need escaping in CSS selectors.
 */
function cssEscapeIdent(value: string): string {
  // If CSS.escape is available (browser / jsdom), use it
  if (typeof CSS !== 'undefined' && CSS.escape) {
    return CSS.escape(value);
  }

  // Minimal fallback: escape any char that is not a word char or hyphen
  return value.replace(/([^\w-])/g, '\\$1');
}

/** Escapes a value for use inside an attribute selector `[attr="value"]` */
function escapeAttrValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g,  '\\"');
}
