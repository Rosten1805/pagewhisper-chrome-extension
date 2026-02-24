// =============================================================================
// PageWhisper — Chrome Messaging Adapter
//
// Typed message passing between popup, content script, and service worker.
// Uses chrome.runtime.sendMessage and chrome.runtime.onMessage.
//
// Message flow:
//   Popup → Service Worker → Content Script (and back)
// =============================================================================

import type {
  FlowState,
  FlowResult,
  FlowError,
  FlowRunRequest,
} from '../../flow/types';
import type { SerializedNode, FrameworkSignals } from '../../core/types';
import type { AIResponse, CacheStats, ProviderHealthCheck } from '../../ai/types';
import type { ExtensionSettings } from './storage';

// -----------------------------------------------------------------------------
// Message Types
// -----------------------------------------------------------------------------

export type MessageType =
  // Flow control
  | 'FLOW_START'
  | 'FLOW_STATE_UPDATE'
  | 'FLOW_RESULT'
  | 'FLOW_ERROR'
  | 'FLOW_CANCEL'
  // Extraction
  | 'EXTRACT_ELEMENT'
  | 'EXTRACT_RESULT'
  | 'START_SELECTION'
  | 'STOP_SELECTION'
  | 'ELEMENT_SELECTED'
  | 'HIGHLIGHT_ELEMENT'
  | 'CLEAR_HIGHLIGHT'
  | 'GET_FRAMEWORK_SIGNALS'
  // Settings
  | 'GET_SETTINGS'
  | 'SAVE_SETTINGS'
  | 'TEST_API_KEY'
  // Cache
  | 'GET_CACHE_STATS'
  | 'CLEAR_CACHE'
  // AI
  | 'AI_CONVERT'
  | 'AI_CONVERT_RESULT';

// -----------------------------------------------------------------------------
// Message Payloads
// -----------------------------------------------------------------------------

export interface MessagePayloads {
  // Flow control
  FLOW_START: FlowRunRequest;
  FLOW_STATE_UPDATE: FlowState;
  FLOW_RESULT: FlowResult;
  FLOW_ERROR: FlowError;
  FLOW_CANCEL: undefined;

  // Extraction
  EXTRACT_ELEMENT: { selector: string; maxDepth?: number };
  EXTRACT_RESULT: { serializedNode: SerializedNode; selector: string };
  START_SELECTION: undefined;
  STOP_SELECTION: undefined;
  ELEMENT_SELECTED: { selector: string };
  HIGHLIGHT_ELEMENT: { selector: string; scrollTo?: boolean };
  CLEAR_HIGHLIGHT: undefined;
  GET_FRAMEWORK_SIGNALS: undefined;

  // Settings
  GET_SETTINGS: undefined;
  SAVE_SETTINGS: Partial<ExtensionSettings>;
  TEST_API_KEY: { modelId?: string };

  // Cache
  GET_CACHE_STATS: undefined;
  CLEAR_CACHE: undefined;

  // AI
  AI_CONVERT: FlowRunRequest;
  AI_CONVERT_RESULT: { response: AIResponse; fromCache: boolean };
}

export interface MessageResponses {
  FLOW_START: { success: boolean };
  FLOW_STATE_UPDATE: undefined;
  FLOW_RESULT: undefined;
  FLOW_ERROR: undefined;
  FLOW_CANCEL: { success: boolean };

  EXTRACT_ELEMENT: { serializedNode: SerializedNode } | { error: string };
  EXTRACT_RESULT: undefined;
  START_SELECTION: { success: boolean };
  STOP_SELECTION: { success: boolean };
  ELEMENT_SELECTED: undefined;
  HIGHLIGHT_ELEMENT: { success: boolean };
  CLEAR_HIGHLIGHT: { success: boolean };
  GET_FRAMEWORK_SIGNALS: FrameworkSignals;

  GET_SETTINGS: ExtensionSettings;
  SAVE_SETTINGS: { success: boolean };
  TEST_API_KEY: ProviderHealthCheck;

  GET_CACHE_STATS: CacheStats;
  CLEAR_CACHE: { success: boolean };

  AI_CONVERT: { response: AIResponse; fromCache: boolean } | { error: FlowError };
  AI_CONVERT_RESULT: undefined;
}

// -----------------------------------------------------------------------------
// Message type
// -----------------------------------------------------------------------------

export interface Message<T extends MessageType> {
  type: T;
  payload: MessagePayloads[T];
  timestamp: number;
  correlationId?: string;
}

// -----------------------------------------------------------------------------
// Messaging Adapter Interface
// -----------------------------------------------------------------------------

