// =============================================================================
// PageWhisper — Content Script
//
// Injected into web pages to:
//   1. Serialize DOM nodes for extraction
//   2. Highlight elements during selection
//   3. Collect framework detection signals
//   4. Communicate with the service worker
//
// Runs in the context of the web page (isolated world).
// =============================================================================

import type { SerializedNode, FrameworkSignals } from '../core/types';
import type { MessagePayloads } from '../adapters/chrome/messaging';

// -----------------------------------------------------------------------------
// State
// -----------------------------------------------------------------------------

let isSelectionMode = false;
let hoveredElement: Element | null = null;
let selectedElement: Element | null = null;
let overlayEl: HTMLElement | null = null;
let tooltipEl: HTMLElement | null = null;
let resizeObserver: ResizeObserver | null = null;

// -----------------------------------------------------------------------------
// Initialization
// -----------------------------------------------------------------------------

function init(): void {
  console.log('[PageWhisper] Content script initializing...');

  // Create overlay elements
  createOverlay();
  createTooltip();

  // Listen for messages from service worker
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    console.log('[PageWhisper] Received message:', message.type);
    handleMessage(message)
      .then(sendResponse)
      .catch((err) => {
        console.error('[PageWhisper] Error:', err);
        sendResponse({ error: err.message });
      });
    return true; // Keep channel open for async response
  });

  // Listen for keyboard shortcuts
  document.addEventListener('keydown', handleKeyDown);

  // Re-initialize on SPA navigation
  observeNavigation();

  console.log('[PageWhisper] Content script initialized successfully');
  console.log('[PageWhisper] Overlay element:', overlayEl ? 'created' : 'FAILED');
  console.log('[PageWhisper] Tooltip element:', tooltipEl ? 'created' : 'FAILED');
}

// -----------------------------------------------------------------------------
// Message Handling
// -----------------------------------------------------------------------------

async function handleMessage(message: { type: string; payload?: unknown }): Promise<unknown> {
  switch (message.type) {
    case 'HIGHLIGHT_ELEMENT':
      return highlightElement(message.payload as MessagePayloads['HIGHLIGHT_ELEMENT']);

    case 'CLEAR_HIGHLIGHT':
      return clearHighlight();

    case 'EXTRACT_ELEMENT':
      return extractElement(message.payload as MessagePayloads['EXTRACT_ELEMENT']);

    case 'START_SELECTION':
      return startSelectionMode();

    case 'STOP_SELECTION':
      return stopSelectionMode();

    case 'GET_FRAMEWORK_SIGNALS':
      return getFrameworkSignals();

    default:
      return { error: `Unknown message type: ${message.type}` };
  }
}

// -----------------------------------------------------------------------------
// Selection Mode
// -----------------------------------------------------------------------------

function startSelectionMode(): { success: boolean } {
  isSelectionMode = true;
  document.body.style.cursor = 'crosshair';

  // Use ALL possible events to ensure we catch the selection
  // pointerdown is the earliest, then mousedown, then click
  document.addEventListener('mouseover', handleMouseOver, true);
  document.addEventListener('mouseout', handleMouseOut, true);
  document.addEventListener('pointerdown', handlePointerDown, true);
  document.addEventListener('mousedown', handleClick, true);
  document.addEventListener('click', handleClickCapture, true);
  document.addEventListener('mouseup', handleClickCapture, true);

  // Show tooltip
  if (tooltipEl) {
    tooltipEl.style.display = 'block';
  }

  console.log('[PageWhisper] Selection mode started - all listeners attached');
  return { success: true };
}

function stopSelectionMode(): { success: boolean } {
  isSelectionMode = false;
  document.body.style.cursor = '';

  document.removeEventListener('mouseover', handleMouseOver, true);
  document.removeEventListener('mouseout', handleMouseOut, true);
  document.removeEventListener('pointerdown', handlePointerDown, true);
  document.removeEventListener('mousedown', handleClick, true);
  document.removeEventListener('click', handleClickCapture, true);
  document.removeEventListener('mouseup', handleClickCapture, true);

  clearHighlight();

  console.log('[PageWhisper] Selection mode stopped');
  return { success: true };
}

function handleMouseOver(e: MouseEvent): void {
  if (!isSelectionMode) return;

  const target = e.target as Element;
  if (target === overlayEl || target === tooltipEl) return;

  hoveredElement = target;
  console.log('[PageWhisper] Hovering over:', target.tagName, target.className);
  highlight(target);
}

