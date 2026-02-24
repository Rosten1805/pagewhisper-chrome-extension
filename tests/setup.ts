// =============================================================================
// PageWhisper — Test Setup
//
// Global test configuration for vitest.
// =============================================================================

import { beforeAll, afterAll, vi } from 'vitest';
import '@testing-library/jest-dom';

// Mock Chrome APIs for tests
const mockChromeStorage: Record<string, unknown> = {};

beforeAll(() => {
  // Mock chrome.storage.local
  globalThis.chrome = {
    storage: {
      local: {
        get: vi.fn(async (key?: string) => {
          if (!key) return { ...mockChromeStorage };
          return { [key]: mockChromeStorage[key] };
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(mockChromeStorage, items);
        }),
        remove: vi.fn(async (key: string) => {
          delete mockChromeStorage[key];
        }),
        clear: vi.fn(async () => {
          Object.keys(mockChromeStorage).forEach(k => delete mockChromeStorage[k]);
        }),
        getBytesInUse: vi.fn(async () => JSON.stringify(mockChromeStorage).length),
      },
    },
    runtime: {
      sendMessage: vi.fn(),
      onMessage: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    },
    tabs: {
      query: vi.fn(),
      sendMessage: vi.fn(),
    },
  } as unknown as typeof chrome;
});

afterAll(() => {
  vi.clearAllMocks();
});
