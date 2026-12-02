import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

export type AssignmentScope = 'all' | 'mine' | 'others';

interface AssignmentScopeFilterProps {
  value: AssignmentScope;
  onChange: (scope: AssignmentScope) => void;
  mineCount?: number;
  label?: string;
}

export const AssignmentScopeFilter: React.FC<AssignmentScopeFilterProps> = ({
  value,
  onChange,
  mineCount,
  label,
}) => {
  const { tr } = useLanguage();
  return (
    <div
      role="group"
      aria-label={label ?? tr('Filter by assignment scope', 'Filtrar por atribuição')}
      className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0"
    >
      <button
        type="button"
        onClick={() => onChange('all')}
        className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
          value === 'all'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        {tr('All', 'Todas')}
      </button>
      <button
        type="button"
        onClick={() => onChange('mine')}
        className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
          value === 'mine'
            ? 'bg-white text-blue-700 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        {tr('Mine', 'Minhas')}
        {typeof mineCount === 'number' ? ` (${mineCount})` : ''}
      </button>
      <button
        type="button"
        onClick={() => onChange('others')}
        className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
          value === 'others'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        {tr('Others', 'Equipa')}
      </button>
    </div>
  );
};
