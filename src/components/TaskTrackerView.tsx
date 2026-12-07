import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { AuthenticatedUser, MonthlyTask, StaffMember } from '../types/operations';
import { useLanguage } from '../i18n/LanguageContext';
import { translateValue } from '../i18n/translations';
import {
  ALL_JOB_TYPES,
  ALL_TEAMS,
  UNASSIGNED_STAFF_ID,
  formatJobDisplayLabel,
  formatShortUpdateTime,
  getResultStatusPatch,
  getTaskNoteCount,
  getTaskResultCode,
  getTaskSiteException,
  getTaskUpdatedMillis,
  isTaskResultOk,
  normalizeJobType,
  normalizeTeamName,
  wasTaskUpdated,
  type SiteExceptionKind,
} from '../utils/allSheetConstants';
import {
  buildWhatsAppTaskUrl,
  formatStaffNokSummaryMessage,
  hasValidTechPhone,
} from '../utils/messaging';
import { ResultToggle } from './ResultToggle';

export type TrackerTab = 'sites' | 'matrix' | 'log';

type ProgressSubTab = 'locations' | 'staff' | 'jobs';
type SiteStatusFilter = 'all' | 'pending' | 'done' | 'exceptions';
type LogWindowFilter = 'all' | 'today' | '7d';

