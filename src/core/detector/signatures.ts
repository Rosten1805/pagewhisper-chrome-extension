// =============================================================================
// PageWhisper — Framework Detection Signatures
//
// Each FrameworkSignature defines a set of checks against the FrameworkSignals
// object produced by the platform adapter. Checks are weighted: a match on a
// highly specific signal (e.g. a unique global variable) contributes more to
// the confidence score than a generic one (e.g. a common class name).
//
// Adding a new framework: add a new entry to FRAMEWORK_SIGNATURES.
// Adjusting weights: increase weight for more specific signals.
// No code changes needed in frameworkDetector.ts.
// =============================================================================

import type { FrameworkName } from '../types';

// -----------------------------------------------------------------------------
// Signature Types
// -----------------------------------------------------------------------------

export type SignalType =
  | 'attr'     // DOM attribute name present on any element
  | 'global'   // Key present on globalThis / window
  | 'script'   // Pattern found in script src URLs
  | 'meta'     // <meta> tag name or content pattern
  | 'html'     // Pattern in document <head> HTML string
  | 'class'    // CSS class name pattern present in the document

export interface SignalCheck {
  type: SignalType;
  /** Exact string match OR regex pattern (as string, will be compiled) */
  value: string;
  /** True if value should be treated as a RegExp pattern */
  isPattern?: boolean;
  /** Score contribution for this single check (default: 10) */
  weight?: number;
}

export interface FrameworkSignature {
  name: FrameworkName | string;
  /** Checks that, when matched, contribute positively to the score */
  checks: SignalCheck[];
  /** Optional: regex to extract the framework version from matched signals */
  versionPattern?: {
    source: SignalType;
    /** Pattern with a capture group for the version string */
    pattern: string;
  };
}

// -----------------------------------------------------------------------------
// Registry
// -----------------------------------------------------------------------------

