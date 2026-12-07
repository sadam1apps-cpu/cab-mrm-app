import type { MonthlyTask, MonthlyTaskStatus } from '../types/operations';

export const UNASSIGNED_STAFF_ID = 'unassigned';

export const ALL_JOB_TYPES = [
  'Maintenance_BTS',
  'Clean Radiator',
  'Maintenance_Microwave',
  'Internal alarm',
  'Clear_Solar',
  'Clean_retifier',
  'External alarm',
  'Maintenance_GEN',
  'Cooling system',
  'Clear_Air',
] as const;

export const ALL_TEAMS = [
  'Mueda',
  'Montepuez',
  'Chiure',
  'Pemba',
  'Namuno',
  'Macomia',
] as const;

export const ALL_STAFF_NAMES = [
  'Jhon Njassi Marcos',
  'China Alberto Santos',
  'Rosario Fernando Nacurala',
  'José João Emílio',
  'Armando Abdala Arabe',
  'Job Celestino',
  'Maico Marcelino',
  'Fabiao Carlos Uate',
  'Assamo Amisse',
  'Jone Zacarias Jemus',
  'Malito Jamal',
  'Marcio Tomas Muapala',
  'Kened Antonio Faustino Luis',
  'Zulo Rajabo Mitumba',
  'Atanasio Henriques',
  'Abdul Bulaimo Caomba',
] as const;

const JOB_CANONICAL_MAP: Record<string, string> = {
  maintenance_bts: 'Maintenance_BTS',
  'maintenance bts': 'Maintenance_BTS',
  'clean radiator': 'Clean Radiator',
  clean_radiator: 'Clean Radiator',
  maintenance_microwave: 'Maintenance_Microwave',
  'maintenance microwave': 'Maintenance_Microwave',
  'internal alarm': 'Internal alarm',
  internal_alarm: 'Internal alarm',
  clear_solar: 'Clear_Solar',
  'clear solar': 'Clear_Solar',
  clean_solar: 'Clear_Solar',
  clean_retifier: 'Clean_retifier',
  clean_rectifier: 'Clean_retifier',
  'clean retifier': 'Clean_retifier',
  'clean rectifier': 'Clean_retifier',
  'external alarm': 'External alarm',
  external_alarm: 'External alarm',
  maintenance_gen: 'Maintenance_GEN',
  'maintenance gen': 'Maintenance_GEN',
  'cooling system': 'Cooling system',
  cooling_system: 'Cooling system',
  clear_air: 'Clear_Air',
  'clear air': 'Clear_Air',
  clean_air: 'Clear_Air',
};

const TEAM_CANONICAL_MAP: Record<string, string> = {
  mueda: 'Mueda',
  montepuez: 'Montepuez',
  chiure: 'Chiure',
  pemba: 'Pemba',
  namuno: 'Namuno',
  macomia: 'Macomia',
};

const JOB_FRIENDLY_EN: Record<string, string> = {
  Maintenance_BTS: 'Maintenance BTS',
  'Clean Radiator': 'Clean Radiator',
  Maintenance_Microwave: 'Maintenance Microwave',
  'Internal alarm': 'Internal Alarm',
  Clear_Solar: 'Clear Solar',
  Clean_retifier: 'Clean Rectifier',
  'External alarm': 'External Alarm',
  Maintenance_GEN: 'Maintenance GEN',
  'Cooling system': 'Cooling System',
  Clear_Air: 'Clear Air',
};

const JOB_FRIENDLY_PT: Record<string, string> = {
  Maintenance_BTS: 'Manutenção BTS',
  'Clean Radiator': 'Limpeza Radiador',
  Maintenance_Microwave: 'Manutenção Micro-ondas',
  'Internal alarm': 'Alarme Interno',
  Clear_Solar: 'Limpeza Solar',
  Clean_retifier: 'Limpeza Retificador',
  'External alarm': 'Alarme Externo',
  Maintenance_GEN: 'Manutenção Gerador',
  'Cooling system': 'Sistema de Arrefecimento',
  Clear_Air: 'Limpeza Ar / AC',
};

