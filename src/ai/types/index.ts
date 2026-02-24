// =============================================================================
// PageWhisper — AI System Types
//
// Types exclusive to the AI layer. Core types (CleanedComponent, BuiltPrompt,
// etc.) live in src/core/types and are imported from there.
//
// Dependency rule: ai/types → core/types (one direction only, never reversed).
// =============================================================================

import type { CleanedComponent, DetectionResult, ChatMessage, CacheKeyInput } from '../../core/types';

// -----------------------------------------------------------------------------
// 1. CONVERT REQUEST
//    The public input to AIOrchestrator.convert(). This is what callers
//    (service worker, tests, future CLI) pass in.
// -----------------------------------------------------------------------------

/**
 * Full request to convert a cleaned component to code via AI.
 * This is the primary entry point into the AI system.
 */
export interface ConvertRequest {
  /** Cleaned, AI-ready component from the Core Engine pipeline */
  component: CleanedComponent;

  /** Framework detection result for the source page */
  detection: DetectionResult;

  /**
   * What to convert the component INTO.
   * @example "React + Tailwind CSS"
   * @example "Vue 3 (Composition API) + plain CSS"
   * @example "HTML5 + CSS custom properties"
   */
  targetFramework: string;

  /** Conversion-specific settings that override the orchestrator defaults */
  settings?: Partial<ConversionSettings>;
}

/**
 * Per-request conversion settings. All fields are optional — orchestrator
 * defaults are used for any field not provided.
 */
export interface ConversionSettings {
  /**
   * OpenRouter or direct provider model identifier.
   * @example "openai/gpt-4o-mini"
   * @example "anthropic/claude-sonnet-4-6"
   */
  modelId: string;

  /**
   * Prompt template version. Pass "latest" to always use the newest.
   * @default "latest"
   */
  promptVersion: string;

  /**
   * Sampling temperature (0–2). Lower = more deterministic code output.
   * @default 0.2
   */
  temperature: number;

  /**
   * Maximum tokens in the completion.
   * @default 4096
   */
  maxTokens: number;

  /**
   * Skip the cache even if a valid entry exists.
   * Useful for forcing a fresh AI call (e.g. user clicked "Regenerate").
   * @default false
   */
  bypassCache: boolean;
}

// -----------------------------------------------------------------------------
// 2. AI REQUEST / RESPONSE
//    The internal contract between AIOrchestrator and AIProvider.
//    Providers receive AIRequest and must return AIResponse.
// -----------------------------------------------------------------------------

/**
 * Normalised request sent to an AI provider.
 * Built by AIOrchestrator from a ConvertRequest + BuiltPrompt.
 */
export interface AIRequest {
  /** The provider-agnostic message array */
  messages: ChatMessage[];

  /** Fully resolved model identifier */
  modelId: string;

  /** Sampling temperature */
  temperature: number;

  /** Max completion tokens */
  maxTokens: number;

  /**
   * Stable request fingerprint — used for cache key construction and
   * for correlating logs. NOT sent to the provider.
   */
  fingerprint: string;
}

/**
 * Normalised response from any AI provider.
 * Consumers always deal with this type, never with provider-specific formats.
 */
export interface AIResponse {
  /** The generated code / text returned by the model */
  content: string;

  /** The model that actually produced this response (may differ from requested) */
  modelId: string;

  /**
   * Token usage reported by the provider.
   * May be null if the provider does not report it.
   */
  usage: TokenUsage | null;

  /** Round-trip latency from request send to response received (ms) */
  latencyMs: number;

  /** ID assigned to this provider identifier, e.g. "openrouter" */
  providerId: string;

  /**
   * True if this response was served from cache.
   * Set by AIOrchestrator, not by the provider.
   */
  fromCache: boolean;

  /** Metadata about the cache entry, if applicable */
  cacheInfo: CacheInfo | null;

  /** Prompt metadata propagated for debugging/logging */
  promptVersion: string;

  /** Finish reason reported by the provider: "stop", "length", "error", etc. */
  finishReason: FinishReason;
}

export interface TokenUsage {
  promptTokens:     number;
  completionTokens: number;
  totalTokens:      number;
  /** Estimated cost in USD, if the provider reports it */
  estimatedCostUsd: number | null;
}

export interface CacheInfo {
  key:          string;
  createdAt:    number;  // Unix ms
  hitCount:     number;
  expiresAt:    number;  // Unix ms
}

