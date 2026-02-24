// =============================================================================
// PageWhisper — AI Error Hierarchy
//
// A typed error hierarchy that lets callers catch at the right level of
// specificity without inspecting raw HTTP status codes.
//
// Hierarchy:
//   AIError (base)
//     ├── AIProviderError         HTTP error from the provider API
//     │     ├── AIRateLimitError  429 — includes retryAfterMs
//     │     ├── AIAuthError       401/403 — invalid or expired API key
//     │     ├── AIQuotaError      402/insufficient_quota
//     │     └── AIContextError    400 context_length_exceeded
//     ├── AINetworkError          fetch() threw (offline, DNS, timeout)
//     ├── AICacheError            Storage adapter threw
//     ├── AITimeoutError          Request exceeded requestTimeoutMs
//     └── AIValidationError       Bad input before reaching the provider
//
// Usage:
//   try {
//     await orchestrator.convert(request);
//   } catch (err) {
//     if (err instanceof AIRateLimitError) {
//       showRetryBanner(err.retryAfterMs);
//     } else if (err instanceof AIAuthError) {
//       promptKeyReset();
//     } else if (err instanceof AIError) {
//       showGenericError(err.userMessage);
//     }
//   }
// =============================================================================

// -----------------------------------------------------------------------------
// Base class
// -----------------------------------------------------------------------------

/**
 * Base class for all PageWhisper AI errors.
 * Extends the native Error with a `userMessage` property — a safe,
 * user-facing description that never leaks internal details or API keys.
 */
export class AIError extends Error {
  /** Safe message suitable for display in the extension UI */
  readonly userMessage: string;

  /** Whether retrying the same request (without changes) may succeed */
  readonly isRetryable: boolean;

  /** The error code, useful for programmatic handling */
  readonly code: AIErrorCode;

  constructor(
    message:     string,
    userMessage: string,
    code:        AIErrorCode,
    isRetryable: boolean,
    cause?:      unknown,
  ) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name        = 'AIError';
    this.userMessage = userMessage;
    this.code        = code;
    this.isRetryable = isRetryable;
  }
}

// -----------------------------------------------------------------------------
// Error codes
// -----------------------------------------------------------------------------

export type AIErrorCode =
  | 'PROVIDER_ERROR'
  | 'RATE_LIMIT'
  | 'AUTH_ERROR'
  | 'QUOTA_EXCEEDED'
  | 'CONTEXT_LENGTH'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'CACHE_ERROR'
  | 'VALIDATION_ERROR'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNKNOWN';

// -----------------------------------------------------------------------------
// Provider errors (HTTP errors returned by the AI API)
// -----------------------------------------------------------------------------

/**
 * Any HTTP error returned by an AI provider API.
 * Use the more specific subclasses when possible.
 */
export class AIProviderError extends AIError {
  /** HTTP status code, e.g. 429, 401, 500 */
  readonly statusCode: number;

  /** Raw response body string from the provider */
  readonly responseBody: string;

  /** Provider identifier, e.g. "openrouter" */
  readonly providerId: string;

  constructor(opts: {
    statusCode:   number;
    responseBody: string;
    providerId:   string;
    message?:     string;
    userMessage?: string;
  }) {
    const message = opts.message ??
      `Provider "${opts.providerId}" returned HTTP ${opts.statusCode}`;

    const userMessage = opts.userMessage ??
      `The AI service returned an error (${opts.statusCode}). Please try again.`;

    super(
      message,
      userMessage,
      'PROVIDER_ERROR',
      opts.statusCode >= 500,  // 5xx are retryable; 4xx generally are not
    );

    this.name         = 'AIProviderError';
    this.statusCode   = opts.statusCode;
    this.responseBody = opts.responseBody;
    this.providerId   = opts.providerId;
  }
}

// ── 429 Rate Limit ────────────────────────────────────────────────────────────

/**
 * The provider has rate-limited this API key.
 * Contains `retryAfterMs` if the provider included a Retry-After header.
 */
export class AIRateLimitError extends AIProviderError {
  /**
   * Milliseconds to wait before retrying, if the provider specified one.
   * Null means the provider did not specify — use exponential backoff.
   */
  readonly retryAfterMs: number | null;