interface TaskTrackerViewProps {
  tasks: MonthlyTask[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEdit: boolean;
  canCreateAndAssign: boolean;
  onUpdateTask: (id: string, patch: Partial<MonthlyTask>) => void;
  onBulkUpdateResult: (ids: string[], nextResult: 'OK' | 'NOK') => void;
  onOpenMonthlyPlan: () => void;
  tabRequest?: { tab: TrackerTab; seq: number } | null;
}

interface BtsSiteGroup {
  bts: string;
  team: string; // normalized TEAM location name or '' for #N/A
  tasks: MonthlyTask[];
  total: number;
  okCount: number;
  nokCount: number;
  pct: number;
  staffIds: string[];
  staffNames: string[];
  exceptions: SiteExceptionKind[];
  lastUpdatedMs: number;
  lastWaIso?: string;
  status: 'done' | 'in_progress' | 'open';
}

const SITES_PER_PAGE = 25;
const LOG_PER_PAGE = 40;

const SHORT_JOB_EN: Record<string, string> = {
  Maintenance_BTS: 'BTS',
  'Clean Radiator': 'Radiator',
  Maintenance_Microwave: 'MW',
  'Internal alarm': 'Int. Alarm',
  Clear_Solar: 'Solar',
  Clean_retifier: 'Rectifier',
  'External alarm': 'Ext. Alarm',
  Maintenance_GEN: 'GEN',
  'Cooling system': 'Cooling',
  Clear_Air: 'Air / AC',
};

const SHORT_JOB_PT: Record<string, string> = {
  Maintenance_BTS: 'BTS',
  'Clean Radiator': 'Radiador',
  Maintenance_Microwave: 'MW',
  'Internal alarm': 'Al. Int.',
  Clear_Solar: 'Solar',
  Clean_retifier: 'Retific.',
  'External alarm': 'Al. Ext.',
  Maintenance_GEN: 'Gerador',
  'Cooling system': 'Arrefec.',
  Clear_Air: 'Ar / AC',
};

function getShortJobHeader(job: string, lang: 'en' | 'pt'): string {
  const canonical = normalizeJobType(job);
  if (lang === 'pt') return SHORT_JOB_PT[canonical] ?? formatJobDisplayLabel(canonical, 'pt');
  return SHORT_JOB_EN[canonical] ?? formatJobDisplayLabel(canonical, 'en');
}

function getStartOfTodayMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getLocalDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayHeading(dayKey: string, lang: 'en' | 'pt'): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86_400_000);
  if (diffDays === 0) return lang === 'pt' ? 'Hoje' : 'Today';
  if (diffDays === 1) return lang === 'pt' ? 'Ontem' : 'Yesterday';
  return target.toLocaleDateString(lang === 'pt' ? 'pt-PT' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatClockTime(ms: number, lang: 'en' | 'pt'): string {
  return new Date(ms).toLocaleTimeString(lang === 'pt' ? 'pt-PT' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const TaskTrackerView: React.FC<TaskTrackerViewProps> = ({
  tasks,
  staff,
  currentUser,
  canEdit,
  canCreateAndAssign,
  onUpdateTask,
  onBulkUpdateResult,
  onOpenMonthlyPlan,
  tabRequest,
}) => {
  const { lang, tr } = useLanguage();

  const [activeTab, setActiveTab] = useState<TrackerTab>('sites');
  const [progressSubTab, setProgressSubTab] = useState<ProgressSubTab>('locations');

  // Sites tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState('All');
  const [staffFilter, setStaffFilter] = useState('All');
  const [jobFilter, setJobFilter] = useState('All');
  const [siteStatusFilter, setSiteStatusFilter] = useState<SiteStatusFilter>('all');
  const [sitePage, setSitePage] = useState(1);
  const [selectedBts, setSelectedBts] = useState<string | null>(null);
  const [mobileShowingDetail, setMobileShowingDetail] = useState(false);

  // Inline note editor in site checklist
  const [editingRemarkId, setEditingRemarkId] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');

  // Update Log tab filters
  const [logWindow, setLogWindow] = useState<LogWindowFilter>('all');
  const [logResult, setLogResult] = useState<'all' | 'OK' | 'NOK' | 'wa'>('all');
  const [logTeam, setLogTeam] = useState('All');
  const [logSearch, setLogSearch] = useState('');
  const [logLimit, setLogLimit] = useState(LOG_PER_PAGE);

  useEffect(() => {
    if (!tabRequest) return;
    setActiveTab(tabRequest.tab);
  }, [tabRequest]);

  const staffMap = useMemo(() => {
    const map = new Map<string, StaffMember>();
    for (const m of staff) map.set(m.id, m);
    return map;
  }, [staff]);

  const isTaskEditable = (task: MonthlyTask): boolean => {
    if (!canEdit) return false;
    if (canCreateAndAssign) return true;
    return Boolean(currentUser.staffId) && task.assigneeId === currentUser.staffId;
  };

  // Distinct TEAM locations & JOB types from active ALL sheet
  const { teamList, hasMissingTeam, jobColumns } = useMemo(() => {
    const tSet = new Set<string>();
    const jSet = new Set<string>();
    let missing = false;
    for (const t of tasks) {
      const tm = normalizeTeamName(t.teamName ?? '');
      if (tm) tSet.add(tm);
      else missing = true;
      jSet.add(normalizeJobType(t.category));
    }
    const orderedTeams = [
      ...ALL_TEAMS.filter((tm) => tSet.has(tm)),
      ...Array.from(tSet)
        .filter((tm) => !(ALL_TEAMS as readonly string[]).includes(tm))
        .sort((a, b) => a.localeCompare(b)),
    ];
    const orderedJobs = [
      ...ALL_JOB_TYPES.filter((j) => jSet.has(j)),
      ...Array.from(jSet)
        .filter((j) => !(ALL_JOB_TYPES as readonly string[]).includes(j))
        .sort((a, b) => a.localeCompare(b)),
    ];
    return { teamList: orderedTeams, hasMissingTeam: missing, jobColumns: orderedJobs };
  }, [tasks]);

  const sortedStaff = useMemo(
    () => [...staff].sort((a, b) => a.name.localeCompare(b.name)),
    [staff]
  );

  // Group ALL-sheet jobs by BTS site code
  const allSiteGroups = useMemo<BtsSiteGroup[]>(() => {
    const map = new Map<string, MonthlyTask[]>();
    for (const t of tasks) {
      const key = t.title.trim().toUpperCase() || t.id;
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    const groups: BtsSiteGroup[] = [];
    for (const [bts, siteTasks] of map.entries()) {
      let okCount = 0;
      let team = '';
      let lastUpdatedMs = 0;
      let lastWaMs = 0;
      let lastWaIso: string | undefined;
      const staffIdSet = new Set<string>();
      const excSet = new Set<SiteExceptionKind>();

      for (const t of siteTasks) {
        if (isTaskResultOk(t)) okCount += 1;
        if (!team) {
          const norm = normalizeTeamName(t.teamName ?? '');
          if (norm) team = norm;
        }
        if (t.assigneeId && t.assigneeId !== UNASSIGNED_STAFF_ID) {
          staffIdSet.add(t.assigneeId);
        }
        const exc = getTaskSiteException(t);
        if (exc) excSet.add(exc);
        if (wasTaskUpdated(t)) {
          const ms = getTaskUpdatedMillis(t);
          if (ms > lastUpdatedMs) lastUpdatedMs = ms;
        }
        if (t.dispatchedAt) {
          const dMs = Date.parse(t.dispatchedAt);
          if (Number.isFinite(dMs) && dMs > lastWaMs) {
            lastWaMs = dMs;
            lastWaIso = t.dispatchedAt;
          }
        }
      }

      const total = siteTasks.length;
      const nokCount = total - okCount;
      const pct = total > 0 ? Math.round((okCount / total) * 100) : 0;
      const status: BtsSiteGroup['status'] =
        okCount === total && total > 0 ? 'done' : okCount > 0 ? 'in_progress' : 'open';
      const staffIds = Array.from(staffIdSet);
      const staffNames = staffIds
        .map((id) => staffMap.get(id)?.name)
        .filter((n): n is string => Boolean(n));

      const sortedSiteTasks = [...siteTasks].sort((a, b) => {
        const aOk = isTaskResultOk(a) ? 1 : 0;
        const bOk = isTaskResultOk(b) ? 1 : 0;
        if (aOk !== bOk) return aOk - bOk;
        return a.category.localeCompare(b.category);
      });

      groups.push({
        bts,
        team,
        tasks: sortedSiteTasks,
        total,
        okCount,
        nokCount,
        pct,
        staffIds,
        staffNames,
        exceptions: Array.from(excSet),
        lastUpdatedMs,
        lastWaIso,
        status,
      });
    }

    // In-progress first, then pending (not started), then done; newest update first inside group
    return groups.sort((a, b) => {
      const rank = (s: BtsSiteGroup['status']) =>
        s === 'in_progress' ? 0 : s === 'open' ? 1 : 2;
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      if (a.lastUpdatedMs !== b.lastUpdatedMs) return b.lastUpdatedMs - a.lastUpdatedMs;
      return a.bts.localeCompare(b.bts);
    });
  }, [tasks, staffMap]);

  // Compact header progress totals
  const summary = useMemo(() => {
    const startOfToday = getStartOfTodayMs();
    let jobsOk = 0;
    let updatedTotal = 0;
    let updatedToday = 0;
    for (const t of tasks) {
      if (isTaskResultOk(t)) jobsOk += 1;
      if (wasTaskUpdated(t)) {
        updatedTotal += 1;
        if (getTaskUpdatedMillis(t) >= startOfToday) updatedToday += 1;
      }
    }
    let sitesDone = 0;
    let sitesInProgress = 0;
    let sitesWithException = 0;
    for (const g of allSiteGroups) {
      if (g.status === 'done') sitesDone += 1;
      else if (g.status === 'in_progress') sitesInProgress += 1;
      if (g.exceptions.length > 0) sitesWithException += 1;
    }
    const totalJobs = tasks.length;
    const totalSites = allSiteGroups.length;
    const jobPct = totalJobs > 0 ? (jobsOk / totalJobs) * 100 : 0;
    return {
      totalJobs,
      jobsOk,
      jobsNok: totalJobs - jobsOk,
      jobPct,
      jobPctLabel: jobPct > 0 && jobPct < 1 ? jobPct.toFixed(1) : Math.round(jobPct).toString(),
      totalSites,
      sitesDone,
      sitesPending: totalSites - sitesDone,
      sitesInProgress,
      sitesWithException,
      updatedTotal,
      updatedToday,
    };
  }, [tasks, allSiteGroups]);

  // Filtered BTS list for Sites tab
  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSiteGroups.filter((g) => {
      if (teamFilter === '__missing__') {
        if (g.team !== '') return false;
      } else if (teamFilter !== 'All' && g.team !== teamFilter) {
        return false;
      }

      if (staffFilter !== 'All' && !g.staffIds.includes(staffFilter)) {
        return false;
      }

      if (
        jobFilter !== 'All' &&
        !g.tasks.some((t) => normalizeJobType(t.category) === jobFilter)
      ) {
        return false;
      }

      if (siteStatusFilter === 'done' && g.status !== 'done') return false;
      if (siteStatusFilter === 'pending' && g.status === 'done') return false;
      if (siteStatusFilter === 'exceptions' && g.exceptions.length === 0) return false;

      if (q) {
        const matchBts = g.bts.toLowerCase().includes(q);
        const matchTeam = (g.team || '#n/a').toLowerCase().includes(q);
        const matchStaff = g.staffNames.some((n) => n.toLowerCase().includes(q));
        const matchJob = g.tasks.some(
          (t) =>
            t.category.toLowerCase().includes(q) ||
            formatJobDisplayLabel(t.category, lang).toLowerCase().includes(q) ||
            (t.reason ?? '').toLowerCase().includes(q)
        );
        if (!matchBts && !matchTeam && !matchStaff && !matchJob) return false;
      }
      return true;
    });
  }, [allSiteGroups, searchQuery, teamFilter, staffFilter, jobFilter, siteStatusFilter, lang]);

  const totalSitePages = Math.max(1, Math.ceil(filteredSites.length / SITES_PER_PAGE));
  const safeSitePage = Math.min(sitePage, totalSitePages);
  const pagedSites = useMemo(() => {
    const start = (safeSitePage - 1) * SITES_PER_PAGE;
    return filteredSites.slice(start, start + SITES_PER_PAGE);
  }, [filteredSites, safeSitePage]);

  const activeSite = useMemo(() => {
    if (filteredSites.length === 0) return null;
    if (selectedBts) {
      const found = filteredSites.find((g) => g.bts === selectedBts);
      if (found) return found;
    }
    return pagedSites[0] ?? filteredSites[0];
  }, [filteredSites, pagedSites, selectedBts]);

  const activeSiteIndex = useMemo(() => {
    if (!activeSite) return -1;
    return filteredSites.findIndex((g) => g.bts === activeSite.bts);
  }, [filteredSites, activeSite]);

  const nextPendingSiteIndex = useMemo(() => {
    if (filteredSites.length === 0) return -1;
    for (let i = activeSiteIndex + 1; i < filteredSites.length; i += 1) {
      if (filteredSites[i].status !== 'done') return i;
    }
    for (let i = 0; i < activeSiteIndex; i += 1) {
      if (filteredSites[i].status !== 'done') return i;
    }
    return -1;
  }, [filteredSites, activeSiteIndex]);

  const selectSiteByIndex = (idx: number) => {
    if (idx < 0 || idx >= filteredSites.length) return;
    const next = filteredSites[idx];
    setSelectedBts(next.bts);
    setSitePage(Math.floor(idx / SITES_PER_PAGE) + 1);
    setEditingRemarkId(null);
  };

  const hasActiveSiteFilters =
    searchQuery.trim() !== '' ||
    teamFilter !== 'All' ||
    staffFilter !== 'All' ||
    jobFilter !== 'All' ||
    siteStatusFilter !== 'all';

  const clearSiteFilters = () => {
    setSearchQuery('');
    setTeamFilter('All');
    setStaffFilter('All');
    setJobFilter('All');
    setSiteStatusFilter('all');
    setSitePage(1);
  };

  const commitRemark = (task: MonthlyTask) => {
    const cleaned = remarkDraft.trim();
    if (cleaned !== (task.reason ?? '').trim()) {
      onUpdateTask(task.id, { reason: cleaned });
    }
    setEditingRemarkId(null);
  };

  // Location & Job matrix aggregates for Progress tab
  const { locationRows, matrixData } = useMemo(() => {
    const rowKeys = [...teamList, ...(hasMissingTeam ? ['__missing__'] : [])];
    const cells = new Map<string, { ok: number; total: number }>();
    const rowTotals = new Map<string, { ok: number; total: number; sites: Set<string> }>();
    const colTotals = new Map<string, { ok: number; total: number }>();
    const sitesDoneByTeam = new Map<string, number>();

    for (const g of allSiteGroups) {
      const tm = g.team || '__missing__';
      if (g.status === 'done') {
        sitesDoneByTeam.set(tm, (sitesDoneByTeam.get(tm) ?? 0) + 1);
      }
    }

    for (const t of tasks) {
      const tm = normalizeTeamName(t.teamName ?? '') || '__missing__';
      const job = normalizeJobType(t.category);
      const ok = isTaskResultOk(t) ? 1 : 0;

      const cKey = `${tm}::${job}`;
      const c = cells.get(cKey) ?? { ok: 0, total: 0 };
      c.ok += ok;
      c.total += 1;
      cells.set(cKey, c);

      const rt = rowTotals.get(tm) ?? { ok: 0, total: 0, sites: new Set<string>() };
      rt.ok += ok;
      rt.total += 1;
      rt.sites.add(t.title.trim().toUpperCase());
      rowTotals.set(tm, rt);

      const ct = colTotals.get(job) ?? { ok: 0, total: 0 };
      ct.ok += ok;
      ct.total += 1;
      colTotals.set(job, ct);
    }

    const locRows = rowKeys.map((key) => {
      const rt = rowTotals.get(key) ?? { ok: 0, total: 0, sites: new Set<string>() };
      const totalSites = rt.sites.size;
      const doneSites = sitesDoneByTeam.get(key) ?? 0;
      const pct = rt.total > 0 ? Math.round((rt.ok / rt.total) * 100) : 0;
      return {
        key,
        label: key === '__missing__' ? '#N/A' : key,
        totalSites,
        doneSites,
        ok: rt.ok,
        total: rt.total,
        pending: rt.total - rt.ok,
        pct,
      };
    });

    return { locationRows: locRows, matrixData: { rowKeys, cells, rowTotals, colTotals } };
  }, [tasks, allSiteGroups, teamList, hasMissingTeam]);

  // Staff progress rows with direct WhatsApp pending summary link
  const staffProgressRows = useMemo(() => {
    const byStaff = new Map<
      string,
      {
        member: StaffMember;
        teams: Set<string>;
        sites: Set<string>;
        nokTasks: MonthlyTask[];
        ok: number;
        total: number;
        lastUpdatedMs: number;
        lastUpdatedIso?: string;
        lastWaMs: number;
        lastWaIso?: string;
      }
    >();

    for (const m of staff) {
      byStaff.set(m.id, {
        member: m,
        teams: new Set<string>(),
        sites: new Set<string>(),
        nokTasks: [],
        ok: 0,
        total: 0,
        lastUpdatedMs: 0,
        lastWaMs: 0,
      });
    }

    for (const t of tasks) {
      if (!t.assigneeId || t.assigneeId === UNASSIGNED_STAFF_ID) continue;
      const entry = byStaff.get(t.assigneeId);
      if (!entry) continue;
      const tm = normalizeTeamName(t.teamName ?? '');
      if (tm) entry.teams.add(tm);
      entry.sites.add(t.title.trim().toUpperCase());
      entry.total += 1;
      if (isTaskResultOk(t)) {
        entry.ok += 1;
      } else {
        entry.nokTasks.push(t);
      }
      if (wasTaskUpdated(t)) {
        const ms = getTaskUpdatedMillis(t);
        if (ms > entry.lastUpdatedMs) {
          entry.lastUpdatedMs = ms;
          entry.lastUpdatedIso = t.updatedAt || t.dispatchedAt;
        }
      }
      if (t.dispatchedAt) {
        const dMs = Date.parse(t.dispatchedAt);
        if (Number.isFinite(dMs) && dMs > entry.lastWaMs) {
          entry.lastWaMs = dMs;
          entry.lastWaIso = t.dispatchedAt;
        }
      }
    }

    return Array.from(byStaff.values())
      .filter((r) => r.total > 0)
      .sort((a, b) => {
        const pctA = a.total > 0 ? a.ok / a.total : 0;
        const pctB = b.total > 0 ? b.ok / b.total : 0;
        if (pctA !== pctB) return pctB - pctA;
        if (a.ok !== b.ok) return b.ok - a.ok;
        return b.total - a.total;
      })
      .map((r) => {
        const canWa = r.nokTasks.length > 0 && hasValidTechPhone(r.member.phone);
        const waUrl = canWa
          ? buildWhatsAppTaskUrl(
              r.member.phone,
              formatStaffNokSummaryMessage(r.member, r.nokTasks, lang)
            )
          : null;
        return {
          id: r.member.id,
          name: r.member.name,
          teamText: Array.from(r.teams).join(', ') || '#N/A',
          siteCount: r.sites.size,
          ok: r.ok,
          total: r.total,
          pending: r.total - r.ok,
          pct: r.total > 0 ? Math.round((r.ok / r.total) * 100) : 0,
          lastUpdatedIso: r.lastUpdatedIso,
          lastWaIso: r.lastWaIso,
          waUrl,
          nokIds: r.nokTasks.map((t) => t.id),
        };
      });
  }, [staff, tasks, lang]);

  // Update Log grouped by day
  const hasActiveLogFilters =
    logWindow !== 'all' || logResult !== 'all' || logTeam !== 'All' || logSearch.trim() !== '';

  const { filteredLogTasks, groupedLogDays } = useMemo(() => {
    const startOfToday = getStartOfTodayMs();
    const sevenDaysAgo = startOfToday - 6 * 86_400_000;
    const q = logSearch.trim().toLowerCase();

    const list = tasks
      .filter((t) => {
        if (!wasTaskUpdated(t)) return false;
        const ms = getTaskUpdatedMillis(t);
        if (logWindow === 'today' && ms < startOfToday) return false;
        if (logWindow === '7d' && ms < sevenDaysAgo) return false;
        if (logResult === 'wa') {
          if (!t.dispatchedAt) return false;
        } else if (logResult !== 'all' && getTaskResultCode(t) !== logResult) {
          return false;
        }
        const tm = normalizeTeamName(t.teamName ?? '');
        if (logTeam === '__missing__') {
          if (tm !== '') return false;
        } else if (logTeam !== 'All' && tm !== logTeam) {
          return false;
        }
        if (q) {
          const staffName = staffMap.get(t.assigneeId)?.name ?? '';
          const hit =
            t.title.toLowerCase().includes(q) ||
            t.category.toLowerCase().includes(q) ||
            formatJobDisplayLabel(t.category, lang).toLowerCase().includes(q) ||
            staffName.toLowerCase().includes(q) ||
            (t.reason ?? '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => getTaskUpdatedMillis(b) - getTaskUpdatedMillis(a));

    const visible = list.slice(0, logLimit);
    const groups: { dayKey: string; okCount: number; items: MonthlyTask[] }[] = [];
    const byKey = new Map<string, { dayKey: string; okCount: number; items: MonthlyTask[] }>();

    for (const t of visible) {
      const ms = getTaskUpdatedMillis(t);
      const dayKey = getLocalDayKey(ms);
      let grp = byKey.get(dayKey);
      if (!grp) {
        grp = { dayKey, okCount: 0, items: [] };
        byKey.set(dayKey, grp);
        groups.push(grp);
      }
      grp.items.push(t);
      if (isTaskResultOk(t)) grp.okCount += 1;
    }

    return { filteredLogTasks: list, groupedLogDays: groups };
  }, [tasks, logWindow, logResult, logTeam, logSearch, logLimit, staffMap, lang]);

  // Drill-down from Progress -> Sites checklist
  const jumpToSites = (opts: {
    team?: string;
    job?: string;
    staffId?: string;
    status?: SiteStatusFilter;
    bts?: string;
  }) => {
    setSearchQuery('');
    setTeamFilter(opts.team ?? 'All');
    setJobFilter(opts.job ?? 'All');
    setStaffFilter(opts.staffId ?? 'All');
    setSiteStatusFilter(opts.status ?? 'all');
    setSitePage(1);
    setSelectedBts(opts.bts ?? null);
    setMobileShowingDetail(Boolean(opts.bts));
    setEditingRemarkId(null);
    setActiveTab('sites');
  };

  // Active site quick actions & WhatsApp dispatch link
  const activeSiteActions = useMemo(() => {
    if (!activeSite) {
      return {
        visibleTasks: [] as MonthlyTask[],
        editableNokIds: [] as string[],
        editableOkIds: [] as string[],
        waLinks: [] as { url: string; techName: string; taskIds: string[] }[],
      };
    }
    const visibleTasks =
      jobFilter === 'All'
        ? activeSite.tasks
        : activeSite.tasks.filter((t) => normalizeJobType(t.category) === jobFilter);

    const editableNokIds = activeSite.tasks
      .filter((t) => !isTaskResultOk(t) && isTaskEditable(t))
      .map((t) => t.id);
    const editableOkIds = activeSite.tasks
      .filter((t) => isTaskResultOk(t) && isTaskEditable(t))
      .map((t) => t.id);

    const waLinks: { url: string; techName: string; taskIds: string[] }[] = [];
    for (const sId of activeSite.staffIds) {
      const member = staffMap.get(sId);
      if (!member || !hasValidTechPhone(member.phone)) continue;
      const nokForTech = activeSite.tasks.filter(
        (t) => t.assigneeId === sId && !isTaskResultOk(t)
      );
      if (nokForTech.length === 0) continue;
      const msg = formatStaffNokSummaryMessage(member, nokForTech, lang);
      const url = buildWhatsAppTaskUrl(member.phone, msg);
      if (url) {
        waLinks.push({
          url,
          techName: member.name,
          taskIds: nokForTech.map((t) => t.id),
        });
      }
    }

    return { visibleTasks, editableNokIds, editableOkIds, waLinks };
  }, [activeSite, jobFilter, staffMap, lang, canEdit, canCreateAndAssign, currentUser.staffId]);

  const handleStampDispatch = (ids: string[]) => {
    if (!canEdit) return;
    const nowIso = new Date().toISOString();
    for (const id of ids) {
      onUpdateTask(id, { dispatchedAt: nowIso, dispatchChannel: 'whatsapp' });
    }
  };

  if (tasks.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
        <div className="text-sm font-medium text-slate-900">
          {tr('No monthly plan loaded yet', 'Nenhum plano mensal carregado ainda')}
        </div>
        <button
          type="button"
          onClick={onOpenMonthlyPlan}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
        >
          <span>{tr('Open Monthly Plan', 'Abrir Plano Mensal')}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden min-w-0">
      {/* Unified Top Bar: Underline Tabs + Compact Live Progress */}
      <div className="px-3 sm:px-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div
          role="tablist"
          aria-label={tr('Task tracker views', 'Vistas de acompanhamento')}
          className="flex items-center gap-1 overflow-x-auto"
        >
          {(
            [
              {
                id: 'sites' as TrackerTab,
                label: tr('By BTS Site', 'Por Site BTS'),
                count: summary.totalSites,
              },
              {
                id: 'matrix' as TrackerTab,
                label: tr('Progress', 'Progresso'),
                count: null,
              },
              {
                id: 'log' as TrackerTab,
                label: tr('Update Log', 'Registo'),
                count: summary.updatedTotal > 0 ? summary.updatedTotal : null,
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] py-2 px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                  active
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== null && (
                  <span
                    className={`ml-1.5 font-mono tabular-nums text-[11px] ${
                      active ? 'text-blue-700' : 'text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Inline quiet progress readout (replaces redundant 4-card KPI strip) */}
        <div className="hidden sm:flex items-center gap-2 py-2 text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
          <span>
            <strong className="font-semibold text-emerald-700">{summary.jobsOk}</strong>/
            {summary.totalJobs} OK ({summary.jobPctLabel}%)
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>
            <strong className="font-semibold text-slate-800">{summary.sitesDone}</strong>/
            {summary.totalSites} BTS
          </span>
          {summary.updatedToday > 0 && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('log');
                  setLogWindow('today');
                }}
                className="text-blue-700 hover:underline font-sans font-medium cursor-pointer"
              >
                {summary.updatedToday} {tr('today', 'hoje')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Slim Global Completion Bar */}
      <div className="h-[3px] w-full bg-slate-100">
        <div
          className="h-full bg-emerald-600 transition-all duration-300"
          style={{
            width: `${Math.min(100, Math.max(summary.jobsOk > 0 ? 0.6 : 0, summary.jobPct))}%`,
          }}
        />
      </div>

      {/* ================================================================= */}
      {/* TAB 1: BY BTS SITE (Master-Detail Checklist)                      */}
      {/* ================================================================= */}
      {activeTab === 'sites' && (
        <div className="min-w-0">
          {/* Single Slim Filter Row */}
          <div className="px-3 py-2 sm:px-4 bg-slate-50/60 border-b border-slate-200 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSitePage(1);
                }}
                placeholder={tr('Search BTS, staff, job…', 'Pesquisar BTS, staff, job…')}
                aria-label={tr('Search BTS sites', 'Pesquisar sites BTS')}
                className="w-full min-h-[30px] pl-8 pr-7 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSitePage(1);
                  }}
                  aria-label={tr('Clear search', 'Limpar pesquisa')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value);
                setSitePage(1);
              }}
              aria-label={tr('Filter by location', 'Filtrar por localização')}
              className="min-h-[30px] px-2 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
            >
              <option value="All">{tr('All Locations', 'Todos os Locais')}</option>
              {teamList.map((tm) => (
                <option key={tm} value={tm}>
                  {tm}
                </option>
              ))}
              {hasMissingTeam && <option value="__missing__">#N/A</option>}
            </select>

            <select
              value={staffFilter}
              onChange={(e) => {
                setStaffFilter(e.target.value);
                setSitePage(1);
              }}
              aria-label={tr('Filter by staff', 'Filtrar por staff')}
              className="min-h-[30px] max-w-[165px] px-2 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
            >
              <option value="All">{tr('All Staff', 'Todo o Staff')}</option>
              {sortedStaff.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <select
              value={jobFilter}
              onChange={(e) => {
                setJobFilter(e.target.value);
                setSitePage(1);
              }}
              aria-label={tr('Filter by job', 'Filtrar por trabalho')}
              className="min-h-[30px] max-w-[155px] px-2 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
            >
              <option value="All">{tr('All Jobs', 'Todos os Trabalhos')}</option>
              {jobColumns.map((job) => (
                <option key={job} value={job}>
                  {formatJobDisplayLabel(job, lang)}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md text-[11px]">
              {(
                [
                  ['all', tr('All', 'Todos')],
                  ['pending', tr('Pending', 'Pendentes')],
                  ['done', tr('Done', 'Concluídos')],
                  ...(summary.sitesWithException > 0
                    ? [['exceptions', tr('Exceptions', 'Exceções')] as [SiteStatusFilter, string]]
                    : []),
                ] as [SiteStatusFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSiteStatusFilter(key);
                    setSitePage(1);
                  }}
                  className={`px-2 py-1 rounded-[4px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    siteStatusFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {hasActiveSiteFilters && (
              <button
                type="button"
                onClick={clearSiteFilters}
                className="text-xs font-medium text-blue-700 hover:underline px-1 cursor-pointer whitespace-nowrap"
              >
                {tr('Clear', 'Limpar')}
              </button>
            )}
          </div>

          {filteredSites.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-xs text-slate-500">
                {tr(
                  'No BTS sites match the current filters.',
                  'Nenhum site BTS corresponde aos filtros atuais.'
                )}
              </div>
              {hasActiveSiteFilters && (
                <button
                  type="button"
                  onClick={clearSiteFilters}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  {tr('Reset filters', 'Repor filtros')}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 min-w-0">
              {/* Left Pane: Compact Scrollable BTS List */}
              <div
                className={`lg:col-span-4 flex flex-col min-w-0 ${
                  mobileShowingDetail ? 'hidden lg:flex' : 'flex'
                }`}
              >
                <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 bg-white">
                  <span className="font-mono tabular-nums font-medium text-slate-700">
                    {filteredSites.length} BTS
                  </span>
                  <span>
                    {tr('Select a site to update', 'Selecione um site')}
                  </span>
                </div>

                <div className="divide-y divide-slate-100 lg:max-h-[calc(100vh-260px)] lg:min-h-[360px] lg:overflow-y-auto">
                  {pagedSites.map((site) => {
                    const isSelected = activeSite?.bts === site.bts;
                    const primaryStaff =
                      site.staffNames.length === 0
                        ? site.exceptions[0]
                          ? translateValue(lang, site.exceptions[0])
                          : '#N/A'
                        : site.staffNames.length === 1
                          ? site.staffNames[0]
                          : `${site.staffNames[0]} +${site.staffNames.length - 1}`;

                    return (
                      <button
                        key={site.bts}
                        type="button"
                        onClick={() => {
                          setSelectedBts(site.bts);
                          setMobileShowingDetail(true);
                          setEditingRemarkId(null);
                        }}
                        className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer border-l-2 ${
                          isSelected
                            ? 'bg-blue-50/70 border-l-blue-700'
                            : 'bg-white hover:bg-slate-50 border-l-transparent'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-xs font-semibold text-slate-900 truncate">
                              {site.bts}
                            </span>
                            {site.status === 'in_progress' && (
                              <span className="text-[10px] font-medium text-blue-700 shrink-0">
                                · {tr('In progress', 'Em curso')}
                              </span>
                            )}
                            {site.status === 'done' && (
                              <span className="text-[10px] font-medium text-emerald-700 shrink-0">
                                · {tr('Done', 'OK')}
                              </span>
                            )}
                            {site.exceptions.length > 0 && site.staffNames.length > 0 && (
                              <span className="text-[10px] text-amber-700 truncate">
                                · {translateValue(lang, site.exceptions[0])}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                            <span>{site.team || '#N/A'}</span>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={
                                site.staffNames.length === 0 ? 'text-amber-700' : undefined
                              }
                            >
                              {primaryStaff}
                            </span>
                          </div>
                        </div>

                        <div className="w-14 shrink-0 text-right">
                          <div
                            className={`font-mono text-[11px] font-semibold tabular-nums leading-none ${
                              site.status === 'done'
                                ? 'text-emerald-700'
                                : site.status === 'in_progress'
                                  ? 'text-blue-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {site.okCount}/{site.total}
                          </div>
                          <div className="mt-1 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                site.status === 'done'
                                  ? 'bg-emerald-600'
                                  : site.status === 'in_progress'
                                    ? 'bg-blue-600'
                                    : 'bg-slate-200'
                              }`}
                              style={{ width: `${site.pct}%` }}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {totalSitePages > 1 && (
                  <div className="mt-auto px-3.5 py-2 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-600">
                    <span className="font-mono tabular-nums">
                      {tr('Page', 'Pág.')} {safeSitePage} / {totalSitePages}
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safeSitePage <= 1}
                        onClick={() => setSitePage((p) => Math.max(1, p - 1))}
                        className="min-h-[26px] px-2 border border-slate-200 bg-white rounded text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        aria-label={tr('Previous page', 'Página anterior')}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={safeSitePage >= totalSitePages}
                        onClick={() => setSitePage((p) => Math.min(totalSitePages, p + 1))}
                        className="min-h-[26px] px-2 border border-slate-200 bg-white rounded text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        aria-label={tr('Next page', 'Próxima página')}
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Pane: Focused BTS Checklist */}
              {activeSite && (
                <div
                  className={`lg:col-span-8 flex flex-col min-w-0 ${
                    mobileShowingDetail ? 'flex' : 'hidden lg:flex'
                  }`}
                >
                  {/* Mobile Back Button */}
                  <div className="lg:hidden px-3.5 py-2 border-b border-slate-200 bg-slate-50/70">
                    <button
                      type="button"
                      onClick={() => setMobileShowingDetail(false)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>
                        {tr('All BTS sites', 'Todos os sites BTS')} ({filteredSites.length})
                      </span>
                    </button>
                  </div>

                  {/* Site Header */}
                  <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h2 className="font-mono text-base font-bold text-slate-900 tracking-tight">
                          {activeSite.bts}
                        </h2>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            activeSite.status === 'done'
                              ? 'text-emerald-700'
                              : activeSite.status === 'in_progress'
                                ? 'text-blue-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {activeSite.okCount}/{activeSite.total} OK ({activeSite.pct}%)
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 truncate">
                        <span>{activeSite.team || '#N/A'}</span>
                        <span aria-hidden="true"> · </span>
                        <span
                          className={
                            activeSite.staffNames.length === 0 ? 'text-amber-700' : undefined
                          }
                        >
                          {activeSite.staffNames.length > 0
                            ? activeSite.staffNames.join(', ')
                            : activeSite.exceptions.length > 0
                              ? activeSite.exceptions
                                  .map((e) => translateValue(lang, e))
                                  .join(', ')
                              : '#N/A'}
                        </span>
                        {activeSite.lastWaIso && (
                          <span
                            className="font-mono text-[11px] text-emerald-700 tabular-nums"
                            title={`${tr('Last WhatsApp sent', 'Último WhatsApp enviado')}: ${new Date(activeSite.lastWaIso).toLocaleString()}`}
                          >
                            {' '}· WA {formatShortUpdateTime(activeSite.lastWaIso, lang)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Inline Actions + Site Stepper */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activeSiteActions.editableNokIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onBulkUpdateResult(activeSiteActions.editableNokIds, 'OK')
                          }
                          className="min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>
                            {tr(
                              `Complete all (${activeSiteActions.editableNokIds.length})`,
                              `Concluir todos (${activeSiteActions.editableNokIds.length})`
                            )}
                          </span>
                        </button>
                      )}

                      {activeSiteActions.editableOkIds.length > 0 &&
                        activeSiteActions.editableNokIds.length === 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onBulkUpdateResult(activeSiteActions.editableOkIds, 'NOK')
                            }
                            className="min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{tr('Reset to NOK', 'Repor NOK')}</span>
                          </button>
                        )}

                      {activeSiteActions.waLinks.map((wa) => (
                        <a
                          key={wa.techName}
                          href={wa.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => handleStampDispatch(wa.taskIds)}
                          title={`${tr('Send pending jobs via WhatsApp to', 'Enviar pendentes via WhatsApp para')} ${wa.techName}`}
                          className="min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>
                            {activeSiteActions.waLinks.length > 1
                              ? `${wa.techName.split(' ')[0]} (${wa.taskIds.length})`
                              : `WhatsApp (${wa.taskIds.length})`}
                          </span>
                        </a>
                      ))}

                      <div className="inline-flex items-center gap-1 pl-1 border-l border-slate-200">
                        <button
                          type="button"
                          disabled={activeSiteIndex <= 0}
                          onClick={() => selectSiteByIndex(activeSiteIndex - 1)}
                          title={tr('Previous BTS site', 'Site anterior')}
                          aria-label={tr('Previous BTS site', 'Site anterior')}
                          className="min-h-[28px] px-1.5 border border-slate-200 bg-white hover:bg-slate-50 rounded text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums px-0.5">
                          {activeSiteIndex + 1}/{filteredSites.length}
                        </span>
                        <button
                          type="button"
                          disabled={activeSiteIndex >= filteredSites.length - 1}
                          onClick={() => selectSiteByIndex(activeSiteIndex + 1)}
                          title={tr('Next BTS site', 'Próximo site')}
                          aria-label={tr('Next BTS site', 'Próximo site')}
                          className="min-h-[28px] px-1.5 border border-slate-200 bg-white hover:bg-slate-50 rounded text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Site Progress Line */}
                  <div className="h-[2px] w-full bg-slate-100">
                    <div
                      className={`h-full transition-all duration-300 ${
                        activeSite.status === 'done' ? 'bg-emerald-600' : 'bg-blue-600'
                      }`}
                      style={{ width: `${activeSite.pct}%` }}
                    />
                  </div>

                  {jobFilter !== 'All' && (
                    <div className="px-4 py-1.5 bg-blue-50/50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        {tr('Filtered job:', 'Trabalho filtrado:')}{' '}
                        <strong className="font-medium text-slate-900">
                          {formatJobDisplayLabel(jobFilter, lang)}
                        </strong>{' '}
                        ({activeSiteActions.visibleTasks.length}/{activeSite.total})
                      </span>
                      <button
                        type="button"
                        onClick={() => setJobFilter('All')}
                        className="text-blue-700 hover:underline font-medium cursor-pointer"
                      >
                        {tr('Show all jobs', 'Mostrar todos')}
                      </button>
                    </div>
                  )}

                  {/* Column Guide */}
                  <div className="hidden sm:grid sm:grid-cols-12 gap-3 px-4 py-1.5 bg-slate-50/70 border-b border-slate-100 text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    <div className="col-span-5">{tr('Job', 'Trabalho')}</div>
                    <div className="col-span-5">{tr('Note / Updated', 'Nota / Atualizado')}</div>
                    <div className="col-span-2 text-right">{tr('Result', 'Estado')}</div>
                  </div>

                  {/* Checklist Rows */}
                  <div className="divide-y divide-slate-100 flex-1">
                    {activeSiteActions.visibleTasks.map((task) => {
                      const code = getTaskResultCode(task);
                      const editable = isTaskEditable(task);
                      const techName = staffMap.get(task.assigneeId)?.name;
                      const exc = getTaskSiteException(task);
                      const noteCount = getTaskNoteCount(task);
                      const updated = wasTaskUpdated(task);
                      const updatedLabel = updated
                        ? formatShortUpdateTime(task.updatedAt || task.dispatchedAt, lang)
                        : '';
                      const isEditingRemark = editingRemarkId === task.id;
                      const trimmedRemark = task.reason?.trim() ?? '';

                      return (
                        <div
                          key={task.id}
                          className={`px-4 py-2.5 flex sm:grid sm:grid-cols-12 items-center justify-between gap-3 ${
                            code === 'OK' ? 'bg-emerald-50/25' : 'bg-white'
                          }`}
                        >
                          {/* Job Name + subtle inline context */}
                          <div className="min-w-0 flex-1 sm:col-span-5">
                            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                              <span
                                className={`text-xs font-medium ${
                                  code === 'OK' ? 'text-slate-600' : 'text-slate-900'
                                }`}
                                title={task.category}
                              >
                                {formatJobDisplayLabel(task.category, lang)}
                              </span>
                              {noteCount > 1 && (
                                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                  ×{noteCount}
                                </span>
                              )}
                              {activeSite.staffNames.length > 1 && techName && (
                                <span className="text-[11px] text-slate-500">· {techName}</span>
                              )}
                              {exc && (
                                <span className="text-[11px] text-amber-700">
                                  · {translateValue(lang, exc)}
                                </span>
                              )}
                            </div>

                            {/* Mobile note line */}
                            <div className="sm:hidden mt-1 text-[11px] text-slate-500">
                              {isEditingRemark ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={remarkDraft}
                                  maxLength={180}
                                  onChange={(e) => setRemarkDraft(e.target.value)}
                                  onBlur={() => commitRemark(task)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitRemark(task);
                                    if (e.key === 'Escape') setEditingRemarkId(null);
                                  }}
                                  placeholder={tr('Add note…', 'Adicionar nota…')}
                                  className="w-full px-2 py-1 text-[11px] bg-white border border-blue-600 rounded text-slate-900 focus:outline-none"
                                />
                              ) : (
                                <div className="flex flex-wrap items-center gap-x-1.5">
                                  {task.dispatchedAt ? (
                                    <span
                                      className="font-mono text-[10px] text-emerald-700 tabular-nums"
                                      title={new Date(task.dispatchedAt).toLocaleString()}
                                    >
                                      {task.dispatchChannel === 'sms' ? 'SMS' : 'WA'}{' '}
                                      {formatShortUpdateTime(task.dispatchedAt, lang)}
                                    </span>
                                  ) : (
                                    updatedLabel && (
                                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                        {updatedLabel}
                                      </span>
                                    )
                                  )}
                                  {editable ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingRemarkId(task.id);
                                        setRemarkDraft(task.reason ?? '');
                                      }}
                                      className="text-left text-slate-500 hover:text-blue-700 truncate max-w-full cursor-pointer"
                                    >
                                      {trimmedRemark
                                        ? `${updatedLabel || task.dispatchedAt ? '· ' : ''}${trimmedRemark}`
                                        : `${updatedLabel || task.dispatchedAt ? '· ' : ''}${tr('+ note', '+ nota')}`}
                                    </button>
                                  ) : (
                                    trimmedRemark && (
                                      <span className="truncate">
                                        {updatedLabel || task.dispatchedAt ? '· ' : ''}
                                        {trimmedRemark}
                                      </span>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Desktop Note / Updated Column */}
                          <div className="hidden sm:block sm:col-span-5 min-w-0">
                            {isEditingRemark ? (
                              <input
                                type="text"
                                autoFocus
                                value={remarkDraft}
                                maxLength={180}
                                onChange={(e) => setRemarkDraft(e.target.value)}
                                onBlur={() => commitRemark(task)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitRemark(task);
                                  if (e.key === 'Escape') setEditingRemarkId(null);
                                }}
                                placeholder={tr('Add note…', 'Adicionar nota…')}
                                className="w-full px-2 py-1 text-[11px] bg-white border border-blue-600 rounded text-slate-900 focus:outline-none"
                              />
                            ) : (
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 min-w-0">
                                {editable ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRemarkId(task.id);
                                      setRemarkDraft(task.reason ?? '');
                                    }}
                                    className={`text-left truncate cursor-pointer ${
                                      trimmedRemark
                                        ? 'text-slate-700 hover:text-blue-700'
                                        : 'text-slate-400 hover:text-blue-700'
                                    }`}
                                  >
                                    {trimmedRemark || tr('+ Add note', '+ Adicionar nota')}
                                  </button>
                                ) : (
                                  <span className="truncate text-slate-600">
                                    {trimmedRemark || '—'}
                                  </span>
                                )}
                                {task.dispatchedAt && (
                                  <span
                                    className="font-mono text-[10px] text-emerald-700 tabular-nums shrink-0"
                                    title={`${tr('Sent', 'Enviado')}: ${new Date(task.dispatchedAt).toLocaleString()}`}
                                  >
                                    · {task.dispatchChannel === 'sms' ? 'SMS' : 'WA'}{' '}
                                    {formatShortUpdateTime(task.dispatchedAt, lang)}
                                  </span>
                                )}
                                {updatedLabel &&
                                  (!task.dispatchedAt ||
                                    formatShortUpdateTime(task.dispatchedAt, lang) !==
                                      updatedLabel) && (
                                    <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                                      · {updatedLabel}
                                    </span>
                                  )}
                              </div>
                            )}
                          </div>

                          {/* OK / NOK Toggle */}
                          <div className="shrink-0 sm:col-span-2 sm:flex sm:justify-end">
                            <ResultToggle
                              value={code}
                              canEdit={editable}
                              itemLabel={`${activeSite.bts} ${task.category}`}
                              onChange={(next) =>
                                onUpdateTask(task.id, getResultStatusPatch(next))
                              }
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Step-by-Step Footer */}
                  <div className="mt-auto px-4 py-2 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-[11px]">
                    {activeSite.status === 'done' ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {tr('All jobs on this site are OK.', 'Todos os trabalhos deste site estão OK.')}
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        <span className="font-mono font-semibold text-slate-700 tabular-nums">
                          {activeSite.nokCount}
                        </span>{' '}
                        {tr(
                          'pending — toggle NOK / OK to save.',
                          'pendente(s) — alterne NOK / OK para guardar.'
                        )}
                      </span>
                    )}

                    {nextPendingSiteIndex !== -1 ? (
                      <button
                        type="button"
                        onClick={() => selectSiteByIndex(nextPendingSiteIndex)}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap cursor-pointer"
                      >
                        <span>
                          {activeSite.status === 'done'
                            ? tr('Next pending site', 'Próximo pendente')
                            : tr('Skip to next', 'Próximo site')}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      activeSiteIndex < filteredSites.length - 1 && (
                        <button
                          type="button"
                          onClick={() => selectSiteByIndex(activeSiteIndex + 1)}
                          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap cursor-pointer"
                        >
                          <span>{tr('Next site', 'Próximo site')}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PROGRESS (Location / Staff / Job Matrix — one table at a time) */}
      {/* ================================================================= */}
      {activeTab === 'matrix' && (
        <div className="min-w-0">
          {/* Sub-view Switcher Bar */}
          <div className="px-3 py-2 sm:px-4 bg-slate-50/60 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md text-xs">
              {(
                [
                  ['locations', tr('By Location', 'Por Local'), locationRows.length],
                  ['staff', tr('By Staff', 'Por Staff'), staffProgressRows.length],
                  ['jobs', tr('Job Matrix', 'Matriz'), null],
                ] as [ProgressSubTab, string, number | null][]
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setProgressSubTab(id)}
                  className={`min-h-[28px] px-2.5 py-1 rounded-[4px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    progressSubTab === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                  {count !== null && (
                    <span className="ml-1 font-mono text-[10px] text-slate-400 tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <span className="text-[11px] text-slate-500 hidden sm:inline">
              {progressSubTab === 'jobs'
                ? tr('Click any cell to open its BTS checklist', 'Clique numa célula para abrir os sites')
                : tr('Click any row to open its pending BTS sites', 'Clique numa linha para abrir os sites pendentes')}
            </span>
          </div>

          {/* Sub-tab 1: By Location (TEAM) */}
          {progressSubTab === 'locations' && (
            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  <th className="text-left px-4 py-2 w-[30%]">{tr('Location (TEAM)', 'Local (TEAM)')}</th>
                  <th className="text-right px-2 py-2 w-[14%] hidden sm:table-cell">
                    {tr('BTS Done', 'BTS OK')}
                  </th>
                  <th className="text-right px-2 py-2 w-[14%]">{tr('Jobs OK', 'OK / Total')}</th>
                  <th className="text-right px-2 py-2 w-[12%] hidden md:table-cell">
                    {tr('Pending', 'Pendentes')}
                  </th>
                  <th className="text-left px-3 py-2 w-[24%]">{tr('Progress', 'Progresso')}</th>
                  <th className="w-8 px-2 py-2" aria-label={tr('Open', 'Abrir')} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {locationRows.map((row) => (
                  <tr
                    key={row.key}
                    onClick={() =>
                      jumpToSites({
                        team: row.key,
                        status: row.pending > 0 ? 'pending' : 'all',
                      })
                    }
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-medium text-slate-900 truncate">
                      {row.label}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 hidden sm:table-cell">
                      <span className={row.doneSites > 0 ? 'text-emerald-700 font-semibold' : ''}>
                        {row.doneSites}
                      </span>
                      <span className="text-slate-400">/{row.totalSites}</span>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                      <span className={row.ok > 0 ? 'font-semibold text-emerald-700' : 'text-slate-600'}>
                        {row.ok}
                      </span>
                      <span className="text-slate-400">/{row.total}</span>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 hidden md:table-cell">
                      {row.pending}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              row.pct === 100 ? 'bg-emerald-600' : 'bg-blue-600'
                            }`}
                            style={{ width: `${row.pct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums w-9 text-right">
                          {row.pct}%
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-400">
                      <ChevronRight className="w-3.5 h-3.5 inline" />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-mono text-[11px] tabular-nums">
                  <td className="px-4 py-2 font-sans font-semibold text-slate-800">
                    {tr('Total', 'Total')}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold text-slate-800 hidden sm:table-cell">
                    {summary.sitesDone}/{summary.totalSites}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold text-slate-900">
                    {summary.jobsOk}/{summary.totalJobs}
                  </td>
                  <td className="px-2 py-2 text-right text-slate-700 hidden md:table-cell">
                    {summary.jobsNok}
                  </td>
                  <td className="px-3 py-2 text-right pr-3 font-semibold text-slate-800">
                    {summary.jobPctLabel}%
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          )}

          {/* Sub-tab 2: By Staff (STAFF) */}
          {progressSubTab === 'staff' && (
            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  <th className="text-left px-4 py-2 w-[28%]">{tr('Staff', 'Colaborador')}</th>
                  <th className="text-left px-2 py-2 w-[18%] hidden sm:table-cell">
                    {tr('Location', 'Local')}
                  </th>
                  <th className="text-right px-2 py-2 w-[8%] hidden md:table-cell">BTS</th>
                  <th className="text-right px-2 py-2 w-[12%]">{tr('Jobs OK', 'OK / Total')}</th>
                  <th className="text-left px-3 py-2 w-[18%]">{tr('Progress', 'Progresso')}</th>
                  <th className="text-right px-2 py-2 w-[13%] hidden lg:table-cell">
                    {tr('Last WA', 'Último WA')}
                  </th>
                  <th className="w-10 px-2 py-2 text-right" aria-label="WhatsApp" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffProgressRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() =>
                      jumpToSites({
                        staffId: row.id,
                        status: row.pending > 0 ? 'pending' : 'all',
                      })
                    }
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-4 py-2 font-medium text-slate-900 truncate">{row.name}</td>
                    <td className="px-2 py-2 text-slate-500 truncate hidden sm:table-cell">
                      {row.teamText}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-slate-500 tabular-nums hidden md:table-cell">
                      {row.siteCount}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">
                      <span
                        className={
                          row.ok > 0 ? 'font-semibold text-emerald-700' : 'text-slate-600'
                        }
                      >
                        {row.ok}
                      </span>
                      <span className="text-slate-400">/{row.total}</span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              row.pct === 100 ? 'bg-emerald-600' : 'bg-blue-600'
                            }`}
                            style={{ width: `${row.pct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums w-8 text-right">
                          {row.pct}%
                        </span>
                      </div>
                    </td>
                    <td
                      className="px-2 py-2 text-right font-mono text-[10px] tabular-nums truncate hidden lg:table-cell"
                      title={
                        row.lastWaIso
                          ? `${tr('Last WhatsApp sent', 'Último WhatsApp')}: ${new Date(row.lastWaIso).toLocaleString()}`
                          : row.lastUpdatedIso
                            ? `${tr('Last update', 'Última atualização')}: ${new Date(row.lastUpdatedIso).toLocaleString()}`
                            : undefined
                      }
                    >
                      {row.lastWaIso ? (
                        <span className="text-emerald-700">
                          {formatShortUpdateTime(row.lastWaIso, lang)}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                      {row.waUrl ? (
                        <a
                          href={row.waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => handleStampDispatch(row.nokIds)}
                          title={`${tr('WhatsApp pending list to', 'Enviar pendentes por WhatsApp para')} ${row.name} (${row.pending} NOK)`}
                          className="inline-flex items-center justify-center w-7 h-7 rounded text-emerald-700 hover:bg-emerald-50"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 inline text-slate-300" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Sub-tab 3: Location × Job Matrix */}
          {progressSubTab === 'jobs' && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] table-fixed border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-[10px] font-medium text-slate-500">
                    <th className="w-28 text-left px-3 py-2 font-semibold text-slate-700">
                      {tr('Location', 'Local')}
                    </th>
                    {jobColumns.map((job) => (
                      <th
                        key={job}
                        title={formatJobDisplayLabel(job, lang)}
                        className="text-center px-1 py-2 truncate"
                      >
                        {getShortJobHeader(job, lang)}
                      </th>
                    ))}
                    <th className="w-20 text-right px-3 py-2 font-semibold text-slate-700">
                      {tr('Total', 'Total')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matrixData.rowKeys.map((rowKey) => {
                    const label = rowKey === '__missing__' ? '#N/A' : rowKey;
                    const rt = matrixData.rowTotals.get(rowKey) ?? {
                      ok: 0,
                      total: 0,
                      sites: new Set<string>(),
                    };
                    const rowPct = rt.total > 0 ? Math.round((rt.ok / rt.total) * 100) : 0;

                    return (
                      <tr key={rowKey} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2 font-medium text-slate-900 truncate">
                          <button
                            type="button"
                            onClick={() => jumpToSites({ team: rowKey })}
                            className="text-left hover:text-blue-700 hover:underline cursor-pointer truncate max-w-full"
                          >
                            {label}
                          </button>
                          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                            {rt.sites.size} BTS
                          </div>
                        </td>
                        {jobColumns.map((job) => {
                          const cell = matrixData.cells.get(`${rowKey}::${job}`);
                          if (!cell || cell.total === 0) {
                            return (
                              <td
                                key={job}
                                className="text-center px-1 py-2 font-mono text-[11px] text-slate-300"
                              >
                                —
                              </td>
                            );
                          }
                          const isDone = cell.ok === cell.total;
                          const isPartial = cell.ok > 0 && cell.ok < cell.total;
                          return (
                            <td key={job} className="p-0.5 text-center">
                              <button
                                type="button"
                                onClick={() => jumpToSites({ team: rowKey, job })}
                                title={`${label} · ${formatJobDisplayLabel(job, lang)}: ${cell.ok}/${cell.total} OK`}
                                className={`w-full py-1.5 rounded font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                                  isDone
                                    ? 'bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100'
                                    : isPartial
                                      ? 'bg-blue-50 text-blue-800 font-medium hover:bg-blue-100'
                                      : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {cell.ok}/{cell.total}
                              </button>
                            </td>
                          );
                        })}
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          <div className="text-[11px] font-semibold text-slate-900">
                            {rt.ok}/{rt.total}
                          </div>
                          <div className="text-[10px] text-slate-400">{rowPct}%</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-mono text-[11px] tabular-nums">
                    <td className="px-3 py-2 font-sans font-semibold text-slate-700">
                      {tr('Total', 'Total')}
                    </td>
                    {jobColumns.map((job) => {
                      const ct = matrixData.colTotals.get(job) ?? { ok: 0, total: 0 };
                      return (
                        <td
                          key={job}
                          className="text-center px-1 py-2 text-slate-700 font-medium"
                        >
                          {ct.ok}/{ct.total}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right font-semibold text-slate-900">
                      {summary.jobsOk}/{summary.totalJobs}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: UPDATE LOG (Chronological record of every change)          */}
      {/* ================================================================= */}
      {activeTab === 'log' && (
        <div className="min-w-0">
          {summary.updatedTotal === 0 ? (
            <div className="p-10 text-center space-y-2.5">
              <div className="text-sm font-medium text-slate-900">
                {tr('No updates logged yet', 'Nenhuma atualização registada ainda')}
              </div>
              <div className="text-xs text-slate-500 max-w-sm mx-auto">
                {tr(
                  'Every time you mark a job OK/NOK or add a note, it appears here with the time and site.',
                  'Sempre que marcar um trabalho como OK/NOK ou adicionar uma nota, ficará registado aqui.'
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('sites')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
              >
                <span>{tr('Start updating sites', 'Começar a atualizar sites')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <>
              {/* Compact Log Filter Row */}
              <div className="px-3 py-2 sm:px-4 bg-slate-50/60 border-b border-slate-200 flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md text-[11px]">
                  {(
                    [
                      ['today', tr('Today', 'Hoje')],
                      ['7d', tr('7 Days', '7 Dias')],
                      ['all', tr('All', 'Tudo')],
                    ] as [LogWindowFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setLogWindow(key);
                        setLogLimit(LOG_PER_PAGE);
                      }}
                      className={`px-2.5 py-1 rounded-[4px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        logWindow === key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md text-[11px]">
                  {(['all', 'OK', 'NOK', 'wa'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setLogResult(r);
                        setLogLimit(LOG_PER_PAGE);
                      }}
                      className={`px-2 py-1 rounded-[4px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        logResult === r
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {r === 'all'
                        ? tr('All', 'Todos')
                        : r === 'wa'
                          ? tr('WA Sent', 'WA Enviado')
                          : r}
                    </button>
                  ))}
                </div>

                <select
                  value={logTeam}
                  onChange={(e) => setLogTeam(e.target.value)}
                  aria-label={tr('Filter log by location', 'Filtrar registo por localização')}
                  className="min-h-[30px] px-2 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
                >
                  <option value="All">{tr('All Locations', 'Todos os Locais')}</option>
                  {teamList.map((tm) => (
                    <option key={tm} value={tm}>
                      {tm}
                    </option>
                  ))}
                  {hasMissingTeam && <option value="__missing__">#N/A</option>}
                </select>

                <div className="relative flex-1 min-w-[150px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder={tr('Search BTS, staff, job, note…', 'Pesquisar BTS, staff, nota…')}
                    className="w-full min-h-[30px] pl-8 pr-3 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700"
                  />
                </div>

                {hasActiveLogFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogWindow('all');
                      setLogResult('all');
                      setLogTeam('All');
                      setLogSearch('');
                    }}
                    className="text-xs font-medium text-blue-700 hover:underline px-1 cursor-pointer whitespace-nowrap"
                  >
                    {tr('Clear', 'Limpar')}
                  </button>
                )}
              </div>

              {groupedLogDays.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {tr(
                    'No updates match the active filters.',
                    'Nenhuma atualização corresponde aos filtros ativos.'
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {groupedLogDays.map((group) => (
                    <div key={group.dayKey}>
                      <div className="px-4 py-1.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          {formatDayHeading(group.dayKey, lang)}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {group.items.length} {tr('updates', 'atualizações')} ·{' '}
                          <span className="text-emerald-700">{group.okCount} OK</span>
                        </span>
                      </div>

                      {/* Desktop Rows */}
                      <div className="hidden md:block">
                        <table className="w-full table-fixed border-collapse text-xs">
                          <tbody className="divide-y divide-slate-100">
                            {group.items.map((task) => {
                              const ms = getTaskUpdatedMillis(task);
                              const code = getTaskResultCode(task);
                              const techName = staffMap.get(task.assigneeId)?.name;
                              const teamName = normalizeTeamName(task.teamName ?? '') || '#N/A';
                              const metaParts = [
                                task.reason?.trim(),
                                task.dispatchedAt
                                  ? `${task.dispatchChannel === 'sms' ? 'SMS' : 'WA'} ${formatShortUpdateTime(task.dispatchedAt, lang)}`
                                  : '',
                              ].filter(Boolean);

                              return (
                                <tr key={task.id} className="hover:bg-slate-50/60">
                                  <td className="w-16 px-4 py-2 font-mono text-[11px] text-slate-400 tabular-nums">
                                    {formatClockTime(ms, lang)}
                                  </td>
                                  <td className="w-24 px-2 py-2 font-mono font-semibold text-slate-900 truncate">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        jumpToSites({ bts: task.title.trim().toUpperCase() })
                                      }
                                      className="hover:text-blue-700 hover:underline cursor-pointer"
                                    >
                                      {task.title}
                                    </button>
                                  </td>
                                  <td className="w-[24%] px-2 py-2 text-slate-800 truncate">
                                    {formatJobDisplayLabel(task.category, lang)}
                                  </td>
                                  <td className="w-[24%] px-2 py-2 text-slate-500 truncate">
                                    {teamName} · {techName ?? '#N/A'}
                                  </td>
                                  <td className="px-2 py-2 text-[11px] text-slate-500 truncate">
                                    {metaParts.join(' · ') || '—'}
                                  </td>
                                  <td className="w-24 px-4 py-2 text-right">
                                    <ResultToggle
                                      value={code}
                                      canEdit={isTaskEditable(task)}
                                      itemLabel={`${task.title} ${task.category}`}
                                      onChange={(next) =>
                                        onUpdateTask(task.id, getResultStatusPatch(next))
                                      }
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Rows */}
                      <div className="md:hidden divide-y divide-slate-100">
                        {group.items.map((task) => {
                          const ms = getTaskUpdatedMillis(task);
                          const code = getTaskResultCode(task);
                          const techName = staffMap.get(task.assigneeId)?.name;
                          const teamName = normalizeTeamName(task.teamName ?? '') || '#N/A';
                          return (
                            <div
                              key={task.id}
                              className="px-3.5 py-2 flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 text-xs">
                                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                    {formatClockTime(ms, lang)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      jumpToSites({ bts: task.title.trim().toUpperCase() })
                                    }
                                    className="font-mono font-semibold text-slate-900 hover:text-blue-700 cursor-pointer"
                                  >
                                    {task.title}
                                  </button>
                                  <span className="text-slate-700 truncate">
                                    · {formatJobDisplayLabel(task.category, lang)}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                                  {teamName} · {techName ?? '#N/A'}
                                  {task.reason?.trim() ? ` · ${task.reason.trim()}` : ''}
                                </div>
                              </div>
                              <ResultToggle
                                value={code}
                                canEdit={isTaskEditable(task)}
                                itemLabel={`${task.title} ${task.category}`}
                                onChange={(next) =>
                                  onUpdateTask(task.id, getResultStatusPatch(next))
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {filteredLogTasks.length > logLimit && (
                    <div className="p-3 text-center bg-slate-50/50">
                      <button
                        type="button"
                        onClick={() => setLogLimit((n) => n + LOG_PER_PAGE)}
                        className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
                      >
                        {tr(
                          `Show more (${filteredLogTasks.length - logLimit} remaining)`,
                          `Mostrar mais (${filteredLogTasks.length - logLimit} restantes)`
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
