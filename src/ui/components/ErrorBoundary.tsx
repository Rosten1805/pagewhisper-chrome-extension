// =============================================================================
// PageWhisper — Error Boundary
//
// A React Error Boundary that catches JavaScript errors anywhere in the child
// component tree, logs those errors, and displays a fallback UI instead of
// crashing the whole extension UI.
//
// Usage:
//   <ErrorBoundary>
//     <Popup />
//   </ErrorBoundary>
//
// Based on: https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary
// =============================================================================

import React, { Component, ErrorInfo, ReactNode } from 'react';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

// -----------------------------------------------------------------------------
// Error Boundary Component
// -----------------------------------------------------------------------------

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    // Update state so the next render will show the fallback UI
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    // Log the error to console for debugging
    console.error('[PageWhisper] ErrorBoundary caught an error:', error);
    console.error('[PageWhisper] Component stack:', errorInfo.componentStack);

    // Call optional error callback
    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      // If a custom fallback is provided, use it
      if (this.props.fallback) {
        return this.props.fallback;
      }

      // Default fallback UI
      return (
        <div style={styles.container}>
          <div style={styles.icon}>⚠️</div>
          <h2 style={styles.title}>Something went wrong</h2>
          <p style={styles.message}>
            PageWhisper encountered an unexpected error. This has been logged
            for debugging.
          </p>
          {this.state.error && (
            <details style={styles.details}>
              <summary style={styles.summary}>Technical details</summary>
              <pre style={styles.errorText}>{this.state.error.message}</pre>
            </details>
          )}
          <button style={styles.button} onClick={this.handleRetry}>
            Try Again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

// -----------------------------------------------------------------------------
// Styles (inline to avoid external CSS dependency)
// -----------------------------------------------------------------------------

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    textAlign: 'center',
    minHeight: '200px',
    gap: '16px',
    backgroundColor: '#0a0a0a',
    borderRadius: '12px',
    border: '1px solid #333',
  },
  icon: {
    fontSize: '48px',
    opacity: 0.8,
  },
  title: {
    fontSize: '18px',
    fontWeight: 600,
    color: '#ef4444',
    margin: 0,
  },
  message: {
    fontSize: '14px',
    color: '#a0a0a0',
    margin: 0,
    maxWidth: '280px',
    lineHeight: 1.5,
  },
  details: {
    width: '100%',
    textAlign: 'left',
  },
  summary: {
    cursor: 'pointer',
    fontSize: '12px',
    color: '#666',
    marginBottom: '8px',
  },
  errorText: {
    fontSize: '11px',
    fontFamily: 'monospace',
    backgroundColor: '#000',
    padding: '12px',
    borderRadius: '6px',
    color: '#ef4444',
    overflow: 'auto',
    maxWidth: '100%',
    margin: 0,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  button: {
    padding: '12px 24px',
    backgroundColor: '#9d3be1',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.2s',
  },
};

// -----------------------------------------------------------------------------
// Higher-Order Component for easy wrapping
// -----------------------------------------------------------------------------

/**
 * Wraps a component with an ErrorBoundary.
 * Useful for wrapping exported components without modifying their internals.
 *
 * @example
 * export default withErrorBoundary(Popup);
 */
export function withErrorBoundary<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  fallback?: ReactNode,
  onError?: (error: Error, errorInfo: ErrorInfo) => void,
): React.FC<P> {
  const displayName = WrappedComponent.displayName || WrappedComponent.name || 'Component';

  const ComponentWithErrorBoundary: React.FC<P> = (props) => (
    <ErrorBoundary fallback={fallback} onError={onError}>
      <WrappedComponent {...props} />
    </ErrorBoundary>
  );

  ComponentWithErrorBoundary.displayName = `withErrorBoundary(${displayName})`;

  return ComponentWithErrorBoundary;
}

export default ErrorBoundary;
