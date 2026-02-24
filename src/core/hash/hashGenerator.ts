// =============================================================================
// PageWhisper — Hash Generator
//
// Two hashing strategies:
//   hashSync  — FNV-1a 32-bit.  Fast, synchronous, zero dependencies.
//               Used internally during extraction for component ID generation.
//   hashAsync — SHA-256 via Web Crypto API (globalThis.crypto.subtle).
//               Available in: Chrome 37+, Node.js 15+, Deno, Edge Workers.
//               Used for cache keys where collision resistance matters.
//
// No external dependencies. Platform-agnostic.
// =============================================================================

import type { CacheKeyInput } from '../types';

// -----------------------------------------------------------------------------
// Sync hash — FNV-1a 32-bit
// Spec: http://www.isthe.com/chongo/tech/comp/fnv/
// Good distribution, very fast, appropriate for component IDs.
// NOT cryptographic — do not use for security-sensitive purposes.
// -----------------------------------------------------------------------------

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME        = 0x01000193;

/**
 * Synchronous FNV-1a 32-bit hash.
 * Returns a lowercase hex string (8 chars), e.g. "a3f2b901".
 *
 * @example
 * hashSync('<div class="card">Hello</div>') // → "3d8a1f02"
 */
export function hashSync(input: string): string {
  let hash = FNV_OFFSET_BASIS;

  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    // Multiply by FNV prime (32-bit wrapping arithmetic via >>> 0)
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

// -----------------------------------------------------------------------------
// Async hash — SHA-256 (Web Crypto)
// Collision-resistant. Used for cache key generation.
// Returns a lowercase hex string (64 chars).
// -----------------------------------------------------------------------------

/**
 * Asynchronous SHA-256 hash via Web Crypto API.
 * Works in browser (Chrome/Firefox/Safari), Node.js ≥ 15, Deno, and
 * Cloudflare Workers — all environments that expose `globalThis.crypto.subtle`.
 *
 * @throws {Error} if the runtime does not support Web Crypto (Node.js < 15)
 *
 * @example
 * await hashAsync('hello') // → "2cf24db..."
 */
export async function hashAsync(input: string): Promise<string> {
  const subtle = getSubtleCrypto();

  const encoded = new TextEncoder().encode(input);
  const buffer  = await subtle.digest('SHA-256', encoded);

  return bufferToHex(buffer);
}

// -----------------------------------------------------------------------------
// Cache key builder
// Produces a prefixed, collision-resistant key from a CacheKeyInput.
// The key is deterministic: same inputs → same key, always.
// -----------------------------------------------------------------------------

/**
 * Builds a deterministic, prefixed cache key for an AI request.
 *
 * Key format:  `pw:<sha256-hex-64chars>`
 *
 * Inputs are canonicalised (sorted keys) before hashing to ensure the same
 * logical request always maps to the same key regardless of property insertion
 * order.
 *
 * @example
 * await buildCacheKey({
 *   componentId:     'a3f2b901',
 *   promptVersion:   'v1.0',
 *   modelId:         'openai/gpt-4o-mini',
 *   targetFramework: 'React + Tailwind CSS',
 * });
 * // → "pw:4a8f3c1e..."
 */
export async function buildCacheKey(input: CacheKeyInput): Promise<string> {
  // Canonical JSON: sorted keys prevent key order from affecting the hash
  const canonical = JSON.stringify({
    c: input.componentId,
    p: input.promptVersion,
    m: input.modelId,
    t: input.targetFramework,
  });

  const hash = await hashAsync(canonical);
  return `pw:${hash}`;
}

/**
 * Synchronous variant of buildCacheKey using FNV-1a.
 * Suitable when async is not available (e.g. class constructors).
 * Less collision-resistant than SHA-256 — use only for non-security purposes.
 */
export function buildCacheKeySync(input: CacheKeyInput): string {
  const canonical = JSON.stringify({
    c: input.componentId,
    p: input.promptVersion,
    m: input.modelId,
    t: input.targetFramework,
  });

  return `pw:${hashSync(canonical)}`;
}

// -----------------------------------------------------------------------------
// Internals
// -----------------------------------------------------------------------------

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis?.crypto?.subtle;

  if (!subtle) {
    throw new Error(
      'Web Crypto API (globalThis.crypto.subtle) is not available. ' +
      'Requires Node.js ≥ 15, a modern browser, or a compatible runtime.',
    );
  }

  return subtle;
}

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
