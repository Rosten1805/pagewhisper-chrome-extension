// =============================================================================
// PageWhisper — Service Worker (Background Script)
//
// MV3 service worker that handles:
//   - Message routing between popup, content script, and AI
//   - Settings management
//   - Cache operations
//   - Flow orchestration
//
// Service workers are ephemeral in MV3 - all state must be persisted to storage.
// =============================================================================

import {
  ChromeStorageAdapter,
  InMemoryStorageAdapter,
  ChromeTabsAdapter,
  STORAGE_KEYS,
  DEFAULT_SETTINGS,
  type ExtensionSettings,
} from '../adapters/chrome';

import { createFlowController, FlowController, FlowExecutionError } from '../flow/FlowController';
import type { FlowState, FlowResult, FlowRunRequest } from '../flow/types';
import type { SerializedNode, FrameworkSignals } from '../core/types';
import type { AIResponse, CacheStats, ProviderHealthCheck } from '../ai/types';
import type { Message, MessageType, MessagePayloads, MessageResponses } from '../adapters/chrome/messaging';

// -----------------------------------------------------------------------------
// Globals (re-initialized on each wake)
// -----------------------------------------------------------------------------

let storage: ChromeStorageAdapter;
let tabsAdapter: ChromeTabsAdapter;
let activeFlow: FlowController | null = null;

// -----------------------------------------------------------------------------
// Initialization
// -----------------------------------------------------------------------------

function init(): void {
  storage = new ChromeStorageAdapter('local');
  tabsAdapter = new ChromeTabsAdapter();

  // Listen for messages
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message as Message<MessageType>, sender)
      .then(sendResponse)
      .catch((err) => {
        console.error('[ServiceWorker] Error:', err);
        sendResponse({ error: err.message });
      });
    return true; // Keep channel open for async response
  });

  // Listen for tab updates (to inject content script if needed)
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'complete') {
      // Content script is auto-injected via manifest, no action needed
    }
  });

  // Cleanup on idle
  if (chrome.runtime.onSuspend) {
    chrome.runtime.onSuspend.addListener(() => {
      activeFlow = null;
    });
  }

  console.log('[PageWhisper] Service worker initialized');
}

// -----------------------------------------------------------------------------
// Message Handler
// -----------------------------------------------------------------------------

async function handleMessage(
  message: Message<MessageType>,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  console.log('[ServiceWorker] Message:', message.type);

  switch (message.type) {
    // Flow control
    case 'FLOW_START':
      return handleFlowStart(message.payload as FlowRunRequest, sender);

    case 'FLOW_CANCEL':
      return handleFlowCancel();

    // Settings
    case 'GET_SETTINGS':
      return handleGetSettings();

    case 'SAVE_SETTINGS':
      return handleSaveSettings(message.payload as Partial<ExtensionSettings>);

    case 'TEST_API_KEY':
      return handleTestApiKey(message.payload as { modelId?: string });

    // Cache
    case 'GET_CACHE_STATS':
      return handleGetCacheStats();

    case 'CLEAR_CACHE':
      return handleClearCache();

    // Extraction (forwarded to content script)
    case 'EXTRACT_ELEMENT':
      return handleExtractElement(message.payload as MessagePayloads['EXTRACT_ELEMENT']);

    case 'START_SELECTION':
      return handleStartSelection();

    case 'STOP_SELECTION':
      return handleStopSelection();

    case 'HIGHLIGHT_ELEMENT':
      return handleHighlightElement(message.payload as MessagePayloads['HIGHLIGHT_ELEMENT']);

    case 'CLEAR_HIGHLIGHT':
      return handleClearHighlight();

    case 'GET_FRAMEWORK_SIGNALS':
      return handleGetFrameworkSignals();

    // Element selection from content script - broadcast to popup
    case 'ELEMENT_SELECTED':
      return handleElementSelected(message.payload as { selector: string });

    default:
      throw new Error(`Unknown message type: ${message.type}`);
  }
}

// -----------------------------------------------------------------------------
// Flow Handlers
// -----------------------------------------------------------------------------

async function handleFlowStart(
  request: FlowRunRequest,
  sender: chrome.runtime.MessageSender,
): Promise<{ success: boolean; result?: FlowResult; error?: unknown }> {
  console.log('[ServiceWorker] handleFlowStart called with request:', request);

  try {
    const settings = await getSettings();
    console.log('[ServiceWorker] Settings loaded, apiKey exists:', !!settings.apiKey);

    if (!settings.apiKey) {
      return {
        success: false,
        error: {
          code: 'NO_API_KEY',
          userMessage: 'No API key configured. Please add your OpenRouter API key in settings.',
          technicalMessage: 'API key is missing',
          detail: null,
          recovery: 'OPEN_SETTINGS',
        },
      };
    }

    // Create flow controller
    // Use ChromeStorageAdapter for persistent cache (survives service worker restarts)
    activeFlow = createFlowController({
      storage: storage, // Use persistent ChromeStorageAdapter for cache
      resolveApiKey: async () => {
        const s = await getSettings();
        return s.apiKey;
      },
      settings: {
        modelId: settings.selectedModel,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        bypassCache: settings.bypassCache,
      },
      fallbackModels: DEFAULT_FALLBACK_MODELS,
      baseUrl: request.baseUrl,
      onStateChange: (state: FlowState) => {
        // Forward state updates to popup
        broadcastStateUpdate(state);
      },
    });

    console.log('[ServiceWorker] Running flow...');
    const result = await activeFlow.run(request);
    console.log('[ServiceWorker] Flow completed:', result);

    activeFlow = null;

    return { success: true, result };

  } catch (error) {
    activeFlow = null;
    console.error('[ServiceWorker] Flow error:', error);

    if (error instanceof FlowExecutionError) {
      return {
        success: false,
        error: error.flowError,
      };
    }

    // Handle generic errors
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      error: {
        code: 'FLOW_ERROR',
        userMessage: errorMessage,
        technicalMessage: errorMessage,
        detail: null,
        recovery: 'RETRY_SAME',
      },
    };
  }
}

