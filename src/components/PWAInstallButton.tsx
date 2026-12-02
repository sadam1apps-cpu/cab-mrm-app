import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useLanguage } from '../i18n/LanguageContext';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { tr } = useLanguage();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title={tr('Install CAB Task Control on this device', 'Instalar CAB Controlo de Tarefas neste dispositivo')}
        className="min-h-[34px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{tr('Install App', 'Instalar App')}</span>
        <span className="sm:hidden">{tr('Install', 'Instalar')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title={tr('Install CAB Task Control on iPhone or iPad', 'Instalar CAB Controlo de Tarefas no iPhone ou iPad')}
          className="min-h-[34px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{tr('Install', 'Instalar')}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-lg bg-white border border-slate-200 p-5 shadow-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 id="ios-install-title" className="text-sm font-semibold text-slate-900">
                  {tr('Install CAB Task Control', 'Instalar CAB Controlo de Tarefas')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-900 rounded"
                  aria-label={tr('Close install instructions', 'Fechar instruções de instalação')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-xs text-slate-600 leading-relaxed">
                <li className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-slate-900">1.</span>
                  <span>
                    {tr('Tap the', 'Toque no botão')}{' '}
                    <strong className="text-slate-900">{tr('Share', 'Partilhar')}</strong>{' '}
                    {tr('button', '')}{' '}
                    <Share className="inline w-3.5 h-3.5 text-blue-700" />{' '}
                    {tr('in Safari.', 'no Safari.')}
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-slate-900">2.</span>
                  <span>
                    {tr('Scroll down and select', 'Deslize para baixo e selecione')}{' '}
                    <strong className="text-slate-900">
                      {tr('Add to Home Screen', 'Adicionar ao Ecrã Principal')}
                    </strong>
                    .
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[36px] rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
              >
                {tr('Done', 'Concluído')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