  constructor(opts: {
    responseBody: string;
    providerId:   string;
    retryAfterMs: number | null;
  }) {
    super({
      statusCode:   429,
      responseBody: opts.responseBody,
      providerId:   opts.providerId,
      message:      `Rate limit reached on provider "${opts.providerId}"`,
      userMessage:  opts.retryAfterMs != null
        ? `Rate limit reached. Please wait ${Math.ceil(opts.retryAfterMs / 1000)}s before trying again.`
        : 'Rate limit reached. Please wait a moment and try again.',
    });

    this.name         = 'AIRateLimitError';
    this.isRetryable  = true;  // Override: 429 IS retryable
    this.code         = 'RATE_LIMIT';
    this.retryAfterMs = opts.retryAfterMs;
  }
}

// Workaround: TypeScript does not let you assign to readonly inherited fields
// in derived constructors via `this.isRetryable = true` unless we use a trick.
// We cast here only in the constructor, which is safe.
declare module './index' {
  interface AIRateLimitError { isRetryable: boolean; code: AIErrorCode; }
  interface AIAuthError      { isRetryable: boolean; code: AIErrorCode; }
  interface AIQuotaError     { isRetryable: boolean; code: AIErrorCode; }
  interface AIContextError   { isRetryable: boolean; code: AIErrorCode; }
}

// ── 401 / 403 Auth ────────────────────────────────────────────────────────────

/**
 * The API key is invalid, expired, or does not have access to the requested
 * model. The user must update their API key.
 */
export class AIAuthError extends AIProviderError {
  constructor(opts: {
    statusCode:   401 | 403;
    responseBody: string;
    providerId:   string;
  }) {
    super({
      statusCode:   opts.statusCode,
      responseBody: opts.responseBody,
      providerId:   opts.providerId,
      message:      `Authentication failed on provider "${opts.providerId}" (HTTP ${opts.statusCode})`,
      userMessage:  'Your API key is invalid or has expired. Please update it in Settings.',
    });

    this.name        = 'AIAuthError';
    (this as { isRetryable: boolean }).isRetryable = false;
    (this as { code: AIErrorCode }).code           = 'AUTH_ERROR';
  }
}

// ── 402 / Quota Exceeded ──────────────────────────────────────────────────────

/**
 * The account has run out of credits or exceeded its quota.
 */
export class AIQuotaError extends AIProviderError {
  constructor(opts: {
    statusCode:   number;
    responseBody: string;
    providerId:   string;
  }) {
    super({
      statusCode:   opts.statusCode,
      responseBody: opts.responseBody,
      providerId:   opts.providerId,
      message:      `Quota exceeded on provider "${opts.providerId}"`,
      userMessage:  'Your API account has insufficient credits. Please top up your balance.',
    });

    this.name        = 'AIQuotaError';
    (this as { isRetryable: boolean }).isRetryable = false;
    (this as { code: AIErrorCode }).code           = 'QUOTA_EXCEEDED';
  }
}

// ── Context Length ────────────────────────────────────────────────────────────

/**
 * The prompt + expected completion exceeds the model's context window.
 * The user should try a model with a larger context or extract a smaller component.
 */
export class AIContextError extends AIProviderError {
  constructor(opts: {
    statusCode:   number;
    responseBody: string;
    providerId:   string;
  }) {
    super({
      statusCode:   opts.statusCode,
      responseBody: opts.responseBody,
      providerId:   opts.providerId,
      message:      `Context length exceeded on provider "${opts.providerId}"`,
      userMessage:  'The component is too large for this model. Try selecting a smaller element, or switch to a model with a larger context window.',
    });

    this.name        = 'AIContextError';
    (this as { isRetryable: boolean }).isRetryable = false;
    (this as { code: AIErrorCode }).code           = 'CONTEXT_LENGTH';
  }
}

// -----------------------------------------------------------------------------
// Network error (fetch threw)
// -----------------------------------------------------------------------------

/**
 * The network request failed entirely — no HTTP response was received.
 * Common causes: device offline, DNS failure, CORS block, or proxy issue.
 */
export class AINetworkError extends AIError {
  /** The underlying fetch error */
  readonly cause: unknown;

  constructor(message: string, cause: unknown) {
    super(
      message,
      'Could not reach the AI service. Please check your internet connection.',
      'NETWORK_ERROR',
      true,  // Network errors are retryable
      cause,
    );
    this.name  = 'AINetworkError';
    this.cause = cause;
  }
}

// -----------------------------------------------------------------------------
// Timeout error
// -----------------------------------------------------------------------------

/**
 * The provider did not respond within the configured requestTimeoutMs.
 */
