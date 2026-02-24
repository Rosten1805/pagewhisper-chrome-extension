// =============================================================================
// PageWhisper — AIProvider Interface
//
// The contract every AI provider adapter must implement.
// AIOrchestrator and ProviderFactory depend only on this interface —
// never on a concrete provider class.
//
// Adding a new provider:
//   1. Create src/ai/providers/YourProvider.ts
//   2. Implement AIProvider
//   3. Register the model prefix in ProviderFactory
//   No other files need to change.
// =============================================================================

import type { AIRequest, AIResponse, ProviderCapabilities, ProviderHealthCheck } from './types';

// -----------------------------------------------------------------------------
// Core interface
// -----------------------------------------------------------------------------

/**
 * The provider-agnostic contract for any AI backend.
 *
 * All methods must be safe to call concurrently from the service worker.
 * Providers must NOT store mutable per-request state on `this`.
 */
export interface AIProvider {
  /**
   * Stable identifier for this provider.
   * Used as a field in AIResponse and in error messages.
   * @example "openrouter" | "anthropic" | "mock"
   */
  readonly id: string;

  /**
   * Human-readable display name shown in the Options UI.
   * @example "OpenRouter" | "Anthropic Direct" | "Mock (Testing)"
   */
  readonly name: string;

  /**
   * Sends a completion request to the AI backend.
   *
   * @param request - Normalised AI request (messages, model, temperature, etc.)
   * @returns         Normalised AI response
   *
   * @throws {AIRateLimitError}  on HTTP 429
   * @throws {AIAuthError}       on HTTP 401/403
   * @throws {AIQuotaError}      on HTTP 402 / quota errors
   * @throws {AIContextError}    on context-length exceeded
   * @throws {AIProviderError}   on any other HTTP error
   * @throws {AINetworkError}    if fetch() itself throws
   * @throws {AITimeoutError}    if the request exceeds the timeout
   */
  complete(request: AIRequest): Promise<AIResponse>;

  /**
   * Returns the capabilities of a specific model offered by this provider.
   * Returns null if the model is not supported by this provider.
   */
  getCapabilities(modelId: string): ProviderCapabilities | null;

  /**
   * Lightweight availability check — verifies the API key is valid and
   * the provider is reachable without performing a full completion.
   *
   * Used by the Options page to validate API keys before saving them.
   */
  healthCheck(): Promise<ProviderHealthCheck>;

  /**
   * Returns true if this provider can handle the given model identifier.
   * Used by ProviderFactory to route requests to the correct provider.
   *
   * @example
   * openRouterProvider.supports("openai/gpt-4o-mini") // true
   * openRouterProvider.supports("mock/instant")       // false
   */
  supports(modelId: string): boolean;
}

// -----------------------------------------------------------------------------
// Model catalogue entry
// Providers expose their available models via a static catalogue so the
// Options UI can display a model selector without calling any API.
// -----------------------------------------------------------------------------

export interface ModelInfo {
  /** Full model identifier as used in API calls */
  id: string;

  /** Human-readable name */
  name: string;

  /** Provider this model belongs to (for routing) */
  providerId: string;

  /** Brief description shown in the model selector */
  description: string;

  capabilities: ProviderCapabilities;

  /**
   * Tags for UI filtering.
   * @example ["fast", "cheap"] | ["high-quality", "large-context"]
   */
  tags: ModelTag[];
}

export type ModelTag =
  | 'fast'
  | 'cheap'
  | 'high-quality'
  | 'large-context'
  | 'code-optimised'
  | 'recommended'
  | 'free'
  | 'reasoning'
  | 'testing'
  | 'recommended';

// -----------------------------------------------------------------------------
// Built-in model catalogue
// Phase A defaults — used when the user has not configured a specific model.
// -----------------------------------------------------------------------------

