// =============================================================================
// PageWhisper — Provider Factory
//
// Resolves the correct AIProvider implementation from a model ID string.
//
// Routing rules (checked in order):
//   1. "mock/*"          → MockProvider (development / test)
//   2. Any other "x/y"   → OpenRouterProvider (all real models go through OR)
//
// Phase C extension points:
//   3. "anthropic-direct/*" → AnthropicDirectProvider (own key, no OpenRouter)
//   4. "azure/*"             → AzureOpenAIProvider
//   5. "local/*"             → LocalLLMProvider (Ollama, LM Studio)
//
// The factory is a pure function — it has no state and never imports
// Chrome APIs. It can be called from any context.
// =============================================================================

import type { AIProvider }         from './AIProvider';
import { OpenRouterProvider }      from './providers/OpenRouterProvider';
import { MockProvider }            from './providers/MockProvider';
import type { MockProviderConfig } from './providers/MockProvider';
import { AIValidationError }       from './errors';

// -----------------------------------------------------------------------------
// Factory config
// -----------------------------------------------------------------------------

export interface ProviderFactoryConfig {
  /**
   * API key for the provider.
   * Required for all non-mock providers.
   */
  apiKey?: string;

  /**
   * Request timeout in ms passed to the provider.
   * @default 30_000
   */
  timeoutMs?: number;

  /**
   * Mock provider configuration (only used when model starts with "mock/").
   */
  mockConfig?: MockProviderConfig;
}

// -----------------------------------------------------------------------------
// Factory function
// -----------------------------------------------------------------------------

/**
 * Creates and returns the correct AIProvider for the given model ID.
 *
 * @param modelId - Full model identifier, e.g. "openai/gpt-4o-mini" or "mock/instant"
 * @param config  - Factory configuration including API key and timeouts
 * @returns         Configured AIProvider instance
 *
 * @throws {AIValidationError} if no provider supports the given model ID
 * @throws {AIValidationError} if a non-mock provider is requested without an API key
 *
 * @example
 * const provider = ProviderFactory.create('openai/gpt-4o-mini', {
 *   apiKey:    'sk-or-...',
 *   timeoutMs: 30_000,
 * });
 * const response = await provider.complete(request);
 */
export const ProviderFactory = {
  create(modelId: string, config: ProviderFactoryConfig = {}): AIProvider {
    validateModelId(modelId);

    // ── Mock provider ─────────────────────────────────────────────────────────
    if (modelId.startsWith('mock/')) {
      return new MockProvider(config.mockConfig);
    }

    // ── All real models via OpenRouter ────────────────────────────────────────
    if (!config.apiKey?.trim()) {
      throw new AIValidationError(
        `An API key is required to use model "${modelId}". ` +
        'Please configure your OpenRouter API key in Settings.',
        'apiKey',
      );
    }

    return new OpenRouterProvider(config.apiKey, config.timeoutMs ?? 30_000);

    // ── Future: add provider routing here ────────────────────────────────────
    // if (modelId.startsWith('anthropic-direct/')) {
    //   return new AnthropicDirectProvider(config.apiKey, config.timeoutMs);
    // }
  },

  /**
   * Returns true if the given model ID can be routed to a known provider.
   * Does NOT validate the API key — only checks the model ID format.
   */
  canRoute(modelId: string): boolean {
    if (!modelId?.includes('/')) return false;
    return true; // All "namespace/model" patterns are routable
  },

  /**
   * Returns the provider ID that would be selected for a given model ID.
   * Useful for displaying "Powered by OpenRouter" in the UI.
   */
  resolveProviderId(modelId: string): string {
    if (modelId.startsWith('mock/'))   return 'mock';
    return 'openrouter';
  },
} as const;

// -----------------------------------------------------------------------------
// Validation
// -----------------------------------------------------------------------------

function validateModelId(modelId: string): void {
  if (!modelId?.trim()) {
    throw new AIValidationError('modelId must not be empty.', 'modelId');
  }

  if (!modelId.includes('/')) {
    throw new AIValidationError(
      `Invalid model ID "${modelId}". ` +
      'Expected format: "provider/model-name" (e.g. "openai/gpt-4o-mini").',
      'modelId',
    );
  }
}
