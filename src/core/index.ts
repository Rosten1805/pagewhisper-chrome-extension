// =============================================================================
// PageWhisper — Core Engine
// Public barrel export
//
// This is the only file that consumers (Chrome adapter, Node.js scripts,
// tests) should import from. Internal module paths are considered private.
//
// Usage:
//   import { DOMExtractor, detectFramework, buildPrompt } from '../core';
// =============================================================================

// ── Types ─────────────────────────────────────────────────────────────────────
export type {
  // Serialisation
  SerializedNode,

  // Extraction
  ExtractedComponent,
  ComponentStyles,
  ExtractionMetadata,

  // Cleaning
  CleanedComponent,
  CleaningStats,

  // Detection
  FrameworkSignals,
  DetectionResult,
  DetectionCandidate,
  FrameworkName,

  // Prompts
  PromptRequest,
  PromptTemplate,
  BuiltPrompt,
  ChatMessage,

  // Cache / hash
  CacheKeyInput,
  CacheEntry,

  // Utilities
  Result,
} from './types';

export { ok, fail } from './types';

// ── Extractor ─────────────────────────────────────────────────────────────────
export { DOMExtractor }                    from './extractor/domExtractor';
export type { ExtractorOptions }           from './extractor/domExtractor';
export { generateSelector, generateSelectorWithMeta } from './extractor/selectorEngine';
export type { SelectorResult, SelectorStrategy }      from './extractor/selectorEngine';

// ── Cleaner ───────────────────────────────────────────────────────────────────
export { cleanHTML, buildCleanedComponent } from './cleaner/htmlCleaner';
export type { HTMLCleanerOptions }          from './cleaner/htmlCleaner';
export { buildScopedCSS }                   from './cleaner/cssCleaner';
export type { CSSCleanerOptions }           from './cleaner/cssCleaner';

// ── Detector ──────────────────────────────────────────────────────────────────
export { detectFramework }                  from './detector/frameworkDetector';
export { FRAMEWORK_SIGNATURES }             from './detector/signatures';
export type { FrameworkSignature, SignalCheck, SignalType } from './detector/signatures';

// ── Prompts ───────────────────────────────────────────────────────────────────
export { buildPrompt, buildLatestPrompt }   from './prompts/promptBuilder';
export { PromptRegistry }                   from './prompts/registry';

// ── Hash ──────────────────────────────────────────────────────────────────────
export { hashSync, hashAsync, buildCacheKey, buildCacheKeySync } from './hash/hashGenerator';
