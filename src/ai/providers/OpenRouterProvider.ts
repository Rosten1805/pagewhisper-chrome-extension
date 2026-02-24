// =============================================================================
// PageWhisper — OpenRouter Provider
//
// Implements AIProvider for the OpenRouter API.
// OpenRouter is a unified gateway that routes to OpenAI, Anthropic, Google,
// Mistral, and 200+ other models under a single API key and endpoint.
//
// API docs: https://openrouter.ai/docs
//
// Responsibilities:
//   • Build OpenRouter-specific HTTP requests from normalised AIRequest
//   • Execute the fetch call with an AbortController timeout
//   • Map HTTP errors to the PageWhisper error hierarchy
//   • Parse and normalise the provider-specific response format
//   • Implement the health check (lightweight /models call)
//
// Does NOT:
//   • Import Chrome APIs
//   • Handle retries (delegated to AIOrchestrator via RetryPolicy)
//   • Manage cache (delegated to CacheManager)
// =============================================================================

import type { AIProvider, ModelInfo, ProviderCapabilities } from '../AIProvider';
import type { AIRequest, AIResponse, ProviderHealthCheck }  from '../types';
import {
  mapHttpError,
  AINetworkError,
  AITimeoutError,
  AIProviderError,
} from '../errors';
import { BUILT_IN_MODELS } from '../AIProvider';

// -----------------------------------------------------------------------------
// OpenRouter API constants
// -----------------------------------------------------------------------------

const OPENROUTER_BASE_URL  = 'https://openrouter.ai/api/v1';
const COMPLETIONS_ENDPOINT = `${OPENROUTER_BASE_URL}/chat/completions`;
const MODELS_ENDPOINT      = `${OPENROUTER_BASE_URL}/models`;

const PROVIDER_ID   = 'openrouter';
const APP_SITE_URL  = 'https://pagewhisper.dev';
const APP_NAME      = 'PageWhisper';

// -----------------------------------------------------------------------------
// OpenRouter response shape (subset we care about)
// -----------------------------------------------------------------------------

interface OpenRouterCompletion {
  id:      string;
  model:   string;
  choices: Array<{
    message:       { role: string; content: string };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens:     number;
    completion_tokens: number;
    total_tokens:      number;
  };
}

// -----------------------------------------------------------------------------
// Provider implementation
// -----------------------------------------------------------------------------

