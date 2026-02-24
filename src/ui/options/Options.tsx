// =============================================================================
// PageWhisper — Options Page
// =============================================================================

import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import type { ExtensionSettings } from '../../adapters/chrome/storage';
import type { CacheStats } from '../../ai/types';
import { BUILT_IN_MODELS, DEFAULT_MODEL_ID } from '../../ai/AIProvider';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

interface OptionsState {
  settings: ExtensionSettings | null;
  cacheStats: CacheStats | null;
  isLoading: boolean;
  isSaving: boolean;
  toast: string | null;
  toastType: 'success' | 'error';
}

// -----------------------------------------------------------------------------
// Icons (Outline Style)
// -----------------------------------------------------------------------------

const iconStyle = { width: '1em', height: '1em', strokeWidth: 1.5, stroke: 'currentColor', fill: 'none' };

const Icons = {
  Key: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <circle cx="8" cy="15" r="4"/>
      <path d="M10.7 12.3 19 4"/>
      <path d="m17 6 2 2"/>
      <path d="m15 4 2 2"/>
      <path d="m14 8 2 2"/>
    </svg>
  ),
  Eye: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  ),
  EyeOff: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/>
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/>
      <line x1="2" x2="22" y1="2" y2="22"/>
    </svg>
  ),
  Check: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  ),
  X: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M18 6 6 18"/>
      <path d="m6 6 12 12"/>
    </svg>
  ),
  Loader: () => (
    <svg viewBox="0 0 24 24" style={{ ...iconStyle, animation: 'spin 1s linear infinite' }}>
      <path d="M21 12a9 9 0 1 1 6.74-2.74L21 8"/>
    </svg>
  ),
  Gift: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <rect x="3" y="8" width="18" height="4" rx="1"/>
      <path d="M12 8v13"/>
      <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/>
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 4.8 0 0 1 12 4a4.8 4.8 0 0 1 4.5-1 2.5 2.5 0 0 1 0 5"/>
    </svg>
  ),
  Diamond: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M2.7 10.3a2.4 2.4 0 0 0 0 3.4l7.6 7.6a2.4 2.4 0 0 0 3.4 0l7.6-7.6a2.4 2.4 0 0 0 0-3.4l-7.6-7.6a2.4 2.4 0 0 0-3.4 0z"/>
    </svg>
  ),
  Save: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
      <polyline points="17 21 17 13 7 13 7 21"/>
      <polyline points="7 3 7 8 15 8"/>
    </svg>
  ),
  Trash: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="M3 6h18"/>
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
      <line x1="10" x2="10" y1="11" y2="17"/>
      <line x1="14" x2="14" y1="11" y2="17"/>
    </svg>
  ),
  BarChart: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <line x1="12" x2="12" y1="20" y2="10"/>
      <line x1="18" x2="18" y1="20" y2="4"/>
      <line x1="6" x2="6" y1="20" y2="14"/>
    </svg>
  ),
  ArrowLeft: () => (
    <svg viewBox="0 0 24 24" style={iconStyle}>
      <path d="m12 19-7-7 7-7"/>
      <path d="M19 12H5"/>
    </svg>
  ),
};

// -----------------------------------------------------------------------------
// Main Component
// -----------------------------------------------------------------------------