export function normalizeJobType(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Maintenance_BTS';
  const match = JOB_CANONICAL_MAP[cleaned.toLowerCase()];
  return match ?? cleaned;
}

export function formatJobDisplayLabel(job: string, lang: 'en' | 'pt' = 'en'): string {
  const canonical = normalizeJobType(job);
  if (lang === 'pt') {
    return JOB_FRIENDLY_PT[canonical] ?? canonical.replace(/_/g, ' ');
  }
  return JOB_FRIENDLY_EN[canonical] ?? canonical.replace(/_/g, ' ');
}

export function normalizeTeamName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned || isMissingCellToken(cleaned)) return '';
  const match = TEAM_CANONICAL_MAP[cleaned.toLowerCase()];
  return match ?? cleaned;
}

export function isMissingCellToken(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    !lower ||
    lower === '#n/a' ||
    lower === 'n/a' ||
    lower === '#ref!' ||
    lower === '#value!' ||
    lower === '-' ||
    lower === '—' ||
    lower === 'null' ||
    lower === 'none'
  );
}

export type SiteExceptionKind = 'Not yet recover' | 'Cancel Site' | 'Missing (#N/A)';

export function detectSiteExceptionFromStaff(rawStaff: string): SiteExceptionKind | null {
  const cleaned = rawStaff.replace(/\s+/g, ' ').trim();
  if (isMissingCellToken(cleaned)) return 'Missing (#N/A)';
  const lower = cleaned.toLowerCase();
  if (lower.includes('not yet recover') || lower.includes('not recover')) {
    return 'Not yet recover';
  }
  if (lower.includes('cancel site') || lower === 'cancelled' || lower === 'canceled') {
    return 'Cancel Site';
  }
  if (lower === 'unassigned' || lower === 'tbd' || lower === 'sem técnico') {
    return 'Missing (#N/A)';
  }
  return null;
}

export function getTaskSiteException(task: Pick<MonthlyTask, 'assigneeId' | 'reason'>): SiteExceptionKind | null {
  const reason = (task.reason ?? '').trim().toLowerCase();
  if (reason.includes('not yet recover')) return 'Not yet recover';
  if (reason.includes('cancel site')) return 'Cancel Site';
  if (task.assigneeId === UNASSIGNED_STAFF_ID || !task.assigneeId) {
    if (reason.includes('#n/a') || reason.includes('missing')) return 'Missing (#N/A)';
    return 'Missing (#N/A)';
  }
  return null;
}

export function isTaskResultOk(task: Pick<MonthlyTask, 'status' | 'completionResult'>): boolean {
  if (task.status === 'Completed') return true;
  const res = (task.completionResult ?? '').trim().toUpperCase();
  return res === 'OK';
}

export function getTaskResultCode(task: Pick<MonthlyTask, 'status' | 'completionResult'>): 'OK' | 'NOK' {
  return isTaskResultOk(task) ? 'OK' : 'NOK';
}

