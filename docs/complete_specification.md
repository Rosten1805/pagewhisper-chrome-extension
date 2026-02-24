# PageWhisper — Technical Specification

> **Version:** 1.0.0 · **Date:** 2026-02-19 · **Status:** Draft

---

## Table of Contents

1. [Project Vision](#1-project-vision)
2. [System Architecture](#2-system-architecture)
3. [Core Engine](#3-core-engine)
4. [Chrome MV3 Adapter](#4-chrome-mv3-adapter)
5. [Technical Flow & Sequence Diagram](#5-technical-flow--sequence-diagram)
6. [Decoupled AI System](#6-decoupled-ai-system)
7. [OpenRouter Integration](#7-openrouter-integration)
8. [Deterministic Cache System](#8-deterministic-cache-system)
9. [Prompt Version Control](#9-prompt-version-control)
10. [API Key Security](#10-api-key-security)
11. [Technical Roadmap](#11-technical-roadmap)
12. [Production Checklist](#12-production-checklist)
13. [Technical Risks](#13-technical-risks)

---

## 1. Project Vision

### 1.1 What is PageWhisper?

PageWhisper is a Chrome Extension (Manifest V3) that inspects any web page, extracts UI components from the DOM, cleans and normalises the extracted HTML/CSS, detects the frontend framework in use, and converts the result to production-ready code through a configurable AI provider.

The system is architected to evolve through three distinct phases without requiring rewrites.

---

### 1.2 Evolution: Phase A → B → C

```
┌─────────────────────────────────────────────────────────────────┐
│  Phase A · Internal Tool                                        │
│  ─────────────────────────────────────────────────────────────  │
│  • Chrome Extension for personal / team use                     │
│  • Direct OpenRouter calls from the extension                   │
│  • API key stored locally (chrome.storage.local)                │
│  • No analytics, no billing                                     │
└──────────────────────────┬──────────────────────────────────────┘
                           │  Add: store listing, privacy policy,
                           │  public docs, rate-limit guards
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  Phase B · Chrome Web Store Product                             │
│  ─────────────────────────────────────────────────────────────  │
│  • Public distribution via CWS                                  │
│  • User-supplied API key (BYOK model)                           │
│  • Options page with model selector                             │
│  • Basic telemetry (opt-in, no PII)                             │
│  • Content Security Policy hardened                             │
└──────────────────────────┬──────────────────────────────────────┘
                           │  Add: own backend, auth, billing,
                           │  team workspaces, usage quotas
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  Phase C · SaaS Platform                                        │
│  ─────────────────────────────────────────────────────────────  │
│  • Extension becomes a thin client                              │
│  • All AI calls routed through own API (Node / Edge function)   │
│  • JWT-based auth, subscription tiers                           │
│  • Server-side cache (Redis / KV store)                         │
│  • Multi-provider AI routing, cost optimisation                 │
│  • Team collaboration, history, exports                         │
└─────────────────────────────────────────────────────────────────┘
```

### 1.3 Design Invariants Across All Phases

| Principle | Rationale |
|---|---|
| Core Engine has zero Chrome API imports | Enables unit testing and future non-browser runtimes |
| AI module exposes a single provider interface | Swap providers without touching extraction logic |
| Extraction logic never imports UI modules | Prevents coupling that blocks headless execution |
| All async side effects go through adapters | Makes every phase migration a config change, not a rewrite |

---

## 2. System Architecture

### 2.1 Layer Diagram

```
┌─────────────────────────────────────────────────────────┐
│                     UI Layer                            │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │  Popup      │  │ Options Page │  │ Content Overlay│  │
│  │  (React)    │  │  (React)     │  │  (Vanilla JS) │  │
│  └──────┬──────┘  └──────┬───────┘  └───────┬───────┘  │
│         └────────────────┼──────────────────┘           │
│                          │ calls                        │
├──────────────────────────┼──────────────────────────────┤
│                 Chrome Adapter Layer                     │
│  ┌────────────────────────────────────────────────────┐ │
│  │  ChromeStorageAdapter · ChromeMessagingAdapter     │ │
│  │  ChromeTabsAdapter   · ChromeRuntimeAdapter        │ │
│  └────────────────────────────┬───────────────────────┘ │
│                               │ calls                   │
├───────────────────────────────┼─────────────────────────┤
│                    Core Engine                          │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐ │
│  │  Extractor   │  │   Cleaner    │  │   Detector    │ │
│  │  Module      │  │   Module     │  │   Module      │ │
│  └──────┬───────┘  └──────┬───────┘  └───────┬───────┘ │
│         └─────────────────┼───────────────────┘         │
│                           │ feeds                       │
│                  ┌────────┴────────┐                    │
│                  │  AI Orchestrator│                    │
│                  └────────┬────────┘                    │
│                           │ calls                       │
├───────────────────────────┼─────────────────────────────┤
│                    AI Provider Layer                    │
│  ┌────────────────┐  ┌────────────────┐  ┌───────────┐ │
│  │ OpenRouterPro. │  │  AnthropicPro. │  │ MockProv. │ │
│  └────────────────┘  └────────────────┘  └───────────┘ │
│                           │                             │
├───────────────────────────┼─────────────────────────────┤
│                Infrastructure / Platform                │
│         chrome.*  ·  fetch  ·  Cache API                │
└─────────────────────────────────────────────────────────┘
```

### 2.2 Directory Structure

```
pagewhisper/
│
├── manifest.json                   # MV3 manifest
├── src/
│   ├── core/                       # ← Zero Chrome imports
│   │   ├── extractor/
│   │   │   ├── domExtractor.ts     # Raw DOM → ExtractedComponent[]
│   │   │   ├── selectorEngine.ts   # Smart selector generation
│   │   │   └── types.ts
│   │   ├── cleaner/
│   │   │   ├── htmlCleaner.ts      # Remove noise, normalise attrs
│   │   │   ├── cssCleaner.ts       # Scope, minify, remove unused
│   │   │   └── types.ts
│   │   ├── detector/
│   │   │   ├── frameworkDetector.ts
│   │   │   └── signatures.ts       # Detection heuristics registry
│   │   ├── ai/
│   │   │   ├── AIProvider.ts       # Interface definition
│   │   │   ├── AIOrchestrator.ts   # Routing, retry, fallback
│   │   │   ├── prompts/
│   │   │   │   ├── index.ts        # Versioned prompt registry
│   │   │   │   ├── v1/
│   │   │   │   └── v2/
│   │   │   └── providers/
│   │   │       ├── OpenRouterProvider.ts
│   │   │       ├── AnthropicProvider.ts
│   │   │       └── MockProvider.ts
│   │   └── cache/
│   │       ├── CacheManager.ts     # Deterministic key + TTL logic
│   │       └── types.ts
│   │
│   ├── adapters/
│   │   └── chrome/
│   │       ├── storage.ts          # Wraps chrome.storage.*
│   │       ├── messaging.ts        # Wraps chrome.runtime.sendMessage
│   │       ├── tabs.ts             # Wraps chrome.tabs.*
│   │       └── index.ts
│   │
│   ├── background/
│   │   └── serviceWorker.ts        # MV3 service worker entrypoint
│   │
│   ├── content/
│   │   └── contentScript.ts        # Injected into pages
│   │
│   └── ui/
│       ├── popup/
│       │   ├── Popup.tsx
│       │   └── index.html
│       └── options/
│           ├── Options.tsx
│           └── index.html
│
├── tests/
│   ├── core/                       # Pure unit tests (no Chrome mocks needed)
│   └── adapters/                   # Tests with Chrome API mocks
│
└── docs/
    └── complete_specification.md   # This file
```

---

## 3. Core Engine

### 3.1 Extractor Module

Responsible for converting a live DOM subtree into a structured, serialisable representation. No Chrome APIs, no network calls.

```typescript
// src/core/extractor/types.ts

export interface ExtractedComponent {
  id: string;                    // Deterministic hash of selector + content
  selector: string;              // Most stable CSS selector found
  tagName: string;
  attributes: Record<string, string>;
  innerHTML: string;             // Raw inner HTML before cleaning
  computedStyles: CSSProperties; // Relevant computed styles only
  children: ExtractedComponent[];
  metadata: {
    depth: number;
    childCount: number;
    textLength: number;
  };
}
```

**Extraction strategy:**

1. Accept a root `Element` and a depth limit (default: 5).
2. Walk the subtree recursively, skipping `<script>`, `<style>`, `<noscript>`, and hidden elements (`display:none`, `visibility:hidden`, `aria-hidden=true`).
3. For each node, generate a selector via `selectorEngine` (prefers `data-testid` → `id` → stable class chain → nth-child fallback).
4. Capture only the computed styles that differ from browser defaults (reduces payload by ~70%).

### 3.2 Cleaner Module

Transforms raw extracted HTML and CSS into clean, portable markup.

**HTML cleaning pipeline:**

```
Raw innerHTML
    │
    ├─ Strip event handlers (on*)
    ├─ Remove internal IDs that break portability
    ├─ Normalise whitespace
    ├─ Remove data-* attrs not needed for rendering
    ├─ Resolve relative URLs → absolute
    └─ Output: CleanedHTML (string)
```

**CSS cleaning pipeline:**

```
ComputedStyles snapshot
    │
    ├─ Remove browser-default values
    ├─ Scope to component root selector
    ├─ Convert px values → rem where applicable
    ├─ Group into logical blocks (layout / typography / colour)
    └─ Output: ScopedCSS (string)
```

### 3.3 Detector Module

Identifies the frontend framework from static signatures without executing any framework-specific code.

```typescript
// src/core/detector/signatures.ts

export const FRAMEWORK_SIGNATURES: FrameworkSignature[] = [
  {
    name: 'React',
    weight: 10,
    checks: [
      { type: 'attr',    value: '__reactFiber' },
      { type: 'attr',    value: 'data-reactroot' },
      { type: 'global',  value: '__REACT_DEVTOOLS_GLOBAL_HOOK__' },
    ],
  },
  {
    name: 'Vue',
    weight: 10,
    checks: [
      { type: 'attr',    value: '__vue__' },
      { type: 'attr',    value: 'data-v-' },        // scoped style prefix
      { type: 'global',  value: '__VUE__' },
    ],
  },
  {
    name: 'Angular',
    weight: 10,
    checks: [
      { type: 'attr',    value: 'ng-version' },
      { type: 'attr',    value: '_nghost' },
      { type: 'global',  value: 'ng' },
    ],
  },
  // Svelte, SolidJS, Next.js, Nuxt, etc.
];
```

Detection returns a `DetectionResult` with confidence score, enabling the AI prompt to be tailored to the detected framework.

---

## 4. Chrome MV3 Adapter

### 4.1 Design Contract

Every adapter:
- Exposes an async interface that mirrors the Chrome API semantics.
- Is the **only** place `chrome.*` is called.
- Can be swapped with a mock for tests.

### 4.2 Storage Adapter

```typescript
// src/adapters/chrome/storage.ts

export interface IStorageAdapter {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export class ChromeStorageAdapter implements IStorageAdapter {
  constructor(private area: 'local' | 'sync' = 'local') {}

  async get<T>(key: string): Promise<T | undefined> {
    const result = await chrome.storage[this.area].get(key);
    return result[key] as T | undefined;
  }

  async set<T>(key: string, value: T): Promise<void> {
    await chrome.storage[this.area].set({ [key]: value });
  }

  async remove(key: string): Promise<void> {
    await chrome.storage[this.area].remove(key);
  }

  async clear(): Promise<void> {
    await chrome.storage[this.area].clear();
  }
}
```

### 4.3 Messaging Adapter

Abstracts `chrome.runtime.sendMessage` / `onMessage` with typed message contracts.

```typescript
export type MessageType =
  | 'EXTRACT_COMPONENT'
  | 'AI_CONVERT'
  | 'GET_SETTINGS'
  | 'CLEAR_CACHE';

export interface Message<T = unknown> {
  type: MessageType;
  payload: T;
}

export interface IMessagingAdapter {
  send<TPayload, TResponse>(msg: Message<TPayload>): Promise<TResponse>;
  on<TPayload>(type: MessageType, handler: (payload: TPayload) => void): void;
}
```

### 4.4 Service Worker (Background)

MV3 service workers are ephemeral. All persistent state goes through the Storage adapter.

```typescript
// src/background/serviceWorker.ts

import { ChromeStorageAdapter } from '../adapters/chrome/storage';
import { AIOrchestrator }       from '../core/ai/AIOrchestrator';
import { CacheManager }         from '../core/cache/CacheManager';

const storage = new ChromeStorageAdapter('local');
const cache   = new CacheManager(storage);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  // Must return true to keep channel open for async response
  handleMessage(message, sendResponse);
  return true;
});

async function handleMessage(message: Message, respond: (r: unknown) => void) {
  switch (message.type) {
    case 'AI_CONVERT': {
      const apiKey = await storage.get<string>('apiKey');
      const model  = await storage.get<string>('model') ?? 'openai/gpt-4o-mini';
      const ai     = new AIOrchestrator({ apiKey, model, cache });
      const result = await ai.convert(message.payload);
      respond({ ok: true, data: result });
      break;
    }
    // ...other cases
  }
}
```

### 4.5 Content Script

Runs in page context. Minimal surface area — only DOM reading and message passing.

```typescript
// src/content/contentScript.ts

import { DOMExtractor } from '../core/extractor/domExtractor';

document.addEventListener('pagewhisper:extract', async (e: CustomEvent) => {
  const target    = document.querySelector(e.detail.selector);
  const extractor = new DOMExtractor();
  const component = extractor.extract(target, { maxDepth: 5 });

  chrome.runtime.sendMessage({
    type: 'AI_CONVERT',
    payload: component,
  }).then(response => {
    document.dispatchEvent(new CustomEvent('pagewhisper:result', {
      detail: response,
    }));
  });
});
```

---

## 5. Technical Flow & Sequence Diagram

### 5.1 Happy Path: Component Extraction to Code

```
User         Popup UI      Content Script   Service Worker    AI Provider
  │              │                │                │               │
  │ clicks       │                │                │               │
  │ "Extract"    │                │                │               │
  │─────────────►│                │                │               │
  │              │ chrome.tabs    │                │               │
  │              │ .executeScript │                │               │
  │              │───────────────►│                │               │
  │              │                │ DOMExtractor   │               │
  │              │                │ .extract()     │               │
  │              │                │───────┐        │               │
  │              │                │       │        │               │
  │              │                │◄──────┘        │               │
  │              │                │ ExtractedComp  │               │
  │              │                │                │               │
  │              │                │ sendMessage    │               │
  │              │                │ AI_CONVERT     │               │
  │              │                │───────────────►│               │
  │              │                │                │ CacheManager  │
  │              │                │                │ .get(hash)    │
  │              │                │                │────────┐      │
  │              │                │                │        │      │
  │              │                │                │◄───────┘      │
  │              │                │                │               │
  │              │                │  [cache MISS]  │               │
  │              │                │                │ AIProvider    │
  │              │                │                │ .complete()   │
  │              │                │                │──────────────►│
  │              │                │                │               │
  │              │                │                │◄──────────────│
  │              │                │                │  GeneratedCode│
  │              │                │                │               │
  │              │                │                │ CacheManager  │
  │              │                │                │ .set(hash,val)│
  │              │                │                │────────┐      │
  │              │                │                │        │      │
  │              │                │                │◄───────┘      │
  │              │                │                │               │
  │              │                │◄───────────────│               │
  │              │                │  { ok, data }  │               │
  │              │◄───────────────│                │               │
  │              │ dispatchEvent  │                │               │
  │◄─────────────│                │                │               │
  │ sees result  │                │                │               │
```

### 5.2 Cache Hit Path

```
Content Script   Service Worker    CacheManager
      │                │                │
      │ AI_CONVERT     │                │
      │───────────────►│                │
      │                │ .get(hash)     │
      │                │───────────────►│
      │                │                │ found in
      │                │                │ chrome.storage
      │                │◄───────────────│
      │                │  CacheEntry    │
      │◄───────────────│                │
      │  { ok, data }  │                │
      │  (no AI call)  │                │
```

### 5.3 Error & Retry Path

```
Service Worker      AIOrchestrator      AIProvider
      │                   │                  │
      │ ai.convert(comp)  │                  │
      │──────────────────►│                  │
      │                   │ attempt 1        │
      │                   │─────────────────►│
      │                   │                  │ HTTP 429
      │                   │◄─────────────────│
      │                   │ wait(delay * 2^n)│
      │                   │──────┐           │
      │                   │      │           │
      │                   │◄─────┘           │
      │                   │ attempt 2        │
      │                   │─────────────────►│
      │                   │◄─────────────────│
      │                   │  GeneratedCode   │
      │◄──────────────────│                  │
```

---

## 6. Decoupled AI System

### 6.1 Provider Interface

```typescript
// src/core/ai/AIProvider.ts

export interface AIRequest {
  component: CleanedComponent;   // Extracted + cleaned DOM
  framework: DetectionResult;    // Detected framework info
  targetFramework: string;       // What to convert TO (e.g. "React + Tailwind")
  promptVersion: string;         // e.g. "v2.1"
}

export interface AIResponse {
  code: string;                  // Generated source code
  language: string;              // "tsx" | "vue" | "svelte" etc.
  tokensUsed: number;
  modelId: string;
  latencyMs: number;
}

export interface AIProvider {
  readonly id: string;           // e.g. "openrouter", "anthropic"
  readonly name: string;
  complete(request: AIRequest): Promise<AIResponse>;
  isAvailable(): Promise<boolean>;
}
```

### 6.2 AI Orchestrator

```typescript
// src/core/ai/AIOrchestrator.ts

export interface OrchestratorConfig {
  apiKey: string | undefined;
  model: string;
  cache: CacheManager;
  maxRetries?: number;           // default: 3
  retryDelayMs?: number;         // default: 1000
}

export class AIOrchestrator {
  private provider: AIProvider;

  constructor(private config: OrchestratorConfig) {
    // Provider resolved from model string prefix
    this.provider = ProviderFactory.create(config.model, config.apiKey);
  }

  async convert(component: ExtractedComponent): Promise<AIResponse> {
    const request  = this.buildRequest(component);
    const cacheKey = CacheManager.hashRequest(request);

    const cached = await this.config.cache.get(cacheKey);
    if (cached) return cached;

    const response = await this.withRetry(() =>
      this.provider.complete(request)
    );

    await this.config.cache.set(cacheKey, response);
    return response;
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    const max   = this.config.maxRetries ?? 3;
    const delay = this.config.retryDelayMs ?? 1000;

    for (let attempt = 1; attempt <= max; attempt++) {
      try {
        return await fn();
      } catch (err) {
        if (attempt === max || !isRetryable(err)) throw err;
        await sleep(delay * Math.pow(2, attempt - 1));
      }
    }
    throw new Error('unreachable');
  }
}
```

---

## 7. OpenRouter Integration

### 7.1 Provider Implementation

```typescript
// src/core/ai/providers/OpenRouterProvider.ts

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

export class OpenRouterProvider implements AIProvider {
  readonly id   = 'openrouter';
  readonly name = 'OpenRouter';

  constructor(private apiKey: string) {}

  async complete(request: AIRequest): Promise<AIResponse> {
    const prompt = PromptRegistry.get(request.promptVersion, request);
    const t0     = Date.now();

    const response = await fetch(OPENROUTER_API_URL, {
      method: 'POST',
      headers: {
        'Authorization':  `Bearer ${this.apiKey}`,
        'Content-Type':   'application/json',
        'HTTP-Referer':   'https://pagewhisper.dev',
        'X-Title':        'PageWhisper',
      },
      body: JSON.stringify({
        model:      request.model ?? 'openai/gpt-4o-mini',
        messages:   prompt.messages,
        max_tokens: 4096,
        temperature: 0.2,           // Low temp for deterministic code output
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new AIProviderError(response.status, body);
    }

    const data = await response.json();
    return {
      code:       data.choices[0].message.content,
      language:   inferLanguage(request.targetFramework),
      tokensUsed: data.usage.total_tokens,
      modelId:    data.model,
      latencyMs:  Date.now() - t0,
    };
  }

  async isAvailable(): Promise<boolean> {
    try {
      const r = await fetch('https://openrouter.ai/api/v1/models', {
        headers: { 'Authorization': `Bearer ${this.apiKey}` },
      });
      return r.ok;
    } catch {
      return false;
    }
  }
}
```

### 7.2 Supported Models (Phase A defaults)

| Model ID | Best for | Cost tier |
|---|---|---|
| `openai/gpt-4o-mini` | General conversion, fast | Low |
| `openai/gpt-4o` | Complex components, accurate | Medium |
| `anthropic/claude-sonnet-4-6` | Long contexts, detailed output | Medium |
| `anthropic/claude-opus-4-6` | Maximum quality | High |
| `google/gemini-flash-1.5` | Speed-optimised tasks | Low |

### 7.3 Error Classification

```typescript
export class AIProviderError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly body: string,
  ) {
    super(`AI provider error ${statusCode}`);
  }

  get isRetryable(): boolean {
    return this.statusCode === 429 || this.statusCode >= 500;
  }

  get isAuthError(): boolean {
    return this.statusCode === 401 || this.statusCode === 403;
  }
}
```

---

## 8. Deterministic Cache System

### 8.1 Design Goals

- Same component + same settings → always same cache key (deterministic).
- Cache stored in `chrome.storage.local` (Phase A/B) or remote KV (Phase C).
- Configurable TTL per entry (default: 7 days).
- Zero stale results: key includes prompt version, model ID, and target framework.

### 8.2 Cache Key Generation

```typescript
// src/core/cache/CacheManager.ts

import { createHash } from './hash';   // Web Crypto API SHA-256 wrapper

export interface CacheKeyInput {
  componentId: string;    // Deterministic hash of DOM content
  promptVersion: string;  // e.g. "v2.1"
  model: string;          // e.g. "openai/gpt-4o-mini"
  targetFramework: string;
}

export class CacheManager {
  static async hashRequest(input: CacheKeyInput): Promise<string> {
    const canonical = JSON.stringify({
      c: input.componentId,
      p: input.promptVersion,
      m: input.model,
      t: input.targetFramework,
    });
    return `pw:${await createHash(canonical)}`;
  }

  async get(key: string): Promise<CacheEntry | undefined> {
    const entry = await this.storage.get<CacheEntry>(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      await this.storage.remove(key);
      return undefined;
    }
    return entry;
  }

  async set(key: string, value: AIResponse, ttlDays = 7): Promise<void> {
    const entry: CacheEntry = {
      value,
      createdAt:  Date.now(),
      expiresAt:  Date.now() + ttlDays * 86_400_000,
    };
    await this.storage.set(key, entry);
  }
}
```

### 8.3 Cache Invalidation Rules

| Event | Action |
|---|---|
| User changes target framework | New key (framework included in hash) |
| Prompt version bumped | New key (version included in hash) |
| User changes model | New key (model included in hash) |
| DOM content changes | New key (componentId changes) |
| TTL expires | Auto-evict on next read |
| User clicks "Clear Cache" | Full `chrome.storage.local.clear()` |

### 8.4 Storage Budget

`chrome.storage.local` quota: **10 MB** (unlimited with `unlimitedStorage` permission).

- Average cache entry: ~8 KB (code + metadata).
- At 10 MB default: ~1,250 entries before eviction.
- Eviction strategy: LRU via `lastAccessedAt` timestamp on read.

---

## 9. Prompt Version Control

### 9.1 Why Version Prompts?

- Cache keys include prompt version → changing a prompt never returns stale cached output.
- A/B testing different prompt strategies without touching business logic.
- Rollback to a previous prompt if output quality degrades.

### 9.2 Versioned Prompt Registry

```typescript
// src/core/ai/prompts/index.ts

export interface PromptTemplate {
  version: string;
  systemMessage: string;
  buildUserMessage: (request: AIRequest) => string;
}

const registry: Record<string, PromptTemplate> = {};

export const PromptRegistry = {
  register(template: PromptTemplate): void {
    registry[template.version] = template;
  },
  get(version: string, request: AIRequest): { messages: ChatMessage[] } {
    const template = registry[version];
    if (!template) throw new Error(`Prompt version "${version}" not found`);
    return {
      messages: [
        { role: 'system', content: template.systemMessage },
        { role: 'user',   content: template.buildUserMessage(request) },
      ],
    };
  },
  latest(): string {
    return Object.keys(registry).sort().at(-1) ?? 'v1.0';
  },
};
```

### 9.3 Prompt v1.0 (Baseline)

```typescript
// src/core/ai/prompts/v1/index.ts

PromptRegistry.register({
  version: 'v1.0',
  systemMessage: `
You are an expert frontend developer. Your task is to convert extracted web components
into clean, production-ready code. Follow these rules strictly:
- Output ONLY the requested code, no explanations
- Use modern syntax appropriate for the target framework
- Preserve the visual structure and semantics of the original
- Use semantic HTML elements where possible
- Do NOT include any inline event handlers from the original
`.trim(),

  buildUserMessage: (req) => `
Convert the following extracted component to ${req.targetFramework}.
Detected source framework: ${req.framework.name} (confidence: ${req.framework.confidence}%)

### Extracted HTML
\`\`\`html
${req.component.cleanedHTML}
\`\`\`

### Scoped CSS
\`\`\`css
${req.component.scopedCSS}
\`\`\`

Output the complete ${req.targetFramework} component.
`.trim(),
});
```

### 9.4 Prompt Changelog

| Version | Date | Changes |
|---|---|---|
| `v1.0` | 2026-02-19 | Initial baseline prompt |

---

## 10. API Key Security

### 10.1 Threat Model

| Threat | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Key extracted from extension bundle | Low | High | Never hard-code; always read from storage |
| Key read from chrome.storage by malicious extension | Low | High | Phase C: server-side key, client gets session token |
| Key leaked in error logs | Medium | High | Sanitise all error messages before logging |
| Key exposed in network requests visible to extensions | Low | Medium | HTTPS only; no logging of Authorization header |
| XSS in options page injecting key | Low | High | Strict CSP; React sanitises by default |

### 10.2 Storage Strategy per Phase

```
Phase A (Internal)
  └─ chrome.storage.local
       • Never synced to cloud
       • Encrypted at OS level on most platforms
       • Access limited to extension origin

Phase B (Public CWS)
  └─ chrome.storage.local (same)
       • Clear UI disclosure: "your key never leaves your device"
       • Privacy policy required by CWS

Phase C (SaaS)
  └─ Server-side only
       • Extension holds a short-lived JWT
       • API key never transmitted to extension
       • Key stored in encrypted secrets manager (e.g. Vault, AWS Secrets Manager)
```

### 10.3 Key Handling Rules

```typescript
// GOOD — key only exists in memory during the request
const apiKey = await storage.get<string>('apiKey');
const response = await provider.complete(request, apiKey);
// apiKey reference dropped after response

// BAD — key leaked to console
console.log('Using key:', apiKey);    // ← NEVER do this

// BAD — key in URL
fetch(`https://api.example.com?key=${apiKey}`)  // ← NEVER do this

// GOOD — key in Authorization header only
fetch(url, { headers: { 'Authorization': `Bearer ${apiKey}` } });
```

### 10.4 Options Page Masking

- API key input uses `type="password"`.
- Key displayed masked after save (`sk-...****last4`).
- "Reveal" button requires a second click with explicit affordance.
- Key is **never** passed to UI components; only the service worker reads it from storage.

---

## 11. Technical Roadmap

### Phase A — Internal Tool (Current)

```
Sprint 1 · Foundation
  ✦ Project scaffold (Vite + TypeScript + React)
  ✦ manifest.json MV3 baseline
  ✦ ChromeStorageAdapter
  ✦ ChromeMessagingAdapter

Sprint 2 · Core Engine
  ✦ DOMExtractor (depth-limited walk)
  ✦ SelectorEngine (stable selector generation)
  ✦ HTMLCleaner + CSSCleaner
  ✦ FrameworkDetector + signature registry

Sprint 3 · AI Integration
  ✦ AIProvider interface
  ✦ OpenRouterProvider
  ✦ AIOrchestrator (retry + cache routing)
  ✦ Prompt v1.0 + PromptRegistry
  ✦ CacheManager (deterministic keys + TTL)

Sprint 4 · UI
  ✦ Popup: element picker + result display
  ✦ Options: API key input + model selector
  ✦ Content script overlay (hover highlight)

Sprint 5 · Hardening
  ✦ Unit tests for all core modules
  ✦ Error boundary in UI
  ✦ Rate-limit handling
  ✦ Storage quota management + LRU eviction
```

### Phase B — Chrome Web Store

```
  ✦ Privacy policy page
  ✦ CWS listing assets (screenshots, description, icons)
  ✦ Permissions audit (minimum required)
  ✦ CSP hardening (no unsafe-inline, no unsafe-eval)
  ✦ Telemetry module (opt-in, anonymous)
  ✦ Automated release pipeline (GitHub Actions → CWS API)
  ✦ User feedback / rating prompt
  ✦ Localisation (i18n) for top 5 locales
```

### Phase C — SaaS Platform

```
  ✦ Backend API (Node/Edge: auth, proxy, billing)
  ✦ Extension → JWT auth flow
  ✦ Server-side AI key management
  ✦ Redis/KV cache layer
  ✦ Usage dashboard (tokens used, cost estimate)
  ✦ Team workspaces + shared history
  ✦ Webhook notifications
  ✦ REST API for programmatic access
  ✦ Billing integration (Stripe)
```

---

## 12. Production Checklist

### 12.1 Security

- [ ] API key never hard-coded, never logged, never in URL params
- [ ] `Content-Security-Policy` header in all HTML pages
- [ ] No `eval()` or `new Function()` anywhere in codebase
- [ ] `externally_connectable` in manifest scoped to exact allowed origins
- [ ] `web_accessible_resources` limited to minimum required assets
- [ ] All user-supplied input sanitised before DOM insertion
- [ ] `chrome.storage.local` used (not `sync`) for sensitive data

### 12.2 Performance

- [ ] Content script < 50 KB bundled (lazy-load non-critical paths)
- [ ] Service worker wakes in < 200 ms for typical operations
- [ ] DOM extraction completes in < 100 ms for components ≤ depth 5
- [ ] Cache hit path returns in < 10 ms
- [ ] AI request timeout set to 30 s with user-visible loading state

### 12.3 Reliability

- [ ] All AI calls wrapped in retry with exponential backoff
- [ ] Graceful degradation when AI provider is unavailable
- [ ] Storage quota checked before writing new cache entries
- [ ] LRU eviction triggers before hitting quota limit
- [ ] All async paths have error boundaries

### 12.4 Code Quality

- [ ] TypeScript strict mode enabled (`"strict": true`)
- [ ] No `any` types in core modules
- [ ] ESLint + Prettier configured and passing
- [ ] Unit tests ≥ 80% coverage on core modules
- [ ] No circular dependencies (`madge` or `dependency-cruiser` check)
- [ ] All public interfaces documented with JSDoc

### 12.5 Chrome Web Store (Phase B)

- [ ] All permissions justified in CWS listing description
- [ ] Privacy policy URL provided
- [ ] Extension tested on Chrome stable, beta, and canary
- [ ] Manifest `version` follows semver (`major.minor.patch`)
- [ ] Icons: 16×16, 32×32, 48×48, 128×128 (PNG, no alpha issues)
- [ ] Screenshot set: 1280×800 or 640×400 (min 1, max 5)

---

## 13. Technical Risks

### Risk Matrix

| # | Risk | Probability | Impact | Severity | Mitigation |
|---|---|---|---|---|---|
| R1 | OpenRouter API breaking change | Low | High | **Medium** | Abstract behind `AIProvider` interface; swap provider without core changes |
| R2 | Chrome MV3 restrictions tighten | Medium | Medium | **Medium** | Follow Chrome Extensions blog; adapter layer isolates all `chrome.*` calls |
| R3 | Service worker killed mid-request | Medium | Low | **Low** | Idempotent operations; cache partial state; retry on wake |
| R4 | `chrome.storage.local` quota exceeded | Low | Medium | **Low** | LRU eviction + quota check before write; `unlimitedStorage` permission for Phase B |
| R5 | AI output quality inconsistent | High | Medium | **Medium** | Prompt versioning + A/B testing; user feedback loop; model fallback chain |
| R6 | API key extracted by malicious extension | Low | High | **Medium** | Phase C server-side keys; document threat model; educate users |
| R7 | DOM extraction breaks on SPA navigation | Medium | Medium | **Medium** | Content script listens for `history.pushState` + `popstate`; re-init on navigation |
| R8 | Selector generation produces unstable selectors | Medium | Medium | **Medium** | Selector quality score; prefer data-testid > id > stable class > nth-child |
| R9 | Rate limit from OpenRouter on heavy use | Medium | Low | **Low** | Exponential backoff; cache aggressively; surface limit info to user |
| R10 | CWS review rejection (Phase B) | Low | High | **Medium** | Minimal permissions; clear privacy policy; test with CWS pre-review checklist |

### R5 Deep-dive: AI Output Quality

This is the highest-probability risk. Mitigation layers:

1. **Prompt versioning** — iterate prompts without cache pollution.
2. **Temperature 0.2** — low randomness for deterministic code output.
3. **Model fallback chain** — if primary model fails quality check, retry with higher-tier model.
4. **User feedback signal** — thumbs up/down on results; store locally to inform prompt iteration.
5. **Output validation** — lightweight parse check (balanced braces, valid JSX) before returning to user.

### R7 Deep-dive: SPA Navigation

Single-Page Applications replace DOM without full page reload. The content script must:

```typescript
// Re-initialise on SPA navigation
let lastUrl = location.href;

const observer = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    initPageWhisper();   // Re-attach overlay and listeners
  }
});

observer.observe(document.body, { childList: true, subtree: true });
window.addEventListener('popstate', initPageWhisper);
```

---

## Appendix A — Glossary

| Term | Definition |
|---|---|
| **Core Engine** | The set of modules (`extractor`, `cleaner`, `detector`, `ai`, `cache`) that contain zero Chrome API imports and can run in any JavaScript environment |
| **Adapter** | A thin module that wraps a platform-specific API (Chrome, Web, Node) and exposes it through a generic interface consumed by the Core Engine |
| **Deterministic cache key** | A SHA-256 hash of the inputs that produced a result, ensuring the same inputs always map to the same cache entry regardless of when or where the hash is computed |
| **Prompt version** | A labelled, immutable snapshot of a prompt template included in cache keys to prevent stale outputs after prompt changes |
| **MV3** | Chrome Extension Manifest Version 3; uses a service worker instead of a persistent background page |
| **BYOK** | Bring Your Own Key; Phase B model where users supply their own OpenRouter API key |

## Appendix B — Technology Decisions Log

| Decision | Chosen | Rejected | Rationale |
|---|---|---|---|
| Extension manifest version | MV3 | MV2 | MV2 deprecated by Chrome; MV3 required for new CWS listings |
| UI framework | React | Vue, Svelte | Team familiarity; large ecosystem; strong TypeScript support |
| Build tool | Vite | Webpack, esbuild | Fastest HMR; excellent TypeScript support; simpler config |
| AI provider abstraction | Interface + Factory | Direct SDK usage | Enables provider swap without core changes |
| Cache storage (Phase A) | `chrome.storage.local` | IndexedDB, Cache API | Simplest API; survives service worker restarts; adequate for Phase A/B |
| Cache key algorithm | SHA-256 (Web Crypto) | MD5, CRC32 | Collision-resistant; native browser API; no external dependency |
| Prompt strategy | System + User message | Few-shot, chain-of-thought | Simpler token usage; sufficient quality at temperature 0.2 |
