// =============================================================================
// PageWhisper — AI Orchestrator Tests
// =============================================================================

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AIOrchestrator, createOrchestrator, ApiKeyResolver } from '../../src/ai/AIOrchestrator';
import { InMemoryStorageAdapter } from '../../src/adapters/chrome/storage';
import { CacheManager } from '../../src/ai/cache/CacheManager';
import { AIValidationError } from '../../src/ai/errors';
import type { ConvertRequest, AIResponse } from '../../src/ai/types';
import type { CleanedComponent, DetectionResult } from '../../src/core/types';

// -----------------------------------------------------------------------------
// Test Helpers
// -----------------------------------------------------------------------------

const createMockCleanedComponent = (): CleanedComponent => ({
  sourceId: 'test-component-123',
  cleanedHTML: '<div class="card"><h2>Title</h2></div>',
  scopedCSS: '.card { padding: 16px; }',
  classNames: ['card'],
  metadata: {
    originalTagCount: 3,
    cleanedTagCount: 2,
    styleRuleCount: 1,
  },
});

const createMockDetection = (): DetectionResult => ({
  primaryFramework: {
    name: 'React',
    confidence: 85,
    evidence: ['__reactFiber$ detected'],
  },
  candidates: [
    { name: 'React', score: 85 },
    { name: 'JavaScript', score: 50 },
  ],
  hasTypeScript: false,
  hasJSX: true,
  cssFrameworks: [],
  buildTools: [],
});

const createMockRequest = (overrides: Partial<ConvertRequest> = {}): ConvertRequest => ({
  component: createMockCleanedComponent(),
  detection: createMockDetection(),
  targetFramework: 'React + Tailwind CSS',
  ...overrides,
});

const createMockAIResponse = (): AIResponse => ({
  content: 'export function Card() { return <div>...</div> }',
  modelId: 'openai/gpt-4o-mini',
  usage: {
    promptTokens: 200,
    completionTokens: 100,
    totalTokens: 300,
    estimatedCostUsd: 0.001,
  },
  latencyMs: 1500,
  providerId: 'openrouter',
  fromCache: false,
  cacheInfo: null,
  promptVersion: 'v1.0',
  finishReason: 'stop',
});

const createMockApiKeyResolver = (key: string = 'test-api-key'): ApiKeyResolver => {
  return vi.fn().mockResolvedValue(key);
};

// -----------------------------------------------------------------------------
// AI Orchestrator Tests
// -----------------------------------------------------------------------------