function handleMouseOut(_e: MouseEvent): void {
  if (!isSelectionMode) return;
  // Keep highlight until next element is hovered
}

function handlePointerDown(e: PointerEvent): void {
  if (!isSelectionMode) return;

  console.log('[PageWhisper] POINTERDOWN detected!', e.target);

  // This is the earliest event - capture the element here
  const target = e.target as Element;
  if (target === overlayEl || target === tooltipEl) return;

  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();

  selectedElement = target;

  // Get selector and serialize the element immediately
  const selector = getSelector(target);
  console.log('[PageWhisper] Element selected via pointerdown:', selector);

  // Serialize the element now while we have access to it
  const serializedNode = serializeNode(target, 0, 5);

  // Store selection in chrome.storage for popup to retrieve when user reopens it
  chrome.storage.local.set({
    pendingSelection: {
      selector,
      serializedNode,
      timestamp: Date.now(),
    }
  }).then(() => {
    console.log('[PageWhisper] Selection stored - click extension icon to continue');
    // Show a notification to the user
    showSelectionCompleteNotification();
  }).catch((err) => {
    console.error('[PageWhisper] Failed to store selection:', err);
  });

  // Stop selection mode
  stopSelectionMode();
}

function showSelectionCompleteNotification(): void {
  // Remove tooltip
  if (tooltipEl) {
    tooltipEl.textContent = '✓ Element selected! Click the extension icon to continue';
    tooltipEl.style.background = '#059669';
    tooltipEl.style.display = 'block';

    // Hide after 3 seconds
    setTimeout(() => {
      if (tooltipEl) {
        tooltipEl.style.display = 'none';
        tooltipEl.textContent = 'Click to select element · ESC to cancel';
        tooltipEl.style.background = '#1f2937';
      }
    }, 3000);
  }
}

function handleClick(e: MouseEvent): void {
  if (!isSelectionMode) return;

  console.log('[PageWhisper] mousedown detected');

  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();

  const target = e.target as Element;
  if (target === overlayEl || target === tooltipEl) return;

  selectedElement = target;

  // Send selection to service worker
  const selector = getSelector(target);
  console.log('[PageWhisper] Element selected:', selector);

  chrome.runtime.sendMessage({
    type: 'ELEMENT_SELECTED',
    payload: {
      selector,
      tagName: target.tagName.toLowerCase(),
    },
  }).then(() => {
    console.log('[PageWhisper] ELEMENT_SELECTED sent successfully');
  }).catch((err) => {
    console.error('[PageWhisper] Failed to send ELEMENT_SELECTED:', err);
  });

  // Stop selection mode after sending message
  stopSelectionMode();
}

function handleClickCapture(e: MouseEvent): void {
  if (!isSelectionMode) return;

  // Just prevent default in capture phase
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
}

function handleKeyDown(e: KeyboardEvent): void {
  // ESC to cancel selection
  if (e.key === 'Escape' && isSelectionMode) {
    stopSelectionMode();
    chrome.runtime.sendMessage({
      type: 'SELECTION_CANCELLED',
      payload: undefined,
    });
  }
}

// -----------------------------------------------------------------------------
// Highlighting
// -----------------------------------------------------------------------------

function createOverlay(): void {
  if (overlayEl) return;

  overlayEl = document.createElement('div');
  overlayEl.id = 'pagewhisper-overlay';
  overlayEl.style.cssText = `
    position: absolute;
    pointer-events: none;
    z-index: 2147483646;
    background: rgba(157, 59, 225, 0.15);
    border: 1px solid rgba(157, 59, 225, 0.9);
    border-radius: 4px;
    transition: all 0.1s ease-out;
    display: none;
    box-shadow: 0 0 15px rgba(157, 59, 225, 0.6);
    box-sizing: border-box;
  `;
  document.body.appendChild(overlayEl);
  console.log('[PageWhisper] Overlay created');
}

function createTooltip(): void {
  if (tooltipEl) return;

  tooltipEl = document.createElement('div');
  tooltipEl.id = 'pagewhisper-tooltip';
  tooltipEl.style.cssText = `
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    padding: 8px 16px;
    background: #1f2937;
    color: white;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 14px;
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    z-index: 2147483647;
    display: none;
    white-space: nowrap;
  `;
  tooltipEl.textContent = 'Click to select element · ESC to cancel';
  document.body.appendChild(tooltipEl);
}

