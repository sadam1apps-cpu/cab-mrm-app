import type {
  CompanyProfile,
  DailyTask,
  IncidentRecord,
  MonthlyTask,
  NocEvent,
  StaffMember,
} from '../types/operations';
import {
  type AppLanguage,
  formatWeekLabel,
  formatWeekShort,
  getLocaleForLanguage,
  getNocCategoryMeta,
  translateValue,
} from '../i18n/translations';

export type ReportTemplateId =
  | 'executive-summary'
  | 'incidents'
  | 'noc-shift'
  | 'daily-tasks'
  | 'monthly-tasks'
  | 'staff-workload';

export interface ReportOption {
  id: ReportTemplateId;
  shortLabel: string;
  sheetName: string;
  title: string;
  description: string;
}

export const REPORT_OPTIONS: ReportOption[] = [
  {
    id: 'executive-summary',
    shortLabel: 'Executive',
    sheetName: 'Executive Summary',
    title: 'Executive Operations Summary',
    description: 'Weekly completion rates, NOC outage totals, MTTR, and team readiness',
  },
  {
    id: 'incidents',
    shortLabel: 'Incidents',
    sheetName: 'Incident Log',
    title: 'Technical Incident & MTTR Log',
    description: 'Fault records, root causes, severity, restoration times, and owners',
  },
  {
    id: 'noc-shift',
    shortLabel: 'NOC Shift',
    sheetName: 'NOC Shift',
    title: 'NOC Shift & Network Outage Report',
    description: 'Site down, cell/link downtime, recovery/rescue, and single cell outages',
  },
  {
    id: 'daily-tasks',
    shortLabel: 'Daily Tasks',
    sheetName: 'Daily Tasks',
    title: 'Daily Task Control Schedule',
    description: 'Shift tasks, priorities, scheduled times, assignees, and notes',
  },
  {
    id: 'monthly-tasks',
    shortLabel: 'Monthly Plan',
    sheetName: 'Monthly Tasks',
    title: 'Monthly Tasks & Evidence Register',
    description: 'Weekly milestones (W1–W4), due dates, compliance status, and report IDs',
  },
  {
    id: 'staff-workload',
    shortLabel: 'Staff Load',
    sheetName: 'Staff Workload',
    title: 'Staff Readiness & Workload Report',
    description: 'Engineer shifts, availability, radio call signs, and open task counts',
  },
];

const REPORT_OPTIONS_PT: ReportOption[] = [
  {
    id: 'executive-summary',
    shortLabel: 'Executivo',
    sheetName: 'Resumo Executivo',
    title: 'Resumo Executivo de Operações',
    description: 'Taxas de conclusão semanal, totais de falhas NOC, MTTR e disponibilidade da equipa',
  },
  {
    id: 'incidents',
    shortLabel: 'Incidentes',
    sheetName: 'Registo de Incidentes',
    title: 'Registo Técnico de Incidentes e MTTR',
    description: 'Registos de falhas, causas raiz, severidade, tempos de reposição e responsáveis',
  },
  {
    id: 'noc-shift',
    shortLabel: 'Turno NOC',
    sheetName: 'Turno NOC',
    title: 'Relatório de Turno NOC e Falhas de Rede',
    description: 'Site fora, falhas de célula/ligação, recuperação/resgate e célula única fora',
  },
  {
    id: 'daily-tasks',
    shortLabel: 'Tarefas Diárias',
    sheetName: 'Tarefas Diárias',
    title: 'Plano de Controlo de Tarefas Diárias',
    description: 'Tarefas de turno, prioridades, horas agendadas, responsáveis e notas',
  },
  {
    id: 'monthly-tasks',
    shortLabel: 'Plano Mensal',
    sheetName: 'Tarefas Mensais',
    title: 'Registo de Tarefas Mensais e Evidências',
    description: 'Marcos semanais (S1–S4), datas limite, estado de cumprimento e IDs de relatório',
  },
  {
    id: 'staff-workload',
    shortLabel: 'Carga da Equipa',
    sheetName: 'Carga da Equipa',
    title: 'Relatório de Prontidão e Carga da Equipa',
    description: 'Turnos dos técnicos, disponibilidade, indicativos de rádio e tarefas em aberto',
  },
];

