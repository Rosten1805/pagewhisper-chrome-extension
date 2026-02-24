// =============================================================================
// PageWhisper — Chrome Adapters Index
//
// Re-exports all Chrome adapter implementations.
// =============================================================================

// Storage
export {
  ChromeStorageAdapter,
  InMemoryStorageAdapter,
  STORAGE_KEYS,
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
} from './storage';
export type { ExtensionSettings } from './storage';

// Messaging
export {
  ChromeMessagingAdapter,
  ContentScriptMessaging,
  generateCorrelationId,
} from './messaging';
export type {
  MessageType,
  MessagePayloads,
  MessageResponses,
  Message,
  IMessagingAdapter,
} from './messaging';

// Tabs
export {
  ChromeTabsAdapter,
  RESTRICTED_PROTOCOLS,
  isRestrictedUrl,
} from './tabs';
export type {
  TabInfo,
  ITabsAdapter,
} from './tabs';