function highlight(target: Element): void {
  if (!overlayEl || !tooltipEl) {
    console.log('[PageWhisper] highlight: overlay or tooltip missing');
    return;
  }

  const updateOverlay = () => {
    if (!overlayEl || !hoveredElement) return;

    const rect = target.getBoundingClientRect();
    const scrollX = window.scrollX || window.pageXOffset;
    const scrollY = window.scrollY || window.pageYOffset;

    overlayEl.style.display = 'block';
    overlayEl.style.top = `${rect.top + scrollY}px`;
    overlayEl.style.left = `${rect.left + scrollX}px`;
    overlayEl.style.width = `${rect.width}px`;
    overlayEl.style.height = `${rect.height}px`;
  };

  updateOverlay();

  // Setup ResizeObserver to update overlay when page/element resizes
  if (resizeObserver) {
    resizeObserver.disconnect();
  }
  resizeObserver = new ResizeObserver(() => {
    updateOverlay();
  });
  resizeObserver.observe(document.body);
  if (target !== document.body) {
    resizeObserver.observe(target as Element);
  }

  // Update on scroll
  const scrollHandler = () => updateOverlay();
  window.addEventListener('scroll', scrollHandler, { passive: true });

  tooltipEl.style.display = 'block';
}

function highlightElement(payload: MessagePayloads['HIGHLIGHT_ELEMENT']): { success: boolean } {
  const { selector, scrollTo } = payload;

  const target = document.querySelector(selector);
  if (!target) {
    return { success: false };
  }

  if (scrollTo) {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  highlight(target);
  return { success: true };
}

function clearHighlight(): { success: boolean } {
  if (overlayEl) {
    overlayEl.style.display = 'none';
  }
  if (tooltipEl) {
    tooltipEl.style.display = 'none';
  }
  hoveredElement = null;
  return { success: true };
}

// -----------------------------------------------------------------------------
// DOM Extraction
// -----------------------------------------------------------------------------

function extractElement(payload: MessagePayloads['EXTRACT_ELEMENT']): { serializedNode: SerializedNode; selector: string } {
  const { selector, maxDepth = 5 } = payload;

  const target = document.querySelector(selector);
  if (!target) {
    throw new Error(`Element not found: ${selector}`);
  }

  const serializedNode = serializeNode(target, 0, maxDepth);

  return {
    serializedNode,
    selector,
  };
}

function serializeNode(element: Element, depth: number, maxDepth: number): SerializedNode {
  const tag = element.tagName.toLowerCase();

  // Collect attributes
  const attributes: Record<string, string> = {};
  for (const attr of element.attributes) {
    attributes[attr.name] = attr.value;
  }

  // Collect computed styles (only those that differ from defaults)
  const computedStyles = getRelevantStyles(element as HTMLElement);

  // Get text content (direct text only, not from children)
  let textContent = '';
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      textContent += node.textContent ?? '';
    }
  }

  // Serialize children
  const children: SerializedNode[] =
    depth < maxDepth
      ? Array.from(element.children)
          .filter(child => shouldInclude(child))
          .map(child => serializeNode(child, depth + 1, maxDepth))
      : [];

  return {
    tagName: tag,
    attributes,
    textContent: textContent.trim(),
    children,
    computedStyles,
    xpath: getXPath(element),
    depth,
  };
}

function shouldInclude(element: Element): boolean {
  const tag = element.tagName.toLowerCase();

  // Skip certain elements
  if (['script', 'style', 'noscript', 'template', 'meta', 'link'].includes(tag)) {
    return false;
  }

  // Skip hidden elements
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false;
  }

  if (element.getAttribute('aria-hidden') === 'true') {
    return false;
  }

  return true;
}

function getRelevantStyles(element: HTMLElement): Record<string, string> {
  const computed = getComputedStyle(element);
  const result: Record<string, string> = {};

  // Properties we care about for extraction
  const relevantProps = [
    // Layout
    'display', 'position', 'flex-direction', 'flex-wrap', 'justify-content',
    'align-items', 'gap', 'grid-template-columns', 'grid-template-rows',
    // Box model
    'width', 'height', 'padding', 'margin', 'border', 'border-radius',
    // Typography
    'font-size', 'font-weight', 'font-family', 'line-height', 'text-align',
    // Colors
    'color', 'background-color',
    // Visual
    'box-shadow', 'opacity', 'overflow',
  ];

  for (const prop of relevantProps) {
    const value = computed.getPropertyValue(prop);
    if (value) {
      result[prop] = value;
    }
  }

  return result;
}

