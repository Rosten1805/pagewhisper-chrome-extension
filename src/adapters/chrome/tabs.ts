// =============================================================================
// PageWhisper — Chrome Tabs Adapter
//
// Wraps chrome.tabs API for interacting with browser tabs.
// =============================================================================

// -----------------------------------------------------------------------------
// Tab Info
// -----------------------------------------------------------------------------

export interface TabInfo {
  id: number;
  url: string;
  title: string;
  favIconUrl?: string;
  isActive: boolean;
}

// -----------------------------------------------------------------------------
// Tabs Adapter Interface
// -----------------------------------------------------------------------------

export interface ITabsAdapter {
  /**
   * Get the currently active tab
   */
  getActiveTab(): Promise<TabInfo | null>;

  /**
   * Get all tabs in the current window
   */
  getAllTabs(): Promise<TabInfo[]>;

  /**
   * Execute a script in a tab
   */
  executeScript<T>(tabId: number, script: string): Promise<T>;

  /**
   * Send a message to a specific tab's content script
   */
  sendMessageToTab<T>(tabId: number, message: unknown): Promise<T>;

  /**
   * Get the base URL of a tab (for resolving relative URLs)
   */
  getBaseUrl(tabId: number): Promise<string>;

  /**
   * Check if a tab is a valid target for extraction
   */
  isValidTarget(tab: TabInfo): boolean;
}

// -----------------------------------------------------------------------------
// Chrome Tabs Adapter Implementation
// -----------------------------------------------------------------------------

export class ChromeTabsAdapter implements ITabsAdapter {
  async getActiveTab(): Promise<TabInfo | null> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.id) return null;

    return {
      id: tab.id,
      url: tab.url ?? '',
      title: tab.title ?? '',
      favIconUrl: tab.favIconUrl,
      isActive: true,
    };
  }

  async getAllTabs(): Promise<TabInfo[]> {
    const tabs = await chrome.tabs.query({ currentWindow: true });

    return tabs.map((tab) => ({
      id: tab.id!,
      url: tab.url ?? '',
      title: tab.title ?? '',
      favIconUrl: tab.favIconUrl,
      isActive: tab.active,
    }));
  }

  async executeScript<T>(tabId: number, script: string): Promise<T> {
    // Create a function from the script string and execute it
    // Using Function constructor is safer than eval for this use case
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (code: string) => {
        const fn = new Function(code);
        return fn();
      },
      args: [script],
    });

    if (!results?.[0]?.result) {
      throw new Error('Script execution returned no result');
    }

    return results[0].result as T;
  }

  async sendMessageToTab<T>(tabId: number, message: unknown): Promise<T> {
    const response = await chrome.tabs.sendMessage(tabId, message);
    return response as T;
  }

  async getBaseUrl(tabId: number): Promise<string> {
    const tab = await chrome.tabs.get(tabId);
    return tab.url ?? '';
  }

  isValidTarget(tab: TabInfo): boolean {
    // Cannot extract from Chrome internal pages
    if (tab.url.startsWith('chrome://')) return false;
    if (tab.url.startsWith('chrome-extension://')) return false;
    if (tab.url.startsWith('about:')) return false;
    if (tab.url.startsWith('edge://')) return false;
    if (tab.url.startsWith('brave://')) return false;

    // Must have a valid URL
    try {
      new URL(tab.url);
      return true;
    } catch {
      return false;
    }
  }
}

// -----------------------------------------------------------------------------
// Restricted URLs that cannot be accessed
// -----------------------------------------------------------------------------

export const RESTRICTED_PROTOCOLS = [
  'chrome:',
  'chrome-extension:',
  'about:',
  'edge:',
  'brave:',
  'vivaldi:',
  'opera:',
  'file:',
  'chrome-search:',
  'devtools:',
] as const;

export function isRestrictedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return RESTRICTED_PROTOCOLS.some(
      (proto) => parsed.protocol === proto || url.startsWith(proto),
    );
  } catch {
    return true;
  }
}
