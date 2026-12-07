import type {
  MonthlyPlanUploadRecord,
  MonthlyTask,
  PlanImportMode,
  PlanUploadBreakdownRow,
  PlanUploadChangeSnapshot,
  PlanUploadSummary,
  StaffMember,
} from '../types/operations';
import {
  ALL_JOB_TYPES,
  ALL_TEAMS,
  UNASSIGNED_STAFF_ID,
  getTaskResultCode,
  getTaskSiteException,
  getTaskUpdatedMillis,
  isTaskResultOk,
  wasTaskUpdated,
} from './allSheetConstants';
import { getMonthlyTaskPeriod } from './taskScoring';

const MAX_SUMMARY_JSON_BYTES = 23500;
const MAX_SNAPSHOT_CHANGES = 45;

export interface ComputedPlanStats {
  totalRows: number;
  btsCount: number;
  okCount: number;
  nokCount: number;
  exceptionsCount: number;
  updatedRowsCount: number;
  summary: PlanUploadSummary;
  summaryJson: string;
}

/**
 * Computes exact completion metrics and a bounded JSON snapshot for a set of ALL-sheet tasks.
 */
export function computePlanUploadSnapshot(
  tasks: MonthlyTask[],
  staff: StaffMember[]
): ComputedPlanStats {
  const staffMap = new Map(staff.map((s) => [s.id, s.name]));
  const btsSet = new Set<string>();
  const teamMap = new Map<
    string,
    { ok: number; total: number; bts: Set<string>; exceptions: number }
  >();
  const jobMap = new Map<string, { ok: number; total: number }>();
  const staffCounts = new Map<string, { label: string; ok: number; total: number; bts: Set<string> }>();

  let okCount = 0;
  let nokCount = 0;
  let exceptionsCount = 0;
  const changedTasks: MonthlyTask[] = [];

  for (const t of tasks) {
    const bts = (t.title || '').trim().toUpperCase();
    if (bts) btsSet.add(bts);

    const isOk = isTaskResultOk(t);
    if (isOk) okCount += 1;
    else nokCount += 1;

    const exc = getTaskSiteException(t);
    if (exc) exceptionsCount += 1;

    const tmLabel = (t.teamName ?? '').trim() || '#N/A';
    const tmEntry = teamMap.get(tmLabel) ?? { ok: 0, total: 0, bts: new Set<string>(), exceptions: 0 };
    tmEntry.total += 1;
    if (isOk) tmEntry.ok += 1;
    if (bts) tmEntry.bts.add(bts);
    if (exc) tmEntry.exceptions += 1;
    teamMap.set(tmLabel, tmEntry);

    const jobLabel = (t.category || 'Maintenance_BTS').trim();
    const jobEntry = jobMap.get(jobLabel) ?? { ok: 0, total: 0 };
    jobEntry.total += 1;
    if (isOk) jobEntry.ok += 1;
    jobMap.set(jobLabel, jobEntry);

    if (t.assigneeId && t.assigneeId !== UNASSIGNED_STAFF_ID) {
      const sName = staffMap.get(t.assigneeId);
      if (sName) {
        const sEntry = staffCounts.get(t.assigneeId) ?? {
          label: sName,
          ok: 0,
          total: 0,
          bts: new Set<string>(),
        };
        sEntry.total += 1;
        if (isOk) sEntry.ok += 1;
        if (bts) sEntry.bts.add(bts);
        staffCounts.set(t.assigneeId, sEntry);
      }
    }

    if (wasTaskUpdated(t)) {
      changedTasks.push(t);
    }
  }

  const teams: PlanUploadBreakdownRow[] = Array.from(teamMap.entries())
    .map(([label, v]) => ({
      label,
      ok: v.ok,
      total: v.total,
      bts: v.bts.size,
      exceptions: v.exceptions,
    }))
    .sort((a, b) => {
      if (a.label === '#N/A') return 1;
      if (b.label === '#N/A') return -1;
      const ai = (ALL_TEAMS as readonly string[]).indexOf(a.label);
      const bi = (ALL_TEAMS as readonly string[]).indexOf(b.label);
      if (b.total !== a.total) return b.total - a.total;
      if (ai !== -1 && bi !== -1) return ai - bi;
      return a.label.localeCompare(b.label);
    });

  const jobs: PlanUploadBreakdownRow[] = Array.from(jobMap.entries())
    .map(([label, v]) => ({ label, ok: v.ok, total: v.total }))
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      const ai = (ALL_JOB_TYPES as readonly string[]).indexOf(a.label);
      const bi = (ALL_JOB_TYPES as readonly string[]).indexOf(b.label);
      if (ai !== -1 && bi !== -1) return ai - bi;
      return a.label.localeCompare(b.label);
    });

  const staffRows: PlanUploadBreakdownRow[] = Array.from(staffCounts.values())
    .map((v) => ({ label: v.label, ok: v.ok, total: v.total, bts: v.bts.size }))
    .sort((a, b) => b.ok - a.ok || b.total - a.total || a.label.localeCompare(b.label));

  changedTasks.sort((a, b) => getTaskUpdatedMillis(b) - getTaskUpdatedMillis(a));

  const recentChanges: PlanUploadChangeSnapshot[] = changedTasks
    .slice(0, MAX_SNAPSHOT_CHANGES)
    .map((t) => ({
      bts: (t.title || '').slice(0, 32),
      job: (t.category || '').slice(0, 48),
      team: ((t.teamName ?? '').trim() || '#N/A').slice(0, 32),
      staff: (staffMap.get(t.assigneeId) ?? '#N/A').slice(0, 60),
      result: getTaskResultCode(t),
      at: (t.updatedAt || t.dispatchedAt || '').slice(0, 32),
      ...(t.reason?.trim() ? { remark: t.reason.trim().slice(0, 80) } : {}),
    }));

  const summary: PlanUploadSummary = {
    teams: teams.slice(0, 30),
    jobs: jobs.slice(0, 30),
    staff: staffRows.slice(0, 60),
    recentChanges,
  };

  let summaryJson = JSON.stringify(summary);
  while (summaryJson.length > MAX_SUMMARY_JSON_BYTES && summary.recentChanges.length > 0) {
    summary.recentChanges.pop();
    summaryJson = JSON.stringify(summary);
  }
  if (summaryJson.length > MAX_SUMMARY_JSON_BYTES) {
    summary.staff = summary.staff.slice(0, 25);
    summaryJson = JSON.stringify(summary).slice(0, MAX_SUMMARY_JSON_BYTES);
  }

  return {
    totalRows: tasks.length,
    btsCount: btsSet.size,
    okCount,
    nokCount,
    exceptionsCount,
    updatedRowsCount: changedTasks.length,
    summary,
    summaryJson,
  };
}

