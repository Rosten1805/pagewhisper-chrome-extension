// =============================================================================
// PageWhisper — User Feedback Module
//
// Manages user feedback prompts and rating requests.
// Shows a prompt after N successful conversions to encourage ratings.
// =============================================================================

import type { IStorageAdapter } from '../ai/cache/IStorageAdapter';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface FeedbackState {
  successfulConversions: number;
  lastPromptVersion: string;
  hasRated: boolean;
  hasDismissed: boolean;
  dismissedAt: number | null;
}

export interface FeedbackConfig {
  conversionsBeforePrompt: number;
  cooldownDaysAfterDismiss: number;
  promptVersion: string;
}

// -----------------------------------------------------------------------------
// Constants
// -----------------------------------------------------------------------------

const STORAGE_KEY = 'pw:feedback';
const CHROME_WEB_STORE_URL = 'https://chrome.google.com/webstore/detail/pagewhisper/REVIEW_ID/reviews';

const DEFAULT_CONFIG: FeedbackConfig = {
  conversionsBeforePrompt: 5,
  cooldownDaysAfterDismiss: 30,
  promptVersion: '1.0',
};

const DEFAULT_STATE: FeedbackState = {
  successfulConversions: 0,
  lastPromptVersion: '0',
  hasRated: false,
  hasDismissed: false,
  dismissedAt: null,
};

// -----------------------------------------------------------------------------
// Feedback Manager
// -----------------------------------------------------------------------------

export class FeedbackManager {
  private state: FeedbackState;
  private config: FeedbackConfig;

  constructor(
    private storage: IStorageAdapter,
    config: Partial<FeedbackConfig> = {},
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.state = { ...DEFAULT_STATE };
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  async init(): Promise<void> {
    const saved = await this.storage.get<Partial<FeedbackState>>(STORAGE_KEY);
    if (saved) {
      this.state = { ...DEFAULT_STATE, ...saved };
    }
  }

  // ---------------------------------------------------------------------------
  // State Management
  // ---------------------------------------------------------------------------

  getState(): FeedbackState {
    return { ...this.state };
  }

  /**
   * Records a successful conversion. Returns true if we should show a prompt.
   */
  async recordSuccess(): Promise<boolean> {
    this.state.successfulConversions++;
    await this.saveState();

    return this.shouldShowPrompt();
  }

  /**
   * Checks if we should show a feedback prompt.
   */
  shouldShowPrompt(): boolean {
    // Don't prompt if already rated
    if (this.state.hasRated) return false;

    // Don't prompt if recently dismissed (within cooldown period)
    if (this.state.hasDismissed && this.state.dismissedAt) {
      const cooldownMs = this.config.cooldownDaysAfterDismiss * 24 * 60 * 60 * 1000;
      if (Date.now() - this.state.dismissedAt < cooldownMs) {
        return false;
      }
    }

    // Check if we've hit the threshold
    return this.state.successfulConversions >= this.config.conversionsBeforePrompt;
  }

  /**
   * Marks that the user has rated the extension.
   */
  async markAsRated(): Promise<void> {
    this.state.hasRated = true;
    await this.saveState();
  }

  /**
   * Marks that the user has dismissed the prompt.
   */
  async markAsDismissed(): Promise<void> {
    this.state.hasDismissed = true;
    this.state.dismissedAt = Date.now();
    await this.saveState();
  }

  /**
   * Resets the feedback state (for testing).
   */
  async reset(): Promise<void> {
    this.state = { ...DEFAULT_STATE };
    await this.saveState();
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  /**
   * Opens the Chrome Web Store review page.
   */
  openReviewPage(): void {
    // The actual URL will be updated after CWS publication
    chrome.tabs.create({ url: CHROME_WEB_STORE_URL });
  }

  /**
   * Gets the conversion count for display.
   */
  getConversionCount(): number {
    return this.state.successfulConversions;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  private async saveState(): Promise<void> {
    await this.storage.set(STORAGE_KEY, this.state);
  }
}

// -----------------------------------------------------------------------------
// Singleton
// -----------------------------------------------------------------------------

let instance: FeedbackManager | null = null;

export function getFeedbackManager(storage: IStorageAdapter): FeedbackManager {
  if (!instance) {
    instance = new FeedbackManager(storage);
  }
  return instance;
}

export function resetFeedbackManager(): void {
  instance = null;
}
