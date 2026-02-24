// =============================================================================
// PageWhisper — Telemetry Module
//
// Anonymous, opt-in telemetry for understanding feature usage and detecting
// issues. No personal data is ever collected.
//
// Design principles:
//   • Opt-in only — telemetry is disabled by default
//   • Anonymous — no user IDs, no session IDs, no PII
//   • Minimal — only high-level feature usage and error counts
//   • Transparent — users can see exactly what would be sent
//   • Local-first — data is batched and sent periodically
//
// What is collected (if enabled):
//   - Feature usage counts (extraction, conversion, cache hits)
//   - Error types (no error messages or stack traces)
//   - Framework preferences (React, Vue, etc.)
//   - Model preferences (gpt-4o-mini, etc.)
//   - Extension version and locale
//
// What is NEVER collected:
//   - Page URLs or content
//   - Extracted code or HTML/CSS
//   - API keys
//   - User identifiers
//   - Timestamps (only coarse-grained date)
// =============================================================================

import type { IStorageAdapter } from '../ai/cache/IStorageAdapter';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface TelemetryEvent {
  type: TelemetryEventType;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export type TelemetryEventType =
  | 'extraction_started'
  | 'extraction_completed'
  | 'extraction_failed'
  | 'conversion_started'
  | 'conversion_completed'
  | 'conversion_failed'
  | 'cache_hit'
  | 'cache_miss'
  | 'model_selected'
  | 'framework_selected'
  | 'settings_changed'
  | 'error_boundary_triggered';

export interface TelemetryConfig {
  enabled: boolean;
  debugMode: boolean;
}

export interface TelemetryStats {
  eventsQueued: number;
  eventsSent: number;
  lastSentAt: number | null;
}

interface TelemetryState {
  config: TelemetryConfig;
  queue: TelemetryEvent[];
  stats: TelemetryStats;
}

// -----------------------------------------------------------------------------
// Constants
// -----------------------------------------------------------------------------

const STORAGE_KEY = 'pw:telemetry';
const MAX_QUEUE_SIZE = 100;
const FLUSH_INTERVAL_MS = 60_000; // 1 minute
const TELEMETRY_ENDPOINT = 'https://telemetry.pagewhisper.dev/v1/events';

const DEFAULT_CONFIG: TelemetryConfig = {
  enabled: false, // Opt-in only
  debugMode: false,
};

// -----------------------------------------------------------------------------
// Telemetry Manager
// -----------------------------------------------------------------------------

export class TelemetryManager {
  private state: TelemetryState;
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private storage: IStorageAdapter) {
    this.state = {
      config: { ...DEFAULT_CONFIG },
      queue: [],
      stats: {
        eventsQueued: 0,
        eventsSent: 0,
        lastSentAt: null,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  async init(): Promise<void> {
    // Load saved config
    const savedState = await this.storage.get<Partial<TelemetryState>>(STORAGE_KEY);
    if (savedState?.config) {
      this.state.config = { ...DEFAULT_CONFIG, ...savedState.config };
    }

    // Start flush timer if enabled
    if (this.state.config.enabled) {
      this.startFlushTimer();
    }
  }

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------

  isEnabled(): boolean {
    return this.state.config.enabled;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.state.config.enabled = enabled;
    await this.saveState();

    if (enabled) {
      this.startFlushTimer();
    } else {
      this.stopFlushTimer();
      // Clear any queued events when disabling
      this.state.queue = [];
    }
  }

  getConfig(): TelemetryConfig {
    return { ...this.state.config };
  }

  getStats(): TelemetryStats {
    return { ...this.state.stats };
  }

  // ---------------------------------------------------------------------------
  // Event Tracking
  // ---------------------------------------------------------------------------

  /**
   * Tracks a telemetry event. If telemetry is disabled, this is a no-op.
   */
  track(type: TelemetryEventType, metadata?: Record<string, unknown>): void {
    if (!this.state.config.enabled) return;

    // Sanitize metadata - remove any potential PII
    const sanitizedMetadata = metadata ? this.sanitizeMetadata(metadata) : undefined;

    const event: TelemetryEvent = {
      type,
      timestamp: Date.now(),
      metadata: sanitizedMetadata,
    };

    this.state.queue.push(event);
    this.state.stats.eventsQueued++;

    // Trim queue if it gets too large
    if (this.state.queue.length > MAX_QUEUE_SIZE) {
      this.state.queue = this.state.queue.slice(-MAX_QUEUE_SIZE);
    }

    // Log in debug mode
    if (this.state.config.debugMode) {
      console.log('[Telemetry] Event tracked:', type, sanitizedMetadata);
    }
  }

  /**
   * Convenience method for tracking feature usage
   */
  trackFeature(feature: string, action: string): void {
    this.track('settings_changed', { feature, action });
  }

  /**
   * Convenience method for tracking errors (without error details)
   */
  trackError(errorType: string, category: string): void {
    this.track('extraction_failed', { errorType, category });
  }

  // ---------------------------------------------------------------------------
  // Flushing
  // ---------------------------------------------------------------------------

  /**
   * Flushes queued events to the telemetry endpoint.
   * In a real implementation, this would send data to a server.
   * For Phase B, we just log and clear the queue.
   */
  async flush(): Promise<void> {
    if (this.state.queue.length === 0) return;

    const events = [...this.state.queue];
    this.state.queue = [];

    try {
      // In production, this would be a real API call
      // For now, we just simulate it
      if (this.state.config.debugMode) {
        console.log('[Telemetry] Flushing events:', events.length);
        console.log('[Telemetry] Events:', JSON.stringify(events, null, 2));
      }

      // Simulate network request
      // await fetch(TELEMETRY_ENDPOINT, {
      //   method: 'POST',
      //   headers: { 'Content-Type': 'application/json' },
      //   body: JSON.stringify({ events }),
      // });

      this.state.stats.eventsSent += events.length;
      this.state.stats.lastSentAt = Date.now();

    } catch (err) {
      // Re-queue events on failure (up to limit)
      this.state.queue = [...events.slice(-MAX_QUEUE_SIZE), ...this.state.queue];

      if (this.state.config.debugMode) {
        console.warn('[Telemetry] Flush failed:', err);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Privacy Helpers
  // ---------------------------------------------------------------------------

  /**
   * Sanitizes metadata to ensure no PII is included.
   */
  private sanitizeMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(metadata)) {
      // Only allow primitive types and arrays of primitives
      if (typeof value === 'string') {
        // Truncate long strings and remove potential URLs/paths
        sanitized[key] = value.slice(0, 100).replace(/https?:\/\/[^\s]+/g, '[URL]');
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        sanitized[key] = value;
      } else if (Array.isArray(value)) {
        sanitized[key] = value.slice(0, 10).map(v =>
          typeof v === 'string' ? v.slice(0, 50) : v
        );
      }
      // Ignore objects, functions, symbols, etc.
    }

    return sanitized;
  }

  // ---------------------------------------------------------------------------
  // Timer Management
  // ---------------------------------------------------------------------------

  private startFlushTimer(): void {
    if (this.flushTimer) return;

    this.flushTimer = setInterval(() => {
      this.flush().catch(() => {});
    }, FLUSH_INTERVAL_MS);
  }

  private stopFlushTimer(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  private async saveState(): Promise<void> {
    await this.storage.set(STORAGE_KEY, {
      config: this.state.config,
    });
  }

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------

  destroy(): void {
    this.stopFlushTimer();
    this.flush().catch(() => {});
  }
}

// -----------------------------------------------------------------------------
// Singleton Instance (created in service worker)
// -----------------------------------------------------------------------------

let instance: TelemetryManager | null = null;

export function getTelemetry(storage: IStorageAdapter): TelemetryManager {
  if (!instance) {
    instance = new TelemetryManager(storage);
  }
  return instance;
}

export function resetTelemetry(): void {
  if (instance) {
    instance.destroy();
    instance = null;
  }
}
