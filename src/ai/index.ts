// =============================================================================
// PageWhisper — AI System
// Public barrel export
//
// Consumers (service worker, tests, future CLI) import exclusively from here.
// Internal module paths are private implementation details.
//
// Usage:
//   import { AIOrchestrator, createOrchestrator, AIRateLimitError } from '../ai';
// =============================================================================

// ── Orchestrator (primary entry point) ────────────────────────────────────────
export { AIOrchestrator, createOrchestrator }   from './AIOrchestrator';
export type { ApiKeyResolver }                  from './AIOrchestrator';

// ── Types ─────────────────────────────────────────────────────────────────────
export type {
  ConvertRequest,
  ConversionSettings,
  AIRequest,
  AIResponse,
  OrchestratorConfig,
  RetryConfig,
  TokenUsage,
  CacheInfo,
  CacheStats,
  ProviderCapabilities,
  ProviderHealthCheck,
  FinishReason,
  CostTier,
} from './types';

// ── Provider interface + catalogue ────────────────────────────────────────────
export type { AIProvider, ModelInfo, ModelTag } from './AIProvider';
export { BUILT_IN_MODELS, DEFAULT_MODEL_ID, findModel } from './AIProvider';

// ── Provider factory ──────────────────────────────────────────────────────────
export { ProviderFactory }                      from './ProviderFactory';
export type { ProviderFactoryConfig }           from './ProviderFactory';

// ── Concrete providers (exported for advanced use / testing) ──────────────────
export { OpenRouterProvider }                   from './providers/OpenRouterProvider';
export { MockProvider }                         from './providers/MockProvider';
export type { MockProviderConfig, MockErrorScenario } from './providers/MockProvider';

// ── Retry ─────────────────────────────────────────────────────────────────────
export { withRetry, DEFAULT_RETRY_CONFIG }      from './retry/RetryPolicy';
export type { RetryContext }                    from './retry/RetryPolicy';

// ── Cache ─────────────────────────────────────────────────────────────────────
export { CacheManager }                         from './cache/CacheManager';
export type { CacheManagerConfig }              from './cache/CacheManager';
export { InMemoryStorageAdapter }               from './cache/IStorageAdapter';
export type { IStorageAdapter }                 from './cache/IStorageAdapter';

// ── Errors (full hierarchy exported for granular catch blocks) ────────────────
export {
  AIError,
  AIProviderError,
  AIRateLimitError,
  AIAuthError,
  AIQuotaError,
  AIContextError,
  AINetworkError,
  AITimeoutError,
  AICacheError,
  AIValidationError,
  isRetryableError,
  mapHttpError,
  parseRetryAfterMs,
} from './errors';
export type { AIErrorCode } from './errors';
