# PageWhisper

<p align="center">
  <img src="icons/logo-pagewhisper.png" alt="PageWhisper Logo" width="200">
</p>

<p align="center">
  <strong>Extract UI components from any webpage and convert them to production-ready code with AI</strong>
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#installation">Installation</a> •
  <a href="#usage">Usage</a> •
  <a href="#development">Development</a> •
  <a href="#architecture">Architecture</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.0.0-purple" alt="Version">
  <img src="https://img.shields.io/badge/chrome-MV3-green" alt="Chrome MV3">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License">
  <img src="https://img.shields.io/badge/tests-128%20passing-brightgreen" alt="Tests">
</p>

---

## Overview

PageWhisper is a Chrome Extension (Manifest V3) that inspects any web page, extracts UI components from the DOM, cleans and normalizes the extracted HTML/CSS, detects the frontend framework in use, and converts the result to production-ready code through a configurable AI provider.

### Supported Output Frameworks

- **React + Tailwind CSS** (default)
- **Vue 3 (Composition API)**
- **Angular (Standalone)**
- **Svelte**
- **HTML + CSS**
- **React Native**

### Supported AI Models

| Model | Provider | Best For | Cost |
|-------|----------|----------|------|
| GPT-4o-mini | OpenAI | General conversion, fast | 🟢 Low |
| GPT-4o | OpenAI | Complex components | 🟡 Medium |
| Claude Sonnet 4.6 | Anthropic | Long contexts | 🟡 Medium |
| Claude Opus 4.6 | Anthropic | Maximum quality | 🔴 High |
| Gemini Flash 1.5 | Google | Speed-optimized | 🟢 Low |
| Llama 3.1 8B Free | Meta | Free tier | ✅ Free |

---

## Features

### 🎯 Smart Component Extraction
- **Depth-limited DOM walking** - Extract components without capturing entire page
- **Intelligent selector generation** - Prefers `data-testid` > stable IDs > semantic classes
- **Framework-agnostic** - Works with React, Vue, Angular, Svelte, vanilla HTML

### 🧹 Code Cleaning Pipeline
- **HTML sanitization** - Removes event handlers, internal IDs, non-portable attributes
- **CSS normalization** - Removes browser defaults, scopes styles to component
- **URL resolution** - Converts relative URLs to absolute

### 🔍 Framework Detection
- **Automatic detection** - Identifies React, Vue, Angular, Svelte, and more
- **Confidence scoring** - Reports detection certainty for each framework
- **CSS framework detection** - Recognizes Tailwind, Bootstrap, Material UI

### 🤖 AI-Powered Conversion
- **Multi-provider support** - OpenRouter, Anthropic, mock provider for testing
- **Prompt versioning** - Cache-safe prompt updates with version control
- **Retry with backoff** - Automatic retry on rate limits and transient errors

### 💾 Deterministic Caching
- **SHA-256 cache keys** - Same input always produces same key
- **TTL-based expiry** - Configurable cache lifetime (default: 7 days)
- **LRU eviction** - Automatic cleanup when storage is full

### 🔒 Security First
- **API key never logged** - Keys stored locally, never transmitted except to AI provider
- **CSP hardened** - No `unsafe-inline` or `unsafe-eval`
- **Minimal permissions** - Only `activeTab` and `storage` required

---

## Installation

### From Source (Development)

```bash
# Clone the repository
git clone https://github.com/Rosten1805/pagewhisper-chrome-extension.git
cd pagewhisper-chrome-extension

# Install dependencies
npm install

# Build the extension
npm run build

# The extension will be in the `dist/` folder
```

### Load in Chrome

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top-right)
3. Click **Load unpacked**
4. Select the `dist/` folder
5. Configure your OpenRouter API key in the extension options

### Get API Key

