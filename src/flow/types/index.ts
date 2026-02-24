// =============================================================================
// PageWhisper — Flow Types
//
// Complete state machine definition for the full user → result pipeline.
//
// State transitions (happy path):
//
//   IDLE
//    └─► SELECTING          user is hovering / picking an element
//         └─► EXTRACTING    content script serialises the DOM subtree
//              └─► CLEANING      HTML + CSS cleaning pipelines
//                   └─► DETECTING     framework detection
//                        └─► BUILDING_PROMPT  versioned prompt assembly
//                             └─► CHECKING_CACHE  cache key lookup
//                                  ├─► (HIT)  STORING_RESULT (annotated)
//                                  └─► (MISS) CALLING_AI
//                                            └─► STORING_RESULT  write to cache
//                                                 └─► SUCCESS
//
// Error transitions (from any step):
//   ANY_STEP ──► ERROR
//   CALLING_AI ──► FALLBACK_ATTEMPT ──► CALLING_AI (next model)
//                                    └─► ERROR      (all fallbacks exhausted)
//
// Reset transitions:
//   ERROR | SUCCESS ──► IDLE (user resets or re-extracts)
// =============================================================================

import type {
  SerializedNode,
  CleanedComponent,
  DetectionResult,
  ExtractedComponent,
} from '../../core/types';

import type {
  AIResponse,
  ConversionSettings,
  CacheStats,
} from '../../ai/types';

import type { AIErrorCode } from '../../ai/errors';

// =============================================================================
// STEP ENUM
// Each value is a named step in the pipeline.
// Used for progress calculation and UI messages.
// =============================================================================

export type FlowStep =
  | 'IDLE'
  | 'SELECTING'
  | 'EXTRACTING'
  | 'CLEANING'
  | 'DETECTING'
  | 'BUILDING_PROMPT'
  | 'CHECKING_CACHE'
  | 'CALLING_AI'
  | 'STORING_RESULT'
  | 'FALLBACK_ATTEMPT'
  | 'SUCCESS'
  | 'ERROR';

/** Ordered list of pipeline steps for progress calculation */
export const PIPELINE_STEPS: FlowStep[] = [
  'EXTRACTING',
  'CLEANING',
  'DETECTING',
  'BUILDING_PROMPT',
  'CHECKING_CACHE',
  'CALLING_AI',
  'STORING_RESULT',
];

/** Returns progress percentage (0–100) for a given step */
export function stepToProgress(step: FlowStep): number {
  const idx = PIPELINE_STEPS.indexOf(step);
  if (idx === -1) return 0;
  return Math.round(((idx + 1) / PIPELINE_STEPS.length) * 100);
}

// =============================================================================
// STATE MACHINE
// Each FlowState is a discriminated union on the `step` field.
// =============================================================================

export type FlowState =
  | IdleState
  | SelectingState
  | ExtractingState
  | CleaningState
  | DetectingState
  | BuildingPromptState
  | CheckingCacheState
  | CallingAIState
  | StoringResultState
  | FallbackAttemptState
  | SuccessState
  | ErrorState;

// ── Shared base (all states carry a timestamp) ──────────────────────────────
interface BaseState {
  /** Unix ms when this state was entered */
  enteredAt: number;
}

// ── IDLE ─────────────────────────────────────────────────────────────────────
export interface IdleState extends BaseState {
  step: 'IDLE';
}

// ── SELECTING ────────────────────────────────────────────────────────────────
export interface SelectingState extends BaseState {
  step: 'SELECTING';
  /** CSS selector of the element currently hovered, if any */
  hoveredSelector: string | null;
}

// ── EXTRACTING ───────────────────────────────────────────────────────────────
export interface ExtractingState extends BaseState {
  step: 'EXTRACTING';
  /** The selector of the element the user clicked */
  targetSelector: string;
}

// ── CLEANING ─────────────────────────────────────────────────────────────────
export interface CleaningState extends BaseState {
  step: 'CLEANING';
  extracted: ExtractedComponent;
  /** Total number of child nodes in the extracted tree */
  nodeCount: number;
}

// ── DETECTING ────────────────────────────────────────────────────────────────
export interface DetectingState extends BaseState {
  step: 'DETECTING';
  extracted:  ExtractedComponent;
  /** Partially cleaned component — HTML done, CSS in progress */
  partialCleaned: Pick<CleanedComponent, 'cleanedHTML'>;
}

// ── BUILDING_PROMPT ──────────────────────────────────────────────────────────
export interface BuildingPromptState extends BaseState {
  step: 'BUILDING_PROMPT';
  cleaned:   CleanedComponent;
  detection: DetectionResult;
}

// ── CHECKING_CACHE ───────────────────────────────────────────────────────────
export interface CheckingCacheState extends BaseState {
  step: 'CHECKING_CACHE';
  cleaned:       CleanedComponent;
  detection:     DetectionResult;
  cacheKey:      string;
  promptVersion: string;
  modelId:       string;
}

// ── CALLING_AI ───────────────────────────────────────────────────────────────
export interface CallingAIState extends BaseState {
  step: 'CALLING_AI';
  cleaned:       CleanedComponent;
  detection:     DetectionResult;
  modelId:       string;
  promptVersion: string;
  /** Which attempt within the current model (1-based) */
  attempt:       number;
  /** Maximum attempts before giving up on this model */
  maxAttempts:   number;
  /** If retrying, the error that triggered this retry */
  retryReason:   string | null;
}

