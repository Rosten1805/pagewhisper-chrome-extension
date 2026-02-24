// =============================================================================
// PageWhisper — Cache Manager
//
// Manages deterministic, versioned caching of AI responses.
//
// Design principles:
//   • Deterministic keys: same inputs → same key, always (via SHA-256)
//   • Zero stale results: key includes promptVersion + modelId + targetFramework
//   • TTL-based expiry: entries expire automatically on next read
//   • LRU eviction: oldest-accessed entries are removed when capacity is exceeded
//   • Manifest pattern: a single `_manifest` entry tracks all cache keys and
//     their access metadata — avoids iterating the full storage namespace
//   • Non-fatal: cache errors are caught and surfaced as AICacheError,
//     never crashing the conversion flow
//
// Cache key format:  pw:<sha256-hex>
// Manifest key:      pw:_manifest
//
// Dependency: IStorageAdapter (injected — no chrome.* imports here)
// =============================================================================

import type { CacheEntry, CacheKeyInput } from '../../core/types';
import type { AIResponse, CacheStats }    from '../types';
import { IStorageAdapter }                            from './IStorageAdapter';
import { buildCacheKey }                              from '../../core/hash/hashGenerator';
import { AICacheError }                               from '../errors';

// -----------------------------------------------------------------------------
// Manifest types
// The manifest is a lightweight index stored under a fixed key.
// It tracks metadata for every cache entry without reading the full payload.
// -----------------------------------------------------------------------------

interface ManifestEntry {
  key:            string;   // The full cache key (e.g. "pw:abc123")
  lastAccessedAt: number;   // Unix ms — for LRU ordering
  expiresAt:      number;   // Unix ms — for expiry checks
  sizeBytes:      number;   // Estimated size for stats
}

type CacheManifest = Record<string, ManifestEntry>; // Keyed by cache key

const MANIFEST_KEY = 'pw:_manifest';

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

export interface CacheManagerConfig {
  /**
   * Default TTL for new entries (days).
   * @default 7
   */
  defaultTtlDays: number;

  /**
   * Maximum number of cache entries before LRU eviction kicks in.
   * @default 500
   */
  maxEntries: number;

  /**
   * Number of extra entries to remove during each LRU eviction pass
   * (prevents eviction on every single write near the limit).
   * @default 50
   */
  evictionBatchSize: number;
}

const DEFAULT_CONFIG: CacheManagerConfig = {
  defaultTtlDays:    7,
  maxEntries:        500,
  evictionBatchSize: 50,
};

// -----------------------------------------------------------------------------
// CacheManager
// -----------------------------------------------------------------------------

export class CacheManager {
  private readonly config: CacheManagerConfig;