1. Visit [OpenRouter Keys](https://openrouter.ai/keys)
2. Create an account and generate an API key
3. Free models are available without credits!

---

## Usage

### Basic Workflow

1. **Click the extension icon** in Chrome toolbar
2. **Select target framework** from dropdown (e.g., "React + Tailwind CSS")
3. **Click "Select Element"** to enter selection mode
4. **Hover over elements** on the page - they'll highlight
5. **Click to select** the component you want to extract
6. **Wait for conversion** - the AI will generate production-ready code
7. **Copy the code** and use it in your project

### Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `ESC` | Cancel selection mode |

### Options Page

Access via right-click extension icon → **Options**:

- **API Key Management** - Store and validate your OpenRouter key
- **Model Selection** - Choose between free and premium models
- **Cache Management** - View stats and clear cached responses

---

## Development

### Prerequisites

- Node.js 20+
- npm 10+
- Chrome 102+

### Commands

```bash
# Install dependencies
npm install

# Start development build (watch mode)
npm run dev

# Build for production
npm run build

# Run tests
npm test

# Run tests in watch mode
npm run test:watch

# Type checking
npm run typecheck

# Linting
npm run lint

# Create extension package for CWS
make package
```

### Project Structure

```
pagewhisper/
├── manifest.json              # Chrome MV3 manifest
├── src/
│   ├── core/                  # Zero Chrome imports - testable
│   │   ├── extractor/         # DOM extraction
│   │   ├── cleaner/           # HTML/CSS cleaning
│   │   ├── detector/          # Framework detection
│   │   ├── prompts/           # Versioned AI prompts
│   │   └── hash/              # Deterministic hashing
│   ├── ai/                    # AI system
│   │   ├── providers/         # OpenRouter, Mock
│   │   ├── cache/             # Deterministic cache
│   │   ├── retry/             # Exponential backoff
│   │   └── errors/            # Typed error hierarchy
│   ├── adapters/chrome/       # Chrome API wrappers
│   ├── background/            # Service worker
│   ├── content/               # Content script
│   ├── ui/                    # React UI components
│   ├── telemetry/             # Opt-in analytics
│   └── feedback/              # Rating prompts
├── server/                    # Phase C backend (SaaS)
├── tests/                     # Test files
├── public/                    # Static assets
│   ├── _locales/              # i18n translations
│   └── privacy/               # Privacy policy
├── docker/                    # Docker configuration
└── .github/workflows/         # CI/CD pipelines
```

### Docker Development

```bash
# Start development environment
docker-compose up extension

# Full stack with backend (Phase C)
docker-compose -f docker-compose.full.yml up

# Build production image
docker build -t pagewhisper:latest .
```

### Testing

```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage

# Test structure
tests/
├── setup.ts                   # Chrome API mocks
├── core/                      # Core engine tests
│   ├── selectorEngine.test.ts
│   ├── htmlCleaner.test.ts
│   └── frameworkDetector.test.ts
├── ai/                        # AI system tests
│   ├── cacheManager.test.ts
│   └── aiOrchestrator.test.ts
├── adapters/                  # Chrome adapter tests
│   └── storage.test.ts
└── ui/                        # UI component tests
    └── ErrorBoundary.test.tsx
```

---

## Architecture

### Layer Diagram

```
┌─────────────────────────────────────────────────────────┐
│                     UI Layer (React)                     │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │   Popup     │  │ Options Page │  │ Content Overlay│  │
│  └──────┬──────┘  └──────┬───────┘  └───────┬───────┘  │
└─────────┼────────────────┼──────────────────┼──────────┘
          │                │                  │
┌─────────┼────────────────┼──────────────────┼──────────┐
│         ┼────── Chrome Adapter Layer ───────┼          │
│  ┌──────┴────────────────┴──────────────────┴───────┐  │
│  │  ChromeStorageAdapter · ChromeMessagingAdapter   │  │
│  └────────────────────────────┬────────────────────┘  │
└───────────────────────────────┼───────────────────────┘
                                │
┌───────────────────────────────┼───────────────────────┐
│                    Core Engine                         │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐│
│  │  Extractor   │  │   Cleaner    │  │   Detector    ││
│  └──────┬───────┘  └──────┬───────┘  └───────┬───────┘│
│         └─────────────────┼──────────────────┘        │
│                           │                           │
│                  ┌────────┴────────┐                  │
│                  │  AI Orchestrator│                  │
│                  └────────┬────────┘                  │
└───────────────────────────┼───────────────────────────┘
                            │
┌───────────────────────────┼───────────────────────────┐
│                    AI Provider Layer                   │
│  ┌────────────────┐  ┌────────────────┐  ┌───────────┐│
│  │OpenRouterProv. │  │ AnthropicProv. │  │MockProv.  ││
│  └────────────────┘  └────────────────┘  └───────────┘│
└───────────────────────────────────────────────────────┘
```

### Design Principles

| Principle | Implementation |
|-----------|----------------|
| **Core Engine has zero Chrome imports** | Enables unit testing without mocking |
| **AI module exposes single provider interface** | Swap providers without touching extraction logic |
| **Extraction logic never imports UI** | Prevents coupling, enables headless execution |
| **All async side effects through adapters** | Phase migration = config change, not rewrite |

---

## Technology Stack

### Frontend (Extension)

| Category | Technology | Version |
|----------|------------|---------|
| **UI Framework** | React | 18.2 |
| **Build Tool** | Vite | 5.1 |
| **Language** | TypeScript | 5.3 |
| **Manifest** | Chrome MV3 | - |
| **Testing** | Vitest + Testing Library | 1.3 |
| **Linting** | ESLint | 8.57 |

### Backend (Phase C)

| Category | Technology |
|----------|------------|
| **Runtime** | Node.js 20 |
| **Framework** | Fastify |
| **Database** | PostgreSQL 16 |
| **Cache** | Redis 7 |
| **Auth** | JWT |
| **Payments** | Stripe |

### Infrastructure

| Category | Technology |
|----------|------------|
| **Containerization** | Docker |
| **CI/CD** | GitHub Actions |
| **Hosting** | Chrome Web Store |

---

## Roadmap

### ✅ Phase A - Internal Tool (Completed)
- [x] Project scaffold (Vite + TypeScript + React)
- [x] Core Engine (Extractor, Cleaner, Detector)
- [x] AI Integration (OpenRouter, Cache, Prompts)
- [x] UI (Popup, Options, Content Script)
- [x] Testing & Error Handling

### ✅ Phase B - Chrome Web Store (Completed)
- [x] Privacy policy page
- [x] i18n localization (en, es)
- [x] CSP hardening
- [x] Telemetry module (opt-in)
- [x] User feedback/rating prompt
- [x] GitHub Actions CI/CD

### 🔄 Phase C - SaaS Platform (Planned)
- [ ] Backend API (Fastify)
- [ ] User authentication (JWT)
- [ ] Subscription tiers (Stripe)
- [ ] Server-side AI key management
- [ ] Team collaboration
- [ ] Conversion history
- [ ] Webhook notifications

---

## API Reference

### Message Types (Extension Internal)

```typescript
// Popup ↔ Service Worker
type MessageType =
  | 'EXTRACT_COMPONENT'
  | 'AI_CONVERT'
  | 'GET_SETTINGS'
  | 'SAVE_SETTINGS'
  | 'CLEAR_CACHE'
  | 'GET_CACHE_STATS'
  | 'FLOW_START'
  | 'FLOW_CANCEL';
```

### Cache Key Structure

```typescript
interface CacheKeyInput {
  componentId: string;      // SHA-256 hash of DOM content
  promptVersion: string;    // e.g., "v1.0"
  modelId: string;          // e.g., "openai/gpt-4o-mini"
  targetFramework: string;  // e.g., "React + Tailwind CSS"
}

// Result: "pw:<sha256-hash>"
```

### Error Types

```typescript
type AIErrorCode =
  | 'RATE_LIMIT'      // 429 - retry after delay
  | 'AUTH_ERROR'      // 401/403 - invalid API key
  | 'QUOTA_EXCEEDED'  // 402 - insufficient credits
  | 'CONTEXT_LENGTH'  // 400 - component too large
  | 'NETWORK_ERROR'   // fetch() failed
  | 'TIMEOUT'         // Request exceeded 30s
  | 'VALIDATION_ERROR'; // Invalid input
```

---

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Commit Convention

```
feat:     New feature
fix:      Bug fix
docs:     Documentation
style:    Formatting
refactor: Code restructuring
test:     Adding tests
chore:    Maintenance
```

---

## License

MIT License - see [LICENSE](LICENSE) for details.

---

## Author

**Cristina Gómez-Limón**
- Website: [cristinagomez-limon.com](https://www.cristinagomez-limon.com)
- GitHub: [@Rosten1805](https://github.com/Rosten1805)

---

## Acknowledgments

- [OpenRouter](https://openrouter.ai/) - AI model gateway
- [React](https://react.dev/) - UI framework
- [Vite](https://vitejs.dev/) - Build tool
- [Vitest](https://vitest.dev/) - Testing framework
- [Fastify](https://fastify.dev/) - Backend framework
