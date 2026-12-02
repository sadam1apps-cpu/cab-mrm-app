import React, { useMemo, useState } from 'react';
import {
  Check,
  FileSpreadsheet,
  Plus,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type {
  AuthenticatedUser,
  CompanyProfile,
  DailyTask,
  IncidentRecord,
  IncidentStatus,
  MonthlyTask,
  NocEvent,
  SeverityLevel,
  StaffMember,
  WeekNumber,
} from '../types/operations';
import {
  getPriorityTextClass,
  getStatusSquareClass,
  getStatusTextClass,
} from '../utils/formatters';
import {
  REPORT_OPTIONS,
  type ReportTemplateId,
  buildStandardReport,
  getDateStamp,
  getReportOptions,
} from '../utils/reportTemplates';
import { downloadExcelWorkbook } from '../utils/excelExport';
import { PaginationControls } from './PaginationControls';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatWeekLabel,
  formatWeekShort,
  translateValue,
} from '../i18n/translations';

interface ReportsIndicatorsViewProps {
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents?: NocEvent[];
  incidents: IncidentRecord[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEdit: boolean;
  canExport: boolean;
  preparedBy?: string;
  companyProfile?: CompanyProfile;
  onAddIncident: (incident: Omit<IncidentRecord, 'id'>) => void;
  onUpdateIncidentStatus: (id: string, status: IncidentStatus) => void;
}

const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: 'CAB Operations',
  departmentName: 'Technical Department',
  contactInfo: 'Network Operations & Field Engineering',
  logoDataUrl: null,
};

const WEEKS: WeekNumber[] = [1, 2, 3, 4];
const ALL_REPORT_IDS: ReportTemplateId[] = REPORT_OPTIONS.map((o) => o.id);

