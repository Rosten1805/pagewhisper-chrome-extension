// =============================================================================
// PageWhisper — Cache Manager Tests
// =============================================================================

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CacheManager } from '../../src/ai/cache/CacheManager';
import { InMemoryStorageAdapter } from '../../src/adapters/chrome/storage';
import type { AIResponse, CacheKeyInput } from '../../src/ai/types';

// -----------------------------------------------------------------------------
// Test Helpers
// -----------------------------------------------------------------------------

const createMockResponse = (content: string = 'test code'): AIResponse => ({
  content,
  modelId: 'openai/gpt-4o-mini',
  usage: {
    promptTokens: 100,
    completionTokens: 50,
    totalTokens: 150,
    estimatedCostUsd: 0.001,
  },
  latencyMs: 500,
  providerId: 'openrouter',
  fromCache: false,
  cacheInfo: null,
  promptVersion: 'v1.0',
  finishReason: 'stop',
});

const createCacheKeyInput = (overrides: Partial<CacheKeyInput> = {}): CacheKeyInput => ({
  componentId: 'test-component-123',
  promptVersion: 'v1.0',
  modelId: 'openai/gpt-4o-mini',
  targetFramework: 'React + Tailwind CSS',
  ...overrides,
});

// -----------------------------------------------------------------------------
// Cache Manager Tests
// -----------------------------------------------------------------------------