export function getTaskNoteCount(task: Pick<MonthlyTask, 'standardScore' | 'targetValue'>): number {
  if (typeof task.standardScore === 'number' && Number.isFinite(task.standardScore) && task.standardScore > 0) {
    return Math.round(task.standardScore);
  }
  if (task.targetValue) {
    const parsed = Number(task.targetValue.trim());
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return 1;
}

export function getResultStatusPatch(nextResult: 'OK' | 'NOK'): {
  completionResult: 'OK' | 'NOK';
  status: MonthlyTaskStatus;
  score: number;
} {
  if (nextResult === 'OK') {
    return { completionResult: 'OK', status: 'Completed', score: 100 };
  }
  return { completionResult: 'NOK', status: 'Planned', score: 0 };
}

export function stripDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const CANONICAL_ALL_STAFF_SET = new Set<string>(
  ALL_STAFF_NAMES.map((name) => stripDiacritics(name))
);

/**
 * Returns true only for rows imported from or created for the sheet named "ALL".
 */
export function isAllSheetTask(task: Pick<MonthlyTask, 'sourceSheet'>): boolean {
  return (task.sourceSheet ?? '').trim().toUpperCase() === 'ALL';
}

/**
 * Returns true when a staff member name is in the canonical ALL sheet staff list.
 */
export function isKnownAllSheetStaffName(name: string): boolean {
  return CANONICAL_ALL_STAFF_SET.has(stripDiacritics(name));
}

/**
 * Filters a staff roster strictly to people present on the ALL sheet:
 * - assigned to at least one ALL-sheet task, OR
 * - matching a real staff name from the ALL sheet, OR
 * - explicitly added as an ALL-sheet staff record (radioId === 'ALL').
 * Never returns internal non-ALL admin placeholder names (e.g. "Lead Administrator")
 * unless that person is actually assigned on the ALL sheet.
 */
export function filterAllSheetStaff<
  T extends { id: string; name: string; radioId?: string; accessRole?: string },
>(staff: T[], allSheetTasks: Pick<MonthlyTask, 'assigneeId'>[]): T[] {
  const assignedIds = new Set<string>();
  for (const t of allSheetTasks) {
    if (t.assigneeId && t.assigneeId !== UNASSIGNED_STAFF_ID) {
      assignedIds.add(t.assigneeId);
    }
  }
  return staff.filter((member) => {
    const norm = stripDiacritics(member.name);
    if (!norm) return false;
    if (assignedIds.has(member.id)) return true;
    if (CANONICAL_ALL_STAFF_SET.has(norm)) return true;
    if ((member.radioId ?? '').trim().toUpperCase() === 'ALL' && member.accessRole !== 'Admin') {
      return true;
    }
    return false;
  });
}

const LEGACY_COMPANY_TOKENS = new Set([
  'movitel s.a',
  'movitel s.a.',
  'movitel',
  'cab operations',
]);

const LEGACY_DEPARTMENT_TOKENS = new Set([
  'cabo branch',
  'filial cabo',
]);

export function hasLegacyBranding(companyName?: string, departmentName?: string): boolean {
  const c = (companyName ?? '').trim().toLowerCase();
  const d = (departmentName ?? '').trim().toLowerCase();
  return LEGACY_COMPANY_TOKENS.has(c) || LEGACY_DEPARTMENT_TOKENS.has(d);
}

export function getCleanCompanyLabel(companyName?: string): string {
  const trimmed = (companyName ?? '').trim();
  if (!trimmed || LEGACY_COMPANY_TOKENS.has(trimmed.toLowerCase())) {
    return 'CAB';
  }
  return trimmed;
}

export function getCleanDepartmentLabel(departmentName?: string): string {
  const trimmed = (departmentName ?? '').trim();
  if (!trimmed || LEGACY_DEPARTMENT_TOKENS.has(trimmed.toLowerCase())) {
    return 'ALL';
  }
  return trimmed;
}

export function getTaskUpdatedMillis(
  task: Pick<MonthlyTask, 'updatedAt' | 'dispatchedAt'>
): number {
  const u = task.updatedAt ? Date.parse(task.updatedAt) : NaN;
  const d = task.dispatchedAt ? Date.parse(task.dispatchedAt) : NaN;
  const uMs = Number.isFinite(u) ? u : 0;
  const dMs = Number.isFinite(d) ? d : 0;
  return Math.max(uMs, dMs);
}

/**
 * Returns true if the task has been modified or dispatched after its initial import/creation.
 */
export function wasTaskUpdated(
  task: Pick<MonthlyTask, 'createdAt' | 'updatedAt' | 'dispatchedAt'>
): boolean {
  if (task.dispatchedAt && Number.isFinite(Date.parse(task.dispatchedAt))) return true;
  if (!task.updatedAt) return false;
  const u = Date.parse(task.updatedAt);
  if (!Number.isFinite(u)) return false;
  if (!task.createdAt) return true;
  const c = Date.parse(task.createdAt);
  if (!Number.isFinite(c)) return true;
  return u - c > 2000;
}

export function formatShortUpdateTime(iso?: string, lang: 'en' | 'pt' = 'en'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = date.toLocaleTimeString(lang === 'pt' ? 'pt-PT' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (isSameDay) {
    return `${lang === 'pt' ? 'Hoje' : 'Today'} ${time}`;
  }
  const day = date.toLocaleDateString(lang === 'pt' ? 'pt-PT' : 'en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${day}, ${time}`;
}