function Options() {
  const [state, setState] = useState<OptionsState>({
    settings: null,
    cacheStats: null,
    isLoading: true,
    isSaving: false,
    toast: null,
    toastType: 'success',
  });

  const [tempApiKey, setTempApiKey] = useState('');
  const [tempModel, setTempModel] = useState(DEFAULT_MODEL_ID);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [apiKeyStatus, setApiKeyStatus] = useState<'idle' | 'valid' | 'invalid'>('idle');

  useEffect(() => {
    loadSettings();
    loadCacheStats();
  }, []);

  const loadSettings = async () => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'GET_SETTINGS',
        payload: undefined,
      });
      console.log('[Options] Settings loaded:', response);
      setState(prev => ({
        ...prev,
        settings: response,
        isLoading: false,
      }));
      setTempApiKey(response.apiKey ?? '');
      setTempModel(response.selectedModel ?? DEFAULT_MODEL_ID);
    } catch (err) {
      console.error('[Options] Failed to load settings:', err);
      setState(prev => ({ ...prev, isLoading: false }));
    }
  };

  const loadCacheStats = async () => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'GET_CACHE_STATS',
        payload: undefined,
      });
      setState(prev => ({ ...prev, cacheStats: response }));
    } catch (err) {
      console.error('[Options] Failed to load cache stats:', err);
    }
  };

  // ---------------------------------------------------------------------------
  // Save All Settings
  // ---------------------------------------------------------------------------

  const saveAllSettings = async () => {
    setState(prev => ({ ...prev, isSaving: true }));

    try {
      const newSettings = {
        apiKey: tempApiKey.trim() || undefined,
        selectedModel: tempModel,
        targetFramework: state.settings?.targetFramework ?? 'React + Tailwind CSS',
      };

      await chrome.runtime.sendMessage({
        type: 'SAVE_SETTINGS',
        payload: newSettings,
      });

      setState(prev => ({
        ...prev,
        isSaving: false,
        settings: { ...prev.settings, ...newSettings } as ExtensionSettings,
      }));

      showToast('Settings saved successfully!', 'success');
    } catch (err) {
      console.error('[Options] Failed to save settings:', err);
      setState(prev => ({ ...prev, isSaving: false }));
      showToast('Failed to save settings', 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Clear Settings
  // ---------------------------------------------------------------------------

  const clearAllSettings = async () => {
    if (!confirm('Are you sure you want to reset all settings? This will clear your API key.')) return;

    try {
      await chrome.storage.local.clear();
      await chrome.storage.sync.clear();

      setTempApiKey('');
      setTempModel(DEFAULT_MODEL_ID);

      setState(prev => ({
        ...prev,
        settings: {
          apiKey: undefined,
          selectedModel: DEFAULT_MODEL_ID,
          targetFramework: 'React + Tailwind CSS',
          temperature: 0.7,
          maxTokens: 4096,
          bypassCache: false,
          theme: 'dark',
          recentFrameworks: [],
        },
      }));

      showToast('All settings cleared!', 'success');
    } catch (err) {
      console.error('[Options] Failed to clear settings:', err);
      showToast('Failed to clear settings', 'error');
    }
  };

  const clearCache = async () => {
    if (!confirm('Clear all cached AI responses?')) return;

    try {
      await chrome.runtime.sendMessage({
        type: 'CLEAR_CACHE',
        payload: undefined,
      });
      await loadCacheStats();
      showToast('Cache cleared!', 'success');
    } catch (err) {
      showToast('Failed to clear cache', 'error');
    }
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setState(prev => ({ ...prev, toast: message, toastType: type }));
    setTimeout(() => {
      setState(prev => ({ ...prev, toast: null }));
    }, 3000);
  };

  // ---------------------------------------------------------------------------
  // Validate API Key
  // ---------------------------------------------------------------------------

  const validateApiKey = async () => {
    const apiKey = tempApiKey.trim();
    if (!apiKey) {
      showToast('Please enter an API key first', 'error');
      return;
    }

    setIsValidating(true);
    setApiKeyStatus('idle');

    try {
      const response = await fetch('https://openrouter.ai/api/v1/models', {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
        },
      });

      if (response.ok) {
        setApiKeyStatus('valid');
        showToast('API Key is valid!', 'success');
      } else {
        setApiKeyStatus('invalid');
        showToast('Invalid API Key', 'error');
      }
    } catch (err) {
      setApiKeyStatus('invalid');
      showToast('Failed to validate API Key', 'error');
    } finally {
      setIsValidating(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (state.isLoading) {
    return (
      <div className="options-container">
        <div className="loading">
          <div className="spinner" />
          <p>Loading settings...</p>
        </div>
      </div>
    );
  }

  const freeModels = BUILT_IN_MODELS.filter(m => m.capabilities.costTier === 'free');
  const paidModels = BUILT_IN_MODELS.filter(m => m.capabilities.costTier !== 'free');

  const goBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.close();
    }
  };

  return (
    <div className="options-container">
      <button className="back-btn" onClick={goBack}>
        <Icons.ArrowLeft /> Volver
      </button>

      <header className="header">
        <img
          src={chrome.runtime.getURL('icons/logo-pagewhisper.png')}
          alt="PageWhisper Logo"
          className="header__logo-main"
        />
        <img
          src={chrome.runtime.getURL('icons/pagewhisper.png')}
          alt="PageWhisper"
          className="header__logo-secondary"
        />
        <p>Configure your AI provider and preferences</p>
      </header>

      {/* API Key Section */}
      <section className="card">
        <h2 className="card-title"><Icons.Key /> OpenRouter API Key</h2>
        <p className="card-description">
          Get your API key at{' '}
          <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">
            openrouter.ai/keys
          </a>
          . Free models work without credits!
        </p>

        <div className="input-group">
          <input
            type={showApiKey ? 'text' : 'password'}
            className="input"
            placeholder="sk-or-v1-..."
            value={tempApiKey}
            onChange={(e) => {
              setTempApiKey(e.target.value);
              setApiKeyStatus('idle');
            }}
          />
          <button
            className="btn-icon"
            onClick={() => setShowApiKey(!showApiKey)}
            title={showApiKey ? 'Hide' : 'Show'}
          >
            {showApiKey ? <Icons.EyeOff /> : <Icons.Eye />}
          </button>
          <button
            className={`btn btn-validate ${apiKeyStatus === 'valid' ? 'btn-validate--valid' : apiKeyStatus === 'invalid' ? 'btn-validate--invalid' : ''}`}
            onClick={validateApiKey}
            disabled={isValidating}
          >
            {isValidating ? <Icons.Loader /> : apiKeyStatus === 'valid' ? <><Icons.Check /> Valid</> : apiKeyStatus === 'invalid' ? <><Icons.X /> Invalid</> : 'Validate'}
          </button>
        </div>

        {state.settings?.apiKey && !tempApiKey && (
          <p className="hint">Current key: {state.settings.apiKey.slice(0, 7)}...{state.settings.apiKey.slice(-4)}</p>
        )}
      </section>

      {/* Free Models Section */}
      <section className="card">
        <h2 className="card-title"><Icons.Gift /> Free Models</h2>
        <p className="card-description">
          These models are 100% free - no credits required!
        </p>

        <div className="model-grid">
          {freeModels.map((model) => (
            <div
              key={model.id}
              className={`model-card ${tempModel === model.id ? 'selected' : ''}`}
              onClick={() => setTempModel(model.id)}
            >
              <div className="model-name">{model.name.replace(' (FREE)', '')}</div>
              <div className="model-badge free">FREE</div>
              <div className="model-desc">{model.description}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Paid Models Section */}
      <section className="card">
        <h2 className="card-title"><Icons.Diamond /> Premium Models</h2>
        <p className="card-description">
          Higher quality - requires OpenRouter credits
        </p>

        <div className="model-grid">
          {paidModels.filter(m => m.id !== 'mock/instant').map((model) => (
            <div
              key={model.id}
              className={`model-card ${tempModel === model.id ? 'selected' : ''}`}
              onClick={() => setTempModel(model.id)}
            >
              <div className="model-name">{model.name}</div>
              {model.capabilities.costPer1MTokens && (
                <div className="model-cost">
                  ${model.capabilities.costPer1MTokens.input}/1M in
                </div>
              )}
              <div className="model-desc">{model.description}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Save Button */}
      <section className="card actions-card">
        <button
          className="btn btn-primary btn-large"
          onClick={saveAllSettings}
          disabled={state.isSaving}
        >
          {state.isSaving ? <><Icons.Loader /> Saving...</> : <><Icons.Save /> Save Settings</>}
        </button>

        <div className="actions-secondary">
          <button className="btn btn-secondary" onClick={clearCache}>
            <Icons.Trash /> Clear Cache
          </button>
          <button className="btn btn-danger" onClick={clearAllSettings}>
            Reset All
          </button>
        </div>
      </section>

      {/* Cache Stats */}
      {state.cacheStats && (
        <section className="card stats-card">
          <h2 className="card-title"><Icons.BarChart /> Cache Stats</h2>
          <div className="stats">
            <div className="stat">
              <span className="stat-value">{state.cacheStats.entryCount}</span>
              <span className="stat-label">Entries</span>
            </div>
            <div className="stat">
              <span className="stat-value">{((state.cacheStats.estimatedSizeBytes ?? 0) / 1024).toFixed(1)} KB</span>
              <span className="stat-label">Size</span>
            </div>
          </div>
        </section>
      )}

      {/* Toast */}
      {state.toast && (
        <div className={`toast toast-${state.toastType}`}>
          {state.toast}
        </div>
      )}

      {/* Footer */}
      <footer className="footer">
        Developed by{' '}
        <a href="https://www.cristinagomez-limon.com" target="_blank" rel="noopener noreferrer">
          Cristina Cañadas Gómez - Limón
        </a>
      </footer>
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
    --color-success: #22c55e;
    --color-error: #ef4444;
    --color-warning: #f59e0b;
    --color-text: #ffffff;
    --color-text-secondary: #a0a0a0;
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

  .card-title svg {
    width: 20px;
    height: 20px;
    margin-right: 8px;
  }

  .btn svg {
    width: 16px;
    height: 16px;
    margin-right: 6px;
  }

  .btn-icon svg {
    width: 18px;
    height: 18px;
  }

  .back-btn svg {
    width: 16px;
    height: 16px;
    margin-right: 4px;
  }

  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: var(--color-bg);
    color: var(--color-text);
    min-height: 100vh;
    padding: 12px;
  }

  .options-container {
    max-width: 800px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 200px;
    gap: 16px;
    color: var(--color-text-secondary);
  }

  .spinner {
    width: 32px;
    height: 32px;
    border: 3px solid var(--color-border);
    border-top-color: var(--color-primary);
    border-radius: 50%;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .back-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 10px 18px;
    background: transparent;
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s;
    align-self: flex-start;
  }

  .back-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-text);
    border-color: var(--color-primary);
  }

  .header {
    text-align: center;
    padding: 16px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .header__logo-main {
    height: 120px;
    width: auto;
  }

  .header__logo-secondary {
    height: 120px;
    width: auto;
  }

  .header p {
    color: var(--color-text-secondary);
  }

  .card {
    background: var(--color-surface);
    border-radius: 12px;
    padding: 24px;
    border: 1px solid var(--color-border);
  }

  .card-title {
    font-size: 18px;
    font-weight: 600;
    margin-bottom: 8px;
    color: var(--color-primary);
  }

  .card-description {
    color: var(--color-text-secondary);
    font-size: 14px;
    margin-bottom: 16px;
  }

  .card-description a {
    color: var(--color-primary);
    text-decoration: none;
  }

  .card-description a:hover {
    text-decoration: underline;
  }

  .input-group {
    display: flex;
    gap: 8px;
  }

  .input {
    flex: 1;
    padding: 12px 16px;
    background: var(--color-bg);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    color: var(--color-text);
    font-size: 14px;
  }

  .input:focus {
    outline: none;
    border-color: var(--color-primary);
  }

  .btn-icon {
    padding: 12px;
    background: var(--color-bg);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    cursor: pointer;
    font-size: 18px;
    transition: all 0.2s;
    color: var(--color-text-secondary);
  }

  .btn-icon:hover {
    background: var(--color-surface-hover);
    border-color: var(--color-primary);
    color: var(--color-text);
  }

  .btn-validate {
    padding: 12px 16px;
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    transition: all 0.2s;
    white-space: nowrap;
  }

  .btn-validate:hover {
    background: var(--color-surface-hover);
    border-color: var(--color-primary);
  }

  .btn-validate:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-validate--valid {
    background: var(--color-success);
    color: white;
    border-color: var(--color-success);
  }

  .btn-validate--invalid {
    background: var(--color-error);
    color: white;
    border-color: var(--color-error);
  }

  .hint {
    font-size: 12px;
    color: var(--color-text-secondary);
    margin-top: 8px;
  }

  .model-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 12px;
  }

  .model-card {
    padding: 16px;
    background: var(--color-bg);
    border: 2px solid var(--color-border);
    border-radius: 10px;
    cursor: pointer;
    transition: all 0.2s;
  }

  .model-card:hover {
    border-color: var(--color-primary);
    background: var(--color-surface-hover);
  }

  .model-card.selected {
    border-color: var(--color-primary);
    background: rgba(157, 59, 225, 0.15);
    box-shadow: 0 0 20px rgba(157, 59, 225, 0.2);
  }

  .model-name {
    font-weight: 600;
    margin-bottom: 4px;
    color: var(--color-text);
  }

  .model-badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    margin-bottom: 8px;
  }

  .model-badge.free {
    background: var(--color-primary);
    color: white;
  }

  .model-cost {
    font-size: 12px;
    color: var(--color-warning);
    margin-bottom: 4px;
  }

  .model-desc {
    font-size: 12px;
    color: var(--color-text-secondary);
    line-height: 1.4;
  }

  .actions-card {
    text-align: center;
    background: transparent;
    border: none;
  }

  .btn {
    padding: 14px 28px;
    border: none;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
  }

  .btn-primary {
    background: var(--color-primary);
    color: white;
    box-shadow: 0 4px 15px rgba(157, 59, 225, 0.3);
  }

  .btn-primary:hover {
    background: var(--color-primary-hover);
    transform: translateY(-1px);
    box-shadow: 0 6px 20px rgba(157, 59, 225, 0.4);
  }

  .btn-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
    transform: none;
  }

  .btn-secondary {
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
  }

  .btn-secondary:hover {
    background: var(--color-surface-hover);
    border-color: var(--color-primary);
  }

  .btn-danger {
    background: var(--color-error);
    color: white;
    border: 1px solid var(--color-error);
  }

  .btn-danger:hover {
    background: #dc2626;
    border-color: #dc2626;
  }

  .btn-large {
    padding: 18px 48px;
    font-size: 16px;
  }

  .actions-secondary {
    display: flex;
    gap: 12px;
    justify-content: center;
    margin-top: 16px;
  }

  .stats-card {
    padding: 16px 24px;
    background: var(--color-surface);
  }

  .stats {
    display: flex;
    gap: 32px;
  }

  .stat {
    display: flex;
    flex-direction: column;
  }

  .stat-value {
    font-size: 24px;
    font-weight: 700;
    color: var(--color-primary);
  }

  .stat-label {
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .toast {
    position: fixed;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    padding: 14px 28px;
    border-radius: 10px;
    font-weight: 600;
    animation: slideUp 0.3s ease;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
  }

  .toast-success {
    background: var(--color-success);
    color: white;
  }

  .toast-error {
    background: var(--color-error);
    color: white;
  }

  @keyframes slideUp {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(20px);
    }
    to {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  }

  .footer {
    text-align: center;
    padding: 24px 0 12px;
    color: var(--color-text-secondary);
    font-size: 13px;
  }

  .footer a {
    color: var(--color-primary);
    text-decoration: none;
    font-weight: 500;
    transition: color 0.2s;
  }

  .footer a:hover {
    color: var(--color-primary-hover);
    text-decoration: underline;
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
      <Options />
    </ErrorBoundary>
  );
}