// -----------------------------------------------------------------------------
// Selector Generation
// -----------------------------------------------------------------------------

function getSelector(element: Element): string {
  // Priority: data-testid > id > aria-label > class > tag + nth-child

  const testId = element.getAttribute('data-testid');
  if (testId) {
    return `[data-testid="${testId}"]`;
  }

  const id = element.id;
  if (id && !isUnstableId(id)) {
    return `#${CSS.escape(id)}`;
  }

  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel) {
    return `${element.tagName.toLowerCase()}[aria-label="${ariaLabel}"]`;
  }

  // Try stable classes
  const classes = Array.from(element.classList);
  const stableClass = classes.find(c =>
    !c.includes(':') &&
    !c.startsWith('_') &&
    !c.startsWith('css-') &&
    !c.startsWith('sc-') &&
    !c.startsWith('styles_')
  );

  if (stableClass) {
    const selector = `${element.tagName.toLowerCase()}.${CSS.escape(stableClass)}`;
    // Check uniqueness
    if (document.querySelectorAll(selector).length === 1) {
      return selector;
    }
  }

  // Fallback: tag + nth-child
  const parent = element.parentElement;
  if (parent) {
    const siblings = Array.from(parent.children);
    const index = siblings.indexOf(element) + 1;
    return `${element.tagName.toLowerCase()}:nth-child(${index})`;
  }

  return element.tagName.toLowerCase();
}

function isUnstableId(id: string): boolean {
  const unstablePatterns = [
    /^:r[a-z0-9]+:$/,        // React useId
    /^radix-/,               // Radix UI
    /^ember\d+$/,            // Ember
    /^react-select-/,        // react-select
    /^cdk-/,                 // Angular CDK
    /^mui-/,                 // Material UI
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // UUID
  ];

  return unstablePatterns.some(p => p.test(id));
}

function getXPath(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let index = 1;
    let sibling: Element | null = current.previousElementSibling;

    while (sibling) {
      if (sibling.tagName === current.tagName) {
        index++;
      }
      sibling = sibling.previousElementSibling;
    }

    const part = `${current.tagName.toLowerCase()}[${index}]`;
    parts.unshift(part);
    current = current.parentElement;
  }

  return '/' + parts.join('/');
}

// -----------------------------------------------------------------------------
// Framework Detection
// -----------------------------------------------------------------------------

function getFrameworkSignals(): FrameworkSignals {
  const presentAttributes: string[] = [];
  const globalKeys: string[] = [];
  const scriptSources: string[] = [];
  const metaTags: Array<{ name: string; content: string }> = [];

  // Collect attributes from all elements
  document.querySelectorAll('*').forEach(el => {
    for (const attr of el.attributes) {
      presentAttributes.push(attr.name);
    }
  });

  // Check for framework globals
  const frameworkGlobals = [
    '__REACT_DEVTOOLS_GLOBAL_HOOK__',
    'React', 'ReactDOM',
    '__VUE__', 'Vue',
    'angular', 'ng',
    'Svelte',
    'Solid',
    'Ember',
    'jQuery', '$',
  ];

  for (const key of frameworkGlobals) {
    if (key in window) {
      globalKeys.push(key);
    }
  }

  // Collect script sources
  document.querySelectorAll('script[src]').forEach(script => {
    const src = script.getAttribute('src');
    if (src) {
      scriptSources.push(src);
    }
  });

  // Collect meta tags
  document.querySelectorAll('meta').forEach(meta => {
    const name = meta.getAttribute('name') ?? meta.getAttribute('property') ?? '';
    const content = meta.getAttribute('content') ?? '';
    if (name && content) {
      metaTags.push({ name, content });
    }
  });

  return {
    presentAttributes: [...new Set(presentAttributes)],
    globalKeys,
    metaTags,
    scriptSources,
    headHTML: document.head.innerHTML,
  };
}

// -----------------------------------------------------------------------------
// SPA Navigation Detection
// -----------------------------------------------------------------------------

function observeNavigation(): void {
  let lastUrl = location.href;

  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      // Clean up on navigation
      stopSelectionMode();
      clearHighlight();
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener('popstate', () => {
    stopSelectionMode();
    clearHighlight();
  });
}

// -----------------------------------------------------------------------------
// Initialize
// -----------------------------------------------------------------------------

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