export function getReportOptions(lang: AppLanguage = 'en'): ReportOption[] {
  return lang === 'pt' ? REPORT_OPTIONS_PT : REPORT_OPTIONS;
}

export interface WeeklyMetricRow {
  week: number;
  label: string;
  completed: number;
  pending: number;
  rate: number;
}

export interface ReportChartSeries {
  name: string;
  colorHex: string;
  values: number[];
}

export interface ReportChartSpec {
  title: string;
  categoryHeader: string;
  categories: string[];
  series: ReportChartSeries[];
}

export interface StandardReportDocument {
  id: ReportTemplateId;
  code: string;
  title: string;
  companyName: string;
  department: string;
  contactInfo: string;
  logoDataUrl: string | null;
  period: string;
  reportDate: string;
  generatedAt: string;
  preparedBy: string;
  challengesRemarks: string;
  filenameBase: string;
  metrics: { label: string; value: string }[];
  headers: string[];
  rows: (string | number)[][];
  numericColumns: number[];
  sumColumns: number[];
  chart: ReportChartSpec;
  summaryNote: string;
}

interface BuildReportParams {
  templateId: ReportTemplateId;
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents: NocEvent[];
  incidents: IncidentRecord[];
  staff: StaffMember[];
  weeklyMetrics: WeeklyMetricRow[];
  preparedBy: string;
  companyProfile?: CompanyProfile;
  challengesRemarks?: string;
  reportDate?: string;
  dateFrom?: string;
  dateTo?: string;
  lang?: AppLanguage;
}

export function getDateStamp(dateOverride?: string): {
  isoDate: string;
  dateStamp: string;
  readable: string;
} {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  const todayIso = `${y}-${m}-${d}`;
  const validOverride =
    dateOverride && /^\d{4}-\d{2}-\d{2}$/.test(dateOverride) ? dateOverride : todayIso;
  return {
    isoDate: validOverride,
    dateStamp: validOverride.replace(/-/g, ''),
    readable: `${todayIso} ${hh}:${mm}`,
  };
}

function normalizeDateRange(
  fromDate?: string,
  toDate?: string
): { from?: string; to?: string } {
  const f = fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? fromDate : undefined;
  const t = toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate) ? toDate : undefined;
  if (f && t && f > t) {
    return { from: t, to: f };
  }
  return { from: f, to: t };
}

function isWithinDateRange(rawDateOrTimestamp: string, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  const datePart = rawDateOrTimestamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return true;
  if (from && datePart < from) return false;
  if (to && datePart > to) return false;
  return true;
}

function formatPeriodLabel(
  reportIsoDate: string,
  from?: string,
  to?: string,
  lang: AppLanguage = 'en'
): string {
  const isPt = lang === 'pt';
  if (from && to) {
    return from === to ? from : `${from} ${isPt ? 'a' : 'to'} ${to}`;
  }
  if (from) return `${isPt ? 'De' : 'From'} ${from}`;
  if (to) return `${isPt ? 'Até' : 'Up to'} ${to}`;
  const parsed = new Date(`${reportIsoDate}T12:00:00`);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString(getLocaleForLanguage(lang), {
      month: 'long',
      year: 'numeric',
    });
  }
  return reportIsoDate;
}