export interface IMessagingAdapter {
  /**
   * Send a message and wait for a response
   */
  send<T extends MessageType>(
    type: T,
    payload: MessagePayloads[T],
  ): Promise<MessageResponses[T]>;

  /**
   * Register a handler for a message type
   */
  on<T extends MessageType>(
    type: T,
    handler: (
      payload: MessagePayloads[T],
      sender: chrome.runtime.MessageSender,
    ) => Promise<MessageResponses[T]> | MessageResponses[T],
  ): () => void;

  /**
   * Send a one-way message (no response expected)
   */
  emit<T extends MessageType>(type: T, payload: MessagePayloads[T]): void;
}

// -----------------------------------------------------------------------------
// Chrome Messaging Adapter Implementation
// -----------------------------------------------------------------------------

export class ChromeMessagingAdapter implements IMessagingAdapter {
  private handlers: Map<MessageType, (payload: unknown, sender: chrome.runtime.MessageSender) => unknown> = new Map();

  constructor() {
    // Set up the message listener once
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender)
        .then(sendResponse)
        .catch((err) => {
          console.error('[MessagingAdapter] Handler error:', err);
          sendResponse({ error: err.message });
        });
      // Return true to indicate async response
      return true;
    });
  }

  async send<T extends MessageType>(
    type: T,
    payload: MessagePayloads[T],
  ): Promise<MessageResponses[T]> {
    const message: Message<T> = {
      type,
      payload,
      timestamp: Date.now(),
    };

    const response = await chrome.runtime.sendMessage(message);

    if (response?.error) {
      throw new Error(response.error);
    }

    return response as MessageResponses[T];
  }

  on<T extends MessageType>(
    type: T,
    handler: (
      payload: MessagePayloads[T],
      sender: chrome.runtime.MessageSender,
    ) => Promise<MessageResponses[T]> | MessageResponses[T],
  ): () => void {
    this.handlers.set(type, handler as (payload: unknown, sender: chrome.runtime.MessageSender) => unknown);

    // Return unsubscribe function
    return () => {
      this.handlers.delete(type);
    };
  }

  emit<T extends MessageType>(type: T, payload: MessagePayloads[T]): void {
    const message: Message<T> = {
      type,
      payload,
      timestamp: Date.now(),
    };

    // Fire and forget
    chrome.runtime.sendMessage(message).catch((err) => {
      console.warn('[MessagingAdapter] Emit failed:', err);
    });
  }

  private async handleMessage(
    message: Message<MessageType>,
    sender: chrome.runtime.MessageSender,
  ): Promise<unknown> {
    const handler = this.handlers.get(message.type);

    if (!handler) {
      console.warn(`[MessagingAdapter] No handler for message type: ${message.type}`);
      return undefined;
    }

    return handler(message.payload, sender);
  }
}

// -----------------------------------------------------------------------------
// Content Script Messaging (simpler, for use in content scripts)
// -----------------------------------------------------------------------------

export class ContentScriptMessaging {
  /**
   * Send a message to the service worker
   */
  static async send<T extends MessageType>(
    type: T,
    payload: MessagePayloads[T],
  ): Promise<MessageResponses[T]> {
    const message: Message<T> = {
      type,
      payload,
      timestamp: Date.now(),
    };

    const response = await chrome.runtime.sendMessage(message);

    if (response?.error) {
      // Handle error object or string
      const errorObj = response.error;
      let errorMessage: string;

      if (typeof errorObj === 'string') {
        errorMessage = errorObj;
      } else if (errorObj && typeof errorObj === 'object') {
        // Extract message from FlowError or similar object
        errorMessage = errorObj.userMessage || errorObj.technicalMessage || errorObj.message || JSON.stringify(errorObj);
      } else {
        errorMessage = String(errorObj);
      }

      const error = new Error(errorMessage);
      // Attach the full error object for reference
      (error as Error & { detail: unknown }).detail = errorObj;
      throw error;
    }

    return response as MessageResponses[T];
  }

  /**
   * Listen for messages from the service worker
   */
  static on<T extends MessageType>(
    type: T,
    handler: (payload: MessagePayloads[T]) => void | Promise<void>,
  ): () => void {
    const listener = (message: Message<MessageType>) => {
      console.log('[ContentScriptMessaging] Received message:', message.type, 'expected:', type);
      if (message.type === type) {
        console.log('[ContentScriptMessaging] Match! Calling handler');
        handler(message.payload as MessagePayloads[T]);
      }
    };

    chrome.runtime.onMessage.addListener(listener);

    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }
}

// -----------------------------------------------------------------------------
// Helper to generate correlation IDs
// -----------------------------------------------------------------------------

export function generateCorrelationId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}
