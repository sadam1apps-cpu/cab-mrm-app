import React from 'react';

interface ResultToggleProps {
  value: 'OK' | 'NOK';
  canEdit: boolean;
  onChange: (next: 'OK' | 'NOK') => void;
  itemLabel: string;
}

/**
 * Compact 2-state segmented control for toggling an ALL-sheet row between NOK and OK.
 * Renders as plain unboxed monospace text when read-only.
 */
export const ResultToggle: React.FC<ResultToggleProps> = ({
  value,
  canEdit,
  onChange,
  itemLabel,
}) => {
  if (!canEdit) {
    return (
      <span
        className={`font-mono text-[11px] font-semibold tabular-nums ${
          value === 'OK' ? 'text-emerald-700' : 'text-amber-700'
        }`}
      >
        {value}
      </span>
    );
  }

  return (
    <div
      role="group"
      aria-label={`Result ${itemLabel}`}
      className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded font-mono text-[10px] leading-none shrink-0"
    >
      <button
        type="button"
        aria-pressed={value === 'NOK'}
        onClick={() => {
          if (value !== 'NOK') onChange('NOK');
        }}
        className={`px-1.5 py-1 rounded-[3px] transition-colors cursor-pointer ${
          value === 'NOK'
            ? 'bg-amber-600 text-white font-semibold'
            : 'text-slate-500 hover:text-amber-800 hover:bg-white'
        }`}
      >
        NOK
      </button>
      <button
        type="button"
        aria-pressed={value === 'OK'}
        onClick={() => {
          if (value !== 'OK') onChange('OK');
        }}
        className={`px-1.5 py-1 rounded-[3px] transition-colors cursor-pointer ${
          value === 'OK'
            ? 'bg-emerald-600 text-white font-semibold'
            : 'text-slate-500 hover:text-emerald-800 hover:bg-white'
        }`}
      >
        OK
      </button>
    </div>
  );
};