export class AITimeoutError extends AIError {
  readonly timeoutMs: number;

  constructor(timeoutMs: number, providerId: string) {
    super(
      `Provider "${providerId}" did not respond within ${timeoutMs}ms`,
      `The AI service took too long to respond (>${Math.round(timeoutMs / 1000)}s). Please try again.`,
      'TIMEOUT',
      true,  // Timeouts are often transient
    );
    this.name      = 'AITimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

// -----------------------------------------------------------------------------
// Cache error
// -----------------------------------------------------------------------------

/**
 * The storage adapter threw while reading or writing cache data.
 * This is non-fatal — the orchestrator should proceed without cache.
 */
export class AICacheError extends AIError {
  readonly operation: 'read' | 'write' | 'delete' | 'clear';

  constructor(operation: 'read' | 'write' | 'delete' | 'clear', cause: unknown) {
    super(
      `Cache ${operation} failed: ${String(cause)}`,
      'A cache error occurred. Your request will proceed without caching.',
      'CACHE_ERROR',
      false,
      cause,
    );
    this.name      = 'AICacheError';
    this.operation = operation;
  }
}

// -----------------------------------------------------------------------------
// Validation error
// -----------------------------------------------------------------------------

/**
 * The ConvertRequest was rejected before any provider call was made.
 * Indicates a programming error or invalid user input upstream.
 */
export class AIValidationError extends AIError {
  /** The field that failed validation, if applicable */
  readonly field: string | null;

  constructor(message: string, field: string | null = null) {
    super(
      message,
      `Invalid request: ${message}`,
      'VALIDATION_ERROR',
      false,
    );
    this.name  = 'AIValidationError';
    this.field = field;
  }
}

// -----------------------------------------------------------------------------
// Classification helper
// Determines whether a caught unknown error should be retried.
// Used by RetryPolicy to decide if the next attempt is worth making.
// -----------------------------------------------------------------------------

/**
 * Returns true if retrying the same request (after a delay) may succeed.
 *
 * @example
 * try {
 *   return await provider.complete(request);
 * } catch (err) {
 *   if (isRetryableError(err)) { ... retry ... }
 *   throw err;
 * }
 */
export function isRetryableError(err: unknown): boolean {
  if (err instanceof AIError) return err.isRetryable;

  // Network-level errors from fetch are not AIError instances
  if (err instanceof TypeError) return true; // "Failed to fetch"
  if (err instanceof DOMException && err.name === 'AbortError') return false;

  return false;
}

/**
 * Extracts the Retry-After delay in ms from an HTTP response, if present.
 * Returns null if the header is absent or unparseable.
 */
export function parseRetryAfterMs(headers: Headers): number | null {
  const raw = headers.get('retry-after') ?? headers.get('x-ratelimit-reset-after');
  if (!raw) return null;

  const seconds = parseFloat(raw);
  if (!isNaN(seconds)) return Math.ceil(seconds * 1000);

  // RFC 7231 HTTP-date format
  const date = new Date(raw);
  if (!isNaN(date.getTime())) {
    const ms = date.getTime() - Date.now();
    return ms > 0 ? ms : null;
  }

  return null;
}

/**
 * Maps an OpenRouter / generic HTTP status code to the appropriate AIError.
 * Returns null if the status is successful (2xx).
 */
export function mapHttpError(
  statusCode:   number,
  responseBody: string,
  headers:      Headers,
  providerId:   string,
): AIProviderError | null {
  if (statusCode >= 200 && statusCode < 300) return null;

  // Check response body for specific error codes (OpenRouter pattern)
  const bodyLower = responseBody.toLowerCase();

  if (statusCode === 429) {
    return new AIRateLimitError({
      responseBody,
      providerId,
      retryAfterMs: parseRetryAfterMs(headers),
    });
  }

  if (statusCode === 401 || statusCode === 403) {
    return new AIAuthError({ statusCode: statusCode as 401 | 403, responseBody, providerId });
  }

  if (statusCode === 402 || bodyLower.includes('insufficient_quota') || bodyLower.includes('no credits')) {
    return new AIQuotaError({ statusCode, responseBody, providerId });
  }

  if (statusCode === 400 && (
    bodyLower.includes('context_length_exceeded') ||
    bodyLower.includes('maximum context') ||
    bodyLower.includes('too many tokens')
  )) {
    return new AIContextError({ statusCode, responseBody, providerId });
  }

  return new AIProviderError({ statusCode, responseBody, providerId });
}