  constructor(
    private readonly storage: IStorageAdapter,
    config: Partial<CacheManagerConfig> = {},
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // ---------------------------------------------------------------------------
  // Key construction (static — usable without an instance)
  // ---------------------------------------------------------------------------

  /**
   * Builds a deterministic, prefixed cache key from a CacheKeyInput.
   * The key is a SHA-256 hash — collision-resistant, safe to store anywhere.
   *
   * @example
   * const key = await CacheManager.buildKey({
   *   componentId:     'a3f2b901',
   *   promptVersion:   'v1.0',
   *   modelId:         'openai/gpt-4o-mini',
   *   targetFramework: 'React + Tailwind CSS',
   * });
   * // → "pw:4a8f3c1e..."
   */
  static buildKey(input: CacheKeyInput): Promise<string> {
    return buildCacheKey(input);
  }

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  /**
   * Retrieves a cached AI response.
   *
   * Returns null on:
   *   • Cache miss (key not found)
   *   • Expired entry (automatically evicted on read)
   *   • Storage error (non-fatal — null is returned, error is logged)
   *
   * On a hit, updates `lastAccessedAt` and increments `hitCount` in the background
   * (fire-and-forget — does not block the return).
   */
  async get(key: string): Promise<(CacheEntry<AIResponse> & { key: string }) | null> {
    try {
      const entry = await this.storage.get<CacheEntry<AIResponse>>(key);
      if (!entry) return null;

      // TTL check
      if (Date.now() > entry.expiresAt) {
        this.evictEntry(key).catch(() => {}); // Background eviction
        return null;
      }

      // Update access metadata (fire-and-forget)
      const updated: CacheEntry<AIResponse> = {
        ...entry,
        hitCount:       entry.hitCount + 1,
        lastAccessedAt: Date.now(),
      };
      this.storage.set(key, updated).catch(() => {});
      this.updateManifestEntry(key, updated).catch(() => {});

      return { ...updated, key };

    } catch (err) {
      // Cache read failure is non-fatal — proceed without cache
      console.warn('[CacheManager] Read failed:', new AICacheError('read', err).message);
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Write
  // ---------------------------------------------------------------------------

  /**
   * Stores an AI response in the cache.
   *
   * If the cache is at capacity, LRU eviction runs before writing.
   * Storage errors are thrown as AICacheError.
   */
  async set(
    key:      string,
    value:    AIResponse,
    ttlDays?: number,
  ): Promise<void> {
    const ttl   = ttlDays ?? this.config.defaultTtlDays;
    const now   = Date.now();
    const entry: CacheEntry<AIResponse> = {
      value,
      createdAt:      now,
      expiresAt:      now + ttl * 86_400_000,
      hitCount:       0,
      lastAccessedAt: now,
    };

    try {
      // Evict if necessary before writing (prevents over-quota writes)
      await this.evictIfNeeded();

      await this.storage.set(key, entry);
      await this.updateManifestEntry(key, entry);

    } catch (err) {
      throw new AICacheError('write', err);
    }
  }

  // ---------------------------------------------------------------------------
  // Invalidation
  // ---------------------------------------------------------------------------

  /**
   * Removes a single cache entry by key.
   */
  async invalidate(key: string): Promise<void> {
    try {
      await this.storage.remove(key);
      await this.removeFromManifest(key);
    } catch (err) {
      throw new AICacheError('delete', err);
    }
  }

  /**
   * Removes all PageWhisper cache entries from storage.
   * Called when the user clicks "Clear Cache" in Options.
   */
  async clear(): Promise<void> {
    try {
      const manifest = await this.readManifest();
      const keys     = Object.keys(manifest);

      await Promise.all(keys.map(k => this.storage.remove(k)));
      await this.storage.remove(MANIFEST_KEY);

    } catch (err) {
      throw new AICacheError('clear', err);
    }
  }

  // ---------------------------------------------------------------------------
  // Statistics
  // ---------------------------------------------------------------------------

  /**
   * Returns cache statistics for display in the Options UI.
   */
  async getStats(): Promise<CacheStats> {
    try {
      const manifest     = await this.readManifest();
      const now          = Date.now();
      const entries      = Object.values(manifest);
      const liveEntries  = entries.filter(e => e.expiresAt > now);
      const expiredCount = entries.length - liveEntries.length;

      const totalBytes   = liveEntries.reduce((sum, e) => sum + e.sizeBytes, 0);

      const accessTimes  = liveEntries
        .map(e => e.lastAccessedAt)
        .filter(Boolean);

      return {
        entryCount:          liveEntries.length,
        estimatedSizeBytes:  totalBytes,
        expiredCount,
        oldestEntryAt:       accessTimes.length > 0 ? Math.min(...accessTimes) : null,
        newestEntryAt:       accessTimes.length > 0 ? Math.max(...accessTimes) : null,
      };

    } catch {
      return {
        entryCount:         0,
        estimatedSizeBytes: 0,
        expiredCount:       0,
        oldestEntryAt:      null,
        newestEntryAt:      null,
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Eviction
  // ---------------------------------------------------------------------------

  /**
   * Removes all expired entries. Called opportunistically on cache reads.
   * Returns the number of entries removed.
   */
  async evictExpired(): Promise<number> {
    const manifest = await this.readManifest();
    const now      = Date.now();
    let   removed  = 0;

    for (const [key, entry] of Object.entries(manifest)) {
      if (entry.expiresAt <= now) {
        await this.evictEntry(key);
        removed++;
      }
    }

    return removed;
  }

  /**
   * Evicts entries when the cache is at or above maxEntries.
   * Removes the (evictionBatchSize) least-recently-accessed entries.
   */
  private async evictIfNeeded(): Promise<void> {
    const manifest    = await this.readManifest();
    const entryCount  = Object.keys(manifest).length;

    if (entryCount < this.config.maxEntries) return;

    // Sort by lastAccessedAt ascending (oldest access first)
    const sorted = Object.values(manifest).sort(
      (a, b) => a.lastAccessedAt - b.lastAccessedAt,
    );

    const toEvict = sorted.slice(0, this.config.evictionBatchSize);
    await Promise.all(toEvict.map(e => this.evictEntry(e.key)));
  }

  private async evictEntry(key: string): Promise<void> {
    await this.storage.remove(key);
    await this.removeFromManifest(key);
  }

  // ---------------------------------------------------------------------------
  // Manifest helpers
  // ---------------------------------------------------------------------------

  private async readManifest(): Promise<CacheManifest> {
    const manifest = await this.storage.get<CacheManifest>(MANIFEST_KEY);
    return manifest ?? {};
  }

  private async updateManifestEntry(
    key:   string,
    entry: CacheEntry<AIResponse>,
  ): Promise<void> {
    const manifest = await this.readManifest();

    manifest[key] = {
      key,
      lastAccessedAt: entry.lastAccessedAt,
      expiresAt:      entry.expiresAt,
      // Estimate size: JSON-serialised response length in chars × 2 bytes
      sizeBytes:      JSON.stringify(entry.value).length * 2,
    };

    await this.storage.set(MANIFEST_KEY, manifest);
  }

  private async removeFromManifest(key: string): Promise<void> {
    const manifest = await this.readManifest();
    delete manifest[key];
    await this.storage.set(MANIFEST_KEY, manifest);
  }
}
