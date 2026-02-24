// =============================================================================
// PageWhisper — Framework Detector
//
// Identifies the frontend framework used by the current page from a set of
// signals provided by the platform adapter (content script / jsdom).
//
// Responsibilities:
//   • Score each registered FrameworkSignature against FrameworkSignals
//   • Return a ranked DetectionResult with confidence 0–100
//   • Extract version string when a versionPattern is registered
//   • Handle ties deterministically (alphabetical order)
//
// Does NOT:
//   • Touch the live DOM
//   • Import Chrome APIs
//   • Mutate any input
//
// Adding a new framework: add a FrameworkSignature to signatures.ts.
// No changes needed here.
// =============================================================================

import type {
  FrameworkSignals,
  DetectionResult,
  DetectionCandidate,
} from '../types';
import {
  FRAMEWORK_SIGNATURES,
  type FrameworkSignature,
  type SignalCheck,
  type SignalType,
} from './signatures';

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Detects the frontend framework from the provided page signals.
 *
 * @param signals - Signals collected by the platform adapter from the live page
 * @returns         Ranked detection result with confidence score
 *
 * @example
 * const result = detectFramework({
 *   presentAttributes: ['__reactFiber', 'data-reactroot'],
 *   globalKeys:        ['React', 'ReactDOM', '__REACT_DEVTOOLS_GLOBAL_HOOK__'],
 *   metaTags:          [],
 *   scriptSources:     ['/_next/static/chunks/react.js'],
 *   headHTML:          '',
 * });
 * // result.name       → "Next.js"
 * // result.confidence → 90
 */
export function detectFramework(signals: FrameworkSignals): DetectionResult {
  const candidates = FRAMEWORK_SIGNATURES
    .map(sig => scoreSignature(sig, signals))
    .sort(compareByScore);

  const winner = candidates[0];

  if (!winner || winner.score === 0) {
    return {
      name:       'Unknown',
      confidence: 0,
      candidates: candidates.filter(c => c.score > 0),
      version:    null,
    };
  }

  return {
    name:       winner.name as import('../types').FrameworkName | 'Unknown',
    confidence: computeConfidence(winner.score),
    candidates: candidates.filter(c => c.score > 0),
    version:    extractVersion(winner.name, signals),
  };
}

// -----------------------------------------------------------------------------
// Scoring
// -----------------------------------------------------------------------------

const DEFAULT_CHECK_WEIGHT = 10;

function scoreSignature(
  sig:     FrameworkSignature,
  signals: FrameworkSignals,
): DetectionCandidate {
  let score          = 0;
  const matchedSignals: string[] = [];

  for (const check of sig.checks) {
    const weight = check.weight ?? DEFAULT_CHECK_WEIGHT;
    const matched = evaluateCheck(check, signals);

    if (matched) {
      score += weight;
      matchedSignals.push(`${check.type}:${check.value}`);
    }
  }

  return { name: sig.name, score, matchedSignals };
}

function evaluateCheck(check: SignalCheck, signals: FrameworkSignals): boolean {
  if (check.isPattern) {
    return evaluatePatternCheck(check.type, check.value, signals);
  }
  return evaluateExactCheck(check.type, check.value, signals);
}

// ── Exact match checks ────────────────────────────────────────────────────────

function evaluateExactCheck(
  type:    SignalType,
  value:   string,
  signals: FrameworkSignals,
): boolean {
  switch (type) {
    case 'attr':
      return signals.presentAttributes.includes(value);

    case 'global':
      return signals.globalKeys.includes(value);

    case 'meta':
      return signals.metaTags.some(
        tag => tag.name === value || tag.content === value,
      );

    case 'script':
      return signals.scriptSources.some(src => src.includes(value));

    case 'html':
      return signals.headHTML.includes(value);

    case 'class':
      // For class checks, we treat exact as a substring match on each class
      return signals.presentAttributes.some(attr => attr.includes(value));

    default:
      return false;
  }
}

// ── Pattern (regex) match checks ──────────────────────────────────────────────

function evaluatePatternCheck(
  type:    SignalType,
  pattern: string,
  signals: FrameworkSignals,
): boolean {
  let re: RegExp;

  try {
    re = new RegExp(pattern, 'i');
  } catch {
    // Malformed pattern — treat as no match
    return false;
  }

  switch (type) {
    case 'attr':
      return signals.presentAttributes.some(attr => re.test(attr));

    case 'global':
      return signals.globalKeys.some(key => re.test(key));

    case 'meta':
      return signals.metaTags.some(
        tag => re.test(tag.name) || re.test(tag.content),
      );

    case 'script':
      return signals.scriptSources.some(src => re.test(src));

    case 'html':
      return re.test(signals.headHTML);

    case 'class':
      return signals.presentAttributes.some(attr => re.test(attr));

    default:
      return false;
  }
}

// -----------------------------------------------------------------------------
// Confidence normalisation
// Caps at 100. Score of 30+ maps to high confidence.
// Uses a simple logarithmic curve to prevent single-check frameworks
// from appearing artificially certain.
// -----------------------------------------------------------------------------

function computeConfidence(score: number): number {
  // Max possible score for a well-matched framework is ~100
  // We clamp and smooth the value
  const raw = Math.min(score, 100);

  if (raw >= 60) return Math.min(99, raw);
  if (raw >= 30) return Math.round(50 + (raw - 30) * (40 / 30));
  if (raw >= 10) return Math.round(20 + (raw - 10) * (30 / 20));
  return Math.round(raw * 2);
}

// -----------------------------------------------------------------------------
// Version extraction
// Attempts to extract a version string from the matched signals.
// Searches the most relevant signal source for the framework.
// -----------------------------------------------------------------------------

function extractVersion(
  frameworkName: string,
  signals:       FrameworkSignals,
): string | null {
  const sig = FRAMEWORK_SIGNATURES.find(s => s.name === frameworkName);
  if (!sig?.versionPattern) return null;

  const { source, pattern } = sig.versionPattern;
  let re: RegExp;

  try {
    re = new RegExp(pattern, 'i');
  } catch {
    return null;
  }

  const haystack = buildVersionHaystack(source, signals);
  const match    = re.exec(haystack);

  return match?.[1] ?? null;
}

function buildVersionHaystack(type: SignalType, signals: FrameworkSignals): string {
  switch (type) {
    case 'attr':    return signals.presentAttributes.join('\n');
    case 'global':  return signals.globalKeys.join('\n');
    case 'meta':    return signals.metaTags.map(t => `${t.name}=${t.content}`).join('\n');
    case 'script':  return signals.scriptSources.join('\n');
    case 'html':    return signals.headHTML;
    default:        return '';
  }
}

// -----------------------------------------------------------------------------
// Comparator — descending score, alphabetical name to break ties
// -----------------------------------------------------------------------------

function compareByScore(a: DetectionCandidate, b: DetectionCandidate): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.name.localeCompare(b.name);
}