export function parsePlanUploadSummary(summaryJson?: string): PlanUploadSummary {
  if (!summaryJson) {
    return { teams: [], jobs: [], staff: [], recentChanges: [] };
  }
  try {
    const parsed = JSON.parse(summaryJson) as Partial<PlanUploadSummary>;
    return {
      teams: Array.isArray(parsed.teams) ? parsed.teams : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      staff: Array.isArray(parsed.staff) ? parsed.staff : [],
      recentChanges: Array.isArray(parsed.recentChanges) ? parsed.recentChanges : [],
    };
  } catch {
    return { teams: [], jobs: [], staff: [], recentChanges: [] };
  }
}

export function cleanUploadFileName(raw?: string): string {
  const trimmed = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return 'ALL';
  return trimmed.slice(0, 160);
}

/**
 * Extracts the most common file reference stored in evidenceReference for a period's tasks.
 */
export function inferFileNameFromTasks(tasks: MonthlyTask[], fallbackPeriod: string): string {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const ref = (t.evidenceReference ?? '').trim();
    if (!ref || ref.toUpperCase() === 'ALL') continue;
    // Strip trailing " · ALL" or " (ALL)" suffixes cleanly if present
    const cleaned = ref.replace(/\s*[·\-–]\s*ALL\s*$/i, '').trim() || ref;
    counts.set(cleaned, (counts.get(cleaned) ?? 0) + 1);
  }
  let best = '';
  let max = 0;
  for (const [name, c] of counts.entries()) {
    if (c > max) {
      best = name;
      max = c;
    }
  }
  return cleanUploadFileName(best || `ALL (${fallbackPeriod})`);
}

/**
 * Merges persisted Firestore upload records with any pre-existing active period in `tasks`
 * that does not yet have a corresponding active record (e.g. imported before history tracking).
 */
