// =============================================================================
// PageWhisper — Retry Policy
//
// Exponential backoff with full jitter and an optional per-attempt callback.
//
// Algorithm (based on AWS "Full Jitter" strategy):
//   cap   = min(maxDelayMs, baseDelayMs * backoffFactor ^ attempt)
//   delay = random(0, cap) + random(0, jitterMs)
//
// Full jitter is preferred over "equal jitter" because it reduces load
// concentration on the server when many clients hit the same rate limit.
//
// Reference: https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
//
// This module is a pure function — no class, no state, no Chrome APIs.
// Runs identically in: Chrome extension, Node.js, Deno, tests.
// =============================================================================

import type { RetryConfig } from '../types';
import { isRetryableError, AIRateLimitError } from '../errors';

// -----------------------------------------------------------------------------
// Default configuration
// -----------------------------------------------------------------------------

export const DEFAULT_RETRY_CONFIG: Readonly<RetryConfig> = {
  maxAttempts:   3,
  baseDelayMs:   1_000,
  backoffFactor: 2,
  maxDelayMs:    30_000,
  jitterMs:      300,
};

// -----------------------------------------------------------------------------
// Retry context — passed to the onRetry callback
// -----------------------------------------------------------------------------

export interface RetryContext {
  /** Attempt number that just failed (1-based) */
  attempt: number;

  /** Total attempts allowed (from config) */
  maxAttempts: number;

  /** The error that caused this retry */
  error: Error;

  /** Calculated delay before the next attempt (ms) */
  delayMs: number;

  /** True if this was the last allowed attempt */
  isLastAttempt: boolean;
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Executes `fn` with exponential backoff retries.
 *
 * @param fn       - The async operation to retry
 * @param config   - Retry parameters (uses DEFAULT_RETRY_CONFIG as fallback)
 * @param onRetry  - Optional callback invoked before each retry (for logging / UI)
 * @returns          The resolved value of `fn` on the first success
 *
 * @throws The last error encountered if all attempts are exhausted
 * @throws Immediately for non-retryable errors (AIAuthError, AIContextError, etc.)
 *
 * @example
 * const response = await withRetry(
 *   () => provider.complete(request),
 *   { maxAttempts: 4, baseDelayMs: 500 },
 *   (ctx) => console.warn(`Attempt ${ctx.attempt} failed: ${ctx.error.message}, retrying in ${ctx.delayMs}ms`),
 * );
 */
export async function withRetry<T>(
  fn:       () => Promise<T>,
  config:   Partial<RetryConfig> = {},
  onRetry?: (ctx: RetryContext) => void,
): Promise<T> {
  const cfg = { ...DEFAULT_RETRY_CONFIG, ...config };

  let lastError: Error = new Error('withRetry: no attempts made');

  for (let attempt = 1; attempt <= cfg.maxAttempts; attempt++) {
    try {
      return await fn();

    } catch (err) {
      const error = toError(err);
      lastError   = error;

      // Non-retryable errors are re-thrown immediately — no delay, no retry
      if (!isRetryableError(error)) {
        throw error;
      }

      const isLastAttempt = attempt >= cfg.maxAttempts;

      if (isLastAttempt) {
        // Exhausted all attempts — throw the last error
        throw error;
      }

      // Calculate delay, honouring any Retry-After the provider specified
      const delayMs = calculateDelay(attempt, error, cfg);

      const ctx: RetryContext = {
        attempt,
        maxAttempts: cfg.maxAttempts,
        error,
        delayMs,
        isLastAttempt: false,
      };

      onRetry?.(ctx);

      await sleep(delayMs);
    }
  }

  // TypeScript requires a return/throw here, but this line is unreachable
  throw lastError;
}

// -----------------------------------------------------------------------------
// Delay calculation
// -----------------------------------------------------------------------------

/**
 * Calculates the delay before the next retry attempt.
 *
 * If the error is a RateLimitError with a retryAfterMs hint from the server,
 * we use that value (plus jitter) instead of the computed backoff — because
 * the server has explicitly told us when it's safe to retry.
 */
function calculateDelay(
  attempt:   number,
  error:     Error,
  config:    RetryConfig,
): number {
  // Honour provider Retry-After header when present
  if (error instanceof AIRateLimitError && error.retryAfterMs != null) {
    const jitter = randomInt(0, config.jitterMs);
    return error.retryAfterMs + jitter;
  }

  // Exponential backoff with full jitter
  const exponentialCap = Math.min(
    config.maxDelayMs,
    config.baseDelayMs * Math.pow(config.backoffFactor, attempt - 1),
  );

  const fullJitter = randomInt(0, exponentialCap);
  const extraJitter = randomInt(0, config.jitterMs);

  return Math.min(config.maxDelayMs, fullJitter + extraJitter);
}

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  return new Error(String(value));
}

// -----------------------------------------------------------------------------
// Retry budget helper
// Tracks remaining attempts across a session (Phase B/C: per-user quotas)
// Not used in Phase A — kept here for future use.
// -----------------------------------------------------------------------------

export class RetryBudget {
  private remaining: number;

  constructor(private readonly total: number) {
    this.remaining = total;
  }

  consume(): boolean {
    if (this.remaining <= 0) return false;
    this.remaining--;
    return true;
  }

  get exhausted(): boolean {
    return this.remaining <= 0;
  }

  reset(): void {
    this.remaining = this.total;
  }

  get remainingAttempts(): number {
    return this.remaining;
  }
}