export function buildStandardReport({
  templateId,
  dailyTasks,
  monthlyTasks,
  nocEvents,
  incidents,
  staff,
  weeklyMetrics,
  preparedBy,
  companyProfile,
  challengesRemarks = '',
  reportDate,
  dateFrom,
  dateTo,
  lang = 'en',
}: BuildReportParams): StandardReportDocument {
  const isPt = lang === 'pt';
  const unassignedLabel = isPt ? 'Não atribuído' : 'Unassigned';
  const staffMap = new Map(staff.map((s) => [s.id, s]));
  const { isoDate, dateStamp, readable } = getDateStamp(reportDate);
  const { from, to } = normalizeDateRange(dateFrom, dateTo);

  const scopedIncidents = incidents.filter((i) => isWithinDateRange(i.timestamp, from, to));
  const scopedNocEvents = nocEvents.filter((e) => isWithinDateRange(e.startedAt, from, to));
  const scopedMonthlyTasks = monthlyTasks.filter((t) => isWithinDateRange(t.dueDate, from, to));

  const companyName = companyProfile?.companyName?.trim() || 'CAB Operations';
  const department =
    companyProfile?.departmentName?.trim() ||
    (isPt ? 'Departamento Técnico' : 'Technical Department');
  const contactInfo = companyProfile?.contactInfo?.trim() || '';
  const logoDataUrl = companyProfile?.logoDataUrl ?? null;

  const period = formatPeriodLabel(isoDate, from, to, lang);
  const remarks = challengesRemarks.trim();

  const avgMttr =
    scopedIncidents.length > 0
      ? Math.round(
          scopedIncidents.reduce((sum, i) => sum + i.mttrMinutes, 0) / scopedIncidents.length
        )
      : 0;

  switch (templateId) {
    case 'executive-summary': {
      const totalTasks = dailyTasks.length + scopedMonthlyTasks.length;
      const completedTotal =
        dailyTasks.filter((t) => t.status === 'Completed').length +
        scopedMonthlyTasks.filter((t) => t.status === 'Completed').length;
      const overallRate = totalTasks > 0 ? Math.round((completedTotal / totalTasks) * 100) : 0;
      const openNoc = scopedNocEvents.filter((e) => e.status !== 'Restored').length;
      const openInc = scopedIncidents.filter((i) => i.status !== 'Closed').length;
      const activePersonnelCount = staff.filter(
        (s) => s.availability === 'On Shift' || s.availability === 'Field Dispatched'
      ).length;

      return {
        id: templateId,
        code: `CAB-RPT-EXEC-${dateStamp}`,
        title: isPt ? 'Resumo Executivo de Operações' : 'Executive Operations Summary',
        companyName,
        department,
        contactInfo,
        logoDataUrl,
        period,
        reportDate: isoDate,
        generatedAt: readable,
        preparedBy,
        challengesRemarks: remarks,
        filenameBase: `cab-executive-summary-${dateStamp}`,
        metrics: [
          {
            label: isPt ? 'Conclusão de Tarefas' : 'Task Completion',
            value: `${overallRate}% (${completedTotal}/${totalTasks})`,
          },
          { label: isPt ? 'Eventos NOC Ativos' : 'Active NOC Events', value: String(openNoc) },
          { label: isPt ? 'Incidentes em Aberto' : 'Open Incidents', value: String(openInc) },
          { label: isPt ? 'Tempo Médio de Reparação' : 'Mean Time to Repair', value: `${avgMttr} min` },
        ],
        headers: isPt
          ? ['Frente Operacional', 'Total', 'Concluídas / Encerradas', 'Em Aberto / Pendentes', 'Cumprimento / Estado']
          : ['Operational Stream', 'Total', 'Completed / Closed', 'Open / Pending', 'Compliance / Status'],
        rows: [
          ...weeklyMetrics.map((w) => [
            `${isPt ? 'Controlo de Tarefas' : 'Task Control'} — ${formatWeekLabel(lang, w.week)}`,
            w.completed + w.pending,
            w.completed,
            w.pending,
            `${w.rate}%`,
          ]),
          [
            `NOC — ${getNocCategoryMeta(lang, 'site_down').label}`,
            scopedNocEvents.filter((e) => e.category === 'site_down').length,
            scopedNocEvents.filter((e) => e.category === 'site_down' && e.status === 'Restored').length,
            scopedNocEvents.filter((e) => e.category === 'site_down' && e.status !== 'Restored').length,
            isPt ? 'Monitorizado por Turno' : 'Shift Monitored',
          ],
          [
            `NOC — ${getNocCategoryMeta(lang, 'cell_link_downtime').label}`,
            scopedNocEvents.filter((e) => e.category === 'cell_link_downtime').length,
            scopedNocEvents.filter((e) => e.category === 'cell_link_downtime' && e.status === 'Restored').length,
            scopedNocEvents.filter((e) => e.category === 'cell_link_downtime' && e.status !== 'Restored').length,
            isPt ? 'Monitorizado por Turno' : 'Shift Monitored',
          ],
          [
            `NOC — ${getNocCategoryMeta(lang, 'recovery_rescue').label}`,
            scopedNocEvents.filter((e) => e.category === 'recovery_rescue').length,
            scopedNocEvents.filter((e) => e.category === 'recovery_rescue' && e.status === 'Restored').length,
            scopedNocEvents.filter((e) => e.category === 'recovery_rescue' && e.status !== 'Restored').length,
            isPt ? 'Intervenção em Campo' : 'Field Dispatch',
          ],
          [
            `NOC — ${getNocCategoryMeta(lang, 'single_cell_down').label}`,
            scopedNocEvents.filter((e) => e.category === 'single_cell_down').length,
            scopedNocEvents.filter((e) => e.category === 'single_cell_down' && e.status === 'Restored').length,
            scopedNocEvents.filter((e) => e.category === 'single_cell_down' && e.status !== 'Restored').length,
            isPt ? 'Acompanhamento RAN' : 'RAN Tracking',
          ],
          [
            isPt ? 'Registo Técnico de Incidentes' : 'Technical Incident Log',
            scopedIncidents.length,
            scopedIncidents.filter((i) => i.status === 'Closed').length,
            openInc,
            isPt ? `MTTR Médio ${avgMttr} min` : `Avg ${avgMttr} min MTTR`,
          ],
        ],
        numericColumns: [1, 2, 3],
        sumColumns: [1, 2, 3],
        chart: {
          title: isPt
            ? 'Conclusão Semanal vs. Pendentes (S1–S4)'
            : 'Weekly Task Completion vs. Pending (W1–W4)',
          categoryHeader: isPt ? 'Período' : 'Period',
          categories: weeklyMetrics.map((w) => formatWeekLabel(lang, w.week)),
          series: [
            { name: isPt ? 'Concluídas' : 'Completed', colorHex: '1D4ED8', values: weeklyMetrics.map((w) => w.completed) },
            { name: isPt ? 'Pendentes / Em Atraso' : 'Pending / Overdue', colorHex: 'D97706', values: weeklyMetrics.map((w) => w.pending) },
          ],
        },
        summaryNote: isPt
          ? `${activePersonnelCount} de ${staff.length} técnicos atualmente ativos ou em campo.`
          : `${activePersonnelCount} of ${staff.length} technical personnel currently active or dispatched.`,
      };
    }

    case 'incidents': {
      const openCount = scopedIncidents.filter((i) => i.status === 'Open').length;
      const mitigatedCount = scopedIncidents.filter((i) => i.status === 'Mitigated').length;
      const closedCount = scopedIncidents.filter((i) => i.status === 'Closed').length;
      const severities = ['Critical', 'Major', 'Minor'] as const;

      return {
        id: templateId,
        code: `CAB-RPT-INC-${dateStamp}`,
        title: isPt ? 'Registo Técnico de Incidentes e MTTR' : 'Technical Incident & MTTR Log',
        companyName,
        department,
        contactInfo,
        logoDataUrl,
        period,
        reportDate: isoDate,
        generatedAt: readable,
        preparedBy,
        challengesRemarks: remarks,
        filenameBase: `cab-incident-report-${dateStamp}`,
        metrics: [
          { label: isPt ? 'Total Registado' : 'Total Logged', value: String(scopedIncidents.length) },
          { label: isPt ? 'Abertos / Mitigados' : 'Open / Mitigated', value: `${openCount} / ${mitigatedCount}` },
          { label: isPt ? 'Encerrados' : 'Closed', value: String(closedCount) },
          { label: isPt ? 'MTTR Médio' : 'Average MTTR', value: `${avgMttr} min` },
        ],
        headers: isPt
          ? ['ID do Incidente', 'Data/Hora', 'Categoria', 'Severidade', 'Site / Ligação', 'Causa Raiz', 'MTTR (min)', 'Estado', 'Responsável']
          : ['Incident ID', 'Timestamp', 'Category', 'Severity', 'Site / Link', 'Root Cause', 'MTTR (min)', 'Status', 'Owner'],
        rows: scopedIncidents.map((i) => [
          i.id,
          i.timestamp,
          translateValue(lang, i.category),
          translateValue(lang, i.severity),
          i.siteOrLink,
          i.rootCause,
          i.mttrMinutes,
          translateValue(lang, i.status),
          staffMap.get(i.ownerId)?.name ?? unassignedLabel,
        ]),
        numericColumns: [6],
        sumColumns: [6],
        chart: {
          title: isPt ? 'Incidentes por Severidade e Estado de Resolução' : 'Incidents by Severity & Resolution Status',
          categoryHeader: isPt ? 'Severidade' : 'Severity',
          categories: severities.map((s) => translateValue(lang, s)),
          series: [
            {
              name: isPt ? 'Abertos / Mitigados' : 'Open / Mitigated',
              colorHex: 'DC2626',
              values: severities.map(
                (sev) => scopedIncidents.filter((i) => i.severity === sev && i.status !== 'Closed').length
              ),
            },
            {
              name: isPt ? 'Encerrados' : 'Closed',
              colorHex: '059669',
              values: severities.map(
                (sev) => scopedIncidents.filter((i) => i.severity === sev && i.status === 'Closed').length
              ),
            },
          ],
        },
        summaryNote: isPt
          ? `Inclui ${scopedIncidents.length} incidentes técnicos · MTTR médio: ${avgMttr} min.`
          : `Includes ${scopedIncidents.length} technical incidents · Average MTTR: ${avgMttr} min.`,
      };
    }

    case 'noc-shift': {
      const active = scopedNocEvents.filter((e) => e.status !== 'Restored').length;
      const restored = scopedNocEvents.filter((e) => e.status === 'Restored').length;
      const totalDowntime = scopedNocEvents.reduce((acc, e) => acc + e.durationMinutes, 0);
      const cats = [
        'site_down',
        'cell_link_downtime',
        'recovery_rescue',
        'single_cell_down',
      ] as const;

      return {
        id: templateId,
        code: `CAB-RPT-NOC-${dateStamp}`,
        title: isPt ? 'Relatório de Turno NOC e Falhas de Rede' : 'NOC Shift & Network Outage Report',
        companyName,
        department,
        contactInfo,
        logoDataUrl,
        period,
        reportDate: isoDate,
        generatedAt: readable,
        preparedBy,
        challengesRemarks: remarks,
        filenameBase: `cab-noc-shift-report-${dateStamp}`,
        metrics: [
          { label: isPt ? 'Eventos Registados' : 'Logged Events', value: String(scopedNocEvents.length) },
          { label: isPt ? 'Ativos / Em Campo' : 'Active / Dispatched', value: String(active) },
          { label: isPt ? 'Restaurados' : 'Restored', value: String(restored) },
          { label: isPt ? 'Indisponibilidade Acumulada' : 'Cumulative Downtime', value: `${totalDowntime} min` },
        ],
        headers: isPt
          ? ['Categoria', 'ID Site / Célula', 'Região', 'Turno', 'Início', 'Duração (min)', 'Severidade', 'Estado', 'Técnico', 'Ação de Recuperação']
          : ['Category', 'Site / Cell ID', 'Region', 'Shift', 'Started At', 'Down (min)', 'Severity', 'Status', 'Engineer', 'Recovery Action'],
        rows: scopedNocEvents.map((ev) => [
          getNocCategoryMeta(lang, ev.category).label,
          ev.siteOrCellId,
          ev.region,
          translateValue(lang, ev.shift),
          ev.startedAt,
          ev.durationMinutes,
          translateValue(lang, ev.severity),
          translateValue(lang, ev.status),
          staffMap.get(ev.assigneeId)?.name ?? unassignedLabel,
          ev.recoveryAction,
        ]),
        numericColumns: [5],
        sumColumns: [5],
        chart: {
          title: isPt ? 'Eventos de Turno NOC por Categoria' : 'NOC Shift Events by Category',
          categoryHeader: isPt ? 'Categoria NOC' : 'NOC Category',
          categories: cats.map((c) => getNocCategoryMeta(lang, c).label),
          series: [
            {
              name: isPt ? 'Em Aberto / Ativos' : 'Open / Active',
              colorHex: 'DC2626',
              values: cats.map(
                (c) => scopedNocEvents.filter((e) => e.category === c && e.status !== 'Restored').length
              ),
            },
            {
              name: isPt ? 'Restaurados' : 'Restored',
              colorHex: '059669',
              values: cats.map(
                (c) => scopedNocEvents.filter((e) => e.category === c && e.status === 'Restored').length
              ),
            },
          ],
        },
        summaryNote: isPt
          ? 'Abrange eventos de Site Fora, Falha de Célula / Ligação, Recuperação / Resgate e Célula Única Fora.'
          : 'Covers Site Down, Cell / Link Downtime, Recovery / Rescue, and Single Cell Down events.',
      };
    }

    case 'daily-tasks': {
      const done = dailyTasks.filter((t) => t.status === 'Completed').length;
      const overdue = dailyTasks.filter((t) => t.status === 'Overdue').length;
      const rate = dailyTasks.length > 0 ? Math.round((done / dailyTasks.length) * 100) : 0;
      const statuses = ['Completed', 'In Progress', 'Pending', 'Overdue'] as const;

      return {
        id: templateId,
        code: `CAB-RPT-DLY-${dateStamp}`,
        title: isPt ? 'Plano de Controlo de Tarefas Diárias' : 'Daily Task Control Schedule',
        companyName,
        department,
        contactInfo,
        logoDataUrl,
        period,
        reportDate: isoDate,
        generatedAt: readable,
        preparedBy,
        challengesRemarks: remarks,
        filenameBase: `cab-daily-tasks-report-${dateStamp}`,
        metrics: [
          { label: isPt ? 'Tarefas Agendadas' : 'Scheduled Tasks', value: String(dailyTasks.length) },
          { label: isPt ? 'Concluídas' : 'Completed', value: String(done) },
          { label: isPt ? 'Em Atraso' : 'Overdue', value: String(overdue) },
          { label: isPt ? 'Taxa de Conclusão' : 'Completion Rate', value: `${rate}%` },
        ],
        headers: isPt
          ? ['Data', 'Hora', 'Descrição da Tarefa', 'Tipo', 'Responsável', 'Prioridade', 'Estado', 'Notas']
          : ['Date', 'Time', 'Task Description', 'Type', 'Assignee', 'Priority', 'Status', 'Notes'],
        rows: [...dailyTasks]
          .sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime))
          .map((t) => [
            isoDate,
            t.scheduledTime,
            t.title,
            translateValue(lang, t.type),
            staffMap.get(t.assigneeId)?.name ?? unassignedLabel,
            translateValue(lang, t.priority),
            translateValue(lang, t.status),
            t.notes,
          ]),
        numericColumns: [],
        sumColumns: [],
        chart: {
          title: isPt ? 'Distribuição de Tarefas Diárias por Estado' : 'Daily Tasks Breakdown by Status',
          categoryHeader: isPt ? 'Estado' : 'Status',
          categories: statuses.map((s) => translateValue(lang, s)),
          series: [
            {
              name: isPt ? 'Tarefas' : 'Tasks',
              colorHex: '1D4ED8',
              values: statuses.map((s) => dailyTasks.filter((t) => t.status === s).length),
            },
          ],
        },
        summaryNote: isPt
          ? `Data da escala: ${isoDate} · Ordenado cronologicamente pela janela de turno.`
          : `Schedule date: ${isoDate} · Sorted chronologically by shift execution window.`,
      };
    }

    case 'monthly-tasks': {
      const done = scopedMonthlyTasks.filter((t) => t.status === 'Completed').length;
      const overdue = scopedMonthlyTasks.filter((t) => t.status === 'Overdue').length;
      const rate =
        scopedMonthlyTasks.length > 0 ? Math.round((done / scopedMonthlyTasks.length) * 100) : 0;
      const weeks = [1, 2, 3, 4] as const;

      return {
        id: templateId,
        code: `CAB-RPT-MTH-${dateStamp}`,
        title: isPt ? 'Registo de Tarefas Mensais e Evidências' : 'Monthly Tasks & Evidence Register',
        companyName,
        department,
        contactInfo,
        logoDataUrl,
        period,
        reportDate: isoDate,
        generatedAt: readable,
        preparedBy,
        challengesRemarks: remarks,
        filenameBase: `cab-monthly-tasks-report-${dateStamp}`,
        metrics: [
          { label: isPt ? 'Entregas Mensais' : 'Monthly Deliverables', value: String(scopedMonthlyTasks.length) },
          { label: isPt ? 'Concluídas' : 'Completed', value: String(done) },
          { label: isPt ? 'Em Atraso' : 'Overdue', value: String(overdue) },
          { label: isPt ? 'Progresso do Plano' : 'Plan Progress', value: `${rate}%` },
        ],
        headers: isPt
          ? ['Semana', 'Data Limite', 'Título da Tarefa', 'Categoria', 'Responsável', 'Estado', 'Título da Evidência', 'Ref. do Relatório']
          : ['Week', 'Due Date', 'Task Title', 'Category', 'Assignee', 'Status', 'Evidence Title', 'Report Reference'],
        rows: [...scopedMonthlyTasks]
          .sort((a, b) => a.weekOfMonth - b.weekOfMonth || a.dueDate.localeCompare(b.dueDate))
          .map((t) => [
            formatWeekLabel(lang, t.weekOfMonth),
            t.dueDate,
            t.title,
            translateValue(lang, t.category),
            staffMap.get(t.assigneeId)?.name ?? unassignedLabel,
            translateValue(lang, t.status),
            t.evidenceTitle,
            t.evidenceReference,
          ]),
        numericColumns: [],
        sumColumns: [],
        chart: {
          title: isPt
            ? `Entregas Mensais por Semana (${formatWeekShort(lang, 1)}–${formatWeekShort(lang, 4)})`
            : 'Monthly Deliverables by Week (W1–W4)',
          categoryHeader: isPt ? 'Semana' : 'Week',
          categories: weeks.map((w) => formatWeekLabel(lang, w)),
          series: [
            {
              name: isPt ? 'Concluídas' : 'Completed',
              colorHex: '059669',
              values: weeks.map(
                (w) =>
                  scopedMonthlyTasks.filter((t) => t.weekOfMonth === w && t.status === 'Completed')
                    .length
              ),
            },
            {
              name: isPt ? 'Em Aberto / Em Atraso' : 'Open / Overdue',
              colorHex: 'D97706',
              values: weeks.map(
                (w) =>
                  scopedMonthlyTasks.filter((t) => t.weekOfMonth === w && t.status !== 'Completed')
                    .length
              ),
            },
          ],
        },
        summaryNote: isPt
          ? 'Inclui referências de relatórios de verificação nas Semanas 1–4.'
          : 'Includes verification report references across Weeks 1–4.',
      };
    }

    case 'staff-workload': {
      const onShift = staff.filter((m) => m.availability === 'On Shift').length;
      const dispatched = staff.filter((m) => m.availability === 'Field Dispatched').length;

      const rows = staff.map((m) => {
        const dOpen = dailyTasks.filter((t) => t.assigneeId === m.id && t.status !== 'Completed').length;
        const mOpen = scopedMonthlyTasks.filter((t) => t.assigneeId === m.id && t.status !== 'Completed').length;
        const nOpen = scopedNocEvents.filter((e) => e.assigneeId === m.id && e.status !== 'Restored').length;
        return [
          m.name,
          m.role,
          translateValue(lang, m.shift),
          m.radioId,
          m.phoneExt,
          translateValue(lang, m.availability),
          dOpen,
          mOpen,
          nOpen,
          dOpen + mOpen + nOpen,
        ];
      });

      const totalOpen = rows.reduce((sum, r) => sum + Number(r[9]), 0);

      return {
        id: templateId,
        code: `CAB-RPT-STF-${dateStamp}`,
        title: isPt ? 'Relatório de Prontidão e Carga da Equipa' : 'Staff Readiness & Workload Report',
        companyName,
        department,
        contactInfo,
        logoDataUrl,
        period,
        reportDate: isoDate,
        generatedAt: readable,
        preparedBy,
        challengesRemarks: remarks,
        filenameBase: `cab-staff-workload-report-${dateStamp}`,
        metrics: [
          { label: isPt ? 'Total de Técnicos' : 'Total Engineers', value: String(staff.length) },
          { label: isPt ? 'Em Turno' : 'On Shift', value: String(onShift) },
          { label: isPt ? 'Em Campo' : 'Field Dispatched', value: String(dispatched) },
          { label: isPt ? 'Atribuições Ativas' : 'Active Assignments', value: String(totalOpen) },
        ],
        headers: isPt
          ? ['Técnico', 'Função', 'Turno', 'ID Rádio', 'Ext.', 'Disponibilidade', 'Diárias Abertas', 'Mensais Abertas', 'NOC Abertas', 'Total Aberto']
          : ['Engineer', 'Role', 'Shift', 'Radio ID', 'Ext.', 'Availability', 'Daily Open', 'Monthly Open', 'NOC Open', 'Total Open'],
        rows,
        numericColumns: [6, 7, 8, 9],
        sumColumns: [6, 7, 8, 9],
        chart: {
          title: isPt ? 'Carga Ativa em Aberto por Técnico' : 'Active Open Workload per Engineer',
          categoryHeader: isPt ? 'Técnico' : 'Engineer',
          categories: rows.map((r) => String(r[0])),
          series: [
            { name: isPt ? 'Diárias Abertas' : 'Daily Open', colorHex: '1D4ED8', values: rows.map((r) => Number(r[6])) },
            { name: isPt ? 'Mensais Abertas' : 'Monthly Open', colorHex: 'D97706', values: rows.map((r) => Number(r[7])) },
            { name: isPt ? 'NOC Abertas' : 'NOC Open', colorHex: 'DC2626', values: rows.map((r) => Number(r[8])) },
          ],
        },
        summaryNote: isPt
          ? 'Reflete as alocações ativas de tarefas e eventos de turno NOC por técnico.'
          : 'Reflects live open task and NOC shift allocations per engineer.',
      };
    }
  }
}