async function handleFlowCancel(): Promise<{ success: boolean }> {
  if (activeFlow) {
    activeFlow.cancel();
    activeFlow = null;
  }
  return { success: true };
}

// -----------------------------------------------------------------------------
// Settings Handlers
// -----------------------------------------------------------------------------

async function handleGetSettings(): Promise<ExtensionSettings> {
  return getSettings();
}

async function handleSaveSettings(
  settings: Partial<ExtensionSettings>,
): Promise<{ success: boolean }> {
  const current = await getSettings();
  const updated = { ...current, ...settings };
  await storage.set(STORAGE_KEYS.SETTINGS, updated);
  return { success: true };
}

async function handleTestApiKey(
  payload: { modelId?: string },
): Promise<ProviderHealthCheck> {
  const settings = await getSettings();

  if (!settings.apiKey) {
    return {
      available: false,
      errorMessage: 'No API key configured',
      latencyMs: 0,
      providerId: 'openrouter',
      checkedAt: Date.now(),
    };
  }

  // Import dynamically to avoid circular deps
  const { createOrchestrator } = await import('../ai/AIOrchestrator');
  const { InMemoryStorageAdapter } = await import('../adapters/chrome/storage');

  const orchestrator = createOrchestrator(
    new InMemoryStorageAdapter(),
    async () => settings.apiKey,
  );

  return orchestrator.testProvider(payload.modelId ?? settings.selectedModel);
}

// -----------------------------------------------------------------------------
// Cache Handlers
// -----------------------------------------------------------------------------

async function handleGetCacheStats(): Promise<CacheStats> {
  const { CacheManager } = await import('../ai/cache/CacheManager');
  const cache = new CacheManager(storage);
  return cache.getStats();
}

async function handleClearCache(): Promise<{ success: boolean }> {
  const { CacheManager } = await import('../ai/cache/CacheManager');
  const cache = new CacheManager(storage);
  await cache.clear();
  return { success: true };
}

// -----------------------------------------------------------------------------
// Content Script Forwarding
// -----------------------------------------------------------------------------

async function handleExtractElement(
  payload: MessagePayloads['EXTRACT_ELEMENT'],
): Promise<{ serializedNode: SerializedNode; selector: string }> {
  const tab = await tabsAdapter.getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }

  return tabsAdapter.sendMessageToTab(tab.id, {
    type: 'EXTRACT_ELEMENT',
    payload,
  });
}

async function handleStartSelection(): Promise<{ success: boolean }> {
  const tab = await tabsAdapter.getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }

  return tabsAdapter.sendMessageToTab(tab.id, {
    type: 'START_SELECTION',
    payload: undefined,
  });
}

async function handleStopSelection(): Promise<{ success: boolean }> {
  const tab = await tabsAdapter.getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }

  return tabsAdapter.sendMessageToTab(tab.id, {
    type: 'STOP_SELECTION',
    payload: undefined,
  });
}

async function handleHighlightElement(
  payload: MessagePayloads['HIGHLIGHT_ELEMENT'],
): Promise<{ success: boolean }> {
  const tab = await tabsAdapter.getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }

  return tabsAdapter.sendMessageToTab(tab.id, {
    type: 'HIGHLIGHT_ELEMENT',
    payload,
  });
}

async function handleClearHighlight(): Promise<{ success: boolean }> {
  const tab = await tabsAdapter.getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }

  return tabsAdapter.sendMessageToTab(tab.id, {
    type: 'CLEAR_HIGHLIGHT',
    payload: undefined,
  });
}

async function handleGetFrameworkSignals(): Promise<FrameworkSignals> {
  const tab = await tabsAdapter.getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }

  return tabsAdapter.sendMessageToTab(tab.id, {
    type: 'GET_FRAMEWORK_SIGNALS',
    payload: undefined,
  });
}

function handleElementSelected(payload: { selector: string }): { success: boolean } {
  console.log('[ServiceWorker] ELEMENT_SELECTED received:', payload);

  // Broadcast to popup - it's listening for ELEMENT_SELECTED
  chrome.runtime.sendMessage({
    type: 'ELEMENT_SELECTED',
    payload,
  }).then(() => {
    console.log('[ServiceWorker] ELEMENT_SELECTED broadcasted successfully');
  }).catch((err) => {
    console.log('[ServiceWorker] ELEMENT_SELECTED broadcast failed:', err);
    // Popup might be closed, ignore
  });

  return { success: true };
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

async function getSettings(): Promise<ExtensionSettings> {
  const stored = await storage.get<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

function broadcastStateUpdate(state: FlowState): void {
  // Broadcast to any connected popups
  chrome.runtime.sendMessage({
    type: 'FLOW_STATE_UPDATE',
    payload: state,
  }).catch(() => {
    // Popup might be closed, ignore
  });
}

// -----------------------------------------------------------------------------
// Fallback Models
// -----------------------------------------------------------------------------

const DEFAULT_FALLBACK_MODELS = [
  'openai/gpt-4o-mini',
  'anthropic/claude-sonnet-4-6',
  'google/gemini-flash-1.5',
];

// -----------------------------------------------------------------------------
// Initialize
// -----------------------------------------------------------------------------

init();
