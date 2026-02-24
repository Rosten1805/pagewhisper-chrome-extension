// =============================================================================
// PageWhisper — CSS Cleaner
//
// Transforms raw computed styles (Record<string, string>) into a clean,
// scoped CSS string ready for embedding in an AI prompt.
//
// Pipeline (applied in order):
//   1. Filter out browser-default property values
//   2. Filter out properties irrelevant to visual rendering
//   3. Optionally convert px values to rem
//   4. Group properties by logical category (layout, typography, colour…)
//   5. Scope the rule block to the component's root CSS selector
//   6. Merge inline styles (higher specificity, kept as-is)
//
// Does NOT use DOM APIs. Pure functions operating on plain objects / strings.
// Runs identically in: Chrome extension, Node.js, Deno, tests.
// =============================================================================

import type { ExtractedComponent, CleanedComponent, CleaningStats } from '../types';

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

export interface CSSCleanerOptions {
  /**
   * Convert px values to rem (assuming 16px root font size).
   * e.g. "16px" → "1rem", "24px" → "1.5rem"
   * Does not convert: 0, border-width, box-shadow, outline, transform.
   * Default: false.
   */
  convertPxToRem?: boolean;

  /**
   * Root font size used for px → rem conversion.
   * Default: 16.
   */
  rootFontSizePx?: number;

  /**
   * Maximum number of CSS properties to include.
   * Prevents enormous style blocks in AI prompts.
   * Default: 40.
   */
  maxProperties?: number;

  /**
   * Include a comment header in the output with the component selector.
   * Default: true.
   */
  includeHeader?: boolean;
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Builds a scoped CSS rule block from an ExtractedComponent's style data.
 *
 * @param component - Source component (styles.computed + styles.inline + selector)
 * @param opts      - Cleaner options
 * @returns Scoped CSS string and cleaning statistics
 *
 * @example
 * const { css, stats } = buildScopedCSS(component, { convertPxToRem: true });
 * // css →
 * // .card {
 * //   display: flex;
 * //   flex-direction: column;
 * //   padding: 1rem;
 * //   background-color: #ffffff;
 * // }
 */
export function buildScopedCSS(
  component: ExtractedComponent,
  opts:      CSSCleanerOptions = {},
): { css: string; stats: Pick<CleaningStats, 'cssPropertiesKept' | 'cssPropertiesDropped'> } {
  const options = applyDefaults(opts);

  // Merge computed + inline (inline overrides computed, matching specificity)
  const merged = {
    ...component.styles.computed,
    ...component.styles.inline,
  };

  const totalRaw = Object.keys(merged).length;

  // 1 — Filter defaults and non-visual properties
  const filtered = filterProperties(merged);

  // 2 — Convert px → rem if requested
  const converted = options.convertPxToRem
    ? convertPxValues(filtered, options.rootFontSizePx)
    : filtered;

  // 3 — Group by logical category
  const grouped = groupProperties(converted);

  // 4 — Cap total count
  const capped    = capProperties(grouped, options.maxProperties);
  const keptCount = Object.keys(capped).length;

  // 5 — Format as CSS rule
  const css = formatCSSRule(component.selector, capped, options.includeHeader);

  return {
    css,
    stats: {
      cssPropertiesKept:    keptCount,
      cssPropertiesDropped: totalRaw - keptCount,
    },
  };
}

// -----------------------------------------------------------------------------
// 1. Property filtering
// -----------------------------------------------------------------------------

/**
 * CSS properties that are almost always browser defaults and add noise.
 * When the value matches the listed default, the property is dropped.
 */
const BROWSER_DEFAULTS: Record<string, string | string[]> = {
  'animation-delay':             '0s',
  'animation-direction':         'normal',
  'animation-duration':          '0s',
  'animation-fill-mode':         'none',
  'animation-iteration-count':   '1',
  'animation-name':              'none',
  'animation-play-state':        'running',
  'animation-timing-function':   'ease',
  'backface-visibility':         'visible',
  'background-attachment':       'scroll',
  'background-blend-mode':       'normal',
  'background-clip':             'border-box',
  'background-image':            'none',
  'background-origin':           'padding-box',
  'background-repeat':           'repeat',
  'background-size':             'auto',
  'border-collapse':             'separate',
  'border-image-outset':         '0',
  'border-image-repeat':         'stretch',
  'border-image-slice':          '100%',
  'border-image-source':         'none',
  'border-image-width':          '1',
  'border-spacing':              '0px',
  'bottom':                      'auto',
  'box-shadow':                  'none',
  'box-sizing':                  'content-box',
  'caption-side':                'top',
  'clear':                       'none',
  'clip':                        'auto',
  'column-count':                'auto',
  'column-fill':                 'balance',
  'column-gap':                  'normal',
  'column-rule':                 'medium none currentColor',
  'column-span':                 'none',
  'column-width':                'auto',
  'cursor':                      'auto',
  'direction':                   'ltr',
  'empty-cells':                 'show',
  'float':                       'none',
  'font-stretch':                'normal',
  'font-style':                  'normal',
  'font-variant':                'normal',
  'left':                        'auto',
  'letter-spacing':              'normal',
  'list-style-image':            'none',
  'list-style-position':         'outside',
  'list-style-type':             'disc',
  'object-fit':                  'fill',
  'object-position':             '50% 50%',
  'opacity':                     '1',
  'orphans':                     '2',
  'outline-offset':              '0px',
  'overflow-wrap':               'normal',
  'page-break-after':            'auto',
  'page-break-before':           'auto',
  'page-break-inside':           'auto',
  'perspective':                 'none',
  'perspective-origin':          '50% 50%',
  'pointer-events':              'auto',
  'position':                    'static',
  'quotes':                      'none',
  'resize':                      'none',
  'right':                       'auto',
  'table-layout':                'auto',
  'text-align':                  'start',
  'text-decoration':             'none',
  'text-indent':                 '0px',
  'text-overflow':               'clip',
  'text-shadow':                 'none',
  'text-transform':              'none',
  'top':                         'auto',
  'transform':                   'none',
  'transform-origin':            '50% 50% 0px',
  'transform-style':             'flat',
  'transition':                  'none 0s ease 0s',
  'unicode-bidi':                'normal',
  'user-select':                 'auto',
  'vertical-align':              'baseline',
  'visibility':                  'visible',
  'white-space':                 'normal',
  'widows':                      '2',
  'will-change':                 'auto',
  'word-break':                  'normal',
  'word-spacing':                'normal',
  'word-wrap':                   'normal',
  'writing-mode':                'horizontal-tb',
  'z-index':                     'auto',
};

/** Properties that are internal browser state, not visual styling */
const NON_VISUAL_PROPERTIES = new Set<string>([
  '-webkit-tap-highlight-color',
  '-webkit-text-size-adjust',
  '-webkit-font-smoothing',
  'forced-color-adjust',
  'print-color-adjust',
  'speak',
  'appearance',
  'zoom',
  'contain',
  'content',        // Generated content — rarely meaningful in extracted components
  'counter-reset',
  'counter-increment',
]);

function filterProperties(
  props: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [prop, value] of Object.entries(props)) {
    if (!value || value === 'initial' || value === 'unset' || value === 'revert') continue;
    if (NON_VISUAL_PROPERTIES.has(prop)) continue;

    const defaultValue = BROWSER_DEFAULTS[prop];
    if (typeof defaultValue === 'string' && defaultValue === value) continue;
    if (Array.isArray(defaultValue) && defaultValue.includes(value)) continue;

    result[prop] = value;
  }

