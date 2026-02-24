// =============================================================================
// PageWhisper — Mock AI Provider
//
// A deterministic, zero-latency provider for:
//   • Unit tests (no network calls, no API key needed)
//   • Development without a valid API key
//   • CI/CD pipelines
//
// Behaviour:
//   • Returns a realistic-looking code snippet instantly
//   • Supports configurable artificial delay (simulates network latency)
//   • Can be configured to throw specific errors (for error-path testing)
//   • Request fingerprint → response determinism (same input = same output)
//
// NOT for production use. ProviderFactory will never route to mock/
// unless the model ID explicitly starts with "mock/".
// =============================================================================

import type { AIProvider, ProviderCapabilities }           from '../AIProvider';
import type { AIRequest, AIResponse, ProviderHealthCheck } from '../types';
import {
  AIRateLimitError,
  AIAuthError,
  AIContextError,
  AINetworkError,
} from '../errors';

// -----------------------------------------------------------------------------
// Mock error scenarios for testing
// -----------------------------------------------------------------------------

export type MockErrorScenario =
  | 'none'           // No error — return a successful response (default)
  | 'rate_limit'     // Throw AIRateLimitError (no retry-after)
  | 'rate_limit_with_retry_after' // Throw AIRateLimitError with 5s retry-after
  | 'auth_error'     // Throw AIAuthError (401)
  | 'context_error'  // Throw AIContextError
  | 'network_error'  // Throw AINetworkError
  | 'slow_success';  // Succeed after a 3s delay (timeout testing)

export interface MockProviderConfig {
  /**
   * Artificial response delay in ms.
   * @default 0
   */
  delayMs?: number;

  /**
   * Error scenario to simulate.
   * @default 'none'
   */
  errorScenario?: MockErrorScenario;

  /**
   * If set, throw the error on this attempt number (1-based).
   * e.g. failOnAttempt: 2 — succeed on attempt 1, fail on attempt 2.
   * Useful for testing retry logic.
   */
  failOnAttempt?: number;

  /**
   * Custom response content to return.
   * If not provided, a template based on the targetFramework is generated.
   */
  customResponse?: string;
}

// -----------------------------------------------------------------------------
// Mock Provider
// -----------------------------------------------------------------------------

export class MockProvider implements AIProvider {
  readonly id   = 'mock';
  readonly name = 'Mock Provider (Testing)';

  private callCount = 0;

  constructor(private readonly config: MockProviderConfig = {}) {}

  // ---------------------------------------------------------------------------
  // AIProvider.complete
  // ---------------------------------------------------------------------------

  async complete(request: AIRequest): Promise<AIResponse> {
    this.callCount++;
    const currentAttempt = this.callCount;

    // Simulate delay
    const delay = this.config.delayMs ?? 0;
    if (delay > 0) {
      await sleep(delay);
    }

    // Determine if we should throw on this attempt
    const scenario = (
      this.config.failOnAttempt != null &&
      this.config.failOnAttempt === currentAttempt
    )
      ? (this.config.errorScenario ?? 'none')
      : (this.config.failOnAttempt == null ? this.config.errorScenario ?? 'none' : 'none');

    // Apply error scenario
    await this.applyErrorScenario(scenario);

    // Build deterministic mock response
    const content = this.config.customResponse ?? buildMockCode(request);

    return {
      content,
      modelId:       request.modelId,
      usage: {
        promptTokens:     estimateTokens(request.messages.map(m => m.content).join(' ')),
        completionTokens: Math.ceil(content.length / 4),
        totalTokens:      estimateTokens(request.messages.map(m => m.content).join(' ')) + Math.ceil(content.length / 4),
        estimatedCostUsd: 0,
      },
      latencyMs:     delay,
      providerId:    'mock',
      fromCache:     false,
      cacheInfo:     null,
      promptVersion: request.fingerprint,
      finishReason:  'stop',
    };
  }

  // ---------------------------------------------------------------------------
  // AIProvider.healthCheck
  // ---------------------------------------------------------------------------

  async healthCheck(): Promise<ProviderHealthCheck> {
    return {
      available:    true,
      errorMessage: null,
      latencyMs:    0,
      providerId:   'mock',
      checkedAt:    Date.now(),
    };
  }

  // ---------------------------------------------------------------------------
  // AIProvider.getCapabilities
  // ---------------------------------------------------------------------------

  getCapabilities(_modelId: string): ProviderCapabilities {
    return {
      maxContextTokens:        100_000,
      supportsStreaming:        false,
      supportsFunctionCalling: false,
      costTier:                'free',
      costPer1MTokens:         null,
    };
  }

  // ---------------------------------------------------------------------------
  // AIProvider.supports
  // ---------------------------------------------------------------------------