export const ReportsIndicatorsView: React.FC<ReportsIndicatorsViewProps> = ({
  dailyTasks,
  monthlyTasks,
  nocEvents = [],
  incidents,
  staff,
  currentUser,
  canEdit,
  canExport,
  preparedBy = 'CAB Technical Operations',
  companyProfile = DEFAULT_COMPANY_PROFILE,
  onAddIncident,
  onUpdateIncidentStatus,
}) => {
  const { lang } = useLanguage();
  const isPt = lang === 'pt';
  const reportOptions = useMemo(() => getReportOptions(lang), [lang]);
  const [hoveredWeek, setHoveredWeek] = useState<number | null>(null);
  const [pinnedWeek, setPinnedWeek] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'All' | SeverityLevel>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | IncidentStatus>('All');
  const [incidentPage, setIncidentPage] = useState(1);
  const [incidentPageSize, setIncidentPageSize] = useState(5);
  const [showAddModal, setShowAddModal] = useState(false);

  const [showReportModal, setShowReportModal] = useState(false);
  const [previewReportId, setPreviewReportId] = useState<ReportTemplateId>('executive-summary');
  const [selectedReportIds, setSelectedReportIds] = useState<ReportTemplateId[]>(ALL_REPORT_IDS);
  const [reportDate, setReportDate] = useState(() => getDateStamp().isoDate);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [challengesRemarks, setChallengesRemarks] = useState('');

  const [incCategory, setIncCategory] = useState('Site Down (Power)');
  const [incSeverity, setIncSeverity] = useState<SeverityLevel>('Major');
  const [incSite, setIncSite] = useState('');
  const [incRootCause, setIncRootCause] = useState('');
  const [incMttr, setIncMttr] = useState('30');
  const [incOwner, setIncOwner] = useState(currentUser.staffId || staff[0]?.id || '');

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const weeklyChartData = useMemo(() => {
    const currentWeekOfMonth = Math.min(4, Math.ceil(new Date().getDate() / 7)) as WeekNumber;
    const dailyCompletedCount = dailyTasks.filter((t) => t.status === 'Completed').length;
    const dailyPendingCount = dailyTasks.filter((t) => t.status !== 'Completed').length;

    return WEEKS.map((w) => {
      const mItems = monthlyTasks.filter((t) => t.weekOfMonth === w);
      const mCompleted = mItems.filter((t) => t.status === 'Completed').length;
      const mPending = mItems.filter((t) => t.status !== 'Completed').length;

      const dCompleted = w === currentWeekOfMonth ? dailyCompletedCount : 0;
      const dPending = w === currentWeekOfMonth ? dailyPendingCount : 0;

      const completed = mCompleted + dCompleted;
      const pending = mPending + dPending;
      const total = completed + pending;
      const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

      return {
        week: w,
        label: formatWeekShort(lang, w),
        fullLabel: formatWeekLabel(lang, w),
        completed,
        pending,
        total,
        rate,
      };
    });
  }, [dailyTasks, monthlyTasks, lang]);

  const maxChartValue = useMemo(() => {
    const maxVal = Math.max(...weeklyChartData.map((d) => Math.max(d.completed, d.pending)), 10);
    return Math.ceil(maxVal / 10) * 10;
  }, [weeklyChartData]);

  // Core KPIs (simple & non-duplicated)
  const dailyDone = useMemo(
    () => dailyTasks.filter((t) => t.status === 'Completed').length,
    [dailyTasks]
  );
  const monthlyDone = useMemo(
    () => monthlyTasks.filter((t) => t.status === 'Completed').length,
    [monthlyTasks]
  );
  const totalTasks = dailyTasks.length + monthlyTasks.length;
  const totalCompleted = dailyDone + monthlyDone;
  const overallRate = totalTasks > 0 ? Math.round((totalCompleted / totalTasks) * 100) : 0;

  const nocRestored = useMemo(
    () => nocEvents.filter((e) => e.status === 'Restored').length,
    [nocEvents]
  );
  const nocTotal = nocEvents.length;
  const nocRate = nocTotal > 0 ? Math.round((nocRestored / nocTotal) * 100) : 0;

  const avgMttr = useMemo(() => {
    if (incidents.length === 0) return 0;
    const sum = incidents.reduce((acc, item) => acc + item.mttrMinutes, 0);
    return Math.round(sum / incidents.length);
  }, [incidents]);

  const openIncidentsCount = useMemo(
    () => incidents.filter((i) => i.status !== 'Closed').length,
    [incidents]
  );
  const criticalOpenCount = useMemo(
    () => incidents.filter((i) => i.status !== 'Closed' && i.severity === 'Critical').length,
    [incidents]
  );

  const severityBreakdown = useMemo(() => {
    const levels: SeverityLevel[] = ['Critical', 'Major', 'Minor'];
    const total = Math.max(1, incidents.length);
    return levels.map((level) => {
      const items = incidents.filter((i) => i.severity === level);
      const open = items.filter((i) => i.status !== 'Closed').length;
      const pct = Math.round((items.length / total) * 100);
      return {
        level,
        count: items.length,
        open,
        pct,
      };
    });
  }, [incidents]);

  const taskBreakdown = useMemo(() => {
    const dailyPct =
      dailyTasks.length > 0 ? Math.round((dailyDone / dailyTasks.length) * 100) : 0;
    const monthlyPct =
      monthlyTasks.length > 0 ? Math.round((monthlyDone / monthlyTasks.length) * 100) : 0;
    return [
      {
        label: isPt ? 'Tarefas Diárias' : 'Daily Tasks',
        done: dailyDone,
        total: dailyTasks.length,
        pct: dailyPct,
        barClass: 'bg-blue-700',
      },
      {
        label: isPt ? 'Tarefas Mensais' : 'Monthly Tasks',
        done: monthlyDone,
        total: monthlyTasks.length,
        pct: monthlyPct,
        barClass: 'bg-indigo-600',
      },
    ];
  }, [dailyDone, dailyTasks.length, monthlyDone, monthlyTasks.length, isPt]);

  const activeWeekSummary = useMemo(() => {
    const targetWeek = hoveredWeek ?? pinnedWeek;
    if (targetWeek === null) return null;
    return weeklyChartData.find((w) => w.week === targetWeek) ?? null;
  }, [hoveredWeek, pinnedWeek, weeklyChartData]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (severityFilter !== 'All' && inc.severity !== severityFilter) return false;
      if (statusFilter !== 'All' && inc.status !== statusFilter) return false;
      if (!q) return true;
      const owner = staffMap.get(inc.ownerId)?.name.toLowerCase() ?? '';
      return (
        inc.siteOrLink.toLowerCase().includes(q) ||
        inc.category.toLowerCase().includes(q) ||
        translateValue(lang, inc.category).toLowerCase().includes(q) ||
        inc.rootCause.toLowerCase().includes(q) ||
        owner.includes(q)
      );
    });
  }, [incidents, severityFilter, statusFilter, searchQuery, staffMap, lang]);

  const incidentTotalPages = Math.max(1, Math.ceil(filteredIncidents.length / incidentPageSize));
  const safeIncidentPage = Math.min(incidentPage, incidentTotalPages);
  const paginatedIncidents = useMemo(
    () =>
      filteredIncidents.slice(
        (safeIncidentPage - 1) * incidentPageSize,
        safeIncidentPage * incidentPageSize
      ),
    [filteredIncidents, safeIncidentPage, incidentPageSize]
  );

  const weeklyMetricsForReport = useMemo(
    () =>
      weeklyChartData.map((w) => ({
        week: w.week,
        label: w.fullLabel,
        completed: w.completed,
        pending: w.pending,
        rate: w.rate,
      })),
    [weeklyChartData]
  );

  const activePreviewReport = useMemo(() => {
    return buildStandardReport({
      templateId: previewReportId,
      dailyTasks,
      monthlyTasks,
      nocEvents,
      incidents,
      staff,
      weeklyMetrics: weeklyMetricsForReport,
      preparedBy,
      companyProfile,
      challengesRemarks,
      reportDate,
      dateFrom,
      dateTo,
      lang,
    });
  }, [
    previewReportId,
    dailyTasks,
    monthlyTasks,
    nocEvents,
    incidents,
    staff,
    weeklyMetricsForReport,
    preparedBy,
    companyProfile,
    challengesRemarks,
    reportDate,
    dateFrom,
    dateTo,
    lang,
  ]);

  const toggleReportSelection = (id: ReportTemplateId) => {
    setSelectedReportIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDownloadExcel = () => {
    if (!canExport || selectedReportIds.length === 0) return;
    const orderedOptions = reportOptions.filter((opt) =>
      selectedReportIds.includes(opt.id)
    );
    const reports = orderedOptions.map((opt) =>
      buildStandardReport({
        templateId: opt.id,
        dailyTasks,
        monthlyTasks,
        nocEvents,
        incidents,
        staff,
        weeklyMetrics: weeklyMetricsForReport,
        preparedBy,
        companyProfile,
        challengesRemarks,
        reportDate,
        dateFrom,
        dateTo,
        lang,
      })
    );
    const { dateStamp } = getDateStamp(reportDate);
    const filename =
      reports.length === 1
        ? `${reports[0].filenameBase}.xlsx`
        : `cab-technical-reports-${dateStamp}.xlsx`;
    downloadExcelWorkbook(
      filename,
      reports,
      orderedOptions.map((o) => o.sheetName),
      lang
    );
  };

  const handleCreateIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!incSite.trim() || !incRootCause.trim()) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
      now.getDate()
    )} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

    onAddIncident({
      timestamp,
      category: incCategory,
      severity: incSeverity,
      siteOrLink: incSite.trim().toUpperCase(),
      rootCause: incRootCause.trim(),
      mttrMinutes: Math.max(1, Number(incMttr) || 15),
      status: 'Open',
      ownerId: incOwner || staff[0]?.id || '',
    });
    setIncSite('');
    setIncRootCause('');
    setShowAddModal(false);
  };

  const chartWidth = 600;
  const chartHeight = 146;
  const padLeft = 32;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 22;
  const innerWidth = chartWidth - padLeft - padRight;
  const innerHeight = chartHeight - padTop - padBottom;
  const groupWidth = innerWidth / weeklyChartData.length;
  const barWidth = 30;
  const barGap = 8;

  return (
    <div className="space-y-3">
      {/* Simple 4-KPI Summary + Admin/Supervisor Pull Report Action */}
      <section
        aria-label={isPt ? 'Indicadores-Chave de Desempenho' : 'Key Performance Indicators'}
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            {isPt ? 'Indicadores-Chave' : 'Key Indicators'}
          </h2>
          {canExport && (
            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{isPt ? 'Exportar Relatório Excel' : 'Pull Excel Report'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200">
          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">
              {isPt ? 'Conclusão de Tarefas' : 'Task Completion'}
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-semibold text-slate-900 font-mono tabular-nums">
                {overallRate}%
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {totalCompleted}/{totalTasks}
              </span>
            </div>
          </div>

          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">
              {isPt ? 'NOC Restaurado' : 'NOC Restored'}
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-semibold text-emerald-700 font-mono tabular-nums">
                {nocRate}%
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {nocRestored}/{nocTotal}
              </span>
            </div>
          </div>

          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">
              {isPt ? 'MTTR Médio' : 'Avg. MTTR'}
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-semibold text-slate-900 font-mono tabular-nums">
                {avgMttr} min
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 hidden sm:inline">
                {incidents.length} total
              </span>
            </div>
          </div>

          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">
              {isPt ? 'Incidentes em Aberto' : 'Open Incidents'}
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span
                className={`text-lg sm:text-xl font-semibold font-mono tabular-nums ${
                  openIncidentsCount > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {openIncidentsCount}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {criticalOpenCount} {isPt ? 'críticos' : 'critical'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Clean 2-Column Analytical Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-stretch">
        {/* Left: Weekly Throughput Chart */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <h2 className="text-xs font-semibold text-slate-800">
                {isPt ? 'Progresso Semanal de Tarefas' : 'Weekly Task Progress'}
              </h2>
              {activeWeekSummary && (
                <span className="text-[11px] font-mono tabular-nums text-blue-700 font-medium">
                  {activeWeekSummary.fullLabel}: {activeWeekSummary.completed}{' '}
                  {isPt ? 'concluídas' : 'done'} · {activeWeekSummary.pending}{' '}
                  {isPt ? 'em aberto' : 'open'} ({activeWeekSummary.rate}%)
                </span>
              )}
            </div>
            <div className="flex items-center gap-3.5 text-[11px] text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-blue-700 rounded-xs" aria-hidden="true" />
                <span>{isPt ? 'Concluídas' : 'Completed'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-amber-500 rounded-xs" aria-hidden="true" />
                <span>{isPt ? 'Pendentes' : 'Pending'}</span>
              </span>
            </div>
          </div>

          <div className="px-3 sm:px-4 py-2 flex-1 flex items-center">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-auto max-h-[144px]"
              role="img"
              aria-label={
                isPt
                  ? 'Gráfico de barras comparando tarefas concluídas e pendentes por semana'
                  : 'Bar chart showing completed versus pending tasks per week'
              }
            >
              {[0, 0.5, 1].map((ratio) => {
                const y = padTop + innerHeight * (1 - ratio);
                const val = Math.round(maxChartValue * ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartWidth - padRight}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {weeklyChartData.map((d, idx) => {
                const centerX = padLeft + groupWidth * idx + groupWidth / 2;
                const completedH = (d.completed / maxChartValue) * innerHeight;
                const pendingH = (d.pending / maxChartValue) * innerHeight;
                const completedY = padTop + innerHeight - completedH;
                const pendingY = padTop + innerHeight - pendingH;
                const isHighlighted = (hoveredWeek ?? pinnedWeek) === d.week;

                return (
                  <g
                    key={d.week}
                    onMouseEnter={() => setHoveredWeek(d.week)}
                    onMouseLeave={() => setHoveredWeek(null)}
                    onClick={() =>
                      setPinnedWeek((prev) => (prev === d.week ? null : d.week))
                    }
                    className="cursor-pointer"
                  >
                    {isHighlighted && (
                      <rect
                        x={centerX - barWidth - barGap / 2 - 8}
                        y={padTop}
                        width={barWidth * 2 + barGap + 16}
                        height={innerHeight}
                        fill="#EFF6FF"
                        rx="4"
                      />
                    )}
                    <rect
                      x={centerX - barWidth - barGap / 2}
                      y={completedY}
                      width={barWidth}
                      height={d.completed > 0 ? Math.max(2, completedH) : 0}
                      fill="#1D4ED8"
                      rx="2"
                    />
                    <text
                      x={centerX - barWidth / 2 - barGap / 2}
                      y={completedY - 5}
                      textAnchor="middle"
                      className="fill-slate-700 text-[11px] font-mono font-medium"
                    >
                      {d.completed}
                    </text>

                    <rect
                      x={centerX + barGap / 2}
                      y={pendingY}
                      width={barWidth}
                      height={d.pending > 0 ? Math.max(2, pendingH) : 0}
                      fill="#F59E0B"
                      rx="2"
                    />
                    <text
                      x={centerX + barGap / 2 + barWidth / 2}
                      y={pendingY - 5}
                      textAnchor="middle"
                      className="fill-amber-700 text-[11px] font-mono font-medium"
                    >
                      {d.pending}
                    </text>

                    <text
                      x={centerX}
                      y={chartHeight - 5}
                      textAnchor="middle"
                      className="fill-slate-700 text-[11px] font-medium"
                    >
                      {d.fullLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* Right: Simple Task & Severity Breakdown */}
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col divide-y divide-slate-200">
          <div className="p-3 space-y-2">
            <h2 className="text-xs font-semibold text-slate-800">
              {isPt ? 'Resumo de Tarefas' : 'Task Breakdown'}
            </h2>
            <div className="space-y-2">
              {taskBreakdown.map((item) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {item.done}/{item.total}{' '}
                      <span className="font-semibold text-slate-900">({item.pct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${item.barClass}`}
                      style={{ width: `${item.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-3 space-y-2 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-800">
                {isPt ? 'Incidentes por Severidade' : 'Incidents by Severity'}
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {incidents.length} total
              </span>
            </div>

            <div className="space-y-1.5">
              {severityBreakdown.map((sev) => {
                const barColor =
                  sev.level === 'Critical'
                    ? 'bg-red-600'
                    : sev.level === 'Major'
                      ? 'bg-amber-500'
                      : 'bg-blue-600';
                const textColor =
                  sev.level === 'Critical'
                    ? 'text-red-700'
                    : sev.level === 'Major'
                      ? 'text-amber-700'
                      : 'text-slate-700';
                return (
                  <div key={sev.level} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-medium ${textColor}`}>
                        {translateValue(lang, sev.level)}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {sev.count}{' '}
                        <span className="text-slate-400">
                          ({sev.open} {isPt ? 'abertos' : 'open'})
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${barColor}`}
                        style={{ width: `${sev.pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Simple, Responsive Incident Log */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 px-3.5 sm:px-4 py-2 border-b border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1.5 shrink-0 pr-1">
              <h2 className="text-sm font-semibold text-slate-900">
                {isPt ? 'Registo de Incidentes' : 'Incident Log'}
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                ({filteredIncidents.length})
              </span>
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="lg:hidden min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isPt ? 'Registar Incidente' : 'Log Incident'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 lg:justify-end">
            <div className="relative w-full sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIncidentPage(1);
                }}
                placeholder={isPt ? 'Pesquisar site ou causa...' : 'Search site or cause...'}
                aria-label={isPt ? 'Pesquisar incidentes' : 'Search incidents'}
                className="w-full min-h-[38px] lg:min-h-[34px] pl-8 pr-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <select
                aria-label={isPt ? 'Filtrar por severidade do incidente' : 'Filter incident severity'}
                value={severityFilter}
                onChange={(e) => {
                  setSeverityFilter(e.target.value as 'All' | SeverityLevel);
                  setIncidentPage(1);
                }}
                className="w-full sm:w-auto min-h-[38px] lg:min-h-[34px] px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
              >
                <option value="All">{isPt ? 'Todas as Severidades' : 'All Severities'}</option>
                <option value="Critical">{translateValue(lang, 'Critical')}</option>
                <option value="Major">{translateValue(lang, 'Major')}</option>
                <option value="Minor">{translateValue(lang, 'Minor')}</option>
              </select>

              <select
                aria-label={isPt ? 'Filtrar por estado do incidente' : 'Filter incident status'}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'All' | IncidentStatus);
                  setIncidentPage(1);
                }}
                className="w-full sm:w-auto min-h-[38px] lg:min-h-[34px] px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
              >
                <option value="All">{isPt ? 'Todos os Estados' : 'All Statuses'}</option>
                <option value="Open">{translateValue(lang, 'Open')}</option>
                <option value="Mitigated">{translateValue(lang, 'Mitigated')}</option>
                <option value="Closed">{translateValue(lang, 'Closed')}</option>
              </select>
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="hidden lg:inline-flex min-h-[34px] items-center gap-1.5 px-3.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isPt ? 'Registar Incidente' : 'Log Incident'}</span>
              </button>
            )}
          </div>
        </div>

        {filteredIncidents.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            {isPt
              ? 'Nenhum incidente corresponde aos filtros ativos.'
              : 'No incidents match the active filters.'}
          </div>
        ) : (
          <>
            {/* Desktop Clean 6-Column Table (zero scroll) */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2 px-4 w-[15%]">{isPt ? 'Site / Ligação' : 'Site / Link'}</th>
                    <th className="py-2 px-2 w-[18%]">{isPt ? 'Categoria' : 'Category'}</th>
                    <th className="py-2 px-2 w-[37%]">{isPt ? 'Causa Raiz' : 'Root Cause'}</th>
                    <th className="py-2 px-2 w-[10%]">{isPt ? 'Severidade' : 'Severity'}</th>
                    <th className="py-2 px-2 w-[8%] text-right">MTTR</th>
                    <th className="py-2 px-4 w-[12%]">{isPt ? 'Estado' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedIncidents.map((inc) => {
                    const owner = staffMap.get(inc.ownerId);
                    return (
                      <tr key={inc.id} className="hover:bg-slate-50/70 transition-colors">
                        <td
                          className="py-1.5 px-4 font-mono font-medium text-slate-900 truncate"
                          title={`${inc.id} · ${inc.timestamp}`}
                        >
                          {inc.siteOrLink}
                        </td>
                        <td
                          className="py-1.5 px-2 text-slate-700 truncate"
                          title={`${translateValue(lang, inc.category)} · ${
                            owner?.name ?? (isPt ? 'Não atribuído' : 'Unassigned')
                          }`}
                        >
                          {translateValue(lang, inc.category)}
                        </td>
                        <td className="py-1.5 px-2 text-slate-600 truncate" title={inc.rootCause}>
                          {inc.rootCause}
                        </td>
                        <td className="py-1.5 px-2">
                          <span className={getPriorityTextClass(inc.severity)}>
                            {translateValue(lang, inc.severity)}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700">
                          {inc.mttrMinutes}m
                        </td>
                        <td className="py-1.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-xs shrink-0 ${getStatusSquareClass(
                                inc.status
                              )}`}
                              aria-hidden="true"
                            />
                            {canEdit ? (
                              <select
                                aria-label={
                                  isPt
                                    ? `Estado do incidente ${inc.id}`
                                    : `Incident status for ${inc.id}`
                                }
                                value={inc.status}
                                onChange={(e) =>
                                  onUpdateIncidentStatus(
                                    inc.id,
                                    e.target.value as IncidentStatus
                                  )
                                }
                                className={`w-full px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded cursor-pointer focus:outline-none ${getStatusTextClass(
                                  inc.status
                                )}`}
                              >
                                <option value="Open" className="text-slate-900 font-normal">
                                  {translateValue(lang, 'Open')}
                                </option>
                                <option value="Mitigated" className="text-slate-900 font-normal">
                                  {translateValue(lang, 'Mitigated')}
                                </option>
                                <option value="Closed" className="text-slate-900 font-normal">
                                  {translateValue(lang, 'Closed')}
                                </option>
                              </select>
                            ) : (
                              <span className={getStatusTextClass(inc.status)}>
                                {translateValue(lang, inc.status)}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Clean 2-Line List (zero scroll) */}
            <ul className="lg:hidden divide-y divide-slate-200">
              {paginatedIncidents.map((inc) => (
                <li key={inc.id} className="px-3.5 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs min-w-0">
                      <span className="font-mono font-semibold text-slate-900">
                        {inc.siteOrLink}
                      </span>
                      <span className={getPriorityTextClass(inc.severity)}>
                        {translateValue(lang, inc.severity)}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {inc.mttrMinutes}m
                      </span>
                    </div>

                    {canEdit ? (
                      <select
                        aria-label={
                          isPt
                            ? `Estado do incidente ${inc.id}`
                            : `Incident status for ${inc.id}`
                        }
                        value={inc.status}
                        onChange={(e) =>
                          onUpdateIncidentStatus(inc.id, e.target.value as IncidentStatus)
                        }
                        className={`min-h-[38px] px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded focus:outline-none focus:border-blue-700 shrink-0 ${getStatusTextClass(
                          inc.status
                        )}`}
                      >
                        <option value="Open" className="text-slate-900 font-normal">
                          {translateValue(lang, 'Open')}
                        </option>
                        <option value="Mitigated" className="text-slate-900 font-normal">
                          {translateValue(lang, 'Mitigated')}
                        </option>
                        <option value="Closed" className="text-slate-900 font-normal">
                          {translateValue(lang, 'Closed')}
                        </option>
                      </select>
                    ) : (
                      <span className={`text-xs shrink-0 ${getStatusTextClass(inc.status)}`}>
                        {translateValue(lang, inc.status)}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 leading-snug">
                    <span className="font-medium text-slate-700">
                      {translateValue(lang, inc.category)}
                    </span>{' '}
                    — {inc.rootCause}
                  </p>
                </li>
              ))}
            </ul>

            <PaginationControls
              totalItems={filteredIncidents.length}
              currentPage={safeIncidentPage}
              pageSize={incidentPageSize}
              onPageChange={setIncidentPage}
              onPageSizeChange={setIncidentPageSize}
            />
          </>
        )}
      </section>

      {/* Excel Multi-Sheet Report Builder & Standard Preview Modal (Admin & Supervisor only) */}
      {showReportModal && canExport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-center-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-lg">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 border-b border-slate-200 shrink-0">
              <h3 id="report-center-title" className="text-sm font-semibold text-slate-900">
                {isPt ? 'Exportar Relatórios Excel' : 'Pull Excel Reports'}
              </h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded shrink-0"
                aria-label={isPt ? 'Fechar centro de relatórios' : 'Close report center'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Report Selection Checkboxes + Optional Challenges/Remarks */}
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700">
                  {isPt
                    ? `Folhas de Cálculo (${selectedReportIds.length} de ${reportOptions.length})`
                    : `Worksheets (${selectedReportIds.length} of ${reportOptions.length})`}
                </span>
                <div className="flex items-center gap-3 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setSelectedReportIds(ALL_REPORT_IDS)}
                    className="text-blue-700 hover:text-blue-900"
                  >
                    {isPt ? 'Selecionar Tudo' : 'Select All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedReportIds([])}
                    className="text-slate-500 hover:text-slate-900"
                  >
                    {isPt ? 'Limpar' : 'Clear'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
                {reportOptions.map((opt) => {
                  const isChecked = selectedReportIds.includes(opt.id);
                  const isPreviewing = opt.id === previewReportId;
                  return (
                    <div
                      key={opt.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-xs transition-colors ${
                        isPreviewing
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        aria-label={
                          isPt
                            ? `Incluir ${opt.title} na exportação Excel`
                            : `Include ${opt.title} in Excel export`
                        }
                        onClick={() => toggleReportSelection(opt.id)}
                        className={`w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          isChecked
                            ? isPreviewing
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-blue-700 border-blue-700 text-white'
                            : isPreviewing
                              ? 'border-slate-500 bg-slate-800'
                              : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[2.5]" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreviewReportId(opt.id)}
                        title={isPt ? `Pré-visualizar ${opt.title}` : `Preview ${opt.title}`}
                        className="flex-1 min-w-0 text-left font-medium truncate whitespace-nowrap cursor-pointer"
                      >
                        {opt.shortLabel}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center gap-2">
                <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5">
                    <label
                      htmlFor="report-date-input"
                      className="text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0"
                    >
                      {isPt ? 'Data do Relatório' : 'Report Date'}
                    </label>
                    <input
                      id="report-date-input"
                      type="date"
                      value={reportDate}
                      onChange={(e) => setReportDate(e.target.value || getDateStamp().isoDate)}
                      className="w-full sm:w-auto min-h-[32px] px-2 py-1 text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5">
                    <label
                      htmlFor="report-date-from"
                      className="text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0"
                    >
                      {isPt ? 'De' : 'From'}
                    </label>
                    <input
                      id="report-date-from"
                      type="date"
                      value={dateFrom}
                      max={dateTo || undefined}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="w-full sm:w-auto min-h-[32px] px-2 py-1 text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5">
                    <label
                      htmlFor="report-date-to"
                      className="text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0"
                    >
                      {isPt ? 'Até' : 'To'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="report-date-to"
                        type="date"
                        value={dateTo}
                        min={dateFrom || undefined}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="w-full sm:w-auto min-h-[32px] px-2 py-1 text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                      />
                      {(dateFrom || dateTo) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDateFrom('');
                            setDateTo('');
                          }}
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
                        >
                          {isPt ? 'Todas' : 'All'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 flex-1 min-w-0">
                  <label
                    htmlFor="report-challenges-remarks"
                    className="text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0"
                  >
                    {isPt ? 'Observações' : 'Remarks'}{' '}
                    <span className="font-normal text-slate-500">
                      ({isPt ? 'Opcional' : 'Optional'})
                    </span>
                  </label>
                  <input
                    id="report-challenges-remarks"
                    type="text"
                    value={challengesRemarks}
                    onChange={(e) => setChallengesRemarks(e.target.value)}
                    placeholder={
                      isPt
                        ? 'Registe restrições de acesso ao site, pendências de peças ou notas de passagem de turno...'
                        : 'Note site access constraints, spare parts backlog, or handover remarks...'
                    }
                    className="flex-1 min-w-0 min-h-[32px] px-2.5 py-1 text-xs text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>
            </div>

            {/* Standard Formatted Sheet Preview */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 bg-slate-100/70">
              <div className="print-report-sheet bg-white border border-slate-300 rounded-md p-3.5 sm:p-4 space-y-2.5">
                {/* Official Letterhead */}
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b-2 border-slate-900">
                  <div className="flex items-start gap-3 min-w-0">
                    {activePreviewReport.logoDataUrl && (
                      <img
                        src={activePreviewReport.logoDataUrl}
                        alt={
                          isPt
                            ? `Logótipo ${activePreviewReport.companyName}`
                            : `${activePreviewReport.companyName} logo`
                        }
                        className="h-12 max-w-[130px] object-contain shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {activePreviewReport.companyName}
                      </div>
                      <div className="text-[11px] font-bold tracking-wider uppercase text-blue-700 truncate">
                        {activePreviewReport.department}
                      </div>
                      <h4 className="text-base sm:text-lg font-bold text-slate-900 mt-0.5 leading-tight">
                        {activePreviewReport.title}
                      </h4>
                      {activePreviewReport.contactInfo && (
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {activePreviewReport.contactInfo}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 sm:text-right space-y-0.5 shrink-0">
                    <div>REF: {activePreviewReport.code}</div>
                    <div>
                      {isPt ? 'Data' : 'Date'}: {activePreviewReport.reportDate} ·{' '}
                      {activePreviewReport.period}
                    </div>
                    <div className="font-sans text-slate-500">
                      {isPt ? 'Elaborado por' : 'Prepared by'}: {activePreviewReport.preparedBy} ·{' '}
                      {activePreviewReport.generatedAt}
                    </div>
                  </div>
                </div>

                {/* Optional Challenges / Remarks Block */}
                {activePreviewReport.challengesRemarks && (
                  <div className="border border-slate-200 bg-amber-50/50 rounded px-3 py-2 text-xs">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      {isPt
                        ? 'Desafios e Observações Operacionais'
                        : 'Challenges & Operational Remarks'}
                    </div>
                    <p className="mt-0.5 text-slate-800 whitespace-pre-line leading-relaxed">
                      {activePreviewReport.challengesRemarks}
                    </p>
                  </div>
                )}

                {/* Standard 4-Cell Executive Summary Grid */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden">
                  {activePreviewReport.metrics.map((metric) => (
                    <div key={metric.label} className="bg-slate-50/70 px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 truncate">
                        {metric.label}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold font-mono text-slate-900 tabular-nums truncate">
                        {metric.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Standard Table (Desktop) */}
                <div className="hidden md:block border border-slate-200 rounded overflow-hidden">
                  <table className="w-full text-left border-collapse table-fixed text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-semibold">
                        {activePreviewReport.headers.map((header, idx) => (
                          <th
                            key={header}
                            className={`py-2 px-2.5 ${
                              activePreviewReport.numericColumns.includes(idx)
                                ? 'text-right'
                                : 'text-left'
                            }`}
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activePreviewReport.rows.map((row, rIdx) => (
                        <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              title={String(cell)}
                              className={`py-1.5 px-2.5 text-slate-800 truncate ${
                                activePreviewReport.numericColumns.includes(cIdx)
                                  ? 'text-right font-mono tabular-nums font-medium'
                                  : ''
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Standard Responsive List (Mobile inside modal, zero side scroll) */}
                <ul className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded overflow-hidden">
                  {activePreviewReport.rows.map((row, rIdx) => (
                    <li key={rIdx} className="p-2.5 space-y-1 text-xs bg-white">
                      <div className="font-semibold text-slate-900">
                        {row[0]} {row[1] !== undefined ? `· ${row[1]}` : ''}
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                        {activePreviewReport.headers.slice(2).map((hdr, offset) => (
                          <div key={hdr} className="truncate">
                            <span className="text-slate-400">{hdr}: </span>
                            <span className="font-medium text-slate-800">
                              {row[offset + 2]}
                            </span>
                          </div>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>

                {/* Visual Analytics Preview (Matches Embedded Excel Column Chart) */}
                {activePreviewReport.chart.categories.length > 0 && (
                  <div className="border border-slate-200 rounded p-3 bg-slate-50/40 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-800">
                        {activePreviewReport.chart.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                        {activePreviewReport.chart.series.map((ser) => (
                          <span key={ser.name} className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: `#${ser.colorHex}` }}
                              aria-hidden="true"
                            />
                            <span>{ser.name}</span>
                          </span>
                        ))}
                      </div>
                    </div>

                    {(() => {
                      const spec = activePreviewReport.chart;
                      const svgW = 640;
                      const svgH = 132;
                      const pLeft = 32;
                      const pRight = 14;
                      const pTop = 14;
                      const pBottom = 22;
                      const inW = svgW - pLeft - pRight;
                      const inH = svgH - pTop - pBottom;
                      const allVals = spec.series.flatMap((s) => s.values);
                      const maxV = Math.max(4, ...allVals);
                      const yCeil = Math.ceil(maxV / 2) * 2;
                      const catCount = spec.categories.length;
                      const serCount = Math.max(1, spec.series.length);
                      const grpW = inW / catCount;
                      const barGapPx = 4;
                      const barW = Math.min(28, Math.max(8, (grpW * 0.65 - barGapPx * (serCount - 1)) / serCount));

                      return (
                        <svg
                          viewBox={`0 0 ${svgW} ${svgH}`}
                          className="w-full h-auto max-h-[126px]"
                          role="img"
                          aria-label={spec.title}
                        >
                          {[0, 0.5, 1].map((ratio) => {
                            const y = pTop + inH * (1 - ratio);
                            const v = Math.round(yCeil * ratio);
                            return (
                              <g key={ratio}>
                                <line
                                  x1={pLeft}
                                  y1={y}
                                  x2={svgW - pRight}
                                  y2={y}
                                  stroke="#E2E8F0"
                                  strokeWidth="1"
                                />
                                <text
                                  x={pLeft - 6}
                                  y={y + 3.5}
                                  textAnchor="end"
                                  className="fill-slate-400 text-[10px] font-mono"
                                >
                                  {v}
                                </text>
                              </g>
                            );
                          })}

                          {spec.categories.map((cat, cIdx) => {
                            const totalBarsW = serCount * barW + (serCount - 1) * barGapPx;
                            const startX = pLeft + grpW * cIdx + (grpW - totalBarsW) / 2;
                            const labelCenter = pLeft + grpW * cIdx + grpW / 2;
                            const shortCat = cat.length > 14 ? `${cat.slice(0, 12)}…` : cat;
                            return (
                              <g key={cat}>
                                {spec.series.map((ser, sIdx) => {
                                  const val = ser.values[cIdx] ?? 0;
                                  const barH = (val / yCeil) * inH;
                                  const x = startX + sIdx * (barW + barGapPx);
                                  const y = pTop + inH - barH;
                                  return (
                                    <g key={ser.name}>
                                      <rect
                                        x={x}
                                        y={y}
                                        width={barW}
                                        height={val > 0 ? Math.max(2, barH) : 0}
                                        fill={`#${ser.colorHex}`}
                                        rx="1.5"
                                      />
                                      <text
                                        x={x + barW / 2}
                                        y={y - 4}
                                        textAnchor="middle"
                                        className="fill-slate-700 text-[10px] font-mono font-medium"
                                      >
                                        {val}
                                      </text>
                                    </g>
                                  );
                                })}
                                <text
                                  x={labelCenter}
                                  y={svgH - 6}
                                  textAnchor="middle"
                                  className="fill-slate-600 text-[10px] font-medium"
                                >
                                  {shortCat}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      );
                    })()}
                  </div>
                )}

                {/* Standard Footer */}
                <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-slate-500">
                  <span>{activePreviewReport.summaryNote}</span>
                  <span className="font-mono">{activePreviewReport.code}</span>
                </div>
              </div>
            </div>

            {/* Export & Print Footer */}
            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isPt ? 'Imprimir Folha' : 'Print Sheet'}</span>
              </button>

              <button
                type="button"
                disabled={selectedReportIds.length === 0}
                onClick={handleDownloadExcel}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>
                  {isPt ? 'Exportar Excel (.xlsx)' : 'Export Excel (.xlsx)'}
                  {selectedReportIds.length > 0
                    ? ` · ${selectedReportIds.length} ${
                        selectedReportIds.length === 1
                          ? isPt
                            ? 'folha'
                            : 'sheet'
                          : isPt
                            ? 'folhas'
                            : 'sheets'
                      }`
                    : ''}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log Incident Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-incident-modal-title"
        >
          <form
            onSubmit={handleCreateIncident}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 id="add-incident-modal-title" className="text-sm font-semibold text-slate-900">
                {isPt ? 'Registar Incidente' : 'Record Incident'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded"
                aria-label={isPt ? 'Fechar janela' : 'Close modal'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isPt ? 'Categoria' : 'Category'}
                  </label>
                  <select
                    value={incCategory}
                    onChange={(e) => setIncCategory(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    <option value="Site Down (Power)">
                      {translateValue(lang, 'Site Down (Power)')}
                    </option>
                    <option value="Site Down (Backhaul)">
                      {translateValue(lang, 'Site Down (Backhaul)')}
                    </option>
                    <option value="Cell / Link Downtime">
                      {translateValue(lang, 'Cell / Link Downtime')}
                    </option>
                    <option value="Recovery / Rescue">
                      {translateValue(lang, 'Recovery / Rescue')}
                    </option>
                    <option value="Single Cell Down">
                      {translateValue(lang, 'Single Cell Down')}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isPt ? 'Severidade' : 'Severity'}
                  </label>
                  <select
                    value={incSeverity}
                    onChange={(e) => setIncSeverity(e.target.value as SeverityLevel)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    <option value="Critical">{translateValue(lang, 'Critical')}</option>
                    <option value="Major">{translateValue(lang, 'Major')}</option>
                    <option value="Minor">{translateValue(lang, 'Minor')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isPt ? 'ID Site / Célula / Ligação' : 'Site / Cell / Link ID'}
                  </label>
                  <input
                    type="text"
                    required
                    value={incSite}
                    onChange={(e) => setIncSite(e.target.value)}
                    placeholder={isPt ? 'ex. CAB-EAST-12' : 'e.g. CAB-EAST-12'}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isPt ? 'MTTR (Minutos)' : 'MTTR (Minutes)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={incMttr}
                    onChange={(e) => setIncMttr(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isPt ? 'Responsável' : 'Owner'}
                </label>
                <select
                  value={incOwner}
                  onChange={(e) => setIncOwner(e.target.value)}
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
                  {isPt ? 'Resumo da Causa Raiz' : 'Root Cause Summary'}
                </label>
                <input
                  type="text"
                  required
                  value={incRootCause}
                  onChange={(e) => setIncRootCause(e.target.value)}
                  placeholder={
                    isPt
                      ? 'Descreva a falha técnica e o impacto...'
                      : 'Describe technical fault and impact...'
                  }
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
                {isPt ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                {isPt ? 'Guardar Incidente' : 'Save Incident'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
