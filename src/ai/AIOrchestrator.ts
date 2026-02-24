// =============================================================================
// PageWhisper — AI Orchestrator
//
// The single entry point for all AI conversions. Wires together:
//   Core Engine (prompt building) + Cache + Provider + Retry
//
// Conversion flow:
//   ConvertRequest
//     │
//     ├─ 1. Validate input
//     ├─ 2. Resolve settings (merge defaults + per-request overrides)
//     ├─ 3. Build prompt          ← PromptBuilder (core)
//     ├─ 4. Build cache key       ← CacheManager.buildKey()
//     ├─ 5. Check cache           ─→ HIT: return early (annotated as fromCache)
//     ├─ 6. Build AIRequest
//     ├─ 7. Resolve provider      ← ProviderFactory
//     ├─ 8. Execute with retry    ← withRetry + RetryPolicy
//     ├─ 9. Store in cache
//     └─10. Return AIResponse
//
// The orchestrator never imports Chrome APIs. It accepts an IStorageAdapter
// and an optional API key resolver function, keeping it platform-agnostic.
// =============================================================================

import type { CleanedComponent, DetectionResult, CacheKeyInput } from '../core/types';
import { buildPrompt, buildLatestPrompt }                         from '../core/prompts/promptBuilder';

import type {
  ConvertRequest,
  ConversionSettings,
  AIRequest,
  AIResponse,
  OrchestratorConfig,
  CacheStats,
  ProviderHealthCheck,
} from './types';
import type { IStorageAdapter }  from './cache/IStorageAdapter';
import { CacheManager }          from './cache/CacheManager';
import { ProviderFactory }       from './ProviderFactory';
import { withRetry }             from './retry/RetryPolicy';
import { DEFAULT_RETRY_CONFIG }  from './retry/RetryPolicy';
import { AIValidationError, AICacheError } from './errors';
import { DEFAULT_MODEL_ID }      from './AIProvider';

// -----------------------------------------------------------------------------
// Default orchestrator configuration
// -----------------------------------------------------------------------------

const DEFAULT_CONFIG: OrchestratorConfig = {
  defaultModelId:      DEFAULT_MODEL_ID,
  defaultPromptVersion: 'latest',
  defaultTemperature:   0.2,
  defaultMaxTokens:     4_096,
  retry:                DEFAULT_RETRY_CONFIG,
  cacheTtlDays:         7,
  cacheMaxEntries:      500,
  requestTimeoutMs:     30_000,
};

// -----------------------------------------------------------------------------
// API key resolver type
// Decouples the orchestrator from chrome.storage — the service worker injects
// this function instead of passing the raw key in config (safer).
// -----------------------------------------------------------------------------

export type ApiKeyResolver = () => Promise<string | undefined>;

// -----------------------------------------------------------------------------
// Orchestrator
// -----------------------------------------------------------------------------

export class AIOrchestrator {
  private readonly config:       OrchestratorConfig;
  private readonly cache:        CacheManager;
  private readonly resolveApiKey: ApiKeyResolver;

  /**
   * @param storage        - Platform storage adapter (chrome.storage or in-memory for tests)
   * @param resolveApiKey  - Async function that returns the current API key from storage
   * @param config         - Optional overrides for default orchestrator settings
   */
  constructor(
    storage:        IStorageAdapter,
    resolveApiKey:  ApiKeyResolver,
    config:         Partial<OrchestratorConfig> = {},
  ) {
    this.config       = { ...DEFAULT_CONFIG, ...config, retry: { ...DEFAULT_RETRY_CONFIG, ...config.retry } };
    this.cache        = new CacheManager(storage, {
      defaultTtlDays: this.config.cacheTtlDays,
      maxEntries:     this.config.cacheMaxEntries,
    });
    this.resolveApiKey = resolveApiKey;
  }

  // ---------------------------------------------------------------------------
  // Primary API: convert
  // ---------------------------------------------------------------------------

  /**
   * Converts a cleaned component to code using the configured AI provider.
   *
   * @param request - The full conversion request
   * @returns         Normalised AI response (from cache or live provider)
   *
   * @throws {AIValidationError}  on invalid input
   * @throws {AIRateLimitError}   if rate limit is hit after all retries
   * @throws {AIAuthError}        if the API key is invalid
   * @throws {AIQuotaError}       if the account has insufficient credits
   * @throws {AIContextError}     if the component is too large for the model
   * @throws {AINetworkError}     if the network is unavailable
   * @throws {AITimeoutError}     if the provider exceeds the timeout
   */
  async convert(request: ConvertRequest): Promise<AIResponse> {
    this.validateRequest(request);

    const settings = this.resolveSettings(request.settings);

    // ── Step 1: Build prompt ──────────────────────────────────────────────────
    const prompt = settings.promptVersion === 'latest'
      ? buildLatestPrompt({
          component:       request.component,
          detection:       request.detection,
          targetFramework: request.targetFramework,
        })
      : buildPrompt({
          component:       request.component,
          detection:       request.detection,
          targetFramework: request.targetFramework,
          promptVersion:   settings.promptVersion,
        });

    // ── Step 2: Build cache key ───────────────────────────────────────────────
    const cacheKeyInput: CacheKeyInput = {
      componentId:     request.component.sourceId,
      promptVersion:   prompt.version,
      modelId:         settings.modelId,
      targetFramework: request.targetFramework,
    };

    const cacheKey = await CacheManager.buildKey(cacheKeyInput);

    // ── Step 3: Cache lookup (skip if bypassCache) ────────────────────────────
    if (!settings.bypassCache) {
      const cached = await this.cache.get(cacheKey);

      if (cached) {
        return {
          ...cached.value,
          fromCache: true,
          cacheInfo: {
            key:       cached.key,
            createdAt: cached.createdAt,
            hitCount:  cached.hitCount,
            expiresAt: cached.expiresAt,
          },
        };
      }
    }

    // ── Step 4: Resolve API key ───────────────────────────────────────────────
    const apiKey = await this.resolveApiKey();

    // ── Step 5: Build normalised AIRequest ────────────────────────────────────
    const aiRequest: AIRequest = {
      messages:    prompt.messages,
      modelId:     settings.modelId,
      temperature: settings.temperature,
      maxTokens:   settings.maxTokens,
      fingerprint: prompt.fingerprint,
    };

    // ── Step 6: Resolve provider ──────────────────────────────────────────────
    const provider = ProviderFactory.create(settings.modelId, {
      apiKey,
      timeoutMs: this.config.requestTimeoutMs,
    });

    // ── Step 7: Execute with retry ────────────────────────────────────────────
    const response = await withRetry(
      () => provider.complete(aiRequest),
      this.config.retry,
      (ctx) => {
        // Retry callback — visible in service worker logs
        console.warn(
          `[AIOrchestrator] Attempt ${ctx.attempt}/${ctx.maxAttempts} failed: ` +
          `${ctx.error.message}. Retrying in ${ctx.delayMs}ms.`,
        );
      },
    );

    // ── Step 8: Store in cache (non-fatal) ────────────────────────────────────
    try {
      await this.cache.set(cacheKey, response, this.config.cacheTtlDays);
    } catch (err) {
      // Cache write failure must NEVER break the conversion
      if (err instanceof AICacheError) {
        console.warn('[AIOrchestrator] Cache write failed (non-fatal):', err.message);
      }
    }

    return response;
  }

