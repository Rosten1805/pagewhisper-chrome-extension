// =============================================================================
// PageWhisper — Flow Controller
//
// Implements the complete state machine for the component extraction and
// conversion pipeline. Coordinates all modules and handles fallback logic.
//
// Flow:
//   IDLE → SELECTING → EXTRACTING → CLEANING → DETECTING →
//   BUILDING_PROMPT → CHECKING_CACHE → (HIT: STORING_RESULT | MISS: CALLING_AI) →
//   STORING_RESULT → SUCCESS
//
//   Any step → ERROR (with recovery actions)
//   CALLING_AI → FALLBACK_ATTEMPT → CALLING_AI (next model) on failure
// =============================================================================

import type { IStorageAdapter } from '../ai/cache/IStorageAdapter';
import type { AIResponse, ConversionSettings } from '../ai/types';
import type {
  FlowState,
  FlowStep,
  FlowResult,
  FlowError,
  FlowRunRequest,
  FlowStateCallback,
  FlowDiagnostics,
  FlowErrorCode,
  RecoveryAction,
} from './types';
import type {
  SerializedNode,
  ExtractedComponent,
  CleanedComponent,
  DetectionResult,
  FrameworkSignals,
} from '../core/types';
import type { AIErrorCode } from '../ai/errors';

import { DOMExtractor } from '../core/extractor/domExtractor';
import { cleanHTML, buildCleanedComponent } from '../core/cleaner/htmlCleaner';
import { buildScopedCSS } from '../core/cleaner/cssCleaner';
import { detectFramework } from '../core/detector/frameworkDetector';
import { buildPrompt, buildLatestPrompt } from '../core/prompts/promptBuilder';
import { CacheManager } from '../ai/cache/CacheManager';
import { AIOrchestrator, createOrchestrator } from '../ai/AIOrchestrator';
import { AIError, AIProviderError, AIRateLimitError, AIAuthError, AIQuotaError, AIContextError } from '../ai/errors';
import { stepToProgress, PIPELINE_STEPS } from './types';

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

export interface FlowControllerConfig {
  /** Storage adapter for cache */
  storage: IStorageAdapter;

  /** Function to resolve API key from storage */
  resolveApiKey: () => Promise<string | undefined>;

  /** Conversion settings (model, temperature, etc.) */
  settings?: Partial<ConversionSettings>;

  /** Fallback models to try if primary fails */
  fallbackModels?: string[];

  /** Callback for state changes (used by UI) */
  onStateChange?: FlowStateCallback;

  /** Base URL for resolving relative URLs */
  baseUrl?: string;
}

const DEFAULT_FALLBACK_MODELS = [
  'openai/gpt-4o-mini',
  'anthropic/claude-sonnet-4-6',
  'google/gemini-flash-1.5',
];

// -----------------------------------------------------------------------------
// Flow Controller
// -----------------------------------------------------------------------------

export class FlowController {
  private readonly storage: IStorageAdapter;
  private readonly resolveApiKey: () => Promise<string | undefined>;
  private readonly settings: Partial<ConversionSettings>;
  private readonly fallbackModels: string[];
  private readonly onStateChange?: FlowStateCallback;
  private readonly baseUrl?: string;

  private currentState: FlowState;
  private stepsCompleted: FlowStep[] = [];
  private startTime: number = 0;
  private cancelled: boolean = false;