export const FRAMEWORK_SIGNATURES: FrameworkSignature[] = [
  // ── React ──────────────────────────────────────────────────────────────────
  {
    name: 'React',
    checks: [
      // Fiber internal attribute (React 16+) — highly specific
      { type: 'attr',   value: '__reactFiber',                 weight: 20 },
      { type: 'attr',   value: '__reactProps',                 weight: 15 },
      { type: 'attr',   value: 'data-reactroot',               weight: 15 },
      // DevTools hook — present when React is loaded
      { type: 'global', value: '__REACT_DEVTOOLS_GLOBAL_HOOK__', weight: 15 },
      // React DOM version global
      { type: 'global', value: 'React',                        weight: 10 },
      { type: 'global', value: 'ReactDOM',                     weight: 10 },
      // Common CDN / bundled script patterns
      { type: 'script', value: 'react',                        weight: 8, isPattern: true },
      { type: 'script', value: 'react-dom',                    weight: 8, isPattern: true },
    ],
    versionPattern: {
      source:  'global',
      pattern: 'React\\.version\\s*=\\s*["\']([\\d.]+)["\']',
    },
  },

  // ── Vue ────────────────────────────────────────────────────────────────────
  {
    name: 'Vue',
    checks: [
      // Vue 3 global
      { type: 'global', value: '__VUE__',                      weight: 20 },
      // Vue 2/3 instance property on elements
      { type: 'attr',   value: '__vue__',                      weight: 20 },
      { type: 'attr',   value: '__vue_app__',                  weight: 15 },
      // Vue DevTools hook
      { type: 'global', value: '__VUE_DEVTOOLS_GLOBAL_HOOK__', weight: 15 },
      // Scoped style attribute prefix (e.g. data-v-1234abcd)
      { type: 'attr',   value: 'data-v-',                      weight: 10, isPattern: true },
      // Script patterns
      { type: 'script', value: 'vue',                          weight: 8,  isPattern: true },
    ],
    versionPattern: {
      source:  'global',
      pattern: '__VUE_APP_VERSION__\\s*=\\s*["\']([\\d.]+)["\']',
    },
  },

  // ── Angular ────────────────────────────────────────────────────────────────
  {
    name: 'Angular',
    checks: [
      // Version meta tag set by Angular CLI
      { type: 'meta',   value: 'ng-version',                   weight: 25 },
      // Angular scoped host attributes
      { type: 'attr',   value: '_nghost',                      weight: 20, isPattern: true },
      { type: 'attr',   value: '_ngcontent',                   weight: 15, isPattern: true },
      { type: 'attr',   value: 'ng-version',                   weight: 20 },
      // Angular global
      { type: 'global', value: 'ng',                           weight: 10 },
      { type: 'global', value: 'getAllAngularRootElements',     weight: 15 },
      // Script patterns
      { type: 'script', value: '@angular',                     weight: 8,  isPattern: true },
      { type: 'script', value: 'angular',                      weight: 5,  isPattern: true },
    ],
    versionPattern: {
      source:  'meta',
      pattern: 'ng-version.*?([\\d.]+)',
    },
  },

  // ── Svelte ─────────────────────────────────────────────────────────────────
  {
    name: 'Svelte',
    checks: [
      // Svelte 4/5: adds data attributes to elements
      { type: 'attr',   value: 'svelte-',                      weight: 20, isPattern: true },
      // Svelte DevTools
      { type: 'global', value: '__svelte',                     weight: 20 },
      { type: 'global', value: '__SVELTE_DEVTOOLS_GLOBAL_HOOK__', weight: 20 },
      // Compiled Svelte often adds class attributes like "svelte-abc123"
      { type: 'class',  value: 'svelte-',                      weight: 15, isPattern: true },
      // Script patterns
      { type: 'script', value: 'svelte',                       weight: 8,  isPattern: true },
    ],
  },

  // ── Next.js (React + Next) ─────────────────────────────────────────────────
  {
    name: 'Next.js',
    checks: [
      // Next.js injects its data globally
      { type: 'global', value: '__NEXT_DATA__',                weight: 30 },
      { type: 'global', value: 'next',                         weight: 15 },
      // Common Next.js attributes
      { type: 'attr',   value: 'data-nextjs',                  weight: 20, isPattern: true },
      // Next.js script chunks
      { type: 'script', value: '_next/static',                 weight: 20, isPattern: true },
      { type: 'script', value: 'next/dist',                    weight: 15, isPattern: true },
      // Meta
      { type: 'meta',   value: 'next-head-count',              weight: 15 },
    ],
  },

  // ── Nuxt (Vue + Nuxt) ──────────────────────────────────────────────────────
  {
    name: 'Nuxt',
    checks: [
      { type: 'global', value: '__NUXT__',                     weight: 30 },
      { type: 'global', value: '$nuxt',                        weight: 20 },
      { type: 'script', value: '_nuxt/',                       weight: 20, isPattern: true },
      { type: 'attr',   value: 'data-nuxt',                    weight: 15, isPattern: true },
    ],
  },

  // ── Remix ──────────────────────────────────────────────────────────────────
  {
    name: 'Remix',
    checks: [
      { type: 'global', value: '__remixContext',               weight: 30 },
      { type: 'global', value: '__remixManifest',              weight: 25 },
      { type: 'attr',   value: 'data-remix-',                  weight: 15, isPattern: true },
      { type: 'script', value: '@remix-run',                   weight: 15, isPattern: true },
    ],
  },

  // ── SolidJS ────────────────────────────────────────────────────────────────
  {
    name: 'SolidJS',
    checks: [
      { type: 'global', value: '_$SOLID',                      weight: 25 },
      { type: 'global', value: 'solid-js',                     weight: 15 },
      { type: 'script', value: 'solid-js',                     weight: 15, isPattern: true },
      { type: 'script', value: 'solid',                        weight: 8,  isPattern: true },
    ],
  },

  // ── Qwik ───────────────────────────────────────────────────────────────────
  {
    name: 'Qwik',
    checks: [
      { type: 'attr',   value: 'q:id',                         weight: 30 },
      { type: 'attr',   value: 'q:base',                       weight: 25 },
      { type: 'attr',   value: 'q:container',                  weight: 25 },
      { type: 'global', value: 'qwikEventsSymbols',            weight: 20 },
      { type: 'script', value: 'qwik',                         weight: 10, isPattern: true },
    ],
  },

  // ── Ember ──────────────────────────────────────────────────────────────────
  {
    name: 'Ember',
    checks: [
      { type: 'global', value: 'Ember',                        weight: 25 },
      { type: 'global', value: 'requirejs',                    weight: 8  },
      // Ember auto-generates IDs like "ember123"
      { type: 'attr',   value: 'data-ember-action',            weight: 20 },
      { type: 'attr',   value: 'class="ember-view"',           weight: 15 },
      { type: 'script', value: 'ember',                        weight: 8,  isPattern: true },
    ],
  },

  // ── jQuery ─────────────────────────────────────────────────────────────────
  // Listed last — low specificity signals, should only win if nothing else matches
  {
    name: 'jQuery',
    checks: [
      { type: 'global', value: 'jQuery',                       weight: 20 },
      { type: 'global', value: '$',                            weight: 5  }, // Very generic
      { type: 'script', value: 'jquery',                       weight: 15, isPattern: true },
    ],
    versionPattern: {
      source:  'script',
      pattern: 'jquery[.-]([\\d.]+(?:\\.min)?)\\.js',
    },
  },
];
