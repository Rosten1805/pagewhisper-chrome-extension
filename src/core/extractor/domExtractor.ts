// =============================================================================
// PageWhisper — DOM Extractor
//
// Converts a SerializedNode tree (produced by a platform adapter) into a
// normalised ExtractedComponent tree with stable IDs and selector metadata.
//
// Responsibilities:
//   • Walk the serialized node tree up to a configurable depth
//   • Skip invisible and excluded elements
//   • Generate stable CSS selectors via SelectorEngine
//   • Compute a deterministic content-hash ID for each component
//   • Capture raw HTML and style information
//
// Does NOT:
//   • Touch the live DOM (no Element, document, or window references)
//   • Make network requests
//   • Import Chrome APIs
//
// Runs identically in: Chrome extension, Node.js (jsdom), Deno, tests.
// =============================================================================

import type {
  SerializedNode,
  ExtractedComponent,
  ComponentStyles,
  ExtractionMetadata,
} from '../types';
import { generateSelector } from './selectorEngine';
import { hashSync }         from '../hash/hashGenerator';

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

export interface ExtractorOptions {
  /**
   * Maximum depth to recurse into the node tree.
   * Root node = depth 0. Default: 5.
   *
   * Shallow values (1–3): quick structural overview.
   * Deep values (6–10): full component capture (slower, larger prompts).
   */
  maxDepth?: number;

  /**
   * Skip elements that are visually hidden.
   * Checks: display:none, visibility:hidden, aria-hidden="true".
   * Default: true.
   */
  skipHidden?: boolean;

  /**
   * Tag names to exclude from extraction entirely.
   * Default: DEFAULT_EXCLUDED_TAGS.
   * Provided tags are merged with (not replace) the default list unless
   * excludeDefaultTags is true.
   */
  excludeTags?: string[];

  /**
   * When true, only the tags in excludeTags are excluded (default list ignored).
   * Default: false.
   */
  excludeDefaultTags?: boolean;
}

// Tags that are never useful to include in a component capture
const DEFAULT_EXCLUDED_TAGS = new Set<string>([
  'script', 'style', 'noscript', 'template',
  'meta', 'link', 'head', 'title', 'base',
  'br',    // Purely presentational
]);

// -----------------------------------------------------------------------------
// Extractor class
// -----------------------------------------------------------------------------

export class DOMExtractor {
  private readonly maxDepth:    number;
  private readonly skipHidden:  boolean;
  private readonly excludeTags: Set<string>;

  constructor(opts: ExtractorOptions = {}) {
    this.maxDepth   = opts.maxDepth   ?? 5;
    this.skipHidden = opts.skipHidden ?? true;

    const extra = new Set((opts.excludeTags ?? []).map(t => t.toLowerCase()));

    if (opts.excludeDefaultTags) {
      this.excludeTags = extra;
    } else {
      this.excludeTags = new Set([...DEFAULT_EXCLUDED_TAGS, ...extra]);
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Extracts a component tree from a serialized DOM node.
   *
   * @param node - Serialized root node (produced by the platform adapter)
   * @returns     Normalised ExtractedComponent tree
   *
   * @example
   * const extractor  = new DOMExtractor({ maxDepth: 4 });
   * const component  = extractor.extract(serializedNode);
   * console.log(component.id);       // "3d8a1f02"
   * console.log(component.selector); // "[data-testid="hero-card"]"
   */
  extract(node: SerializedNode): ExtractedComponent {
    return this.walkNode(node, 0);
  }

  // ---------------------------------------------------------------------------
  // Tree walking
  // ---------------------------------------------------------------------------

  private walkNode(node: SerializedNode, depth: number): ExtractedComponent {
    const tag      = node.tagName.toLowerCase();
    const selector = generateSelector(node);
    const rawHTML  = serializeNode(node);
    const styles   = extractStyles(node);

    // ID is a hash of the tag, key attributes, and serialised inner HTML.
    // Stable: same component on the same page always produces the same ID.
    const idSource = `${tag}|${selector}|${rawHTML}`;
    const id       = hashSync(idSource);

    const children: ExtractedComponent[] =
      depth < this.maxDepth
        ? node.children
            .filter(child => this.shouldInclude(child))
            .map(child => this.walkNode(child, depth + 1))
        : [];

    const metadata: ExtractionMetadata = {
      depth,
      childCount:  node.children.length,
      textLength:  node.textContent.trim().length,
      selector,
      xpath:       node.xpath,
    };

    return {
      id,
      tagName:    tag,
      selector,
      attributes: { ...node.attributes },
      rawHTML,
      styles,
      children,
      metadata,
    };
  }

  // ---------------------------------------------------------------------------
  // Filtering
  // ---------------------------------------------------------------------------

  private shouldInclude(node: SerializedNode): boolean {
    const tag = node.tagName.toLowerCase();

    if (this.excludeTags.has(tag)) return false;

    if (this.skipHidden) {
      const s = node.computedStyles;

      if (s['display']    === 'none')   return false;
      if (s['visibility'] === 'hidden') return false;
      if (s['opacity']    === '0')      return false;

      if (node.attributes['aria-hidden'] === 'true')  return false;
      if (node.attributes['hidden'] !== undefined)    return false;
    }

    return true;
  }
}

// -----------------------------------------------------------------------------
// Style extraction
// -----------------------------------------------------------------------------

function extractStyles(node: SerializedNode): ComponentStyles {
  return {
    computed:   { ...node.computedStyles },
    inline:     parseInlineStyle(node.attributes['style'] ?? ''),
    classNames: parseClassList(node.attributes['class'] ?? ''),
  };
}

function parseInlineStyle(style: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!style.trim()) return result;

  style.split(';').forEach(declaration => {
    const colonIdx = declaration.indexOf(':');
    if (colonIdx === -1) return;

    const prop  = declaration.slice(0, colonIdx).trim();
    const value = declaration.slice(colonIdx + 1).trim();

    if (prop && value) {
      result[prop] = value;
    }
  });

  return result;
}

function parseClassList(classAttr: string): string[] {
  return classAttr.split(/\s+/).filter(Boolean);
}

// -----------------------------------------------------------------------------
// HTML serialisation
// Produces a compact HTML string from a SerializedNode.
// Used both for rawHTML capture and for ID generation.
// -----------------------------------------------------------------------------

function serializeNode(node: SerializedNode): string {
  const tag   = node.tagName.toLowerCase();
  const attrs = buildAttrString(node.attributes);

  const openTag = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;

  // Self-closing elements do not have inner content in the serialised form
  if (VOID_ELEMENTS.has(tag)) {
    return `<${tag}${attrs ? ` ${attrs}` : ''} />`;
  }

  const childHTML = node.children.map(serializeNode).join('');
  const content   = childHTML || escapeText(node.textContent);

  return `${openTag}${content}</${tag}>`;
}

function buildAttrString(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key}="${escapeAttrValue(value)}"`)
    .join(' ');
}

// HTML void elements — no closing tag, no children
const VOID_ELEMENTS = new Set<string>([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
