import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { cardClass, secondaryBtnClass } from './UI';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className={`${cardClass} p-6 max-w-xl space-y-4`}>
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Something went wrong
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 break-words">
                {this.state.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className={secondaryBtnClass}
          >
            <RefreshCw className="h-4 w-4" />
            <span>Try Again</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
