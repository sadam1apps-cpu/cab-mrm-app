import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  type AppLanguage,
  LANGUAGE_STORAGE_KEY,
  getLocaleForLanguage,
  getStoredLanguage,
} from './translations';

interface LanguageContextValue {
  lang: AppLanguage;
  locale: string;
  setLang: (next: AppLanguage) => void;
  tr: <T>(en: T, pt: T) => T;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLanguage>(() => getStoredLanguage());

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'pt' ? 'pt-PT' : 'en';
    }
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      locale: getLocaleForLanguage(lang),
      setLang,
      tr: (en, pt) => (lang === 'pt' ? pt : en),
    }),
    [lang, setLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}

interface LanguageToggleProps {
  variant?: 'light' | 'dark';
}

export const LanguageToggle: React.FC<LanguageToggleProps> = ({ variant = 'light' }) => {
  const { lang, setLang } = useLanguage();
  const isDark = variant === 'dark';

  return (
    <div
      role="group"
      aria-label={lang === 'pt' ? 'Idioma da aplicação' : 'Application language'}
      className={`inline-flex items-center p-0.5 rounded-md border shrink-0 ${
        isDark
          ? 'bg-slate-800 border-slate-700'
          : 'bg-slate-100 border-slate-200'
      }`}
    >
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        title="English"
        className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
          lang === 'en'
            ? isDark
              ? 'bg-blue-700 text-white'
              : 'bg-white text-slate-900 shadow-xs'
            : isDark
              ? 'text-slate-300 hover:text-white'
              : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('pt')}
        aria-pressed={lang === 'pt'}
        title="Português"
        className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
          lang === 'pt'
            ? isDark
              ? 'bg-blue-700 text-white'
              : 'bg-white text-slate-900 shadow-xs'
            : isDark
              ? 'text-slate-300 hover:text-white'
              : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        PT
      </button>
    </div>
  );
};
