// =============================================================================
// PageWhisper — Storage Adapter Interface
//
// The CacheManager depends on this interface, never on a concrete storage
// implementation. This is the boundary that separates the Core + AI system
// from the browser platform.
//
// Phase A/B: ChromeStorageAdapter (in src/adapters/chrome/storage.ts)
// Phase C:   RedisAdapter / KVAdapter (in src/adapters/server/)
// Tests:     InMemoryStorageAdapter (below — used in unit tests)
//
// Dependency direction:
//   CacheManager → IStorageAdapter ← ChromeStorageAdapter
//                                  ← InMemoryStorageAdapter
// =============================================================================

// -----------------------------------------------------------------------------
// Interface
// -----------------------------------------------------------------------------

/**
 * Minimal key/value storage contract used by CacheManager.
 *
 * All methods are async to accommodate storage backends that require I/O
 * (chrome.storage, IndexedDB, Redis, etc.).
 *
 * Keys are always plain strings. Values must be JSON-serialisable.
 */
export interface IStorageAdapter {
  /**
   * Reads a value by key. Returns undefined if the key does not exist.
   *
   * @throws {AICacheError} (wrapping the underlying error) if storage throws
   */
  get<T>(key: string): Promise<T | undefined>;

  /**
   * Writes a value under a key, overwriting any existing value.
   *
   * @throws {AICacheError} if storage is full or otherwise unavailable
   */
  set<T>(key: string, value: T): Promise<void>;

  /**
   * Removes a single key. Resolves silently if the key does not exist.
   */
  remove(key: string): Promise<void>;

  /**
   * Returns all keys currently in storage.
   * Used by CacheManager for LRU eviction and stats.
   *
   * Note: in chrome.storage, `keys()` must be implemented by fetching the
   * entire namespace and returning `Object.keys()`. This is acceptable for
   * Phase A/B given the small cache sizes involved.
   */
  keys(): Promise<string[]>;

  /**
   * Removes all keys from storage.
   * Used by "Clear Cache" in the Options UI.
   */
  clear(): Promise<void>;

  /**
   * Returns an estimate of bytes currently used.
   * Implementation is best-effort — may return 0 if not supported.
   */
  getBytesUsed(): Promise<number>;
}

// -----------------------------------------------------------------------------
// In-Memory implementation
// For unit tests and development environments without chrome.storage.
// NOT for production use.
// -----------------------------------------------------------------------------

export class InMemoryStorageAdapter implements IStorageAdapter {
  private store = new Map<string, string>(); // Values stored as JSON strings

  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.store.get(key);
    if (raw === undefined) return undefined;
    return JSON.parse(raw) as T;
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    this.store.delete(key);
  }

  async keys(): Promise<string[]> {
    return [...this.store.keys()];
  }

  async clear(): Promise<void> {
    this.store.clear();
  }

  async getBytesUsed(): Promise<number> {
    let total = 0;
    for (const [key, value] of this.store) {
      total += key.length + value.length;
    }
    return total * 2; // Approximate: UTF-16 → ~2 bytes per char
  }

  /** Test helper: returns the raw stored value for a key */
  _getRaw(key: string): string | undefined {
    return this.store.get(key);
  }

  /** Test helper: returns the current entry count */
  get size(): number {
    return this.store.size;
  }
}