  return result;
}

// -----------------------------------------------------------------------------
// 2. px → rem conversion
// -----------------------------------------------------------------------------

/** Properties where px → rem conversion is meaningful */
const PX_TO_REM_PROPERTIES = new Set<string>([
  'font-size', 'line-height',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin',  'margin-top',  'margin-right',  'margin-bottom',  'margin-left',
  'gap', 'row-gap', 'column-gap',
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'top', 'right', 'bottom', 'left',
  'border-radius',
  'letter-spacing', 'word-spacing',
]);

function convertPxValues(
  props:          Record<string, string>,
  rootFontSizePx: number,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [prop, value] of Object.entries(props)) {
    if (PX_TO_REM_PROPERTIES.has(prop)) {
      result[prop] = value.replace(/([\d.]+)px/g, (_match, num) => {
        const px  = parseFloat(num);
        if (px === 0) return '0';
        const rem = px / rootFontSizePx;
        return `${+rem.toFixed(4)}rem`;
      });
    } else {
      result[prop] = value;
    }
  }

  return result;
}

// -----------------------------------------------------------------------------
// 3. Property grouping
// -----------------------------------------------------------------------------

type PropertyGroup =
  | 'layout'
  | 'box-model'
  | 'typography'
  | 'colour'
  | 'visual'
  | 'interaction'
  | 'animation'
  | 'other';

const GROUP_ORDER: PropertyGroup[] = [
  'layout', 'box-model', 'typography', 'colour', 'visual', 'interaction', 'animation', 'other',
];

