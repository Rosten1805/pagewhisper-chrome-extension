// =============================================================================
// PageWhisper — Prompt Builder
//
// Orchestrates the assembly of a versioned, ready-to-send prompt from a
// PromptRequest. Delegates template retrieval to PromptRegistry.
//
// Responsibilities:
//   • Validate inputs before building
//   • Retrieve the correct versioned template from PromptRegistry
//   • Assemble ChatMessage[] from system + user messages
//   • Compute a rough token estimate (for UI display, not billing)
//   • Compute a prompt fingerprint (included in cache keys)
//
// Does NOT:
//   • Send the prompt to any AI provider
//   • Import Chrome APIs
//   • Mutate the PromptRequest
//
// Runs identically in: Chrome extension, Node.js, Deno, tests.
// =============================================================================

import type { PromptRequest, BuiltPrompt, ChatMessage } from '../types';
import { PromptRegistry }                               from './registry';
import { hashSync }                                     from '../hash/hashGenerator';

// Ensure all versioned prompt files are loaded and registered
// before the first call to buildPrompt().
import './versions/v1';

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Builds a versioned, ready-to-send prompt from a PromptRequest.
 *
 * @param request - The full prompt request (component, detection, target, version)
 * @returns         A BuiltPrompt with messages, token estimate, and fingerprint
 *
 * @throws {Error} if the requested prompt version is not registered
 * @throws {Error} if required fields are missing from the request
 *
 * @example
 * const prompt = buildPrompt({
 *   component:       cleanedComponent,
 *   detection:       detectionResult,
 *   targetFramework: 'React + Tailwind CSS',
 *   promptVersion:   'v1.0',
 * });
 *
 * // Use with any AI provider:
 * await provider.complete(prompt.messages);
 */
export function buildPrompt(request: PromptRequest): BuiltPrompt {
  validateRequest(request);

  const version  = resolveVersion(request.promptVersion);
  const template = PromptRegistry.get(version);

  const systemMessage  = template.systemMessage;
  const userMessage    = template.buildUserMessage(request);

  const messages: ChatMessage[] = [
    { role: 'system', content: systemMessage },
    { role: 'user',   content: userMessage   },
  ];

  const estimatedTokens = estimateTokens(messages);
  const fingerprint     = buildFingerprint(version, request);

  return {
    version,
    messages,
    estimatedTokens,
    fingerprint,
  };
}

/**
 * Builds a prompt using the latest registered template version.
 * Convenience wrapper around buildPrompt() when version pinning is not needed.
 */
export function buildLatestPrompt(
  request: Omit<PromptRequest, 'promptVersion'>,
): BuiltPrompt {
  return buildPrompt({
    ...request,
    promptVersion: PromptRegistry.latest(),
  });
}

// -----------------------------------------------------------------------------
// Version resolution
// Allows the special string "latest" to be passed as promptVersion.
// -----------------------------------------------------------------------------

function resolveVersion(promptVersion: string): string {
  if (promptVersion === 'latest') {
    return PromptRegistry.latest();
  }
  return promptVersion;
}

// -----------------------------------------------------------------------------
// Input validation
// -----------------------------------------------------------------------------

function validateRequest(request: PromptRequest): void {
  if (!request.component) {
    throw new Error('PromptRequest.component is required.');
  }
  if (!request.component.cleanedHTML && !request.component.scopedCSS) {
    throw new Error(
      'PromptRequest.component has no cleanedHTML and no scopedCSS. ' +
      'Nothing to convert.',
    );
  }
  if (!request.detection) {
    throw new Error('PromptRequest.detection is required.');
  }
  if (!request.targetFramework?.trim()) {
    throw new Error(
      'PromptRequest.targetFramework is required. ' +
      'Example: "React + Tailwind CSS"',
    );
  }
  if (!request.promptVersion?.trim()) {
    throw new Error(
      'PromptRequest.promptVersion is required. ' +
      `Use "latest" to select the current version, or one of: [${PromptRegistry.versions().join(', ')}]`,
    );
  }
}

// -----------------------------------------------------------------------------
// Token estimation
// Rough heuristic: ~4 characters per token (GPT / Claude average).
// Used for user-facing display only, not for billing calculations.
// -----------------------------------------------------------------------------

const CHARS_PER_TOKEN = 4;

function estimateTokens(messages: ChatMessage[]): number {
  const totalChars = messages.reduce((sum, msg) => sum + msg.content.length, 0);
  return Math.ceil(totalChars / CHARS_PER_TOKEN);
}

// -----------------------------------------------------------------------------
// Prompt fingerprint
// A content hash of the prompt version + target framework + component ID.
// Included in cache keys so that any prompt change busts the cache.
// Does NOT include the full prompt text (too large for a cache key field).
// -----------------------------------------------------------------------------

function buildFingerprint(version: string, request: PromptRequest): string {
  const canonical = [
    version,
    request.targetFramework,
    request.component.sourceId,
    request.detection.name,
  ].join('|');

  return hashSync(canonical);
}