  // ---------------------------------------------------------------------------
  // Cache management API (exposed for Options UI)
  // ---------------------------------------------------------------------------

  /**
   * Clears all cached AI responses.
   * Called when the user clicks "Clear Cache" in the Options page.
   */
  async clearCache(): Promise<void> {
    await this.cache.clear();
  }

  /**
   * Returns cache statistics for display in the Options UI.
   */
  async getCacheStats(): Promise<CacheStats> {
    return this.cache.getStats();
  }

  /**
   * Removes all expired cache entries.
   * Safe to call periodically from the service worker idle event.
   * Returns the number of entries removed.
   */
  async evictExpiredCache(): Promise<number> {
    return this.cache.evictExpired();
  }

  // ---------------------------------------------------------------------------
  // Provider health check (Options UI — "Validate API Key" button)
  // ---------------------------------------------------------------------------

  /**
   * Validates that the current API key is accepted by the provider.
   * Does NOT consume credits — uses a lightweight /models endpoint call.
   *
   * @param modelId - Model to use for provider routing (defaults to config default)
   */
  async testProvider(modelId?: string): Promise<ProviderHealthCheck> {
    const apiKey = await this.resolveApiKey();

    const provider = ProviderFactory.create(modelId ?? this.config.defaultModelId, {
      apiKey,
      timeoutMs: 10_000, // Shorter timeout for health checks
    });

    return provider.healthCheck();
  }

  // ---------------------------------------------------------------------------
  // Settings resolution
  // ---------------------------------------------------------------------------

  private resolveSettings(overrides?: Partial<ConversionSettings>): ConversionSettings {
    return {
      modelId:       overrides?.modelId       ?? this.config.defaultModelId,
      promptVersion: overrides?.promptVersion ?? this.config.defaultPromptVersion,
      temperature:   overrides?.temperature   ?? this.config.defaultTemperature,
      maxTokens:     overrides?.maxTokens     ?? this.config.defaultMaxTokens,
      bypassCache:   overrides?.bypassCache   ?? false,
    };
  }

  // ---------------------------------------------------------------------------
  // Input validation
  // ---------------------------------------------------------------------------

  private validateRequest(request: ConvertRequest): void {
    if (!request.component) {
      throw new AIValidationError('ConvertRequest.component is required.', 'component');
    }

    if (!request.component.sourceId) {
      throw new AIValidationError(
        'ConvertRequest.component.sourceId is missing. ' +
        'Ensure the component was produced by the Core Engine pipeline.',
        'component.sourceId',
      );
    }

    if (!request.component.cleanedHTML && !request.component.scopedCSS) {
      throw new AIValidationError(
        'The component has no cleanedHTML and no scopedCSS. Nothing to convert.',
        'component',
      );
    }

    if (!request.detection) {
      throw new AIValidationError('ConvertRequest.detection is required.', 'detection');
    }

    if (!request.targetFramework?.trim()) {
      throw new AIValidationError(
        'ConvertRequest.targetFramework is required. Example: "React + Tailwind CSS"',
        'targetFramework',
      );
    }
  }
}

// -----------------------------------------------------------------------------
// Convenience factory function
// Creates a fully-configured AIOrchestrator with sane defaults.
// Used by the service worker on each message — no persistent instance needed
// (service workers are ephemeral in MV3).
// -----------------------------------------------------------------------------

/**
 * Creates a ready-to-use AIOrchestrator with the given storage adapter
 * and API key resolver.
 *
 * @example
 * // In service worker:
 * const orchestrator = createOrchestrator(
 *   new ChromeStorageAdapter('local'),
 *   () => storage.get<string>('apiKey'),
 *   { defaultModelId: 'openai/gpt-4o-mini' },
 * );
 *
 * const response = await orchestrator.convert(request);
 */
export function createOrchestrator(
  storage:       IStorageAdapter,
  resolveApiKey: ApiKeyResolver,
  config?:       Partial<OrchestratorConfig>,
): AIOrchestrator {
  return new AIOrchestrator(storage, resolveApiKey, config);
}
