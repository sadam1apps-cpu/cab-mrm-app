import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  FileSpreadsheet,
  Trash2,
} from 'lucide-react';
import type {
  MonthlyPlanUploadRecord,
  MonthlyTask,
  PlanImportMode,
  StaffMember,
} from '../types/operations';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatJobDisplayLabel,
  formatShortUpdateTime,
  getTaskResultCode,
  getTaskUpdatedMillis,
  wasTaskUpdated,
} from '../utils/allSheetConstants';
import { parsePlanUploadSummary } from '../utils/planUploadHistory';
import { getMonthlyTaskPeriod } from '../utils/taskScoring';

interface PlanUploadHistoryPanelProps {
  records: MonthlyPlanUploadRecord[];
  liveTasks: MonthlyTask[];
  staff: StaffMember[];
  canManage: boolean;
  onOpenPeriodRows: (period: string) => void;
  onDeleteRecord?: (id: string) => void;
  onOpenImport?: () => void;
}

type DetailTab = 'summary' | 'staff' | 'activity';

function formatFullTimestamp(iso: string | undefined, lang: 'en' | 'pt'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatModeLabel(mode: PlanImportMode, lang: 'en' | 'pt'): string {
  if (mode === 'replace_all') return lang === 'pt' ? 'Substituir' : 'Replace all';
  if (mode === 'update') return lang === 'pt' ? 'Atualizar' : 'Update';
  return lang === 'pt' ? 'Adicionar' : 'Add rows';
}

function formatPctLabel(ok: number, total: number): string {
  if (total <= 0) return '0%';
  const raw = Math.round((ok / total) * 1000) / 10;
  return Number.isInteger(raw) ? `${Math.round(raw)}%` : `${raw.toFixed(1)}%`;
}

export const PlanUploadHistoryPanel: React.FC<PlanUploadHistoryPanelProps> = ({
  records,
  liveTasks,
  staff,
  canManage,
  onOpenPeriodRows,
  onDeleteRecord,
  onOpenImport,
}) => {
  const { lang, tr } = useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('summary');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s.name])), [staff]);

  const liveCountsByPeriod = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of liveTasks) {
      const p = getMonthlyTaskPeriod(t) || 'ALL';
      map.set(p, (map.get(p) ?? 0) + 1);
    }
    return map;
  }, [liveTasks]);

  const selectedRecord = useMemo(
    () => (selectedId ? records.find((r) => r.id === selectedId) ?? null : null),
    [records, selectedId]
  );

  const selectedSummary = useMemo(
    () => parsePlanUploadSummary(selectedRecord?.summaryJson),
    [selectedRecord]
  );

  // Live activity rows if inspecting an active period present in workspace
  const liveActivityRows = useMemo(() => {
    if (!selectedRecord || selectedRecord.status !== 'active') return null;
    const matching = liveTasks
      .filter((t) => (getMonthlyTaskPeriod(t) || 'ALL') === selectedRecord.period && wasTaskUpdated(t))
      .sort((a, b) => getTaskUpdatedMillis(b) - getTaskUpdatedMillis(a))
      .slice(0, 60);
    return matching.map((t) => ({
      key: t.id,
      bts: t.title,
      job: t.category,
      team: (t.teamName ?? '').trim() || '#N/A',
      staff: staffMap.get(t.assigneeId) ?? '#N/A',
      result: getTaskResultCode(t),
      at: t.updatedAt || t.dispatchedAt || '',
      remark: t.reason?.trim() || '',
    }));
  }, [selectedRecord, liveTasks, staffMap]);

  if (records.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-10 text-center space-y-2.5">
        <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto" />
        <p className="text-xs text-slate-500">
          {tr(
            'No monthly plans uploaded yet. Upload your ALL sheet to start tracking history.',
            'Nenhum plano mensal carregado ainda. Importe a folha ALL para iniciar o histórico.'
          )}
        </p>
        {canManage && onOpenImport && (
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{tr('Import ALL', 'Importar ALL')}</span>
          </button>
        )}
      </div>
    );
  }

  // DETAIL VIEW: Selected Uploaded Monthly Plan History
  if (selectedRecord) {
    const hasLiveRows =
      selectedRecord.status === 'active' && (liveCountsByPeriod.get(selectedRecord.period) ?? 0) > 0;
    const pctNum =
      selectedRecord.totalRows > 0
        ? (selectedRecord.okCount / selectedRecord.totalRows) * 100
        : 0;
    const pctLabel = formatPctLabel(selectedRecord.okCount, selectedRecord.totalRows);
    const maxTeam = selectedSummary.teams[0]?.total || 1;
    const maxJob = selectedSummary.jobs[0]?.total || 1;
    const maxStaff = selectedSummary.staff.reduce((m, r) => Math.max(m, r.total), 1);

    const activityRows =
      liveActivityRows ??
      selectedSummary.recentChanges.map((c, idx) => ({
        key: `${c.bts}-${idx}`,
        bts: c.bts,
        job: c.job,
        team: c.team,
        staff: c.staff,
        result: c.result,
        at: c.at,
        remark: c.remark ?? '',
      }));

    const isConfirmingDelete = confirmDeleteId === selectedRecord.id;
    const deltaParts = [
      selectedRecord.rowsAdded > 0
        ? `+${selectedRecord.rowsAdded} ${tr('added', 'adicionadas')}`
        : '',
      selectedRecord.rowsUpdated > 0
        ? `${selectedRecord.rowsUpdated} ${tr('updated', 'atualizadas')}`
        : '',
    ].filter(Boolean);

    return (
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Top Detail Header */}
        <div className="px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-start justify-between gap-2 bg-slate-50/60">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setConfirmDeleteId(null);
                }}
                className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-900 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{tr('Uploads', 'Carregamentos')}</span>
              </button>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-mono font-semibold text-slate-900">
                {selectedRecord.period}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span
                className="font-medium text-slate-800 truncate max-w-[260px] sm:max-w-[400px]"
                title={selectedRecord.fileName}
              >
                {selectedRecord.fileName}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span
                className={`text-[11px] font-semibold ${
                  selectedRecord.status === 'active' ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {selectedRecord.status === 'active'
                  ? tr('Active', 'Ativo')
                  : tr('Archived', 'Arquivado')}
              </span>
            </div>

            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-mono tabular-nums">
                {formatFullTimestamp(selectedRecord.uploadedAt, lang)}
              </span>
              {selectedRecord.uploadedByEmail && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedRecord.uploadedByEmail}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatModeLabel(selectedRecord.importMode, lang)}</span>
              {deltaParts.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{deltaParts.join(', ')}</span>
                </>
              )}
              {selectedRecord.archivedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {tr('Archived', 'Arquivado')}{' '}
                    {formatFullTimestamp(selectedRecord.archivedAt, lang)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasLiveRows && (
              <button
                type="button"
                onClick={() => onOpenPeriodRows(selectedRecord.period)}
                className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <span>{tr('View Rows', 'Ver Linhas')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {canManage &&
              onDeleteRecord &&
              selectedRecord.status === 'archived' &&
              !selectedRecord.isDerived &&
              (isConfirmingDelete ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteRecord(selectedRecord.id);
                      setSelectedId(null);
                      setConfirmDeleteId(null);
                    }}
                    className="min-h-[30px] px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                  >
                    {tr('Confirm', 'Confirmar')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="min-h-[30px] px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {tr('Cancel', 'Cancelar')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(selectedRecord.id)}
                  title={tr('Delete archived record', 'Remover registo arquivado')}
                  className="min-h-[30px] inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:text-red-700 border border-slate-200 bg-white rounded-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              ))}
          </div>
        </div>

        {/* Compact 4-Metric Strip + Progress Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 border-b border-slate-200">
          <div className="px-3.5 py-2">
            <div className="text-[11px] text-slate-500">
              {tr('Completion', 'Conclusão')}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-lg font-semibold text-slate-900 leading-none">
                {pctLabel}
              </span>
              <span className="text-[11px] text-slate-400">
                {selectedRecord.btsCount} BTS
              </span>
            </div>
          </div>
          <div className="px-3.5 py-2">
            <div className="text-[11px] text-slate-500">OK</div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-lg font-semibold text-emerald-700 leading-none">
                {selectedRecord.okCount}
              </span>
              <span className="text-[11px] text-slate-400">
                / {selectedRecord.totalRows}
              </span>
            </div>
          </div>
          <div className="px-3.5 py-2">
            <div className="text-[11px] text-slate-500">NOK</div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-amber-700 tabular-nums leading-none">
              {selectedRecord.nokCount}
            </div>
          </div>
          <div className="px-3.5 py-2">
            <div className="text-[11px] text-slate-500">
              {tr('Exceptions · Edits', 'Exceções · Edições')}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-lg font-semibold text-slate-800 leading-none">
                {selectedRecord.exceptionsCount}
              </span>
              <span className="text-[11px] text-slate-400">
                · {selectedRecord.updatedRowsCount} {tr('edited', 'edit.')}
              </span>
            </div>
          </div>
        </div>
        <div className="h-1 w-full bg-slate-100">
          <div
            className="h-full bg-emerald-600 transition-all"
            style={{ width: `${Math.min(100, Math.max(selectedRecord.okCount > 0 ? 0.6 : 0, pctNum))}%` }}
          />
        </div>

        {/* Sub-tabs inside Selected Record */}
        <div className="px-3.5 border-b border-slate-200 flex items-center gap-3 text-xs">
          {(
            [
              ['summary', tr('Location & Job Summary', 'Localização e Trabalho')],
              ['staff', `${tr('Staff', 'Staff')} (${selectedSummary.staff.length})`],
              ['activity', `${tr('Changes', 'Alterações')} (${activityRows.length})`],
            ] as [DetailTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDetailTab(key)}
              className={`py-2 font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                detailTab === key
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Sub-tab Body */}
        {detailTab === 'summary' && (
          <div className="p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* By Location (TEAM) */}
            <div className="lg:col-span-5 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600">
                {tr('By Location (TEAM)', 'Por Localização (TEAM)')}
              </div>
              {selectedSummary.teams.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">—</p>
              ) : (
                selectedSummary.teams.map((tm) => {
                  const vol = Math.max(3, Math.round((tm.total / maxTeam) * 100));
                  const okR = tm.total > 0 ? (tm.ok / tm.total) * 100 : 0;
                  return (
                    <div key={tm.label} className="py-0.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 truncate">
                          {tm.label}
                          {typeof tm.bts === 'number' && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-400 tabular-nums">
                              {tm.bts} BTS
                              {tm.exceptions && tm.exceptions > 0 ? ` · ${tm.exceptions} exc.` : ''}
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0">
                          <span className={tm.ok > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
                            {tm.ok}
                          </span>
                          <span className="text-slate-400">/{tm.total}</span>
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-300 rounded-full overflow-hidden"
                          style={{ width: `${vol}%` }}
                        >
                          {tm.ok > 0 && (
                            <div
                              className="h-full bg-emerald-600"
                              style={{ width: `${Math.max(okR, 6)}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* By Job Type (JOB) */}
            <div className="lg:col-span-7 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600">
                {tr('By Job Type (JOB)', 'Por Tipo de Trabalho (JOB)')}
              </div>
              {selectedSummary.jobs.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">—</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                  {selectedSummary.jobs.map((job) => {
                    const vol = Math.max(3, Math.round((job.total / maxJob) * 100));
                    const okR = job.total > 0 ? (job.ok / job.total) * 100 : 0;
                    return (
                      <div key={job.label} className="py-0.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 truncate" title={job.label}>
                            {formatJobDisplayLabel(job.label, lang)}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums shrink-0">
                            <span className={job.ok > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
                              {job.ok}
                            </span>
                            <span className="text-slate-400">/{job.total}</span>
                          </span>
                        </div>
                        <div className="mt-1 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-300 rounded-full overflow-hidden"
                            style={{ width: `${vol}%` }}
                          >
                            {job.ok > 0 && (
                              <div
                                className="h-full bg-emerald-600"
                                style={{ width: `${Math.max(okR, 6)}%` }}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {detailTab === 'staff' && (
          <div className="p-3.5">
            {selectedSummary.staff.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                {tr('No staff breakdown recorded for this upload.', 'Sem resumo de staff registado para este carregamento.')}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2">
                {selectedSummary.staff.map((row) => {
                  const vol = Math.max(4, Math.round((row.total / maxStaff) * 100));
                  const okR = row.total > 0 ? (row.ok / row.total) * 100 : 0;
                  return (
                    <div key={row.label} className="py-0.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 truncate" title={row.label}>
                          {row.label}
                          {typeof row.bts === 'number' && (
                            <span className="ml-1 font-mono text-[10px] text-slate-400 tabular-nums">
                              · {row.bts} BTS
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0">
                          <span className={row.ok > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
                            {row.ok}
                          </span>
                          <span className="text-slate-400">/{row.total}</span>
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-300 rounded-full overflow-hidden"
                          style={{ width: `${vol}%` }}
                        >
                          {row.ok > 0 && (
                            <div
                              className="h-full bg-emerald-600"
                              style={{ width: `${Math.max(okR, 6)}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {detailTab === 'activity' && (
          <div>
            {activityRows.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                {tr(
                  'No row updates recorded for this upload.',
                  'Nenhuma alteração de linha registada para este carregamento.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activityRows.map((item) => (
                  <div
                    key={item.key}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-12 gap-x-2 gap-y-0.5 items-center">
                      <span className="sm:col-span-2 font-mono text-[11px] text-slate-400 tabular-nums truncate">
                        {formatShortUpdateTime(item.at, lang) || '—'}
                      </span>
                      <span className="sm:col-span-2 font-mono font-semibold text-slate-900 truncate">
                        {item.bts}
                      </span>
                      <span className="sm:col-span-3 text-slate-800 truncate">
                        {formatJobDisplayLabel(item.job, lang)}
                      </span>
                      <span className="sm:col-span-3 text-slate-500 truncate">
                        {item.team} · {item.staff}
                      </span>
                      <span className="sm:col-span-2 text-[11px] text-slate-400 truncate sm:text-right">
                        {item.remark || '—'}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                        item.result === 'OK' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {item.result}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // LIST VIEW: All Uploaded Monthly Plans
  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Desktop Table */}
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500">
              <th className="py-2 pl-3.5 pr-2 w-[11%]">{tr('Period', 'Período')}</th>
              <th className="py-2 px-2 w-[27%]">{tr('Uploaded File', 'Ficheiro')}</th>
              <th className="py-2 px-2 w-[18%]">{tr('Uploaded', 'Carregado')}</th>
              <th className="py-2 px-2 w-[11%]">{tr('Mode', 'Modo')}</th>
              <th className="py-2 px-2 w-[13%] text-right">{tr('Rows / BTS', 'Linhas / BTS')}</th>
              <th className="py-2 px-2 w-[11%] text-right">OK / Total</th>
              <th className="py-2 pl-2 pr-3.5 w-[9%] text-right">{tr('Status', 'Estado')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {records.map((rec) => {
              const pctLabel = formatPctLabel(rec.okCount, rec.totalRows);
              const isActive = rec.status === 'active';
              return (
                <tr
                  key={rec.id}
                  onClick={() => {
                    setSelectedId(rec.id);
                    setDetailTab('summary');
                    setConfirmDeleteId(null);
                  }}
                  className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                >
                  <td className="py-2.5 pl-3.5 pr-2 font-mono font-semibold text-slate-900 truncate">
                    {rec.period}
                  </td>
                  <td className="py-2.5 px-2 truncate" title={rec.fileName}>
                    <div className="font-medium text-slate-800 group-hover:text-blue-700 truncate">
                      {rec.fileName}
                    </div>
                    {rec.uploadedByEmail && (
                      <div className="text-[10px] text-slate-400 truncate">
                        {rec.uploadedByEmail}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[11px] text-slate-500 tabular-nums truncate">
                    {formatFullTimestamp(rec.uploadedAt, lang)}
                  </td>
                  <td className="py-2.5 px-2 text-slate-600 truncate">
                    {formatModeLabel(rec.importMode, lang)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                    {rec.totalRows} · {rec.btsCount} BTS
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                    <span className={rec.okCount > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
                      {rec.okCount}
                    </span>
                    <span className="text-slate-400">/{rec.totalRows}</span>
                    <span className="ml-1 text-[10px] text-slate-400">{pctLabel}</span>
                  </td>
                  <td className="py-2.5 pl-2 pr-3.5 text-right whitespace-nowrap">
                    <span className="inline-flex items-center justify-end gap-1">
                      <span
                        className={`text-[11px] font-semibold ${
                          isActive ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {isActive ? tr('Active', 'Ativo') : tr('Archived', 'Arquivado')}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-700" />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <ul className="md:hidden divide-y divide-slate-100 text-xs">
        {records.map((rec) => {
          const isActive = rec.status === 'active';
          return (
            <li key={rec.id}>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(rec.id);
                  setDetailTab('summary');
                  setConfirmDeleteId(null);
                }}
                className="w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-slate-900">{rec.period}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-medium text-slate-800 truncate">{rec.fileName}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums truncate">
                    {formatFullTimestamp(rec.uploadedAt, lang)} · {rec.okCount}/{rec.totalRows} OK ·{' '}
                    {rec.btsCount} BTS
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 shrink-0">
                  <span
                    className={`text-[11px] font-semibold ${
                      isActive ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    {isActive ? tr('Active', 'Ativo') : tr('Archived', 'Arquivado')}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
