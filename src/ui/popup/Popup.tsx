// =============================================================================
// PageWhisper — Popup UI
// =============================================================================

import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import type { FlowState, FlowResult, FlowError, FlowStep } from '../../flow/types';
import type { ExtensionSettings } from '../../adapters/chrome/storage';
import { ContentScriptMessaging } from '../../adapters/chrome/messaging';
import type { SerializedNode } from '../../core/types';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

type PopupState = 'idle' | 'selecting' | 'processing' | 'success' | 'error';

// -----------------------------------------------------------------------------
// Icons (Outline Style)
// -----------------------------------------------------------------------------

const iconStyle = { width: '1em', height: '1em', strokeWidth: 1.5, stroke: 'currentColor', fill: 'none' };

const Icons = {
  Settings: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  ),
  Cursor: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="m3 3 7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/>
      <path d="m13 13 6 6"/>
    </svg>
  ),
  Package: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="m7.5 4.27 9 5.15"/>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/>
      <path d="m3.3 7 8.7 5 8.7-5"/>
      <path d="M12 22V12"/>
    </svg>
  ),
  Code: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <polyline points="16 18 22 12 16 6"/>
      <polyline points="8 6 2 12 8 18"/>
    </svg>
  ),
  Copy: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
    </svg>
  ),
  Refresh: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
      <path d="M3 3v5h5"/>
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>
      <path d="M16 16h5v5"/>
    </svg>
  ),
  ChevronUp: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="m18 15-6-6-6 6"/>
    </svg>
  ),
  ChevronDown: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="m6 9 6 6 6-6"/>
    </svg>
  ),
  AlertCircle: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" x2="12" y1="8" y2="12"/>
      <line x1="12" x2="12.01" y1="16" y2="16"/>
    </svg>
  ),
  Check: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  ),
  Circle: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <circle cx="12" cy="12" r="10"/>
    </svg>
  ),
};

interface PopupData {
  state: PopupState;
  flowState: FlowState | null;
  result: FlowResult | null;
  error: FlowError | null;
  settings: ExtensionSettings | null;
}

interface PendingSelection {
  selector: string;
  serializedNode: SerializedNode;
  timestamp: number;
}

// -----------------------------------------------------------------------------
// Main Component
// -----------------------------------------------------------------------------

