// =============================================================================
// PageWhisper — Chrome Storage Adapter
//
// Implements IStorageAdapter using chrome.storage.local or chrome.storage.sync.
// This is the ONLY place where chrome.storage.* is called directly.
//
// Usage:
//   const storage = new ChromeStorageAdapter('local');
//   await storage.set('apiKey', 'sk-xxx');
//   const key = await storage.get<string>('apiKey');
// =============================================================================

import type { IStorageAdapter } from '../../ai/cache/IStorageAdapter';

// -----------------------------------------------------------------------------
// Chrome Storage Adapter
// -----------------------------------------------------------------------------

export class ChromeStorageAdapter implements IStorageAdapter {
  constructor(private readonly area: 'local' | 'sync' = 'local') {}

  async get<T>(key: string): Promise<T | undefined> {
    const result = await chrome.storage[this.area].get(key);
    return result[key] as T | undefined;
  }

  async set<T>(key: string, value: T): Promise<void> {
    await chrome.storage[this.area].set({ [key]: value });
  }

  async remove(key: string): Promise<void> {
    await chrome.storage[this.area].remove(key);
  }

  async clear(): Promise<void> {
    await chrome.storage[this.area].clear();
  }

  async keys(): Promise<string[]> {
    const data = await chrome.storage[this.area].get(null);
    return Object.keys(data);
  }

  async getBytesUsed(): Promise<number> {
    const bytes = await chrome.storage[this.area].getBytesInUse();
    return bytes;
  }

  /**
   * Gets multiple values at once (more efficient than multiple get() calls)
   */
  async getMultiple<T>(keys: string[]): Promise<Record<string, T | undefined>> {
    const result = await chrome.storage[this.area].get(keys);
    return result as Record<string, T | undefined>;
  }

  /**
   * Sets multiple values at once (more efficient than multiple set() calls)
   */
  async setMultiple<T>(items: Record<string, T>): Promise<void> {
    await chrome.storage[this.area].set(items);
  }
}

// -----------------------------------------------------------------------------
// In-memory Storage Adapter (for testing and non-Chrome environments)
// -----------------------------------------------------------------------------

export class InMemoryStorageAdapter implements IStorageAdapter {
  private store: Map<string, string> = new Map(); // Values stored as JSON strings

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

  async clear(): Promise<void> {
    this.store.clear();
  }

  async keys(): Promise<string[]> {
    return [...this.store.keys()];
  }

  async getBytesUsed(): Promise<number> {
    let total = 0;
    for (const [key, value] of this.store) {
      total += key.length + value.length;
    }
    return total * 2; // Approximate: UTF-16 → ~2 bytes per char
  }

  /**
   * For testing: get all stored keys
   */
  getKeys(): string[] {
    return Array.from(this.store.keys());
  }

  /**
   * For testing: check if a key exists
   */
  has(key: string): boolean {
    return this.store.has(key);
  }

  /**
   * For testing: returns the current entry count
   */
  get size(): number {
    return this.store.size;
  }
}

// -----------------------------------------------------------------------------
// Storage key constants
// -----------------------------------------------------------------------------

export const STORAGE_KEYS = {
  API_KEY: 'apiKey',
  SELECTED_MODEL: 'selectedModel',
  TARGET_FRAMEWORK: 'targetFramework',
  SETTINGS: 'settings',
  LAST_USED: 'lastUsed',
} as const;

// -----------------------------------------------------------------------------
// Settings type
// -----------------------------------------------------------------------------

export interface ExtensionSettings {
  /** API key for the AI provider (stored separately for security) */
  apiKey?: string;

  /** Selected AI model ID */
  selectedModel: string;

  /** Target framework for conversion */
  targetFramework: string;

  /** Temperature for AI generation (0-1) */
  temperature: number;

  /** Maximum tokens for response */
  maxTokens: number;

  /** Whether to bypass cache */
  bypassCache: boolean;

  /** Theme preference */
  theme: 'light' | 'dark' | 'system';

  /** Last used settings for quick access */
  recentFrameworks: string[];
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  selectedModel: 'openai/gpt-4o-mini',
  targetFramework: 'React + Tailwind CSS',
  temperature: 0.2,
  maxTokens: 4096,
  bypassCache: false,
  theme: 'system',
  recentFrameworks: [
    'React + Tailwind CSS',
    'Vue 3 (Composition API)',
    'HTML + CSS',
  ],
};

// -----------------------------------------------------------------------------
// Settings helper
// -----------------------------------------------------------------------------

export async function getSettings(
  storage: IStorageAdapter,
): Promise<ExtensionSettings> {
  const stored = await storage.get<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(
  storage: IStorageAdapter,
  settings: Partial<ExtensionSettings>,
): Promise<void> {
  const current = await getSettings(storage);
  await storage.set(STORAGE_KEYS.SETTINGS, { ...current, ...settings });
}