  constructor(config: FlowControllerConfig) {
    this.storage = config.storage;
    this.resolveApiKey = config.resolveApiKey;
    this.settings = config.settings ?? {};
    this.fallbackModels = config.fallbackModels ?? DEFAULT_FALLBACK_MODELS;
    this.onStateChange = config.onStateChange;
    this.baseUrl = config.baseUrl;

    this.currentState = {
      step: 'IDLE',
      enteredAt: Date.now(),
    };
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Get the current state of the flow
   */
  get state(): FlowState {
    return this.currentState;
  }

  /**
   * Get the current progress percentage (0-100)
   */
  get progress(): number {
    return stepToProgress(this.currentState.step);
  }

  /**
   * Run the complete extraction and conversion flow
   */
  async run(request: FlowRunRequest): Promise<FlowResult> {
    this.startTime = Date.now();
    this.stepsCompleted = [];
    this.cancelled = false;

    try {
      // Step 1: Extract
      const extracted = await this.extract(request.serializedNode);

      // Step 2: Clean
      const cleaned = await this.clean(extracted, request.baseUrl ?? this.baseUrl);

      // Step 3: Detect framework
      const detection = await this.detect(request.serializedNode);

      // Step 4-9: Convert via AI (with cache and fallback)
      const response = await this.convert(cleaned, detection, request.targetFramework);

      // Success
      const totalTimeMs = Date.now() - this.startTime;

      this.transition({
        step: 'SUCCESS',
        enteredAt: Date.now(),
        response,
        cleaned,
        detection,
        totalTimeMs,
        stepsCompleted: this.stepsCompleted,
      });

      return {
        response,
        cleaned,
        detection,
        stepsCompleted: this.stepsCompleted,
        totalTimeMs,
        diagnostics: this.buildDiagnostics(response, detection, cleaned),
      };

    } catch (error) {
      return this.handleError(error as Error);
    }
  }

  /**
   * Cancel the current flow
   */
  cancel(): void {
    this.cancelled = true;
  }

  // ---------------------------------------------------------------------------
  // Pipeline Steps
  // ---------------------------------------------------------------------------

  private async extract(node: SerializedNode): Promise<ExtractedComponent> {
    this.checkCancelled();
    this.recordStep('EXTRACTING');

    this.transition({
      step: 'EXTRACTING',
      enteredAt: Date.now(),
      targetSelector: node.xpath ?? '',
    });

    const extractor = new DOMExtractor({ maxDepth: 5 });
    return extractor.extract(node);
  }

  private async clean(
    component: ExtractedComponent,
    baseUrl?: string,
  ): Promise<CleanedComponent> {
    this.checkCancelled();
    this.recordStep('CLEANING');

    this.transition({
      step: 'CLEANING',
      enteredAt: Date.now(),
      extracted: component,
      nodeCount: component.metadata.childCount,
    });

    // Clean HTML
    const { html: cleanedHTML, stats: htmlStats } = cleanHTML(component.rawHTML, {
      baseUrl,
      stripComments: true,
    });

    // Build partial cleaned component
    const partial = buildCleanedComponent(component, { baseUrl });

    // Clean CSS
    const { css: scopedCSS, stats: cssStats } = buildScopedCSS(component);

    return {
      ...partial,
      cleanedHTML,
      scopedCSS,
      cleaningStats: {
        ...htmlStats,
        ...cssStats,
      },
    };
  }

  private async detect(node: SerializedNode): Promise<DetectionResult> {
    this.checkCancelled();
    this.recordStep('DETECTING');

    this.transition({
      step: 'DETECTING',
      enteredAt: Date.now(),
      extracted: {} as ExtractedComponent, // Placeholder
      partialCleaned: { cleanedHTML: '' },
    });

    // Build signals from the serialized node tree
    const signals = this.buildFrameworkSignals(node);

    return detectFramework(signals);
  }

  private async convert(
    cleaned: CleanedComponent,
    detection: DetectionResult,
    targetFramework: string,
  ): Promise<AIResponse> {
    this.checkCancelled();

    // Create orchestrator
    const orchestrator = createOrchestrator(
      this.storage,
      this.resolveApiKey,
    );

    // Build request
    const convertRequest = {
      component: cleaned,
      detection,
      targetFramework,
      settings: this.settings,
    };

    // Try primary model, then fallbacks
    const modelsToTry = [
      this.settings.modelId ?? 'openai/gpt-4o-mini',
      ...this.fallbackModels.filter(m => m !== this.settings.modelId),
    ];

    let lastError: Error | null = null;

    for (let i = 0; i < modelsToTry.length; i++) {
      const modelId = modelsToTry[i]!;

      this.checkCancelled();
      this.recordStep('CALLING_AI');

      this.transition({
        step: 'CALLING_AI',
        enteredAt: Date.now(),
        cleaned,
        detection,
        modelId,
        promptVersion: this.settings.promptVersion ?? 'latest',
        attempt: i + 1,
        maxAttempts: 3,
        retryReason: lastError?.message ?? null,
      });

      try {
        const response = await orchestrator.convert({
          ...convertRequest,
          settings: { ...this.settings, modelId },
        });

        // Record cache step
        this.recordStep('CHECKING_CACHE');
        this.recordStep('STORING_RESULT');

        return response;

      } catch (error) {
        const aiError = error instanceof AIError ? error : null;

        // Non-retryable errors should immediately fail
        if (aiError && !aiError.isRetryable) {
          throw error;
        }

        lastError = error as Error;

        // If we have fallback models left, show fallback state
        if (i < modelsToTry.length - 1) {
          const nextModel = modelsToTry[i + 1]!;

          this.transition({
            step: 'FALLBACK_ATTEMPT',
            enteredAt: Date.now(),
            cleaned,
            detection,
            failedModel: modelId,
            failedReason: lastError.message,
            nextModel,
            remainingFallbacks: modelsToTry.length - i - 2,
          });

          // Brief delay before trying next model
          await this.delay(500);
        }
      }
    }

    // All models failed
    throw new AllFallbacksFailedError(lastError);
  }

  // ---------------------------------------------------------------------------
  // Error Handling
  // ---------------------------------------------------------------------------

  private handleError(error: Error): never {
    const flowError = this.mapToFlowError(error);
    const failedAt = this.stepsCompleted[this.stepsCompleted.length - 1] ?? 'EXTRACTING';

    this.transition({
      step: 'ERROR',
      enteredAt: Date.now(),
      error: flowError,
      failedAt,
      isRetryable: this.isRetryable(error),
      stepsCompleted: this.stepsCompleted,
    });

    throw new FlowExecutionError(flowError, this.currentState as Extract<FlowState, { step: 'ERROR' }>);
  }

  private mapToFlowError(error: Error): FlowError {
    // Map AI errors to flow errors
    if (error instanceof AIRateLimitError) {
      return {
        code: 'RATE_LIMIT',
        technicalMessage: error.message,
        userMessage: error.userMessage,
        detail: error.retryAfterMs ? `Retry after ${Math.ceil(error.retryAfterMs / 1000)}s` : null,
        recovery: 'RETRY_SAME',
      };
    }

    if (error instanceof AIAuthError) {
      return {
        code: 'AUTH_ERROR',
        technicalMessage: error.message,
        userMessage: error.userMessage,
        detail: null,
        recovery: 'OPEN_SETTINGS',
      };
    }

    if (error instanceof AIQuotaError) {
      return {
        code: 'QUOTA_EXCEEDED',
        technicalMessage: error.message,
        userMessage: error.userMessage,
        detail: null,
        recovery: 'OPEN_SETTINGS',
      };
    }

    if (error instanceof AIContextError) {
      return {
        code: 'CONTEXT_LENGTH',
        technicalMessage: error.message,
        userMessage: error.userMessage,
        detail: null,
        recovery: 'RETRY_SMALLER',
      };
    }

    if (error instanceof AllFallbacksFailedError) {
      return {
        code: 'ALL_FALLBACKS_FAILED',
        technicalMessage: error.message,
        userMessage: 'All AI models failed to respond. Please check your connection and try again.',
        detail: error.cause?.message ?? null,
        recovery: 'RETRY_SAME',
      };
    }

    // Generic error
    return {
      code: 'PIPELINE_ERROR',
      technicalMessage: error.message,
      userMessage: 'An unexpected error occurred. Please try again.',
      detail: null,
      recovery: 'RETRY_SAME',
    };
  }

  private isRetryable(error: Error): boolean {
    if (error instanceof AIError) {
      return error.isRetryable;
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // State Management
  // ---------------------------------------------------------------------------

  private transition(newState: FlowState): void {
    this.currentState = newState;
    this.onStateChange?.(newState);
  }

  private recordStep(step: FlowStep): void {
    if (!this.stepsCompleted.includes(step)) {
      this.stepsCompleted.push(step);
    }
  }

  private checkCancelled(): void {
    if (this.cancelled) {
      throw new FlowCancelledError();
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private buildFrameworkSignals(node: SerializedNode): FrameworkSignals {
    const presentAttributes: string[] = [];
    const globalKeys: string[] = [];
    const scriptSources: string[] = [];

    // Walk the node tree to collect signals
    const walk = (n: SerializedNode) => {
      presentAttributes.push(...Object.keys(n.attributes));

      // Look for script sources
      if (n.tagName.toLowerCase() === 'script') {
        const src = n.attributes['src'];
        if (src) scriptSources.push(src);
      }

      n.children.forEach(walk);
    };

    walk(node);

    // Try to get global keys (this is a best-effort in the content script)
    // The actual global detection should be done by the content script
    if (typeof globalThis !== 'undefined') {
      const knownFrameworkGlobals = [
        'React', 'ReactDOM', '__REACT_DEVTOOLS_GLOBAL_HOOK__',
        'Vue', '__VUE__', '__VUE_DEVTOOLS_GLOBAL_HOOK__',
        'angular', 'ng',
        'Svelte', '__svelte',
        'Solid', '$$registry',
        'Ember',
        'jQuery', '$',
      ];

      for (const key of knownFrameworkGlobals) {
        if (key in globalThis) {
          globalKeys.push(key);
        }
      }
    }

    return {
      presentAttributes: [...new Set(presentAttributes)],
      globalKeys,
      metaTags: [], // Should be populated by content script
      scriptSources,
      headHTML: '', // Should be populated by content script
    };
  }

  private buildDiagnostics(
    response: AIResponse,
    detection: DetectionResult,
    cleaned: CleanedComponent,
  ): FlowDiagnostics {
    return {
      modelUsed: response.modelId,
      fromCache: response.fromCache,
      totalAttempts: 1, // Would need to track this properly
      fallbackCount: 0, // Would need to track this properly
      detectedFramework: detection.name,
      detectionConfidence: detection.confidence,
      removedEventHandlers: cleaned.cleaningStats.removedEventHandlers,
      cssPropertiesKept: cleaned.cleaningStats.cssPropertiesKept,
      promptVersion: response.promptVersion,
      cacheKey: response.cacheInfo?.key ?? '',
    };
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// -----------------------------------------------------------------------------
// Custom Errors
// -----------------------------------------------------------------------------

export class FlowCancelledError extends Error {
  constructor() {
    super('Flow was cancelled by user');
    this.name = 'FlowCancelledError';
  }
}

export class AllFallbacksFailedError extends Error {
  constructor(public readonly cause: Error | null) {
    super('All fallback models failed');
    this.name = 'AllFallbacksFailedError';
  }
}

export class FlowExecutionError extends Error {
  constructor(
    public readonly flowError: FlowError,
    public readonly state: Extract<FlowState, { step: 'ERROR' }>,
  ) {
    super(flowError.technicalMessage);
    this.name = 'FlowExecutionError';
  }
}

// -----------------------------------------------------------------------------
// Factory function
// -----------------------------------------------------------------------------

export function createFlowController(config: FlowControllerConfig): FlowController {
  return new FlowController(config);
}