// ── STORING_RESULT ───────────────────────────────────────────────────────────
export interface StoringResultState extends BaseState {
  step: 'STORING_RESULT';
  response:  AIResponse;
  cleaned:   CleanedComponent;
  detection: DetectionResult;
  fromCache: boolean;
}

// ── FALLBACK_ATTEMPT ─────────────────────────────────────────────────────────
export interface FallbackAttemptState extends BaseState {
  step: 'FALLBACK_ATTEMPT';
  cleaned:      CleanedComponent;
  detection:    DetectionResult;
  /** Model that just failed */
  failedModel:  string;
  /** Error that caused the fallback */
  failedReason: string;
  /** Next model to try */
  nextModel:    string;
  /** How many fallback models remain after this one */
  remainingFallbacks: number;
}

// ── SUCCESS ──────────────────────────────────────────────────────────────────
export interface SuccessState extends BaseState {
  step: 'SUCCESS';
  response:       AIResponse;
  cleaned:        CleanedComponent;
  detection:      DetectionResult;
  /** Total wall-clock time for the full pipeline (ms) */
  totalTimeMs:    number;
  /** Steps that were completed during this run */
  stepsCompleted: FlowStep[];
}

// ── ERROR ────────────────────────────────────────────────────────────────────
export interface ErrorState extends BaseState {
  step: 'ERROR';
  error:         FlowError;
  /** Which pipeline step failed */
  failedAt:      FlowStep;
  /** Whether the user can retry by clicking "Try again" */
  isRetryable:   boolean;
  /** Steps that completed before the failure */
  stepsCompleted: FlowStep[];
}

// =============================================================================
// FLOW ERROR
// Structured error with user-facing messaging and recovery actions.
// =============================================================================

export interface FlowError {
  /** The AI error code, or a flow-specific code */
  code: AIErrorCode | FlowErrorCode;

  /** Internal technical message (logs only, never shown to user) */
  technicalMessage: string;

  /** Safe, human-readable message for the UI */
  userMessage: string;

  /** Optional extra detail for the UI (e.g. "after 3 retries") */
  detail: string | null;

  /** What the user can do to recover */
  recovery: RecoveryAction;
}

export type FlowErrorCode =
  | 'ELEMENT_NOT_FOUND'    // Target element no longer in DOM
  | 'EMPTY_COMPONENT'      // Element has no extractable content
  | 'CLEAN_EMPTY'          // Cleaning produced empty HTML and CSS
  | 'ALL_FALLBACKS_FAILED' // Every fallback model also failed
  | 'PIPELINE_ERROR';      // Unexpected error in the pipeline

export type RecoveryAction =
  | 'RETRY_SAME'           // Try again with same settings
  | 'RETRY_SMALLER'        // Try again but suggest selecting a smaller element
  | 'OPEN_SETTINGS'        // Open the options page (API key / model issues)
  | 'CHECK_CONNECTION'     // Check internet connection
  | 'RESELECT_ELEMENT'     // Re-trigger element selection
  | 'NONE';                // No recovery possible from this state

// =============================================================================
// FLOW RUN REQUEST
// Input to FlowController.run()
// =============================================================================

export interface FlowRunRequest {
  /** Serialised DOM node from the content script */
  serializedNode: SerializedNode;

  /** What to convert the component into */
  targetFramework: string;

  /** Override default conversion settings */
  settings?: Partial<ConversionSettings>;

  /**
   * Base URL of the current page, used for resolving relative URLs in HTML.
   * e.g. "https://example.com/products/page"
   */
  baseUrl?: string;
}

// =============================================================================
// FLOW RESULT
// Final output of FlowController.run() on the happy path.
// =============================================================================

export interface FlowResult {
  /** The AI-generated code */
  response: AIResponse;

  /** The cleaned component that was sent to the AI */
  cleaned: CleanedComponent;

  /** Framework detection result */
  detection: DetectionResult;

  /** Steps that executed during this run */
  stepsCompleted: FlowStep[];

  /** Total pipeline duration (ms) */
  totalTimeMs: number;

  /** Diagnostics about this run */
  diagnostics: FlowDiagnostics;
}

export interface FlowDiagnostics {
  /** Which model ultimately produced the response */
  modelUsed: string;

  /** Whether the result was served from cache */
  fromCache: boolean;

  /** How many AI provider attempts were made (1 = first try succeeded) */
  totalAttempts: number;

  /** How many fallback model switches occurred */
  fallbackCount: number;

  /** Detected framework */
  detectedFramework: string;

  /** Framework detection confidence (0–100) */
  detectionConfidence: number;

  /** Number of event handlers stripped during HTML cleaning */
  removedEventHandlers: number;

  /** Number of CSS properties kept after cleaning */
  cssPropertiesKept: number;

  /** Prompt version used */
  promptVersion: string;

  /** Cache key for this conversion */
  cacheKey: string;
}

// =============================================================================
// STATE CHANGE CALLBACK
// =============================================================================

/**
 * Callback invoked by FlowController whenever the state changes.
 * Used by the service worker to forward state updates to the popup UI
 * via chrome.tabs.sendMessage.
 */
export type FlowStateCallback = (state: FlowState) => void;
