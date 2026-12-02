import React, { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type {
  AuthenticatedUser,
  NocCategory,
  NocEvent,
  NocEventStatus,
  SeverityLevel,
  ShiftWindow,
  StaffMember,
} from '../types/operations';
import {
  getPriorityTextClass,
  getStatusSquareClass,
  getStatusTextClass,
} from '../utils/formatters';
import { AssignmentScopeFilter, type AssignmentScope } from './AssignmentScopeFilter';
import { PaginationControls } from './PaginationControls';
import { useLanguage } from '../i18n/LanguageContext';
import { getNocCategoryMeta, translateValue } from '../i18n/translations';

interface NocShiftViewProps {
  events: NocEvent[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEdit: boolean;
  initialCategoryFilter?: 'all' | NocCategory;
  onAddEvent: (event: Omit<NocEvent, 'id'>) => void;
  onUpdateEvent: (id: string, patch: Partial<NocEvent>) => void;
  onDeleteEvent: (id: string) => void;
}

const CATEGORIES: NocCategory[] = [
  'site_down',
  'cell_link_downtime',
  'recovery_rescue',
  'single_cell_down',
];

const SHIFTS: ShiftWindow[] = ['Morning', 'Afternoon', 'Night'];
const NOC_STATUSES: NocEventStatus[] = ['Active', 'Investigating', 'Dispatched', 'Restored'];
const SEVERITIES: SeverityLevel[] = ['Critical', 'Major', 'Minor'];

export const NocShiftView: React.FC<NocShiftViewProps> = ({
  events,
  staff,
  currentUser,
  canEdit,
  initialCategoryFilter = 'all',
  onAddEvent,
  onUpdateEvent,
  onDeleteEvent,
}) => {
  const { lang, tr } = useLanguage();
  const [assignmentScope, setAssignmentScope] = useState<AssignmentScope>('all');
  const [selectedCategory, setSelectedCategory] = useState<'all' | NocCategory>(
    initialCategoryFilter
  );
  const [selectedShift, setSelectedShift] = useState<'All' | ShiftWindow>('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [showAddModal, setShowAddModal] = useState(false);

  const [newCategory, setNewCategory] = useState<NocCategory>(
    initialCategoryFilter === 'all' ? 'site_down' : initialCategoryFilter
  );
  const [newSiteId, setNewSiteId] = useState('');
  const [newRegion, setNewRegion] = useState('');
  const [newShift, setNewShift] = useState<ShiftWindow>('Morning');
  const [newSeverity, setNewSeverity] = useState<SeverityLevel>('Critical');
  const [newAssignee, setNewAssignee] = useState(currentUser.staffId || staff[0]?.id || '');
  const [newDuration, setNewDuration] = useState('15');
  const [newSummary, setNewSummary] = useState('');
  const [newRecovery, setNewRecovery] = useState('');

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const mineCount = useMemo(
    () => events.filter((ev) => ev.assigneeId === currentUser.staffId).length,
    [events, currentUser.staffId]
  );

  const scopedEvents = useMemo(() => {
    if (assignmentScope === 'mine') {
      return events.filter((ev) => ev.assigneeId === currentUser.staffId);
    }
    if (assignmentScope === 'others') {
      return events.filter((ev) => ev.assigneeId !== currentUser.staffId);
    }
    return events;
  }, [events, assignmentScope, currentUser.staffId]);

  const categoryCounts = useMemo(() => {
    const map: Record<NocCategory, { total: number; open: number }> = {
      site_down: { total: 0, open: 0 },
      cell_link_downtime: { total: 0, open: 0 },
      recovery_rescue: { total: 0, open: 0 },
      single_cell_down: { total: 0, open: 0 },
    };
    for (const ev of scopedEvents) {
      if (selectedShift !== 'All' && ev.shift !== selectedShift) continue;
      map[ev.category].total += 1;
      if (ev.status !== 'Restored') {
        map[ev.category].open += 1;
      }
    }
    return map;
  }, [scopedEvents, selectedShift]);

  const filteredEvents = useMemo(() => {
    return scopedEvents.filter((ev) => {
      if (selectedCategory !== 'all' && ev.category !== selectedCategory) return false;
      if (selectedShift !== 'All' && ev.shift !== selectedShift) return false;
      return true;
    });
  }, [scopedEvents, selectedCategory, selectedShift]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedEvents = useMemo(
    () => filteredEvents.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredEvents, safePage, pageSize]
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSiteId.trim() || !newSummary.trim()) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const startedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
      now.getDate()
    )} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

    onAddEvent({
      category: newCategory,
      siteOrCellId: newSiteId.trim().toUpperCase(),
      region: newRegion.trim() || 'Metro Core',
      shift: newShift,
      startedAt,
      durationMinutes: Math.max(1, Number(newDuration) || 10),
      severity: newSeverity,
      status: newCategory === 'recovery_rescue' ? 'Dispatched' : 'Active',
      assigneeId: newAssignee || staff[0]?.id || '',
      summary: newSummary.trim(),
      recoveryAction:
        newRecovery.trim() || tr('Initial NOC triage in progress.', 'Triagem inicial NOC em curso.'),
    });
    setNewSiteId('');
    setNewRegion('');
    setNewSummary('');
    setNewRecovery('');
    setShowAddModal(false);
  };

  return (
    <div className="space-y-3">
      {/* Compact 4 NOC Pillars Strip (acts directly as category filter) */}
      <section aria-label={tr('NOC Shift Categories', 'Categorias do Turno NOC')}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
          {CATEGORIES.map((cat) => {
            const meta = getNocCategoryMeta(lang, cat);
            const counts = categoryCounts[cat];
            const isSelected = selectedCategory === cat;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(isSelected ? 'all' : cat);
                  setPage(1);
                }}
                className={`text-left px-3.5 py-2.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-700 ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : 'bg-white hover:bg-blue-50/40 text-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{meta.label}</span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                      isSelected
                        ? 'text-slate-200'
                        : counts.open > 0
                          ? 'text-red-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {counts.open} {tr('open', 'abertas')}
                  </span>
                </div>
                <div
                  className={`mt-0.5 text-[11px] font-mono tabular-nums ${
                    isSelected ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {counts.total} total · {counts.total - counts.open} {tr('restored', 'restauradas')}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact Shift Filter, Assignment Scope & Log Action Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-lg p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <AssignmentScopeFilter
            value={assignmentScope}
            onChange={(nextScope) => {
              setAssignmentScope(nextScope);
              setPage(1);
            }}
            mineCount={mineCount}
            label={tr('Filter NOC events by assigned engineer', 'Filtrar eventos NOC por técnico atribuído')}
          />

          <div className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
            {(['All', ...SHIFTS] as const).map((shift) => (
              <button
                key={shift}
                type="button"
                onClick={() => {
                  setSelectedShift(shift);
                  setPage(1);
                }}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  selectedShift === shift
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {shift === 'All' ? tr('All Shifts', 'Todos os Turnos') : translateValue(lang, shift)}
              </button>
            ))}
          </div>

          {selectedCategory !== 'all' && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setPage(1);
              }}
              className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
            >
              {tr('Show All Categories', 'Mostrar Todas as Categorias')}
            </button>
          )}
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => {
              if (selectedCategory !== 'all') setNewCategory(selectedCategory);
              setShowAddModal(true);
            }}
            className="w-full md:w-auto min-h-[40px] md:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{tr('Log Event', 'Registar Evento')}</span>
          </button>
        )}
      </div>

      {/* NOC Shift Table (Desktop) & Compact Cards (Mobile/Tablet) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredEvents.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {tr(
                'No NOC shift events logged for this category and shift window.',
                'Sem eventos de turno NOC registados para esta categoria e janela de turno.'
              )}
            </p>
            {(selectedCategory !== 'all' || selectedShift !== 'All' || assignmentScope !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setAssignmentScope('all');
                  setSelectedCategory('all');
                  setSelectedShift('All');
                  setPage(1);
                }}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
              >
                {tr('Show All Events', 'Mostrar Todos os Eventos')}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table (compact rows, zero scroll) */}
            <div className="hidden xl:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2 px-3 w-[12%]">{tr('Category', 'Categoria')}</th>
                    <th className="py-2 px-2 w-[14%]">{tr('Site / Cell', 'Site / Célula')}</th>
                    <th className="py-2 px-2 w-[11%]">{tr('Shift · Start', 'Turno · Início')}</th>
                    <th className="py-2 px-2 w-[6%] text-right">{tr('Down', 'Indisp.')}</th>
                    <th className="py-2 px-2 w-[7.5%]">{tr('Severity', 'Severidade')}</th>
                    <th className="py-2 px-2 w-[11.5%]">{tr('Engineer', 'Técnico')}</th>
                    <th className="py-2 px-2 w-[23%]">{tr('Recovery / Action', 'Ação de Recuperação')}</th>
                    <th className="py-2 px-2 w-[12%]">{tr('Status', 'Estado')}</th>
                    <th className="py-2 px-2 w-[3%] text-right">
                      <span className="sr-only">{tr('Delete', 'Eliminar')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedEvents.map((ev) => {
                    const assignee = staffMap.get(ev.assigneeId);
                    const catMeta = getNocCategoryMeta(lang, ev.category);
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/70 transition-colors">
                        <td
                          className="py-2 px-3 font-medium text-slate-900 truncate"
                          title={catMeta.label}
                        >
                          {catMeta.shortLabel}
                        </td>
                        <td
                          className="py-2 px-2 font-mono font-semibold text-slate-900 truncate"
                          title={`${ev.siteOrCellId} · ${ev.region}`}
                        >
                          {ev.siteOrCellId}
                        </td>
                        <td className="py-2 px-2 text-slate-600 truncate">
                          <span>{translateValue(lang, ev.shift)}</span>{' '}
                          <span className="font-mono tabular-nums text-slate-400">
                            {ev.startedAt.slice(-5)}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                          {ev.durationMinutes}m
                        </td>
                        <td className="py-2 px-2">
                          <span className={getPriorityTextClass(ev.severity)}>
                            {translateValue(lang, ev.severity)}
                          </span>
                        </td>
                        <td
                          className={`py-2 px-2 truncate ${
                            ev.assigneeId === currentUser.staffId
                              ? 'font-semibold text-blue-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {assignee?.name ?? tr('Unassigned', 'Não atribuído')}
                        </td>
                        <td className="py-2 px-2">
                          {canEdit ? (
                            <input
                              type="text"
                              aria-label={`${tr('Recovery action for', 'Ação de recuperação para')} ${ev.siteOrCellId}`}
                              title={`${ev.summary} — ${ev.recoveryAction}`}
                              value={ev.recoveryAction}
                              onChange={(e) =>
                                onUpdateEvent(ev.id, { recoveryAction: e.target.value })
                              }
                              className="w-full px-2 py-1 text-xs text-slate-700 bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded focus:outline-none truncate"
                            />
                          ) : (
                            <span
                              className="block px-1.5 py-1 text-xs text-slate-600 truncate"
                              title={ev.recoveryAction}
                            >
                              {ev.recoveryAction}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1">
                            <span
                              className={`w-1.5 h-1.5 rounded-xs shrink-0 ${getStatusSquareClass(
                                ev.status
                              )}`}
                              aria-hidden="true"
                            />
                            {canEdit ? (
                              <select
                                aria-label={`${tr('NOC event status for', 'Estado do evento NOC para')} ${ev.siteOrCellId}`}
                                value={ev.status}
                                onChange={(e) =>
                                  onUpdateEvent(ev.id, {
                                    status: e.target.value as NocEventStatus,
                                  })
                                }
                                className={`w-full px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded cursor-pointer focus:outline-none ${getStatusTextClass(
                                  ev.status
                                )}`}
                              >
                                {NOC_STATUSES.map((st) => (
                                  <option key={st} value={st} className="text-slate-900 font-normal">
                                    {translateValue(lang, st)}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className={getStatusTextClass(ev.status)}>
                                {translateValue(lang, ev.status)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => onDeleteEvent(ev.id)}
                              aria-label={`${tr('Delete NOC event', 'Eliminar evento NOC')} ${ev.siteOrCellId}`}
                              title={tr('Delete NOC event', 'Eliminar evento NOC')}
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Compact Cards */}
            <ul className="xl:hidden divide-y divide-slate-200">
              {paginatedEvents.map((ev) => {
                const assignee = staffMap.get(ev.assigneeId);
                const catMeta = getNocCategoryMeta(lang, ev.category);
                return (
                  <li key={ev.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-mono font-semibold text-slate-900">
                            {ev.siteOrCellId}
                          </span>
                          <span className="text-slate-600">{catMeta.shortLabel}</span>
                          <span className={getPriorityTextClass(ev.severity)}>
                            {translateValue(lang, ev.severity)}
                          </span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            {ev.durationMinutes}m
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {ev.region} · {translateValue(lang, ev.shift)} ·{' '}
                          <span className="font-mono">{ev.startedAt.slice(5)}</span> ·{' '}
                          {assignee?.name ?? tr('Unassigned', 'Não atribuído')}
                        </div>
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => onDeleteEvent(ev.id)}
                          aria-label={`${tr('Delete NOC event', 'Eliminar evento NOC')} ${ev.siteOrCellId}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-red-700 rounded shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 leading-snug">{ev.summary}</p>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
                      {canEdit ? (
                        <input
                          type="text"
                          aria-label={`${tr('Recovery action for', 'Ação de recuperação para')} ${ev.siteOrCellId}`}
                          value={ev.recoveryAction}
                          placeholder={tr('Recovery action...', 'Ação de recuperação...')}
                          onChange={(e) =>
                            onUpdateEvent(ev.id, { recoveryAction: e.target.value })
                          }
                          className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700"
                        />
                      ) : (
                        <span className="text-xs text-slate-600">{ev.recoveryAction}</span>
                      )}
                      {canEdit ? (
                        <select
                          aria-label={`${tr('NOC event status for', 'Estado do evento NOC para')} ${ev.siteOrCellId}`}
                          value={ev.status}
                          onChange={(e) =>
                            onUpdateEvent(ev.id, {
                              status: e.target.value as NocEventStatus,
                            })
                          }
                          className={`min-h-[38px] sm:w-36 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700 shrink-0 ${getStatusTextClass(
                            ev.status
                          )}`}
                        >
                          {NOC_STATUSES.map((st) => (
                            <option key={st} value={st} className="text-slate-900 font-normal">
                              {translateValue(lang, st)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={`text-xs shrink-0 ${getStatusTextClass(ev.status)}`}>
                          {translateValue(lang, ev.status)}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <PaginationControls
              totalItems={filteredEvents.length}
              currentPage={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </div>

      {/* Add NOC Event Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-noc-event-title"
        >
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 id="add-noc-event-title" className="text-sm font-semibold text-slate-900">
                {tr('Log NOC Shift Event', 'Registar Evento de Turno NOC')}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded"
                aria-label={tr('Close modal', 'Fechar janela')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('NOC Category', 'Categoria NOC')}
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as NocCategory)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {getNocCategoryMeta(lang, cat).label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Site / Cell / Link ID', 'ID do Site / Célula / Ligação')}
                  </label>
                  <input
                    type="text"
                    required
                    value={newSiteId}
                    onChange={(e) => setNewSiteId(e.target.value)}
                    placeholder={tr('e.g. CAB-NORTH-22', 'ex. CAB-NORTE-22')}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Region', 'Região')}
                  </label>
                  <input
                    type="text"
                    value={newRegion}
                    onChange={(e) => setNewRegion(e.target.value)}
                    placeholder={tr('e.g. East Corridor', 'ex. Corredor Este')}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Shift', 'Turno')}
                  </label>
                  <select
                    value={newShift}
                    onChange={(e) => setNewShift(e.target.value as ShiftWindow)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {SHIFTS.map((s) => (
                      <option key={s} value={s}>
                        {translateValue(lang, s)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Severity', 'Severidade')}
                  </label>
                  <select
                    value={newSeverity}
                    onChange={(e) => setNewSeverity(e.target.value as SeverityLevel)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {translateValue(lang, sev)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Downtime (Min)', 'Indisponibilidade (Min)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newDuration}
                    onChange={(e) => setNewDuration(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Assigned Engineer', 'Técnico Atribuído')}
                </label>
                <select
                  value={newAssignee}
                  onChange={(e) => setNewAssignee(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                >
                  {staff.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Alarm / Outage Summary', 'Resumo do Alarme / Interrupção')}
                </label>
                <input
                  type="text"
                  required
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder={tr(
                    'Describe outage scope or standalone cell alarm...',
                    'Descreva o âmbito da interrupção ou alarme da célula...'
                  )}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Recovery / Rescue Action', 'Ação de Recuperação / Resgate')}
                </label>
                <input
                  type="text"
                  value={newRecovery}
                  onChange={(e) => setNewRecovery(e.target.value)}
                  placeholder={tr(
                    'Dispatch, reset, or reroute details...',
                    'Detalhes de envio, reinício ou reencaminhamento...'
                  )}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
              >
                {tr('Cancel', 'Cancelar')}
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                {tr('Save Event', 'Guardar Evento')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
