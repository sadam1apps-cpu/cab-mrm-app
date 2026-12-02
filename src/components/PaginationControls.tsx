import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface PaginationControlsProps {
  totalItems: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
  minItemsToShow?: number;
}

export const PaginationControls: React.FC<PaginationControlsProps> = ({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 25],
  minItemsToShow = 6,
}) => {
  const { tr } = useLanguage();
  if (totalItems < minItemsToShow) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="border-t border-slate-200 bg-slate-50/50 px-3 sm:px-4 py-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
      <span className="font-mono tabular-nums whitespace-nowrap">
        {startItem}–{endItem} {tr('of', 'de')} {totalItems}
      </span>

      <div className="flex items-center gap-2 shrink-0">
        <label className="inline-flex items-center gap-1">
          <span className="sr-only">{tr('Rows per page', 'Linhas por página')}</span>
          <select
            aria-label={tr('Rows per page', 'Linhas por página')}
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="min-h-[36px] sm:min-h-[28px] px-2 sm:px-1.5 py-0.5 text-[11px] font-mono bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-blue-700"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}/{tr('pg', 'pág')}
              </option>
            ))}
          </select>
        </label>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label={tr('Previous page', 'Página anterior')}
            className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] inline-flex items-center justify-center bg-white border border-slate-200 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <span className="px-1.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
            {safePage}/{totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label={tr('Next page', 'Próxima página')}
            className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] inline-flex items-center justify-center bg-white border border-slate-200 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
