// =============================================================================
// PageWhisper — Storage Adapter Tests
// =============================================================================

import { describe, it, expect, beforeEach } from 'vitest';
import {
  InMemoryStorageAdapter,
  ChromeStorageAdapter,
  STORAGE_KEYS,
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
} from '../../src/adapters/chrome/storage';

// -----------------------------------------------------------------------------
// InMemoryStorageAdapter Tests
// -----------------------------------------------------------------------------

describe('InMemoryStorageAdapter', () => {
  let storage: InMemoryStorageAdapter;

  beforeEach(() => {
    storage = new InMemoryStorageAdapter();
  });

  // ---------------------------------------------------------------------------
  // Basic Operations
  // ---------------------------------------------------------------------------

  describe('basic operations', () => {
    it('stores and retrieves a value', async () => {
      await storage.set('test-key', { name: 'test' });
      const result = await storage.get<{ name: string }>('test-key');

      expect(result).toEqual({ name: 'test' });
    });

    it('returns undefined for non-existent keys', async () => {
      const result = await storage.get('nonexistent');
      expect(result).toBeUndefined();
    });

    it('removes a value', async () => {
      await storage.set('test-key', 'value');
      await storage.remove('test-key');
      const result = await storage.get('test-key');

      expect(result).toBeUndefined();
    });

    it('clears all values', async () => {
      await storage.set('key1', 'value1');
      await storage.set('key2', 'value2');
      await storage.clear();

      expect(await storage.get('key1')).toBeUndefined();
      expect(await storage.get('key2')).toBeUndefined();
    });
  });

  // ---------------------------------------------------------------------------
  // Keys and Size
  // ---------------------------------------------------------------------------

  describe('keys and size', () => {
    it('returns all keys', async () => {
      await storage.set('key1', 'value1');
      await storage.set('key2', 'value2');

      const keys = await storage.keys();
      expect(keys).toContain('key1');
      expect(keys).toContain('key2');
    });

    it('returns empty array when no keys', async () => {
      const keys = await storage.keys();
      expect(keys).toEqual([]);
    });

    it('calculates bytes used', async () => {
      await storage.set('test', 'value');
      const bytes = await storage.getBytesUsed();

      expect(bytes).toBeGreaterThan(0);
    });

    it('reports size correctly', async () => {
      expect(storage.size).toBe(0);

      await storage.set('key1', 'value1');
      expect(storage.size).toBe(1);

      await storage.set('key2', 'value2');
      expect(storage.size).toBe(2);
    });
  });

  // ---------------------------------------------------------------------------
  // Data Types
  // ---------------------------------------------------------------------------

  describe('data types', () => {
    it('stores and retrieves strings', async () => {
      await storage.set('str', 'hello world');
      const result = await storage.get<string>('str');
      expect(result).toBe('hello world');
    });

    it('stores and retrieves numbers', async () => {
      await storage.set('num', 42);
      const result = await storage.get<number>('num');
      expect(result).toBe(42);
    });

    it('stores and retrieves booleans', async () => {
      await storage.set('bool', true);
      const result = await storage.get<boolean>('bool');
      expect(result).toBe(true);
    });

    it('stores and retrieves objects', async () => {
      const obj = { name: 'test', count: 5, nested: { value: true } };
      await storage.set('obj', obj);
      const result = await storage.get<typeof obj>('obj');
      expect(result).toEqual(obj);
    });

    it('stores and retrieves arrays', async () => {
      const arr = [1, 2, 3, 'four', { five: 5 }];
      await storage.set('arr', arr);
      const result = await storage.get<typeof arr>('arr');
      expect(result).toEqual(arr);
    });

    it('stores and retrieves null', async () => {
      await storage.set('null', null);
      const result = await storage.get<null>('null');
      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Helper Methods
  // ---------------------------------------------------------------------------

  describe('helper methods', () => {
    it('checks if key exists with has()', async () => {
      expect(storage.has('test')).toBe(false);

      await storage.set('test', 'value');
      expect(storage.has('test')).toBe(true);
    });

    it('returns all keys with getKeys()', async () => {
      await storage.set('a', 1);
      await storage.set('b', 2);

      const keys = storage.getKeys();
      expect(keys).toContain('a');
      expect(keys).toContain('b');
    });
  });
});

// -----------------------------------------------------------------------------
// ChromeStorageAdapter Tests (with mocked chrome API)
// -----------------------------------------------------------------------------

describe('ChromeStorageAdapter', () => {
  // These tests use the global chrome mock from tests/setup.ts

  it('can be instantiated', () => {
    const adapter = new ChromeStorageAdapter('local');
    expect(adapter).toBeInstanceOf(ChromeStorageAdapter);
  });

  it('can be instantiated with sync area', () => {
    const adapter = new ChromeStorageAdapter('sync');
    expect(adapter).toBeInstanceOf(ChromeStorageAdapter);
  });
});

// -----------------------------------------------------------------------------
// Storage Keys Constants
// -----------------------------------------------------------------------------

describe('STORAGE_KEYS', () => {
  it('has expected keys', () => {
    expect(STORAGE_KEYS).toHaveProperty('API_KEY');
    expect(STORAGE_KEYS).toHaveProperty('SELECTED_MODEL');
    expect(STORAGE_KEYS).toHaveProperty('TARGET_FRAMEWORK');
    expect(STORAGE_KEYS).toHaveProperty('SETTINGS');
    expect(STORAGE_KEYS).toHaveProperty('LAST_USED');
  });

  it('has correct values', () => {
    expect(STORAGE_KEYS.API_KEY).toBe('apiKey');
    expect(STORAGE_KEYS.SELECTED_MODEL).toBe('selectedModel');
    expect(STORAGE_KEYS.TARGET_FRAMEWORK).toBe('targetFramework');
  });
});

// -----------------------------------------------------------------------------
// Default Settings
// -----------------------------------------------------------------------------

describe('DEFAULT_SETTINGS', () => {
  it('has all required properties', () => {
    expect(DEFAULT_SETTINGS).toHaveProperty('selectedModel');
    expect(DEFAULT_SETTINGS).toHaveProperty('targetFramework');
    expect(DEFAULT_SETTINGS).toHaveProperty('temperature');
    expect(DEFAULT_SETTINGS).toHaveProperty('maxTokens');
    expect(DEFAULT_SETTINGS).toHaveProperty('bypassCache');
    expect(DEFAULT_SETTINGS).toHaveProperty('theme');
    expect(DEFAULT_SETTINGS).toHaveProperty('recentFrameworks');
  });

  it('has sensible defaults', () => {
    expect(DEFAULT_SETTINGS.selectedModel).toBe('openai/gpt-4o-mini');
    expect(DEFAULT_SETTINGS.targetFramework).toBe('React + Tailwind CSS');
    expect(DEFAULT_SETTINGS.temperature).toBe(0.2);
    expect(DEFAULT_SETTINGS.maxTokens).toBe(4096);
    expect(DEFAULT_SETTINGS.bypassCache).toBe(false);
    expect(DEFAULT_SETTINGS.theme).toBe('system');
  });

  it('recentFrameworks is an array', () => {
    expect(Array.isArray(DEFAULT_SETTINGS.recentFrameworks)).toBe(true);
    expect(DEFAULT_SETTINGS.recentFrameworks.length).toBeGreaterThan(0);
  });
});

// -----------------------------------------------------------------------------
// Settings Helpers
// -----------------------------------------------------------------------------

describe('Settings helpers', () => {
  let storage: InMemoryStorageAdapter;

  beforeEach(() => {
    storage = new InMemoryStorageAdapter();
  });

  describe('getSettings', () => {
    it('returns default settings when storage is empty', async () => {
      const settings = await getSettings(storage);

      expect(settings.selectedModel).toBe(DEFAULT_SETTINGS.selectedModel);
      expect(settings.targetFramework).toBe(DEFAULT_SETTINGS.targetFramework);
    });

    it('merges stored settings with defaults', async () => {
      await storage.set(STORAGE_KEYS.SETTINGS, { temperature: 0.5 });

      const settings = await getSettings(storage);

      expect(settings.temperature).toBe(0.5);
      expect(settings.selectedModel).toBe(DEFAULT_SETTINGS.selectedModel);
    });
  });

  describe('saveSettings', () => {
    it('saves settings to storage', async () => {
      await saveSettings(storage, { temperature: 0.8 });

      const settings = await getSettings(storage);
      expect(settings.temperature).toBe(0.8);
    });

    it('merges with existing settings', async () => {
      await saveSettings(storage, { temperature: 0.5 });
      await saveSettings(storage, { bypassCache: true });

      const settings = await getSettings(storage);
      expect(settings.temperature).toBe(0.5);
      expect(settings.bypassCache).toBe(true);
    });

    it('preserves existing settings when partial update', async () => {
      await saveSettings(storage, { temperature: 0.7, maxTokens: 2048 });
      await saveSettings(storage, { temperature: 0.3 });

      const settings = await getSettings(storage);
      expect(settings.temperature).toBe(0.3);
      expect(settings.maxTokens).toBe(2048);
    });
  });
});

// -----------------------------------------------------------------------------
// Edge Cases
// -----------------------------------------------------------------------------

describe('edge cases', () => {
  let storage: InMemoryStorageAdapter;

  beforeEach(() => {
    storage = new InMemoryStorageAdapter();
  });

  it('handles empty string keys', async () => {
    await storage.set('', 'empty key value');
    const result = await storage.get('');
    expect(result).toBe('empty key value');
  });

  it('handles special characters in keys', async () => {
    const specialKey = 'key:with/special.chars[special]';
    await storage.set(specialKey, 'value');
    const result = await storage.get(specialKey);
    expect(result).toBe('value');
  });

  it('handles unicode in values', async () => {
    const unicodeValue = 'Hello 世界 🌍';
    await storage.set('unicode', unicodeValue);
    const result = await storage.get<string>('unicode');
    expect(result).toBe(unicodeValue);
  });

  it('handles large objects', async () => {
    const largeObj: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      largeObj[`key${i}`] = i;
    }

    await storage.set('large', largeObj);
    const result = await storage.get<typeof largeObj>('large');

    expect(Object.keys(result!).length).toBe(1000);
    expect(result?.key500).toBe(500);
  });

  it('handles circular reference safely via JSON serialization', async () => {
    // InMemoryStorageAdapter uses JSON.stringify, which would throw on circular refs
    // This is expected behavior - storage should not receive circular objects
    const obj: Record<string, unknown> = { name: 'test' };
    obj.self = obj; // Circular reference

    await expect(storage.set('circular', obj)).rejects.toThrow();
  });

  it('overwrites existing values', async () => {
    await storage.set('key', 'first');
    await storage.set('key', 'second');
    const result = await storage.get('key');
    expect(result).toBe('second');
  });
});
