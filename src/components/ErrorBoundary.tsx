import React from 'react';
import { getStoredLanguage } from '../i18n/translations';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const isPt = getStoredLanguage() === 'pt';
    let readable =
      error.message ||
      (isPt ? 'Ocorreu um erro inesperado na aplicação.' : 'An unexpected application error occurred.');
    try {
      const parsed = JSON.parse(readable) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        readable = isPt
          ? `Erro de acesso à base de dados (${parsed.operationType ?? 'operação'}${
              parsed.path ? ` em ${parsed.path}` : ''
            }): ${parsed.error}`
          : `Database access error (${parsed.operationType ?? 'operation'}${
              parsed.path ? ` on ${parsed.path}` : ''
            }): ${parsed.error}`;
      }
    } catch {
      // Standard error string
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      const isPt = getStoredLanguage() === 'pt';
      return (
        <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md w-full space-y-4">
            <div className="text-base font-semibold text-slate-900">
              {isPt ? 'Erro na Aplicação' : 'Application Error'}
            </div>
            <p className="text-xs text-slate-600 break-words leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[38px] px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              {isPt ? 'Recarregar Área de Trabalho' : 'Reload Workspace'}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