export class OpenRouterProvider implements AIProvider {
  readonly id   = PROVIDER_ID;
  readonly name = 'OpenRouter';

  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs: number = 30_000,
  ) {
    if (!apiKey?.trim()) {
      throw new Error('OpenRouterProvider: apiKey must not be empty.');
    }
  }

  // ---------------------------------------------------------------------------
  // AIProvider.complete
  // ---------------------------------------------------------------------------

  async complete(request: AIRequest): Promise<AIResponse> {
    const controller = new AbortController();
    const timeoutId  = setTimeout(
      () => controller.abort(),
      this.timeoutMs,
    );

    const t0 = Date.now();

    try {
      const httpResponse = await fetch(COMPLETIONS_ENDPOINT, {
        method:  'POST',
        signal:  controller.signal,
        headers: this.buildHeaders(),
        body:    JSON.stringify(this.buildRequestBody(request)),
      });

      const latencyMs = Date.now() - t0;

      // Read body once (can only be consumed once)
      const rawBody = await httpResponse.text();

      // Map HTTP errors to typed exceptions
      const httpError = mapHttpError(
        httpResponse.status,
        rawBody,
        httpResponse.headers,
        PROVIDER_ID,
      );
      if (httpError) throw httpError;

      // Parse successful response
      const data = this.parseResponse(rawBody, httpResponse.status);

      return this.normaliseResponse(data, latencyMs, request);

    } catch (err) {
      clearTimeout(timeoutId);

      // Re-throw AIError subclasses as-is (already typed)
      if (err instanceof AIProviderError) throw err;

      // AbortController fired → timeout
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new AITimeoutError(this.timeoutMs, PROVIDER_ID);
      }

      // fetch() threw → network error
      if (err instanceof TypeError) {
        throw new AINetworkError(
          `Network error calling OpenRouter: ${err.message}`,
          err,
        );
      }

      throw err;

    } finally {
      clearTimeout(timeoutId);
    }
  }

  // ---------------------------------------------------------------------------
  // AIProvider.healthCheck
  // ---------------------------------------------------------------------------

  async healthCheck(): Promise<ProviderHealthCheck> {
    const t0 = Date.now();

    try {
      const response = await fetch(`${MODELS_ENDPOINT}?limit=1`, {
        method:  'GET',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'HTTP-Referer':  APP_SITE_URL,
        },
        signal: AbortSignal.timeout?.(5_000),
      });

      const latencyMs = Date.now() - t0;

      if (!response.ok) {
        const body = await response.text();
        return {
          available:    false,
          errorMessage: `HTTP ${response.status}: ${extractErrorMessage(body)}`,
          latencyMs,
          providerId:   PROVIDER_ID,
          checkedAt:    Date.now(),
        };
      }

      return {
        available:    true,
        errorMessage: null,
        latencyMs,
        providerId:   PROVIDER_ID,
        checkedAt:    Date.now(),
      };

    } catch (err) {
      return {
        available:    false,
        errorMessage: err instanceof Error ? err.message : String(err),
        latencyMs:    Date.now() - t0,
        providerId:   PROVIDER_ID,
        checkedAt:    Date.now(),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // AIProvider.getCapabilities
  // ---------------------------------------------------------------------------

  getCapabilities(modelId: string): ProviderCapabilities | null {
    const model = BUILT_IN_MODELS.find(
      m => m.id === modelId && m.providerId === PROVIDER_ID,
    );
    return model?.capabilities ?? null;
  }

  // ---------------------------------------------------------------------------
  // AIProvider.supports
  // ---------------------------------------------------------------------------

  /**
   * OpenRouter supports any model ID that is not in the "mock/" namespace.
   * In Phase C, this could query the /models endpoint for a definitive list.
   */
  supports(modelId: string): boolean {
    return !modelId.startsWith('mock/') && modelId.includes('/');
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private buildHeaders(): Record<string, string> {
    return {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type':  'application/json',
      // OpenRouter attribution headers — improves rate limits for identified apps
      'HTTP-Referer':  APP_SITE_URL,
      'X-Title':       APP_NAME,
    };
  }

  private buildRequestBody(request: AIRequest): OpenRouterRequestBody {
    return {
      model:       request.modelId,
      messages:    request.messages.map(m => ({
        role:    m.role,
        content: m.content,
      })),
      temperature: request.temperature,
      max_tokens:  request.maxTokens,
      stream:      false,
      // Route preference: favour speed for Phase A
      route:       'fallback',
    };
  }

  private parseResponse(rawBody: string, statusCode: number): OpenRouterCompletion {
    try {
      return JSON.parse(rawBody) as OpenRouterCompletion;
    } catch {
      throw new AIProviderError({
        statusCode,
        responseBody: rawBody,
        providerId:   PROVIDER_ID,
        message:      `OpenRouter returned non-JSON response: ${rawBody.slice(0, 200)}`,
        userMessage:  'The AI service returned an unexpected response format.',
      });
    }
  }

  private normaliseResponse(
    data:      OpenRouterCompletion,
    latencyMs: number,
    request:   AIRequest,
  ): AIResponse {
    const choice = data.choices?.[0];

    if (!choice) {
      throw new AIProviderError({
        statusCode:   200,
        responseBody: JSON.stringify(data),
        providerId:   PROVIDER_ID,
        message:      'OpenRouter returned an empty choices array',
        userMessage:  'The AI service returned an empty response. Please try again.',
      });
    }

    return {
      content:      choice.message.content ?? '',
      modelId:      data.model ?? request.modelId,
      usage:        data.usage
        ? {
            promptTokens:     data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens:      data.usage.total_tokens,
            estimatedCostUsd: estimateCost(
              data.model,
              data.usage.prompt_tokens,
              data.usage.completion_tokens,
            ),
          }
        : null,
      latencyMs,
      providerId:   PROVIDER_ID,
      fromCache:    false,
      cacheInfo:    null,
      promptVersion: request.fingerprint, // Propagated by orchestrator
      finishReason:  normaliseFinishReason(choice.finish_reason),
    };
  }
}

// -----------------------------------------------------------------------------
// OpenRouter request body type
// -----------------------------------------------------------------------------

interface OpenRouterRequestBody {
  model:       string;
  messages:    Array<{ role: string; content: string }>;
  temperature: number;
  max_tokens:  number;
  stream:      boolean;
  route:       'fallback' | 'direct';
}

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------

function normaliseFinishReason(raw: string | null | undefined): AIResponse['finishReason'] {
  switch (raw) {
    case 'stop':           return 'stop';
    case 'length':         return 'length';
    case 'content_filter': return 'content_filter';
    case 'error':          return 'error';
    default:               return 'unknown';
  }
}

/** Extracts a human-readable message from an OpenRouter error body */
function extractErrorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body);
    return parsed?.error?.message ?? parsed?.message ?? body.slice(0, 120);
  } catch {
    return body.slice(0, 120);
  }
}

/** Cost estimate based on the BUILT_IN_MODELS catalogue */
function estimateCost(
  modelId:          string,
  promptTokens:     number,
  completionTokens: number,
): number | null {
  const model = BUILT_IN_MODELS.find(m => m.id === modelId);
  if (!model?.capabilities.costPer1MTokens) return null;

  const { input, output } = model.capabilities.costPer1MTokens;
  return (promptTokens / 1_000_000) * input +
         (completionTokens / 1_000_000) * output;
}
