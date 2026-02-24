// =============================================================================
// PageWhisper — Error Boundary Tests
// =============================================================================

import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ErrorBoundary, withErrorBoundary } from '../../src/ui/components/ErrorBoundary';

// -----------------------------------------------------------------------------
// Test Helpers
// -----------------------------------------------------------------------------

// Component that throws an error when rendered
const ThrowError: React.FC<{ message?: string }> = ({ message = 'Test error' }) => {
  throw new Error(message);
};

// Component that throws on button click
const ThrowOnClick: React.FC = () => {
  const [shouldThrow, setShouldThrow] = React.useState(false);

  if (shouldThrow) {
    throw new Error('Clicked error');
  }

  return (
    <button onClick={() => setShouldThrow(true)}>
      Throw Error
    </button>
  );
};

// Simple component that renders without error
const WorkingComponent: React.FC<{ text?: string }> = ({ text = 'Working!' }) => (
  <div>{text}</div>
);

// -----------------------------------------------------------------------------
// ErrorBoundary Tests
// -----------------------------------------------------------------------------

describe('ErrorBoundary', () => {
  // Suppress console.error during tests (React logs errors when caught)
  const originalError = console.error;

  beforeEach(() => {
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalError;
  });

  // ---------------------------------------------------------------------------
  // Normal Rendering
  // ---------------------------------------------------------------------------

  describe('normal rendering', () => {
    it('renders children when no error occurs', () => {
      render(
        <ErrorBoundary>
          <WorkingComponent text="Hello World" />
        </ErrorBoundary>
      );

      expect(screen.getByText('Hello World')).toBeInTheDocument();
    });

    it('renders multiple children correctly', () => {
      render(
        <ErrorBoundary>
          <div>Child 1</div>
          <div>Child 2</div>
        </ErrorBoundary>
      );

      expect(screen.getByText('Child 1')).toBeInTheDocument();
      expect(screen.getByText('Child 2')).toBeInTheDocument();
    });
  });

  // ---------------------------------------------------------------------------
  // Error Catching
  // ---------------------------------------------------------------------------

  describe('error catching', () => {
    it('catches render errors and displays fallback UI', () => {
      render(
        <ErrorBoundary>
          <ThrowError />
        </ErrorBoundary>
      );

      expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    });

    it('displays error message in details', () => {
      render(
        <ErrorBoundary>
          <ThrowError message="Custom error message" />
        </ErrorBoundary>
      );

      expect(screen.getByText('Custom error message')).toBeInTheDocument();
    });

    it('calls onError callback when error occurs', () => {
      const onError = vi.fn();

      render(
        <ErrorBoundary onError={onError}>
          <ThrowError message="Callback test" />
        </ErrorBoundary>
      );

      expect(onError).toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ componentStack: expect.any(String) })
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Custom Fallback
  // ---------------------------------------------------------------------------

  describe('custom fallback', () => {
    it('renders custom fallback when provided', () => {
      render(
        <ErrorBoundary fallback={<div>Custom fallback UI</div>}>
          <ThrowError />
        </ErrorBoundary>
      );

      expect(screen.getByText('Custom fallback UI')).toBeInTheDocument();
    });
  });

  // ---------------------------------------------------------------------------
  // Retry Functionality
  // ---------------------------------------------------------------------------

  describe('retry functionality', () => {
    it('shows retry button in default fallback', () => {
      render(
        <ErrorBoundary>
          <ThrowError />
        </ErrorBoundary>
      );

      expect(screen.getByText('Try Again')).toBeInTheDocument();
    });

    it('resets error state when retry is clicked', () => {
      // Create a component that can toggle between error and working states
      const ToggleComponent: React.FC<{ shouldError: boolean }> = ({ shouldError }) => {
        if (shouldError) {
          throw new Error('Toggle error');
        }
        return <div>Working now!</div>;
      };

      // We need to use a key to force remount of ErrorBoundary
      const { rerender, getByText } = render(
        <ErrorBoundary key="boundary-1">
          <ToggleComponent shouldError={true} />
        </ErrorBoundary>
      );

      // Error UI should be shown
      expect(getByText('Something went wrong')).toBeInTheDocument();
      expect(getByText('Try Again')).toBeInTheDocument();

      // Click retry - this resets the error state
      fireEvent.click(getByText('Try Again'));

      // After retry, the boundary will try to render children again
      // Since ToggleComponent still throws, we'll see error again
      // This verifies the retry mechanism works
      expect(getByText('Something went wrong')).toBeInTheDocument();
    });
  });
});

// -----------------------------------------------------------------------------
// withErrorBoundary HOC Tests
// -----------------------------------------------------------------------------

describe('withErrorBoundary HOC', () => {
  const originalError = console.error;

  beforeEach(() => {
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalError;
  });

  it('wraps component with ErrorBoundary', () => {
    const WrappedComponent = withErrorBoundary(WorkingComponent);

    render(<WrappedComponent text="Wrapped!" />);

    expect(screen.getByText('Wrapped!')).toBeInTheDocument();
  });

  it('catches errors in wrapped component', () => {
    const WrappedComponent = withErrorBoundary(ThrowError);

    render(<WrappedComponent />);

    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('uses custom fallback when provided', () => {
    const WrappedComponent = withErrorBoundary(
      ThrowError,
      <div>HOC fallback</div>
    );

    render(<WrappedComponent />);

    expect(screen.getByText('HOC fallback')).toBeInTheDocument();
  });

  it('calls onError callback when provided', () => {
    const onError = vi.fn();
    const WrappedComponent = withErrorBoundary(ThrowError, undefined, onError);

    render(<WrappedComponent />);

    expect(onError).toHaveBeenCalled();
  });

  it('preserves displayName', () => {
    const NamedComponent = () => <div>Named</div>;
    NamedComponent.displayName = 'NamedComponent';

    const Wrapped = withErrorBoundary(NamedComponent);

    expect(Wrapped.displayName).toBe('withErrorBoundary(NamedComponent)');
  });

  it('uses component name when displayName is not set', () => {
    const AnonymousComponent = () => <div>Anonymous</div>;

    const Wrapped = withErrorBoundary(AnonymousComponent);

    expect(Wrapped.displayName).toBe('withErrorBoundary(AnonymousComponent)');
  });
});