  supports(modelId: string): boolean {
    return modelId.startsWith('mock/');
  }

  // ---------------------------------------------------------------------------
  // Test helpers
  // ---------------------------------------------------------------------------

  /** Returns the number of times complete() was called on this instance */
  get totalCalls(): number {
    return this.callCount;
  }

  /** Resets the call counter */
  reset(): void {
    this.callCount = 0;
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private async applyErrorScenario(scenario: MockErrorScenario): Promise<void> {
    switch (scenario) {
      case 'none':
        return;

      case 'rate_limit':
        throw new AIRateLimitError({
          responseBody: '{"error":{"message":"Rate limit exceeded"}}',
          providerId:   'mock',
          retryAfterMs: null,
        });

      case 'rate_limit_with_retry_after':
        throw new AIRateLimitError({
          responseBody: '{"error":{"message":"Rate limit exceeded"}}',
          providerId:   'mock',
          retryAfterMs: 5_000,
        });

      case 'auth_error':
        throw new AIAuthError({
          statusCode:   401,
          responseBody: '{"error":{"message":"Invalid API key"}}',
          providerId:   'mock',
        });

      case 'context_error':
        throw new AIContextError({
          statusCode:   400,
          responseBody: '{"error":{"message":"context_length_exceeded"}}',
          providerId:   'mock',
        });

      case 'network_error':
        throw new AINetworkError('Mock network failure', new TypeError('Failed to fetch'));

      case 'slow_success':
        await sleep(3_000);
        return;
    }
  }
}

// -----------------------------------------------------------------------------
// Mock response generation
// Deterministic: same messages fingerprint → same code structure
// -----------------------------------------------------------------------------

function buildMockCode(request: AIRequest): string {
  // Extract target framework hint from the last user message
  const userMsg     = request.messages.find(m => m.role === 'user')?.content ?? '';
  const targetMatch = userMsg.match(/Convert.*?to:\s+\*\*([^*]+)\*\*/i);
  const target      = targetMatch?.[1]?.trim() ?? 'React';

  if (target.toLowerCase().includes('vue')) {
    return buildVueMock();
  }
  if (target.toLowerCase().includes('svelte')) {
    return buildSvelteMock();
  }
  if (target.toLowerCase().includes('html')) {
    return buildHTMLMock();
  }

  // Default: React
  return buildReactMock();
}

function buildReactMock(): string {
  return `import React from 'react';

interface ComponentProps {
  className?: string;
}

export const ExtractedComponent: React.FC<ComponentProps> = ({ className }) => {
  return (
    <div className={className}>
      {/* PageWhisper mock response — replace with actual AI output */}
      <section className="container">
        <h2 className="title">Component Title</h2>
        <p className="description">Component content extracted from page.</p>
        <button className="cta-button">Call to Action</button>
      </section>
    </div>
  );
};

export default ExtractedComponent;`;
}

function buildVueMock(): string {
  return `<template>
  <div class="extracted-component">
    <!-- PageWhisper mock response — replace with actual AI output -->
    <section class="container">
      <h2 class="title">Component Title</h2>
      <p class="description">Component content extracted from page.</p>
      <button class="cta-button" @click="handleClick">Call to Action</button>
    </section>
  </div>
</template>

<script setup lang="ts">
const handleClick = () => {
  console.log('Button clicked');
};
</script>

<style scoped>
.container { display: flex; flex-direction: column; gap: 1rem; }
.title     { font-size: 1.5rem; font-weight: 600; }
.cta-button { padding: 0.5rem 1rem; border-radius: 0.25rem; }
</style>`;
}

function buildSvelteMock(): string {
  return `<script lang="ts">
  // PageWhisper mock response — replace with actual AI output
  let title = 'Component Title';
</script>

<section class="container">
  <h2 class="title">{title}</h2>
  <p class="description">Component content extracted from page.</p>
  <button class="cta-button" on:click={() => console.log('clicked')}>
    Call to Action
  </button>
</section>

<style>
.container { display: flex; flex-direction: column; gap: 1rem; }
.title     { font-size: 1.5rem; font-weight: 600; }
.cta-button { padding: 0.5rem 1rem; border-radius: 0.25rem; }
</style>`;
}

function buildHTMLMock(): string {
  return `<!-- PageWhisper mock response — replace with actual AI output -->
<section class="container">
  <h2 class="title">Component Title</h2>
  <p class="description">Component content extracted from page.</p>
  <button class="cta-button">Call to Action</button>
</section>

<style>
.container  { display: flex; flex-direction: column; gap: 1rem; }
.title      { font-size: 1.5rem; font-weight: 600; }
.cta-button { padding: 0.5rem 1rem; border-radius: 0.25rem; cursor: pointer; }
</style>`;
}

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