function Popup() {
  const [data, setData] = useState<PopupData>({
    state: 'idle',
    flowState: null,
    result: null,
    error: null,
    settings: null,
  });

  // Load settings and check for pending selection on mount
  useEffect(() => {
    console.log('[Popup] Component mounted');
    loadSettings();
    checkPendingSelection();
    const unsubState = listenForStateUpdates();

    return () => {
      unsubState();
    };
  }, []);

  const loadSettings = async () => {
    console.log('[Popup] Loading settings...');
    try {
      const settings = await ContentScriptMessaging.send('GET_SETTINGS', undefined);
      console.log('[Popup] Settings loaded:', settings);
      setData(prev => ({ ...prev, settings }));
    } catch (err) {
      console.error('[Popup] Failed to load settings:', err);
    }
  };

  const checkPendingSelection = async () => {
    console.log('[Popup] Checking for pending selection...');
    try {
      const result = await chrome.storage.local.get('pendingSelection');
      console.log('[Popup] Storage result:', result);
      const pending = result.pendingSelection as PendingSelection | undefined;

      if (pending && pending.serializedNode) {
        console.log('[Popup] Found pending selection:', pending.selector);
        console.log('[Popup] Serialized node:', JSON.stringify(pending.serializedNode, null, 2).substring(0, 500));

        // Clear the pending selection immediately
        await chrome.storage.local.remove('pendingSelection');

        // Check if selection is recent (within 30 seconds)
        const age = Date.now() - pending.timestamp;
        console.log('[Popup] Selection age (ms):', age);
        if (age < 30000) {
          // Process the pending selection
          startConversionWithNode(pending.selector, pending.serializedNode);
        } else {
          console.log('[Popup] Selection too old, ignoring');
        }
      } else {
        console.log('[Popup] No pending selection found');
      }
    } catch (err) {
      console.error('[Popup] Error checking pending selection:', err);
    }
  };

  const listenForStateUpdates = () => {
    const unsubscribe = ContentScriptMessaging.on('FLOW_STATE_UPDATE', (payload) => {
      console.log('[Popup] Flow state update:', payload);
      setData(prev => ({
        ...prev,
        flowState: payload as FlowState,
        state: mapFlowStepToPopupState((payload as FlowState).step),
      }));
    });

    return unsubscribe;
  };

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  const startSelection = async () => {
    console.log('[Popup] Starting selection mode...');
    setData(prev => ({ ...prev, state: 'selecting', error: null }));

    try {
      await ContentScriptMessaging.send('START_SELECTION', undefined);
      console.log('[Popup] Selection mode started, closing popup');
      window.close();
    } catch (err) {
      console.error('[Popup] Failed to start selection:', err);
      handleError(err as Error);
    }
  };

  const cancelSelection = async () => {
    try {
      await ContentScriptMessaging.send('STOP_SELECTION', undefined);
    } catch (err) {
      console.error('[Popup] Failed to stop selection:', err);
    }
    setData(prev => ({ ...prev, state: 'idle' }));
  };

  const startConversionWithNode = async (selector: string, serializedNode: SerializedNode) => {
    console.log('[Popup] startConversionWithNode called');
    console.log('[Popup] Selector:', selector);
    console.log('[Popup] SerializedNode type:', typeof serializedNode);
    console.log('[Popup] SerializedNode tagName:', serializedNode?.tagName);

    setData(prev => ({ ...prev, state: 'processing' }));

    try {
      // Get the active tab's URL for base URL
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const baseUrl = tab?.url ?? '';
      console.log('[Popup] Base URL:', baseUrl);

      // Load fresh settings from storage to get the correct targetFramework
      const freshSettings = await ContentScriptMessaging.send('GET_SETTINGS', undefined);
      const targetFramework = freshSettings?.targetFramework ?? 'React + Tailwind CSS';
      console.log('[Popup] Target Framework from storage:', targetFramework);

      // Start flow with the pre-serialized node
      console.log('[Popup] Calling FLOW_START...');
      const flowResult = await ContentScriptMessaging.send('FLOW_START', {
        serializedNode,
        targetFramework,
        baseUrl,
      });

      console.log('[Popup] FLOW_START result:', flowResult);
      console.log('[Popup] Result type:', typeof flowResult);
      console.log('[Popup] Result keys:', Object.keys(flowResult || {}));

      if (flowResult && 'error' in flowResult && flowResult.error) {
        console.error('[Popup] Flow returned error:', flowResult.error);
        const errorObj = flowResult.error as FlowError;
        const message = errorObj?.userMessage || errorObj?.technicalMessage || JSON.stringify(flowResult.error);
        handleError(new Error(message));
        return;
      }

      if (flowResult && 'success' in flowResult && flowResult.success) {
        if ('result' in flowResult && flowResult.result) {
          console.log('[Popup] Flow succeeded with result');
          setData(prev => ({
            ...prev,
            state: 'success',
            result: flowResult.result as FlowResult,
          }));
        } else {
          console.log('[Popup] Flow succeeded but no result');
          handleError(new Error('Flow completed but no result was returned'));
        }
      } else {
        console.log('[Popup] Unexpected result format:', flowResult);
        handleError(new Error('Unexpected response: ' + JSON.stringify(flowResult)));
      }
    } catch (err) {
      console.error('[Popup] startConversionWithNode exception:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      handleError(new Error(errorMessage));
    }
  };

  const cancelFlow = async () => {
    await ContentScriptMessaging.send('FLOW_CANCEL', undefined);
    setData(prev => ({ ...prev, state: 'idle', flowState: null }));
  };

  const copyCode = async () => {
    if (!data.result?.response?.content) return;

    try {
      await navigator.clipboard.writeText(data.result.response.content);
    } catch (err) {
      console.error('[Popup] Failed to copy:', err);
    }
  };

  const openSettings = () => {
    chrome.runtime.openOptionsPage();
  };

  const handleError = (error: Error) => {
    console.error('[Popup] handleError called with:', error);
    setData(prev => ({
      ...prev,
      state: 'error',
      error: {
        code: 'PIPELINE_ERROR',
        technicalMessage: error.message,
        userMessage: error.message,
        detail: null,
        recovery: 'RETRY_SAME',
      },
    }));
  };

  const retry = () => {
    setData(prev => ({ ...prev, state: 'idle', error: null, result: null }));
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="container">
      <Header onSettingsClick={openSettings} />

      {data.state === 'idle' && (
        <IdleState
          settings={data.settings}
          onStartSelection={startSelection}
          onFrameworkChange={(framework) => {
            ContentScriptMessaging.send('SAVE_SETTINGS', { targetFramework: framework });
            setData(prev => ({
              ...prev,
              settings: prev.settings
                ? { ...prev.settings, targetFramework: framework }
                : { targetFramework: framework } as ExtensionSettings
            }));
          }}
        />
      )}

      {data.state === 'selecting' && (
        <SelectingState onCancel={cancelSelection} />
      )}

      {data.state === 'processing' && (
        <ProcessingState
          flowState={data.flowState}
          onCancel={cancelFlow}
        />
      )}

      {data.state === 'success' && data.result && (
        <SuccessState
          result={data.result}
          onCopy={copyCode}
          onNewExtraction={retry}
        />
      )}

      {data.state === 'error' && data.error && (
        <ErrorState
          error={data.error}
          onRetry={retry}
          onOpenSettings={openSettings}
        />
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Helper Functions
// -----------------------------------------------------------------------------

function mapFlowStepToPopupState(step: FlowStep): PopupState {
  switch (step) {
    case 'EXTRACTING':
    case 'CLEANING':
    case 'DETECTING':
    case 'BUILDING_PROMPT':
    case 'CHECKING_CACHE':
    case 'CALLING_AI':
    case 'STORING_RESULT':
    case 'FALLBACK_ATTEMPT':
      return 'processing';
    case 'SUCCESS':
      return 'success';
    case 'ERROR':
      return 'error';
    default:
      return 'processing';
  }
}

function getProgress(step: FlowStep): number {
  const steps: FlowStep[] = [
    'EXTRACTING',
    'CLEANING',
    'DETECTING',
    'BUILDING_PROMPT',
    'CHECKING_CACHE',
    'CALLING_AI',
    'STORING_RESULT',
  ];
  const index = steps.indexOf(step);
  return index >= 0 ? ((index + 1) / steps.length) * 100 : 0;
}

// -----------------------------------------------------------------------------
// Header
// -----------------------------------------------------------------------------

function Header({ onSettingsClick }: { onSettingsClick: () => void }) {
  return (
    <div className="header">
      <img
        src={chrome.runtime.getURL('icons/pagewhisper.png')}
        alt="PageWhisper"
        className="header__logo"
      />
      <button className="icon-btn" onClick={onSettingsClick} title="Settings">
        <Icons.Settings />
      </button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Idle State
// -----------------------------------------------------------------------------

function IdleState({
  settings,
  onStartSelection,
  onFrameworkChange,
}: {
  settings: ExtensionSettings | null;
  onStartSelection: () => void;
  onFrameworkChange: (framework: string) => void;
}) {
  const frameworks = [
    'React + Tailwind CSS',
    'Vue 3 (Composition API)',
    'Angular (Standalone)',
    'Svelte',
    'HTML + CSS',
    'React Native',
  ];

  // Local state for immediate UI feedback
  const [selectedFramework, setSelectedFramework] = useState(
    settings?.targetFramework ?? 'React + Tailwind CSS'
  );

  // Sync with settings when they change
  useEffect(() => {
    if (settings?.targetFramework) {
      setSelectedFramework(settings.targetFramework);
    }
  }, [settings?.targetFramework]);

  const handleFrameworkChange = (framework: string) => {
    setSelectedFramework(framework);
    onFrameworkChange(framework);
  };

  return (
    <div className="idle-state">
      <img
        src={chrome.runtime.getURL('icons/logo-pagewhisper.png')}
        alt="PageWhisper"
        className="idle-state__logo"
      />
      <div className="idle-state__title">Extract a Component</div>
      <div className="idle-state__description">
        Click the button below to select an element on the page to convert.
      </div>

      <div style={{ width: '100%' }}>
        <label style={{ display: 'block', marginBottom: '4px', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
          Target Framework
        </label>
        <select
          className="select"
          value={selectedFramework}
          onChange={(e) => handleFrameworkChange(e.target.value)}
        >
          {frameworks.map(f => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
      </div>

      <button className="btn btn--primary btn--full" onClick={onStartSelection}>
        Select Element
      </button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Selecting State
// -----------------------------------------------------------------------------

function SelectingState({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="idle-state">
      <div className="idle-state__icon"><Icons.Cursor /></div>
      <div className="idle-state__title">Select an Element</div>
      <div className="idle-state__description">
        Hover over elements on the page and click to select one.
        Press ESC to cancel.
      </div>
      <button className="btn btn--secondary" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Processing State
// -----------------------------------------------------------------------------

function ProcessingState({
  flowState,
  onCancel,
}: {
  flowState: FlowState | null;
  onCancel: () => void;
}) {
  const step = flowState?.step ?? 'EXTRACTING';
  const progress = getProgress(step);

  const steps: { step: FlowStep; label: string }[] = [
    { step: 'EXTRACTING', label: 'Extracting' },
    { step: 'CLEANING', label: 'Cleaning' },
    { step: 'DETECTING', label: 'Detecting' },
    { step: 'BUILDING_PROMPT', label: 'Building prompt' },
    { step: 'CHECKING_CACHE', label: 'Checking cache' },
    { step: 'CALLING_AI', label: 'Converting' },
    { step: 'STORING_RESULT', label: 'Storing' },
  ];

  return (
    <div className="progress-container">
      <div className="progress-bar">
        <div className="progress-bar__fill" style={{ width: `${progress}%` }} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {steps.map(({ step: s, label }) => {
          const isActive = step === s;
          const isCompleted = steps.findIndex(x => x.step === step) > steps.findIndex(x => x.step === s);

          return (
            <div
              key={s}
              className={`progress-step ${isActive ? 'progress-step--active' : ''} ${isCompleted ? 'progress-step--completed' : ''}`}
            >
              <span className="progress-step__icon">
                {isCompleted ? <Icons.Check /> : isActive ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <Icons.Circle />}
              </span>
              <span>{label}</span>
            </div>
          );
        })}
      </div>

      {flowState?.step === 'CALLING_AI' && 'modelId' in flowState && (
        <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
          Using: {flowState.modelId}
        </div>
      )}

      <button className="btn btn--secondary" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Success State
// -----------------------------------------------------------------------------

function SuccessState({
  result,
  onCopy,
  onNewExtraction,
}: {
  result: FlowResult;
  onCopy: () => void;
  onNewExtraction: () => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const code = result.response?.content ?? '';
  const codeLines = code.split('\n');
  const totalLines = codeLines.length;
  const chars = code.length;

  // Calculate component stats
  const htmlSize = new Blob([result.cleaned?.cleanedHTML ?? '']).size;
  const cssSize = new Blob([result.cleaned?.scopedCSS ?? '']).size;
  const nodeCount = countNodes(result.cleaned?.cleanedHTML ?? '');

  // Get detected technologies - also check diagnostics for detected framework
  const detection = result.detection;
  const diagnostics = result.diagnostics;

  // Build technologies list from detection candidates
  // Also include cleaned class names as indicators of CSS frameworks
  let technologies: Array<{ name: string; score: number }> = [];

  // Add detection candidates if available
  if (detection?.candidates && detection.candidates.length > 0) {
    technologies = detection.candidates
      .filter(c => c.score > 0)
      .slice(0, 5);
  }

  // If we have a detected framework from diagnostics, ensure it's included
  if (diagnostics?.detectedFramework && diagnostics.detectedFramework !== 'Unknown') {
    const existingIndex = technologies.findIndex(t => t.name === diagnostics.detectedFramework);
    if (existingIndex === -1) {
      technologies.unshift({
        name: diagnostics.detectedFramework,
        score: diagnostics.detectionConfidence ?? 50
      });
    }
  }

  // Check for CSS frameworks in class names
  const classNames = result.cleaned?.classNames ?? [];
  if (classNames.some(c => c.includes('tailwind') || c.startsWith('tw-'))) {
    if (!technologies.find(t => t.name === 'Tailwind CSS')) {
      technologies.push({ name: 'Tailwind CSS', score: 80 });
    }
  }
  if (classNames.some(c => c.startsWith('Mui') || c.includes('Mui'))) {
    if (!technologies.find(t => t.name === 'Material UI')) {
      technologies.push({ name: 'Material UI', score: 70 });
    }
  }

  console.log('[Popup] Detection data:', detection);
  console.log('[Popup] Diagnostics data:', diagnostics);
  console.log('[Popup] Class names:', classNames);
  console.log('[Popup] Technologies:', technologies);

  // Syntax highlight function (basic)
  const highlightCode = (code: string): string => {
    return code
      // Keywords
      .replace(/\b(const|let|var|function|return|if|else|import|export|from|class|extends|interface|type)\b/g, '<span class="code-keyword">$1</span>')
      // Strings
      .replace(/(["'`])(?:(?!\1)[^\\]|\\.)*\1/g, '<span class="code-string">$&</span>')
      // Comments
      .replace(/(\/\/.*$)/gm, '<span class="code-comment">$1</span>')
      // JSX tags
      .replace(/(&lt;\/?[A-Z][a-zA-Z]*)/g, '<span class="code-component">$1</span>')
      .replace(/(&lt;\/?[a-z][a-zA-Z]*)/g, '<span class="code-tag">$1</span>')
      // Numbers
      .replace(/\b(\d+)\b/g, '<span class="code-number">$1</span>');
  };

  // Calculate display lines based on expanded state
  const maxPreviewLines = 10;
  const displayLineCount = isExpanded ? totalLines : Math.min(totalLines, maxPreviewLines);
  const displayLines = codeLines.slice(0, displayLineCount);
  const showExpandButton = totalLines > maxPreviewLines;

  return (
    <div className="success-state">
      {/* Component Info Section */}
      <div className="info-section">
        <div className="info-section__title"><Icons.Package /> Componente Extraído</div>
        <div className="info-grid">
          <div className="info-item">
            <span className="info-item__value">{nodeCount}</span>
            <span className="info-item__label">Nodos</span>
          </div>
          <div className="info-item">
            <span className="info-item__value">{(htmlSize / 1024).toFixed(1)}KB</span>
            <span className="info-item__label">HTML</span>
          </div>
          <div className="info-item">
            <span className="info-item__value">{(cssSize / 1024).toFixed(1)}KB</span>
            <span className="info-item__label">CSS</span>
          </div>
          <div className="info-item">
            <span className="info-item__value">{result.diagnostics?.totalAttempts ?? 1}</span>
            <span className="info-item__label">Intentos</span>
          </div>
        </div>
      </div>

      {/* Code Section */}
      <div className="code-section">
        <div className="code-section__header">
          <span className="code-section__title"><Icons.Code /> Código Generado</span>
          <span className="code-section__stats">{totalLines} líneas · {chars} caracteres</span>
        </div>
        <div className={`code-box ${isExpanded ? 'code-box--expanded' : ''}`}>
          <div className="code-box__line-numbers">
            {displayLines.map((_, i) => (
              <div key={i} className="line-number">{i + 1}</div>
            ))}
          </div>
          <div className="code-box__content">
            <code dangerouslySetInnerHTML={{
              __html: highlightCode(
                displayLines
                  .map(line => line.replace(/</g, '&lt;').replace(/>/g, '&gt;'))
                  .join('\n')
              )
            }} />
          </div>
          {!isExpanded && showExpandButton && (
            <div className="code-box__fade" />
          )}
        </div>
        {showExpandButton && (
          <button
            className="btn btn--expand"
            onClick={() => setIsExpanded(!isExpanded)}
          >
            {isExpanded ? <><Icons.ChevronUp /> Colapsar</> : <><Icons.ChevronDown /> Ver todo ({totalLines} líneas)</>}
          </button>
        )}
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
        <button className="btn btn--primary" style={{ flex: 1 }} onClick={onCopy}>
          <Icons.Copy /> Copiar Código
        </button>
        <button className="btn btn--secondary" style={{ flex: 1 }} onClick={onNewExtraction}>
          <Icons.Refresh /> Nuevo
        </button>
      </div>
    </div>
  );
}

// Helper function to count nodes in HTML
function countNodes(html: string): number {
  const matches = html.match(/<[^/][^>]*>/g);
  return matches ? matches.length : 0;
}

// -----------------------------------------------------------------------------
// Error State
// -----------------------------------------------------------------------------

function ErrorState({
  error,
  onRetry,
  onOpenSettings,
}: {
  error: FlowError;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  console.log('[Popup] ErrorState rendering with error:', error);

  const recoveryActions: Record<string, { label: string; action: () => void }> = {
    RETRY_SAME: { label: 'Try Again', action: onRetry },
    RETRY_SMALLER: { label: 'Select Smaller Element', action: onRetry },
    OPEN_SETTINGS: { label: 'Open Settings', action: onOpenSettings },
    CHECK_CONNECTION: { label: 'Retry', action: onRetry },
    RESELECT_ELEMENT: { label: 'Select Again', action: onRetry },
  };

  const recovery = recoveryActions[error.recovery] ?? recoveryActions.RETRY_SAME;

  // Ensure we have a valid message to display
  const displayMessage = error.userMessage || error.technicalMessage || 'An unknown error occurred';

  return (
    <div className="error-state">
      <div className="error-state__title"><Icons.AlertCircle /> Error</div>
      <div className="error-state__message">{displayMessage}</div>
      {error.detail && (
        <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
          {error.detail}
        </div>
      )}
      <button className="btn btn--primary" onClick={recovery.action}>
        {recovery.label}
      </button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Styles
// -----------------------------------------------------------------------------

const styles = document.createElement('style');
styles.textContent = `
  :root {
    --color-bg: #000000;
    --color-surface: #0a0a0a;
    --color-surface-hover: #1a1a1a;
    --color-primary: #9d3be1;
    --color-primary-hover: #b85ef0;
    --color-accent: #9d3be1;
    --color-text: #ffffff;
    --color-text-secondary: #a0a0a0;
    --color-text-muted: #666666;
    --color-success: #22c55e;
    --color-warning: #f59e0b;
    --color-error: #ef4444;
    --color-border: #333333;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  /* Icon styles */
  svg {
    display: inline-block;
    vertical-align: middle;
    flex-shrink: 0;
  }

  .info-section__title svg,
  .code-section__title svg {
    width: 16px;
    height: 16px;
    margin-right: 6px;
  }

  .btn svg {
    width: 16px;
    height: 16px;
    margin-right: 6px;
  }

  .btn--expand svg {
    width: 14px;
    height: 14px;
    margin-right: 4px;
  }

  .idle-state__icon svg {
    width: 48px;
    height: 48px;
    opacity: 0.5;
  }

  .progress-step__icon svg {
    width: 16px;
    height: 16px;
  }

  .error-state__title svg {
    width: 20px;
    height: 20px;
    margin-right: 6px;
  }

  .icon-btn svg {
    width: 20px;
    height: 20px;
  }

  html {
    height: auto;
    overflow: visible;
  }

  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: var(--color-bg);
    color: var(--color-text);
    width: 360px;
    height: auto;
    min-height: auto;
    overflow: visible;
  }

  .container {
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    border: 1px solid var(--color-primary);
    border-radius: 16px;
    min-height: auto;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--color-border);
  }

  .header__logo {
    height: 70px;
    width: auto;
  }

  .icon-btn {
    background: none;
    border: none;
    font-size: 20px;
    cursor: pointer;
    padding: 8px;
    opacity: 0.7;
    transition: all 0.2s;
    color: var(--color-text);
    border-radius: 8px;
  }

  .icon-btn:hover {
    opacity: 1;
    background: var(--color-surface-hover);
  }

  .btn {
    padding: 12px 20px;
    border: none;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
  }

  .btn--primary {
    background: var(--color-primary);
    color: white;
    box-shadow: 0 4px 15px rgba(157, 59, 225, 0.3);
  }

  .btn--primary:hover {
    background: var(--color-primary-hover);
    transform: translateY(-1px);
    box-shadow: 0 6px 20px rgba(157, 59, 225, 0.4);
  }

  .btn--secondary {
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
  }

  .btn--secondary:hover {
    background: var(--color-surface-hover);
    border-color: var(--color-primary);
  }

  .btn--full {
    width: 100%;
  }

  .select {
    width: 100%;
    padding: 10px 36px 10px 14px;
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    font-size: 14px;
    cursor: pointer;
    transition: border-color 0.2s;
    appearance: none;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23a0a0a0' d='M6 8L1 3h10z'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 12px center;
  }

  .select:focus {
    outline: none;
    border-color: var(--color-primary);
  }

  .idle-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    text-align: center;
  }

  .idle-state__logo {
    height: 80px;
    width: auto;
    margin-bottom: 8px;
  }

  .idle-state__title {
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text);
  }

  .idle-state__description {
    font-size: 14px;
    color: var(--color-text-secondary);
    line-height: 1.5;
  }

  .progress-container {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .progress-bar {
    height: 4px;
    background: var(--color-surface);
    border-radius: 2px;
    overflow: hidden;
  }

  .progress-bar__fill {
    height: 100%;
    background: var(--color-accent);
    transition: width 0.3s ease;
  }

  .progress-step {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .progress-step--active {
    color: var(--color-text);
  }

  .progress-step--completed {
    color: var(--color-success);
  }

  .progress-step__icon {
    width: 20px;
    text-align: center;
  }

  .spinner {
    display: inline-block;
    border: 2px solid var(--color-border);
    border-top-color: var(--color-accent);
    border-radius: 50%;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .success-state {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .success-state__header {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 16px;
    font-weight: 600;
    color: var(--color-success);
  }

  .success-state__stats {
    display: flex;
    gap: 16px;
    font-size: 12px;
    color: var(--color-text-muted);
  }

  /* Info Section Styles */
  .info-section {
    background: var(--color-surface);
    border-radius: 10px;
    padding: 12px 14px;
    border: 1px solid var(--color-border);
  }

  .info-section__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-primary);
    margin-bottom: 10px;
  }

  .info-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
  }

  .info-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .info-item__value {
    font-size: 16px;
    font-weight: 700;
    color: var(--color-text);
  }

  .info-item__label {
    font-size: 10px;
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .info-section--inline {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .info-section--inline .info-section__title {
    margin-bottom: 0;
    white-space: nowrap;
  }

  .tech-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0;
  }

  .tech-tag {
    font-size: 12px;
    color: var(--color-primary);
  }

  .tech-empty {
    font-size: 12px;
    color: var(--color-text-muted);
  }

  /* Code Section Styles */
  .code-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .code-section__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .code-section__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-primary);
  }

  .code-section__stats {
    font-size: 11px;
    color: var(--color-text-muted);
  }

  .code-box {
    display: flex;
    background: #0d0d0d;
    border-radius: 8px;
    border: 1px solid var(--color-border);
    overflow: hidden;
    position: relative;
    max-height: 180px;
  }

  .code-box--expanded {
    max-height: none;
    overflow: visible;
  }

  .code-box__line-numbers {
    padding: 12px 8px;
    background: #0a0a0a;
    border-right: 1px solid var(--color-border);
    display: flex;
    flex-direction: column;
    user-select: none;
    min-width: 36px;
    flex-shrink: 0;
  }

  .line-number {
    font-family: 'SF Mono', Monaco, 'Consolas', monospace;
    font-size: 11px;
    line-height: 16px;
    color: #444;
    text-align: right;
  }

  .code-box__content {
    flex: 1;
    padding: 12px;
    margin: 0;
    overflow-x: auto;
    overflow-y: hidden;
    position: relative;
    min-width: 0;
  }

  .code-box__content code {
    font-family: 'SF Mono', Monaco, 'Consolas', monospace;
    font-size: 11px;
    line-height: 16px;
    white-space: pre;
    color: #d4d4d4;
    display: block;
  }

  .code-box__fade {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 40px;
    background: linear-gradient(transparent, #0d0d0d);
    pointer-events: none;
  }

  /* Syntax Highlighting */
  .code-keyword { color: #c586c0; }
  .code-string { color: #ce9178; }
  .code-comment { color: #6a9955; }
  .code-component { color: #4ec9b0; }
  .code-tag { color: #569cd6; }
  .code-number { color: #b5cea8; }

  .btn--expand {
    width: 100%;
    padding: 8px 16px;
    background: var(--color-surface);
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
    border-radius: 6px;
    font-size: 12px;
    cursor: pointer;
    transition: all 0.2s;
  }

  .btn--expand:hover {
    background: var(--color-surface-hover);
    color: var(--color-text);
    border-color: var(--color-primary);
  }

  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }

  .error-state__title {
    font-size: 18px;
    font-weight: 600;
    color: var(--color-error);
  }

  .error-state__message {
    font-size: 14px;
    color: var(--color-text-secondary);
  }
`;
document.head.appendChild(styles);

// -----------------------------------------------------------------------------
// Error Boundary
// -----------------------------------------------------------------------------

import ErrorBoundary from '../components/ErrorBoundary';

// -----------------------------------------------------------------------------
// Mount
// -----------------------------------------------------------------------------

const root = document.getElementById('root');
if (root) {
  ReactDOM.createRoot(root).render(
    <ErrorBoundary>
      <Popup />
    </ErrorBoundary>
  );
}