export type FinishReason =
  | 'stop'         // Natural end of output
  | 'length'       // Reached max_tokens limit
  | 'content_filter' // Blocked by provider safety system
  | 'error'        // Provider returned an error
  | 'unknown';     // Provider did not report a reason

// -----------------------------------------------------------------------------
// 3. ORCHESTRATOR CONFIG
//    Injected at construction time. Controls default behaviour.
// -----------------------------------------------------------------------------

export interface OrchestratorConfig {
  /**
   * Default model to use when ConvertRequest.settings.modelId is not provided.
   * @default "openai/gpt-4o-mini"
   */
  defaultModelId: string;

  /**
   * Default prompt version.
   * @default "latest"
   */
  defaultPromptVersion: string;

  /**
   * Default temperature.
   * @default 0.2
   */
  defaultTemperature: number;

  /**
   * Default max tokens.
   * @default 4096
   */
  defaultMaxTokens: number;

  /**
   * Retry configuration applied to every provider call.
   */
  retry: RetryConfig;

  /**
   * Cache time-to-live in days.
   * @default 7
   */
  cacheTtlDays: number;

  /**
   * Maximum number of entries in the cache before LRU eviction is triggered.
   * @default 500
   */
  cacheMaxEntries: number;

  /**
   * Timeout for a single provider call in milliseconds.
   * The request is aborted if the provider does not respond within this time.
   * @default 30000
   */
  requestTimeoutMs: number;
}

// -----------------------------------------------------------------------------
// 4. RETRY CONFIG
// -----------------------------------------------------------------------------

export interface RetryConfig {
  /**
   * Maximum number of attempts (including the first).
   * @default 3
   */
  maxAttempts: number;

  /**
   * Base delay before the first retry (ms).
   * Actual delay = baseDelayMs * backoffFactor^(attempt-1) + jitter
   * @default 1000
   */
  baseDelayMs: number;

  /**
   * Exponential backoff multiplier.
   * @default 2
   */
  backoffFactor: number;

  /**
   * Maximum delay cap (ms) regardless of backoff calculation.
   * @default 30000
   */
  maxDelayMs: number;

  /**
   * Random jitter range added to each delay (0 to jitterMs ms).
   * Prevents thundering herd when multiple clients hit the same rate limit.
   * @default 300
   */
  jitterMs: number;
}

// -----------------------------------------------------------------------------
// 5. PROVIDER CAPABILITIES
//    Metadata that providers expose so the factory and orchestrator can make
//    informed routing decisions.
// -----------------------------------------------------------------------------

export interface ProviderCapabilities {
  /** Max total tokens (prompt + completion) for this model */
  maxContextTokens: number;

  /** True if the provider supports streaming responses */
  supportsStreaming: boolean;

  /** True if the provider supports function / tool calling */
  supportsFunctionCalling: boolean;

  /**
   * Tier label for cost UI display.
   * "free" | "low" | "medium" | "high"
   */
  costTier: CostTier;

  /**
   * Approximate cost per 1M tokens (input / output) in USD.
   * Used for cost estimates; may be null if unknown.
   */
  costPer1MTokens: { input: number; output: number } | null;
}

export type CostTier = 'free' | 'low' | 'medium' | 'high';

// -----------------------------------------------------------------------------
// 6. PROVIDER HEALTH CHECK
//    Result of AIOrchestrator.testProvider() — used in Options UI
//    to validate a user's API key before they save it.
// -----------------------------------------------------------------------------

export interface ProviderHealthCheck {
  /** True if the provider responded successfully */
  available: boolean;

  /** Error message if available === false */
  errorMessage: string | null;

  /** Latency of the availability check (ms) */
  latencyMs: number;

  /** Provider identifier */
  providerId: string;

  /** Timestamp of the check */
  checkedAt: number;
}

// -----------------------------------------------------------------------------
// 7. CACHE STATISTICS
// -----------------------------------------------------------------------------

export interface CacheStats {
  /** Total number of valid (non-expired) entries */
  entryCount: number;

  /** Estimated total size in bytes */
  estimatedSizeBytes: number;

  /** Number of entries that have expired but not yet been evicted */
  expiredCount: number;

  /** Timestamp of the oldest live entry */
  oldestEntryAt: number | null;

  /** Timestamp of the most recently created entry */
  newestEntryAt: number | null;
}

// -----------------------------------------------------------------------------
// 8. RE-EXPORT CACHE KEY INPUT for convenience
// -----------------------------------------------------------------------------

export type { CacheKeyInput };