export const BUILT_IN_MODELS: ModelInfo[] = [
  // FREE models - no credits required!
  {
    id:          'meta-llama/llama-3.2-3b-instruct:free',
    name:        'Llama 3.2 3B (FREE)',
    providerId:  'openrouter',
    description: 'Free model - good for simple components. 30 req/min.',
    capabilities: {
      maxContextTokens:       32_000,
      supportsStreaming:       true,
      supportsFunctionCalling: false,
      costTier:                'free',
      costPer1MTokens:         null,
    },
    tags: ['free', 'fast', 'recommended'],
  },
  {
    id:          'google/gemma-3-1b-it:free',
    name:        'Gemma 3 1B (FREE)',
    providerId:  'openrouter',
    description: 'Free and ultra-fast. Best for quick, simple extractions.',
    capabilities: {
      maxContextTokens:       32_000,
      supportsStreaming:       true,
      supportsFunctionCalling: false,
      costTier:                'free',
      costPer1MTokens:         null,
    },
    tags: ['free', 'fast'],
  },
  {
    id:          'deepseek/deepseek-r1-0528:free',
    name:        'DeepSeek R1 (FREE)',
    providerId:  'openrouter',
    description: 'Free reasoning model. Good for complex components. 20 req/min.',
    capabilities: {
      maxContextTokens:       64_000,
      supportsStreaming:       true,
      supportsFunctionCalling: false,
      costTier:                'free',
      costPer1MTokens:         null,
    },
    tags: ['free', 'reasoning'],
  },
  // Paid models
  {
    id:          'openai/gpt-4o-mini',
    name:        'GPT-4o Mini',
    providerId:  'openrouter',
    description: 'Fast and cost-effective. Best for straightforward components.',
    capabilities: {
      maxContextTokens:       128_000,
      supportsStreaming:       true,
      supportsFunctionCalling: true,
      costTier:                'low',
      costPer1MTokens:         { input: 0.15, output: 0.60 },
    },
    tags: ['fast', 'cheap'],
  },
  {
    id:          'openai/gpt-4o',
    name:        'GPT-4o',
    providerId:  'openrouter',
    description: 'High accuracy for complex, nested components.',
    capabilities: {
      maxContextTokens:       128_000,
      supportsStreaming:       true,
      supportsFunctionCalling: true,
      costTier:                'medium',
      costPer1MTokens:         { input: 2.50, output: 10.00 },
    },
    tags: ['high-quality', 'code-optimised'],
  },
  {
    id:          'anthropic/claude-sonnet-4-6',
    name:        'Claude Sonnet 4.6',
    providerId:  'openrouter',
    description: 'Excellent at long contexts and detailed code output.',
    capabilities: {
      maxContextTokens:       200_000,
      supportsStreaming:       true,
      supportsFunctionCalling: true,
      costTier:                'medium',
      costPer1MTokens:         { input: 3.00, output: 15.00 },
    },
    tags: ['high-quality', 'large-context', 'code-optimised'],
  },
  {
    id:          'anthropic/claude-opus-4-6',
    name:        'Claude Opus 4.6',
    providerId:  'openrouter',
    description: 'Maximum quality for the most complex components.',
    capabilities: {
      maxContextTokens:       200_000,
      supportsStreaming:       true,
      supportsFunctionCalling: true,
      costTier:                'high',
      costPer1MTokens:         { input: 15.00, output: 75.00 },
    },
    tags: ['high-quality', 'large-context'],
  },
  {
    id:          'google/gemini-flash-1.5',
    name:        'Gemini Flash 1.5',
    providerId:  'openrouter',
    description: 'Ultra-fast responses for simple components.',
    capabilities: {
      maxContextTokens:       1_000_000,
      supportsStreaming:       true,
      supportsFunctionCalling: true,
      costTier:                'low',
      costPer1MTokens:         { input: 0.075, output: 0.30 },
    },
    tags: ['fast', 'cheap', 'large-context'],
  },
  {
    id:          'mock/instant',
    name:        'Mock Provider (Testing)',
    providerId:  'mock',
    description: 'Returns instant mock responses. For development only.',
    capabilities: {
      maxContextTokens:        100_000,
      supportsStreaming:        false,
      supportsFunctionCalling: false,
      costTier:                'free',
      costPer1MTokens:         null,
    },
    tags: ['fast', 'testing'],
  },
];

/** Returns the ModelInfo for a given model ID, or undefined if not found */
export function findModel(modelId: string): ModelInfo | undefined {
  return BUILT_IN_MODELS.find(m => m.id === modelId);
}

/** Returns the default model ID used when no model is configured */
export const DEFAULT_MODEL_ID = 'meta-llama/llama-3.2-3b-instruct:free';

// Re-export ProviderCapabilities for convenience
export type { ProviderCapabilities } from './types';