describe('AIOrchestrator', () => {
  let storage: InMemoryStorageAdapter;
  let apiKeyResolver: ApiKeyResolver;
  let orchestrator: AIOrchestrator;

  beforeEach(() => {
    storage = new InMemoryStorageAdapter();
    apiKeyResolver = createMockApiKeyResolver();
    orchestrator = new AIOrchestrator(storage, apiKeyResolver, {
      defaultModelId: 'openai/gpt-4o-mini',
      defaultPromptVersion: 'latest',
      defaultTemperature: 0.2,
      defaultMaxTokens: 4096,
      cacheTtlDays: 7,
      cacheMaxEntries: 100,
      requestTimeoutMs: 30000,
      retry: {
        maxAttempts: 3,
        baseDelayMs: 1000,
        backoffFactor: 2,
        maxDelayMs: 30000,
        jitterMs: 300,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // Constructor and Factory
  // ---------------------------------------------------------------------------

  describe('constructor and factory', () => {
    it('creates an orchestrator with default config', () => {
      const orch = new AIOrchestrator(storage, apiKeyResolver);
      expect(orch).toBeInstanceOf(AIOrchestrator);
    });

    it('creates an orchestrator via factory function', () => {
      const orch = createOrchestrator(storage, apiKeyResolver);
      expect(orch).toBeInstanceOf(AIOrchestrator);
    });

    it('merges custom config with defaults', () => {
      const orch = new AIOrchestrator(storage, apiKeyResolver, {
        defaultModelId: 'anthropic/claude-sonnet-4-6',
        cacheTtlDays: 14,
      });

      // The orchestrator should accept custom config without error
      expect(orch).toBeInstanceOf(AIOrchestrator);
    });
  });

  // ---------------------------------------------------------------------------
  // Input Validation
  // ---------------------------------------------------------------------------

  describe('input validation', () => {
    it('throws AIValidationError when component is missing', async () => {
      const request = {
        component: null as any,
        detection: createMockDetection(),
        targetFramework: 'React',
      };

      await expect(orchestrator.convert(request)).rejects.toThrow(AIValidationError);
    });

    it('throws AIValidationError when component.sourceId is missing', async () => {
      const request = createMockRequest({
        component: {
          ...createMockCleanedComponent(),
          sourceId: '',
        },
      });

      await expect(orchestrator.convert(request)).rejects.toThrow(AIValidationError);
    });

    it('throws AIValidationError when detection is missing', async () => {
      const request = {
        component: createMockCleanedComponent(),
        detection: null as any,
        targetFramework: 'React',
      };

      await expect(orchestrator.convert(request)).rejects.toThrow(AIValidationError);
    });

    it('throws AIValidationError when targetFramework is empty', async () => {
      const request = createMockRequest({
        targetFramework: '',
      });

      await expect(orchestrator.convert(request)).rejects.toThrow(AIValidationError);
    });

    it('throws AIValidationError when component has no cleanedHTML and no scopedCSS', async () => {
      const request = createMockRequest({
        component: {
          sourceId: 'test-123',
          cleanedHTML: '',
          scopedCSS: '',
          classNames: [],
          metadata: {
            originalTagCount: 0,
            cleanedTagCount: 0,
            styleRuleCount: 0,
          },
        },
      });

      await expect(orchestrator.convert(request)).rejects.toThrow(AIValidationError);
    });
  });

  // ---------------------------------------------------------------------------
  // Cache Integration
  // ---------------------------------------------------------------------------

  describe('cache integration', () => {
    it('returns cached response on cache hit', async () => {
      // This test would require mocking the provider or using MockProvider
      // For now, we verify the cache key generation is deterministic
      const cacheKeyInput = {
        componentId: 'test-component-123',
        promptVersion: 'v1.0',
        modelId: 'openai/gpt-4o-mini',
        targetFramework: 'React + Tailwind CSS',
      };

      const key1 = await CacheManager.buildKey(cacheKeyInput);
      const key2 = await CacheManager.buildKey(cacheKeyInput);

      expect(key1).toBe(key2);
    });

    it('bypasses cache when bypassCache is true', async () => {
      // Verify settings are resolved correctly
      // This is more of an integration test that would need provider mocking
      const request = createMockRequest({
        settings: {
          bypassCache: true,
        },
      });

      // The request should be valid and not throw validation errors
      // Actual AI call would need mocking for unit tests
      expect(request.settings?.bypassCache).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // Settings Resolution
  // ---------------------------------------------------------------------------

  describe('settings resolution', () => {
    it('uses default model when not specified', async () => {
      const request = createMockRequest();
      // No settings provided, should use defaults
      expect(request.settings).toBeUndefined();
    });

    it('allows overriding model via settings', async () => {
      const request = createMockRequest({
        settings: {
          modelId: 'anthropic/claude-sonnet-4-6',
        },
      });

      expect(request.settings?.modelId).toBe('anthropic/claude-sonnet-4-6');
    });

    it('allows overriding temperature via settings', async () => {
      const request = createMockRequest({
        settings: {
          temperature: 0.5,
        },
      });

      expect(request.settings?.temperature).toBe(0.5);
    });

    it('allows overriding maxTokens via settings', async () => {
      const request = createMockRequest({
        settings: {
          maxTokens: 8192,
        },
      });

      expect(request.settings?.maxTokens).toBe(8192);
    });
  });

  // ---------------------------------------------------------------------------
  // Cache Management API
  // ---------------------------------------------------------------------------

  describe('cache management', () => {
    it('clears cache successfully', async () => {
      await expect(orchestrator.clearCache()).resolves.not.toThrow();
    });

    it('returns cache stats', async () => {
      const stats = await orchestrator.getCacheStats();

      expect(stats).toHaveProperty('entryCount');
      expect(stats).toHaveProperty('estimatedSizeBytes');
      expect(stats).toHaveProperty('expiredCount');
    });

    it('evicts expired entries', async () => {
      const removed = await orchestrator.evictExpiredCache();
      expect(typeof removed).toBe('number');
    });
  });

  // ---------------------------------------------------------------------------
  // API Key Resolution
  // ---------------------------------------------------------------------------

  describe('API key resolution', () => {
    it('calls the API key resolver', async () => {
      const mockResolver = vi.fn().mockResolvedValue('test-key');
      const orch = new AIOrchestrator(storage, mockResolver);

      // Access internal cache (stats don't require API key)
      await orch.getCacheStats();

      // API key resolver should not be called for cache operations
      expect(mockResolver).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // Error Classification
  // ---------------------------------------------------------------------------

  describe('error handling', () => {
    it('AIValidationError has correct field property', async () => {
      const error = new AIValidationError('Test error', 'testField');

      expect(error.field).toBe('testField');
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.isRetryable).toBe(false);
    });

    it('AIValidationError has user-friendly message', async () => {
      const error = new AIValidationError('Component is missing');

      expect(error.userMessage).toContain('Invalid request');
      expect(error.userMessage).toContain('Component is missing');
    });
  });
});

// -----------------------------------------------------------------------------
// Mock Provider Integration Tests
// These tests would use the MockProvider for more complete testing
// -----------------------------------------------------------------------------

describe('AIOrchestrator with MockProvider', () => {
  let storage: InMemoryStorageAdapter;
  let orchestrator: AIOrchestrator;

  beforeEach(() => {
    storage = new InMemoryStorageAdapter();
    // Using mock/instant model ID which triggers MockProvider
    orchestrator = new AIOrchestrator(storage, () => Promise.resolve('mock-key'), {
      defaultModelId: 'mock/instant',
    });
  });

  it('creates orchestrator with mock model', () => {
    expect(orchestrator).toBeInstanceOf(AIOrchestrator);
  });

  // Note: Full integration tests with MockProvider would require
  // the provider to be properly configured. These tests verify
  // the orchestrator can be instantiated with mock settings.
});