export function buildCombinedUploadRecords(
  storedRecords: MonthlyPlanUploadRecord[],
  liveTasks: MonthlyTask[],
  staff: StaffMember[]
): MonthlyPlanUploadRecord[] {
  const tasksByPeriod = new Map<string, MonthlyTask[]>();
  for (const t of liveTasks) {
    const p = getMonthlyTaskPeriod(t) || 'ALL';
    const list = tasksByPeriod.get(p);
    if (list) list.push(t);
    else tasksByPeriod.set(p, [t]);
  }

  const coveredActivePeriods = new Set<string>();
  const hydratedStored = storedRecords.map((rec) => {
    const matchingLive = rec.status === 'active' ? tasksByPeriod.get(rec.period) : undefined;
    if (matchingLive && matchingLive.length > 0) {
      coveredActivePeriods.add(rec.period);
      const snap = computePlanUploadSnapshot(matchingLive, staff);
      return {
        ...rec,
        totalRows: snap.totalRows,
        btsCount: snap.btsCount,
        okCount: snap.okCount,
        nokCount: snap.nokCount,
        exceptionsCount: snap.exceptionsCount,
        updatedRowsCount: snap.updatedRowsCount,
        summaryJson: snap.summaryJson,
      };
    }
    return rec;
  });

  const derived: MonthlyPlanUploadRecord[] = [];
  for (const [period, periodTasks] of tasksByPeriod.entries()) {
    if (coveredActivePeriods.has(period)) continue;
    const snap = computePlanUploadSnapshot(periodTasks, staff);
    let earliestMs = Infinity;
    for (const t of periodTasks) {
      const c = t.createdAt ? Date.parse(t.createdAt) : NaN;
      if (Number.isFinite(c) && c < earliestMs) earliestMs = c;
    }
    const uploadedAt =
      Number.isFinite(earliestMs) && earliestMs < Infinity
        ? new Date(earliestMs).toISOString()
        : new Date().toISOString();

    derived.push({
      id: `derived-${period.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      period,
      fileName: inferFileNameFromTasks(periodTasks, period),
      sourceSheet: 'ALL',
      importMode: 'replace_all',
      status: 'active',
      uploadedAt,
      uploadedByEmail: '',
      uploadedByName: '',
      rowsAdded: periodTasks.length,
      rowsUpdated: 0,
      totalRows: snap.totalRows,
      btsCount: snap.btsCount,
      okCount: snap.okCount,
      nokCount: snap.nokCount,
      exceptionsCount: snap.exceptionsCount,
      updatedRowsCount: snap.updatedRowsCount,
      summaryJson: snap.summaryJson,
      isDerived: true,
    });
  }

  return [...hydratedStored, ...derived].sort((a, b) => {
    const am = Date.parse(a.uploadedAt) || 0;
    const bm = Date.parse(b.uploadedAt) || 0;
    return bm - am;
  });
}

export function createPlanUploadRecord(params: {
  id: string;
  period: string;
  fileName: string;
  importMode: PlanImportMode;
  status: 'active' | 'archived';
  uploadedAt: string;
  uploadedByEmail: string;
  uploadedByName: string;
  rowsAdded: number;
  rowsUpdated: number;
  tasksForSnapshot: MonthlyTask[];
  staff: StaffMember[];
  archivedAt?: string;
}): MonthlyPlanUploadRecord {
  const snap = computePlanUploadSnapshot(params.tasksForSnapshot, params.staff);
  return {
    id: params.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    period: (params.period || 'ALL').slice(0, 20),
    fileName: cleanUploadFileName(params.fileName),
    sourceSheet: 'ALL',
    importMode: params.importMode,
    status: params.status,
    uploadedAt: params.uploadedAt.slice(0, 40),
    uploadedByEmail: (params.uploadedByEmail || '').slice(0, 120),
    uploadedByName: (params.uploadedByName || '').slice(0, 120),
    rowsAdded: Math.max(0, Math.round(params.rowsAdded)),
    rowsUpdated: Math.max(0, Math.round(params.rowsUpdated)),
    totalRows: snap.totalRows,
    btsCount: snap.btsCount,
    okCount: snap.okCount,
    nokCount: snap.nokCount,
    exceptionsCount: snap.exceptionsCount,
    updatedRowsCount: snap.updatedRowsCount,
    ...(params.archivedAt ? { archivedAt: params.archivedAt.slice(0, 40) } : {}),
    summaryJson: snap.summaryJson,
  };
}