const PROPERTY_GROUPS: Record<string, PropertyGroup> = {
  // Layout
  display:          'layout',
  position:         'layout',
  top: 'layout', right: 'layout', bottom: 'layout', left: 'layout',
  'z-index':        'layout',
  float:            'layout',
  clear:            'layout',
  overflow:         'layout',
  'overflow-x':     'layout',
  'overflow-y':     'layout',
  'flex-direction': 'layout',
  'flex-wrap':      'layout',
  'flex-flow':      'layout',
  'justify-content':'layout',
  'align-items':    'layout',
  'align-content':  'layout',
  'grid-template':  'layout',
  'grid-template-columns': 'layout',
  'grid-template-rows':    'layout',
  'grid-auto-flow':        'layout',
  gap:              'layout',
  'row-gap':        'layout',
  'column-gap':     'layout',

  // Box model
  width: 'box-model', height: 'box-model',
  'min-width': 'box-model', 'min-height': 'box-model',
  'max-width': 'box-model', 'max-height': 'box-model',
  padding:        'box-model',
  'padding-top':  'box-model', 'padding-right':  'box-model',
  'padding-bottom':'box-model','padding-left':   'box-model',
  margin:         'box-model',
  'margin-top':   'box-model', 'margin-right':   'box-model',
  'margin-bottom':'box-model', 'margin-left':    'box-model',
  border:         'box-model',
  'border-top':   'box-model', 'border-right':   'box-model',
  'border-bottom':'box-model', 'border-left':    'box-model',
  'border-width': 'box-model', 'border-style':   'box-model',
  'border-radius':'box-model',
  'box-sizing':   'box-model',

  // Typography
  'font-family':     'typography',
  'font-size':       'typography',
  'font-weight':     'typography',
  'font-style':      'typography',
  'font-variant':    'typography',
  'line-height':     'typography',
  'letter-spacing':  'typography',
  'word-spacing':    'typography',
  'text-align':      'typography',
  'text-decoration': 'typography',
  'text-transform':  'typography',
  'text-overflow':   'typography',
  'white-space':     'typography',
  'word-break':      'typography',
  'text-indent':     'typography',
  'text-shadow':     'typography',

  // Colour
  color:               'colour',
  'background-color':  'colour',
  'background':        'colour',
  'border-color':      'colour',
  'outline-color':     'colour',
  fill:                'colour',
  stroke:              'colour',
  opacity:             'colour',

  // Visual
  'box-shadow':           'visual',
  'border-image':         'visual',
  'background-image':     'visual',
  'background-size':      'visual',
  'background-position':  'visual',
  'background-repeat':    'visual',
  'object-fit':           'visual',
  'object-position':      'visual',
  transform:              'visual',
  filter:                 'visual',
  'backdrop-filter':      'visual',
  'clip-path':            'visual',
  visibility:             'visual',
  outline:                'visual',
  'list-style':           'visual',

  // Interaction
  cursor:           'interaction',
  'user-select':    'interaction',
  'pointer-events': 'interaction',
  resize:           'interaction',

  // Animation
  transition:                'animation',
  'transition-property':     'animation',
  'transition-duration':     'animation',
  'transition-timing-function': 'animation',
  'transition-delay':        'animation',
  animation:                 'animation',
  'animation-name':          'animation',
  'animation-duration':      'animation',
  'will-change':             'animation',
};

function groupProperties(
  props: Record<string, string>,
): Record<string, string> {
  // Sort by group order, then alphabetically within each group
  const byGroup = new Map<PropertyGroup, Array<[string, string]>>();
  for (const group of GROUP_ORDER) byGroup.set(group, []);

  for (const [prop, value] of Object.entries(props)) {
    const group = PROPERTY_GROUPS[prop] ?? 'other';
    byGroup.get(group)!.push([prop, value]);
  }

  const result: Record<string, string> = {};
  for (const group of GROUP_ORDER) {
    for (const [prop, value] of byGroup.get(group)!) {
      result[prop] = value;
    }
  }

  return result;
}

// -----------------------------------------------------------------------------
// 4. Cap total property count
// -----------------------------------------------------------------------------

function capProperties(
  props:      Record<string, string>,
  maxCount:   number,
): Record<string, string> {
  const entries = Object.entries(props).slice(0, maxCount);
  return Object.fromEntries(entries);
}

// -----------------------------------------------------------------------------
// 5. CSS rule formatting
// -----------------------------------------------------------------------------

function formatCSSRule(
  selector:      string,
  props:         Record<string, string>,
  includeHeader: boolean,
): string {
  if (Object.keys(props).length === 0) return '';

  const declarations = Object.entries(props)
    .map(([prop, value]) => `  ${prop}: ${value};`)
    .join('\n');

  const header = includeHeader ? `/* ${selector} */\n` : '';

  return `${header}${selector} {\n${declarations}\n}`;
}

// -----------------------------------------------------------------------------
// Defaults
// -----------------------------------------------------------------------------

function applyDefaults(opts: CSSCleanerOptions): Required<CSSCleanerOptions> {
  return {
    convertPxToRem: opts.convertPxToRem  ?? false,
    rootFontSizePx: opts.rootFontSizePx  ?? 16,
    maxProperties:  opts.maxProperties   ?? 40,
    includeHeader:  opts.includeHeader   ?? true,
  };
}