describe('CacheManager', () => {
  let storage: InMemoryStorageAdapter;
  let cache: CacheManager;

  beforeEach(() => {
    storage = new InMemoryStorageAdapter();
    cache = new CacheManager(storage, {
      defaultTtlDays: 7,
      maxEntries: 100,
      evictionBatchSize: 10,
    });
  });

  // ---------------------------------------------------------------------------
  // Key Building
  // ---------------------------------------------------------------------------

  describe('buildKey', () => {
    it('generates deterministic keys for identical inputs', async () => {
      const input = createCacheKeyInput();
      const key1 = await CacheManager.buildKey(input);
      const key2 = await CacheManager.buildKey(input);

      expect(key1).toBe(key2);
      expect(key1).toMatch(/^pw:[a-f0-9]{64}$/); // SHA-256 hex string
    });

    it('generates different keys for different component IDs', async () => {
      const key1 = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-a' }));
      const key2 = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-b' }));

      expect(key1).not.toBe(key2);
    });

    it('generates different keys for different prompt versions', async () => {
      const key1 = await CacheManager.buildKey(createCacheKeyInput({ promptVersion: 'v1.0' }));
      const key2 = await CacheManager.buildKey(createCacheKeyInput({ promptVersion: 'v2.0' }));

      expect(key1).not.toBe(key2);
    });

    it('generates different keys for different models', async () => {
      const key1 = await CacheManager.buildKey(createCacheKeyInput({ modelId: 'openai/gpt-4o-mini' }));
      const key2 = await CacheManager.buildKey(createCacheKeyInput({ modelId: 'anthropic/claude-sonnet-4-6' }));

      expect(key1).not.toBe(key2);
    });

    it('generates different keys for different target frameworks', async () => {
      const key1 = await CacheManager.buildKey(createCacheKeyInput({ targetFramework: 'React + Tailwind CSS' }));
      const key2 = await CacheManager.buildKey(createCacheKeyInput({ targetFramework: 'Vue 3' }));

      expect(key1).not.toBe(key2);
    });
  });

  // ---------------------------------------------------------------------------
  // Set and Get
  // ---------------------------------------------------------------------------

  describe('set and get', () => {
    it('stores and retrieves a cache entry', async () => {
      const key = await CacheManager.buildKey(createCacheKeyInput());
      const response = createMockResponse();

      await cache.set(key, response);
      const result = await cache.get(key);

      expect(result).not.toBeNull();
      expect(result?.value.content).toBe('test code');
      expect(result?.value.modelId).toBe('openai/gpt-4o-mini');
      expect(result?.key).toBe(key);
    });

    it('returns null for non-existent keys', async () => {
      const result = await cache.get('pw:nonexistent');
      expect(result).toBeNull();
    });

    it('increments hit count on each access', async () => {
      const key = await CacheManager.buildKey(createCacheKeyInput());
      await cache.set(key, createMockResponse());

      const result1 = await cache.get(key);
      expect(result1?.hitCount).toBe(1);

      const result2 = await cache.get(key);
      expect(result2?.hitCount).toBe(2);
    });

    it('updates lastAccessedAt on each access', async () => {
      const key = await CacheManager.buildKey(createCacheKeyInput());
      await cache.set(key, createMockResponse());

      const result1 = await cache.get(key);
      const firstAccess = result1?.lastAccessedAt;

      // Wait a bit
      await new Promise(resolve => setTimeout(resolve, 10));

      const result2 = await cache.get(key);
      expect(result2?.lastAccessedAt).toBeGreaterThanOrEqual(firstAccess!);
    });
  });

  // ---------------------------------------------------------------------------
  // TTL and Expiry
  // ---------------------------------------------------------------------------

  describe('TTL and expiry', () => {
    it('respects custom TTL when setting entries', async () => {
      const key = await CacheManager.buildKey(createCacheKeyInput());
      const response = createMockResponse();

      // Set with 0 days TTL (should expire immediately)
      await cache.set(key, response, 0);

      // Wait a moment for the entry to be considered expired
      await new Promise(resolve => setTimeout(resolve, 10));

      const result = await cache.get(key);
      expect(result).toBeNull();
    });

    it('evicts expired entries on read', async () => {
      const key = await CacheManager.buildKey(createCacheKeyInput());
      const response = createMockResponse();

      // Create cache with 0 TTL
      const shortCache = new CacheManager(storage, { defaultTtlDays: 0, maxEntries: 100 });
      await shortCache.set(key, response);

      // Wait for expiry
      await new Promise(resolve => setTimeout(resolve, 10));

      const result = await shortCache.get(key);
      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Invalidation and Clear
  // ---------------------------------------------------------------------------

  describe('invalidate and clear', () => {
    it('removes a single entry by key', async () => {
      const key = await CacheManager.buildKey(createCacheKeyInput());
      await cache.set(key, createMockResponse());

      await cache.invalidate(key);

      const result = await cache.get(key);
      expect(result).toBeNull();
    });

    it('clears all cache entries', async () => {
      const key1 = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-a' }));
      const key2 = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-b' }));

      await cache.set(key1, createMockResponse());
      await cache.set(key2, createMockResponse());

      await cache.clear();

      expect(await cache.get(key1)).toBeNull();
      expect(await cache.get(key2)).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Statistics
  // ---------------------------------------------------------------------------

  describe('getStats', () => {
    it('returns correct stats for empty cache', async () => {
      const stats = await cache.getStats();

      expect(stats.entryCount).toBe(0);
      expect(stats.estimatedSizeBytes).toBe(0);
      expect(stats.expiredCount).toBe(0);
    });

    it('returns correct stats after adding entries', async () => {
      const key1 = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-a' }));
      const key2 = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-b' }));

      await cache.set(key1, createMockResponse());
      await cache.set(key2, createMockResponse());

      const stats = await cache.getStats();

      expect(stats.entryCount).toBe(2);
      expect(stats.estimatedSizeBytes).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------------------
  // LRU Eviction
  // ---------------------------------------------------------------------------

  describe('LRU eviction', () => {
    it('evicts oldest entries when maxEntries is reached', async () => {
      // Create a cache with max 5 entries
      const smallCache = new CacheManager(storage, {
        defaultTtlDays: 7,
        maxEntries: 5,
        evictionBatchSize: 2,
      });

      // Add 5 entries
      for (let i = 0; i < 5; i++) {
        const key = await CacheManager.buildKey(createCacheKeyInput({ componentId: `comp-${i}` }));
        await smallCache.set(key, createMockResponse(`code-${i}`));
      }

      const statsBefore = await smallCache.getStats();
      expect(statsBefore.entryCount).toBe(5);

      // Add one more entry - should trigger eviction
      const newKey = await CacheManager.buildKey(createCacheKeyInput({ componentId: 'comp-new' }));
      await smallCache.set(newKey, createMockResponse('new-code'));

      const statsAfter = await smallCache.getStats();
      // After eviction of 2 entries and adding 1 new, should have 4
      expect(statsAfter.entryCount).toBeLessThanOrEqual(5);
    });
  });

  // ---------------------------------------------------------------------------
  // Error Handling
  // ---------------------------------------------------------------------------

  describe('error handling', () => {
    it('handles storage read errors gracefully', async () => {
      // Create a failing storage adapter
      const failingStorage: InMemoryStorageAdapter = {
        ...new InMemoryStorageAdapter(),
        get: vi.fn().mockRejectedValue(new Error('Storage read failed')),
      };

      const errorCache = new CacheManager(failingStorage);
      const result = await errorCache.get('pw:some-key');

      // Should return null instead of throwing
      expect(result).toBeNull();
    });
  });
});
