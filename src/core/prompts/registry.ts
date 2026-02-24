// =============================================================================
// PageWhisper — Prompt Registry
//
// A versioned, immutable registry of prompt templates.
// Each template is registered once at startup and never mutated.
//
// Design decisions:
//   • Templates are identified by a semver-like version string (e.g. "v1.0")
//   • Changing a prompt = register a new version, never overwrite existing
//   • The registry is frozen after the initial registration phase to prevent
//     accidental mutation at runtime
//   • Cache keys include the prompt version, so changing a template
//     automatically invalidates all cached responses that used the old version
//
// To add a new version:
//   1. Create src/core/prompts/versions/vX.ts
//   2. Import and call PromptRegistry.register(...) in that file
//   3. Import the file in prompts/index.ts
// =============================================================================

import type { PromptTemplate } from '../types';

// -----------------------------------------------------------------------------
// Registry implementation
// -----------------------------------------------------------------------------

const _registry = new Map<string, PromptTemplate>();
let   _sealed   = false;

export const PromptRegistry = {
  /**
   * Registers an immutable prompt template.
   * Must be called before seal() is invoked (typically at module load time).
   *
   * @throws {Error} if a template with the same version is already registered
   * @throws {Error} if the registry has been sealed
   */
  register(template: PromptTemplate): void {
    if (_sealed) {
      throw new Error(
        `PromptRegistry is sealed. Cannot register version "${template.version}" after seal().`,
      );
    }

    if (_registry.has(template.version)) {
      throw new Error(
        `Prompt version "${template.version}" is already registered. ` +
        'Create a new version instead of overwriting an existing one.',
      );
    }

    // Deep-freeze the template to prevent accidental mutation
    Object.freeze(template);
    _registry.set(template.version, template);
  },

  /**
   * Retrieves a registered template by version.
   *
   * @throws {Error} if the version is not registered
   */
  get(version: string): PromptTemplate {
    const template = _registry.get(version);

    if (!template) {
      const available = [..._registry.keys()].sort().join(', ');
      throw new Error(
        `Prompt version "${version}" is not registered. ` +
        `Available versions: [${available}]`,
      );
    }

    return template;
  },

  /**
   * Returns the latest registered version string (sorted lexicographically).
   * e.g. if "v1.0" and "v2.1" are registered, returns "v2.1".
   *
   * @throws {Error} if the registry is empty
   */
  latest(): string {
    const versions = [..._registry.keys()].sort();

    if (versions.length === 0) {
      throw new Error('PromptRegistry is empty. No prompt versions registered.');
    }

    return versions[versions.length - 1];
  },

  /**
   * Returns all registered version strings sorted ascending.
   */
  versions(): string[] {
    return [..._registry.keys()].sort();
  },

  /**
   * Seals the registry, preventing further registrations.
   * Call this after all modules have loaded their templates.
   * Idempotent — calling multiple times is safe.
   */
  seal(): void {
    _sealed = true;
  },

  /**
   * Returns true if the registry is sealed.
   */
  isSealed(): boolean {
    return _sealed;
  },

  // ---------------------------------------------------------------------------
  // Test helpers
  // Not for production use — only available in non-production environments.
  // ---------------------------------------------------------------------------

  /** @internal Resets registry state. Use only in tests. */
  _reset_FOR_TESTS_ONLY(): void {
    if (typeof process !== 'undefined' && process.env['NODE_ENV'] === 'production') {
      throw new Error('_reset_FOR_TESTS_ONLY must not be called in production.');
    }
    _registry.clear();
    _sealed = false;
  },
} as const;
