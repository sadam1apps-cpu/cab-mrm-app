import * as XLSX from 'xlsx';
import type { MonthlyTaskStatus, WeekNumber } from '../types/operations';
import {
  detectSiteExceptionFromStaff,
  isMissingCellToken,
  normalizeJobType,
  normalizeTeamName,
  type SiteExceptionKind,
  stripDiacritics,
} from './allSheetConstants';

export interface ParsedMonthlyTaskDraft {
  rowKey: string;
  rowIndex: number;
  bts: string; // e.g. CAB0170
  title: string; // Stored in MonthlyTask.title (= bts for BTS/JOB ALL sheet)
  job: string; // e.g. Maintenance_BTS, Internal alarm
  category: string; // Stored in MonthlyTask.category (= job)
  teamName: string; // e.g. Mueda, Montepuez, Chiure, Pemba, Namuno, Macomia
  assigneeHint: string; // Real technician name, or '' for site exception
  rawStaffLabel: string; // Exact cell value from STAFF column
  siteException?: SiteExceptionKind;
  notesCount: number; // Numeric weight from Notes column (default 1)
  notesRaw: string; // Raw Notes cell value
  resultCode: 'OK' | 'NOK'; // Exact Result column code
  completionResult: string; // 'OK' | 'NOK'
  unit: string;
  targetValue: string;
  standardScore?: number;
  score?: number;
  note: string; // Operational remark or site exception flag
  status: MonthlyTaskStatus;
  weekOfMonth: WeekNumber;
  dueDate: string;
  staffCode: string;
  evaluationPeriod: string;
  sourceSheet: string;
}

export interface DetectedTechnicianSummary {
  key: string; // diacritic-stripped lowercase key
  name: string;
  primaryTeam: string;
  jobCount: number;
  notesTotal: number;
  okCount: number;
  nokCount: number;
}

export interface ParsedWorkbookSheet {
  sheetName: string;
  isAllSheet: boolean;
  format: 'bts_job_all_sheet' | 'cabo_task_form';
  companyName?: string;
  departmentName?: string;
  evaluationMonth: number;
  evaluationYear: number;
  evaluationPeriod: string;
  totalRows: number;
  uniqueBtsCount: number;
  uniqueComboCount: number;
  duplicateComboRows: number;
  notesTotal: number;
  okCount: number;
  nokCount: number;
  siteExceptionCounts: Record<string, number>;
  teamsDetected: string[];
  jobsDetected: string[];
  technicians: DetectedTechnicianSummary[];
  tasks: ParsedMonthlyTaskDraft[];
  warnings: string[];
}

export interface ParsedMonthlyWorkbook {
  fileName: string;
  companyName: string;
  departmentName: string;
  evaluationMonth: number;
  evaluationYear: number;
  evaluationPeriod: string;
  filenamePeriod?: { month?: number; year?: number };
  hasPeriodMismatch: boolean;
  hasAllSheet: boolean;
  missingAllSheet: boolean;
  isCsvAllFallback?: boolean;
  primarySheetName?: string;
  availableSheetNames: string[];
  skippedSheetNames: string[];
  sheets: ParsedWorkbookSheet[];
  totalTasks: number;
  totalStandardScore: number;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  janeiro: 1,
  feb: 2,
  february: 2,
  fevereiro: 2,
  mar: 3,
  march: 3,
  marco: 3,
  março: 3,
  apr: 4,
  april: 4,
  abril: 4,
  may: 5,
  maio: 5,
  jun: 6,
  june: 6,
  junho: 6,
  jul: 7,
  july: 7,
  julho: 7,
  aug: 8,
  august: 8,
  agosto: 8,
  sep: 9,
  sept: 9,
  september: 9,
  setembro: 9,
  oct: 10,
  october: 10,
  outubro: 10,
  nov: 11,
  november: 11,
  novembro: 11,
  dec: 12,
  december: 12,
  dezembro: 12,
};

function isAllSheetName(name: string): boolean {
  return name.trim().toLowerCase() === 'all';
}

function cleanCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

export function formatPeriodCode(year: number, month: number): string {
  const safeYear = Math.min(2100, Math.max(2000, Math.round(year)));
  const safeMonth = Math.min(12, Math.max(1, Math.round(month)));
  return `${safeYear}-${String(safeMonth).padStart(2, '0')}`;
}

export function computeMonthEndDate(year: number, month: number): string {
  const safeYear = Math.min(2100, Math.max(2000, Math.round(year)));
  const safeMonth = Math.min(12, Math.max(1, Math.round(month)));
  const lastDay = new Date(safeYear, safeMonth, 0).getDate();
  return `${safeYear}-${String(safeMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function inferPeriodFromFilename(fileName: string): { month?: number; year?: number } {
  const lower = fileName.toLowerCase();
  let month: number | undefined;
  let year: number | undefined;

  for (const [token, m] of Object.entries(MONTH_NAMES)) {
    const regex = new RegExp(`(^|[^a-z])${token}([^a-z]|$)`, 'i');
    if (regex.test(lower)) {
      month = m;
      break;
    }
  }

  const yearMatch = lower.match(/(20\d{2})/);
  if (yearMatch) {
    year = Number(yearMatch[1]);
  }

  return { month, year };
}

function parsePositiveCount(raw: string): number {
  const cleaned = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  if (!cleaned) return 1;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(1000, Math.round(n));
}

function parseResultCode(raw: string): 'OK' | 'NOK' {
  const upper = cleanCell(raw).toUpperCase();
  if (
    upper === 'OK' ||
    upper === 'DONE' ||
    upper === 'COMPLETED' ||
    upper === 'CONCLUÍDA' ||
    upper === 'CONCLUIDA' ||
    upper === 'YES' ||
    upper === 'SIM' ||
    upper === '100%'
  ) {
    return 'OK';
  }
  return 'NOK';
}

function readWorkbookSafe(buffer: ArrayBuffer, fileName: string): XLSX.WorkBook {
  const isCsv = /\.csv$/i.test(fileName.trim());
  if (isCsv) {
    const bytes = new Uint8Array(buffer);
    // Decode UTF-8 so accented names like "José João Emílio" never get corrupted
    let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (text.includes('\uFFFD')) {
      text = new TextDecoder('windows-1252', { fatal: false }).decode(bytes);
    }
    // Strip UTF-8 BOM if present
    text = text.replace(/^\uFEFF/, '');
    return XLSX.read(text, { type: 'string', cellDates: false, raw: false });
  }
  return XLSX.read(buffer, { type: 'array', cellDates: false, codepage: 65001 });
}

function buildSheetAggregates(
  sheetName: string,
  format: 'bts_job_all_sheet' | 'cabo_task_form',
  tasks: ParsedMonthlyTaskDraft[],
  evaluationMonth: number,
  evaluationYear: number,
  warnings: string[],
  companyName?: string,
  departmentName?: string
): ParsedWorkbookSheet {
  const uniqueBts = new Set<string>();
  const comboKeys = new Set<string>();
  let duplicateComboRows = 0;
  let notesTotal = 0;
  let okCount = 0;
  let nokCount = 0;
  const siteExceptionCounts: Record<string, number> = {};
  const teamSet = new Set<string>();
  const jobSet = new Set<string>();

  const techMap = new Map<
    string,
    {
      name: string;
      teamCounts: Map<string, number>;
      jobCount: number;
      notesTotal: number;
      okCount: number;
      nokCount: number;
    }
  >();

  for (const t of tasks) {
    uniqueBts.add(t.bts.toUpperCase());
    const combo = `${t.bts.toUpperCase()}::${t.job.toLowerCase()}::${t.teamName.toLowerCase()}::${stripDiacritics(
      t.rawStaffLabel
    )}`;
    if (comboKeys.has(combo)) {
      duplicateComboRows += 1;
    } else {
      comboKeys.add(combo);
    }

    notesTotal += t.notesCount;
    if (t.resultCode === 'OK') okCount += 1;
    else nokCount += 1;

    if (t.teamName) teamSet.add(t.teamName);
    if (t.job) jobSet.add(t.job);

    if (t.siteException) {
      siteExceptionCounts[t.siteException] = (siteExceptionCounts[t.siteException] ?? 0) + 1;
    } else if (t.assigneeHint) {
      const key = stripDiacritics(t.assigneeHint);
      let entry = techMap.get(key);
      if (!entry) {
        entry = {
          name: t.assigneeHint,
          teamCounts: new Map(),
          jobCount: 0,
          notesTotal: 0,
          okCount: 0,
          nokCount: 0,
        };
        techMap.set(key, entry);
      }
      // Prefer accented display version when encountered
      if (/[À-ÿ]/.test(t.assigneeHint) && !/[À-ÿ]/.test(entry.name)) {
        entry.name = t.assigneeHint;
      }
      entry.jobCount += 1;
      entry.notesTotal += t.notesCount;
      if (t.resultCode === 'OK') entry.okCount += 1;
      else entry.nokCount += 1;
      if (t.teamName) {
        entry.teamCounts.set(t.teamName, (entry.teamCounts.get(t.teamName) ?? 0) + 1);
      }
    }
  }

  const technicians: DetectedTechnicianSummary[] = Array.from(techMap.entries())
    .map(([key, e]) => {
      let primaryTeam = '';
      let maxTeamCount = 0;
      for (const [team, count] of e.teamCounts.entries()) {
        if (count > maxTeamCount) {
          primaryTeam = team;
          maxTeamCount = count;
        }
      }
      return {
        key,
        name: e.name,
        primaryTeam,
        jobCount: e.jobCount,
        notesTotal: e.notesTotal,
        okCount: e.okCount,
        nokCount: e.nokCount,
      };
    })
    .sort((a, b) => b.jobCount - a.jobCount || a.name.localeCompare(b.name));

  return {
    sheetName,
    isAllSheet: true,
    format,
    ...(companyName ? { companyName } : {}),
    ...(departmentName ? { departmentName } : {}),
    evaluationMonth,
    evaluationYear,
    evaluationPeriod: formatPeriodCode(evaluationYear, evaluationMonth),
    totalRows: tasks.length,
    uniqueBtsCount: uniqueBts.size,
    uniqueComboCount: comboKeys.size,
    duplicateComboRows,
    notesTotal,
    okCount,
    nokCount,
    siteExceptionCounts,
    teamsDetected: Array.from(teamSet),
    jobsDetected: Array.from(jobSet),
    technicians,
    tasks,
    warnings,
  };
}

function parseBtsJobAllSheet(
  sheetName: string,
  grid: string[][],
  headerRowIdx: number,
  fallbackMonth: number,
  fallbackYear: number
): ParsedWorkbookSheet {
  const warnings: string[] = [];
  const hdr = grid[headerRowIdx];
  const findCol = (re: RegExp) => hdr.findIndex((c) => re.test(c.trim()));

  const btsCol = findCol(/^(bts|site|site\s*id|c[oó]digo\s*site)$/i);
  const jobCol = findCol(/^(job|task|work|trabalho|tarefa|activity|atividade)$/i);
  const teamCol = findCol(/^(team|location|zone|district|equipa|localiza[cç][aã]o|local|zona|distrito)$/i);
  const staffCol = findCol(/^(staff|staff\s*name|technician|tech|assignee|t[eé]cnico|colaborador|respons[aá]vel)$/i);
  const notesCol = findCol(/^(notes?|qty|count|peso|notas?|qtd)$/i);
  const resultCol = findCol(/^(result|results?|status|estado|resultado)$/i);
  const remarkCol = findCol(/^(remark|remarks|reason|motivo|comment|obs)$/i);

  const evaluationPeriod = formatPeriodCode(fallbackYear, fallbackMonth);
  const tasks: ParsedMonthlyTaskDraft[] = [];

  for (let r = headerRowIdx + 1; r < grid.length; r += 1) {
    const row = grid[r];
    if (row.every((c) => !c)) continue;

    const rawBts = btsCol >= 0 ? cleanCell(row[btsCol]) : '';
    const rawJob = jobCol >= 0 ? cleanCell(row[jobCol]) : '';
    if (!rawBts && !rawJob) continue;
    // Skip summary/total footer rows
    if (/^(total|sub-?total|grand\s*total)$/i.test(rawBts)) continue;
    if (!rawBts) continue;

    const bts = rawBts.toUpperCase();
    const job = normalizeJobType(rawJob || 'Maintenance_BTS');
    const rawTeam = teamCol >= 0 ? cleanCell(row[teamCol]) : '';
    const teamName = normalizeTeamName(rawTeam);

    const rawStaff = staffCol >= 0 ? cleanCell(row[staffCol]) : '';
    const siteException = detectSiteExceptionFromStaff(rawStaff);
    const assigneeHint = siteException ? '' : rawStaff;

    const notesRaw = notesCol >= 0 ? cleanCell(row[notesCol]) : '1';
    const notesCount = parsePositiveCount(notesRaw);
    const isTextNote =
      Boolean(notesRaw) && !isMissingCellToken(notesRaw) && !/^\d+([.,]\d+)?$/.test(notesRaw);

    const rawResult = resultCol >= 0 ? cleanCell(row[resultCol]) : 'NOK';
    const resultCode = parseResultCode(rawResult);
    const status: MonthlyTaskStatus = resultCode === 'OK' ? 'Completed' : 'Planned';
    const score = resultCode === 'OK' ? 100 : 0;

    const rawRemark = remarkCol >= 0 ? cleanCell(row[remarkCol]) : '';
    const noteParts = [
      siteException ?? '',
      !teamName && rawTeam ? `Team: ${rawTeam}` : '',
      isTextNote ? notesRaw : '',
      rawRemark,
    ].filter(Boolean);
    const note = Array.from(new Set(noteParts)).join(' · ');

    const weekOfMonth: WeekNumber = 1;

    tasks.push({
      rowKey: `${sheetName}::${r}::${bts}::${job.toLowerCase()}`,
      rowIndex: r + 1,
      bts,
      title: bts,
      job,
      category: job,
      teamName,
      assigneeHint,
      rawStaffLabel: rawStaff || '#N/A',
      ...(siteException ? { siteException } : {}),
      notesCount,
      notesRaw: notesRaw || '1',
      resultCode,
      completionResult: resultCode,
      unit: 'job',
      targetValue: String(notesCount),
      standardScore: notesCount,
      score,
      note,
      status,
      weekOfMonth,
      dueDate: computeMonthEndDate(fallbackYear, fallbackMonth),
      staffCode: '',
      evaluationPeriod,
      sourceSheet: sheetName,
    });
  }

  return buildSheetAggregates(
    sheetName,
    'bts_job_all_sheet',
    tasks,
    fallbackMonth,
    fallbackYear,
    warnings,
    '',
    ''
  );
}

/**
 * Collapses repeated (BTS, JOB, TEAM, STAFF, Result) rows into single grouped rows
 * while summing Notes counts so total Notes weight stays identical (e.g., 972 -> 847 rows, sum = 972).
 */
export function groupRepeatedBtsJobDrafts(
  drafts: ParsedMonthlyTaskDraft[]
): ParsedMonthlyTaskDraft[] {
  const map = new Map<string, ParsedMonthlyTaskDraft>();
  for (const d of drafts) {
    const key = [
      d.bts.toUpperCase(),
      d.job.toLowerCase(),
      d.teamName.toLowerCase(),
      stripDiacritics(d.rawStaffLabel),
      d.resultCode,
    ].join('::');
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...d });
    } else {
      const nextCount = Math.min(1000, existing.notesCount + d.notesCount);
      existing.notesCount = nextCount;
      existing.notesRaw = String(nextCount);
      existing.targetValue = String(nextCount);
      existing.standardScore = nextCount;
      if (d.note && !existing.note.includes(d.note)) {
        existing.note = [existing.note, d.note].filter(Boolean).join(' · ');
      }
    }
  }
  return Array.from(map.values());
}

export function parseMonthlyWorkbookBuffer(
  buffer: ArrayBuffer,
  fileName: string
): ParsedMonthlyWorkbook {
  const workbook = readWorkbookSafe(buffer, fileName);
  const now = new Date();
  const inferredFromName = inferPeriodFromFilename(fileName);
  const fallbackMonth = inferredFromName.month ?? now.getMonth() + 1;
  const fallbackYear = inferredFromName.year ?? now.getFullYear();

  const availableSheetNames = [...workbook.SheetNames];
  const matchedAllSheetName = availableSheetNames.find((name) => isAllSheetName(name));
  const isSingleCsvExport =
    !matchedAllSheetName && availableSheetNames.length === 1 && /\.csv$/i.test(fileName.trim());

  if (!matchedAllSheetName && !isSingleCsvExport) {
    return {
      fileName,
      companyName: '',
      departmentName: '',
      evaluationMonth: fallbackMonth,
      evaluationYear: fallbackYear,
      evaluationPeriod: formatPeriodCode(fallbackYear, fallbackMonth),
      ...(inferredFromName.month || inferredFromName.year
        ? { filenamePeriod: inferredFromName }
        : {}),
      hasPeriodMismatch: false,
      hasAllSheet: false,
      missingAllSheet: true,
      availableSheetNames,
      skippedSheetNames: availableSheetNames,
      sheets: [],
      totalTasks: 0,
      totalStandardScore: 0,
    };
  }

  const targetSheetName = matchedAllSheetName ?? availableSheetNames[0];
  const skippedSheetNames = availableSheetNames.filter((name) => name !== targetSheetName);
  const ws = workbook.Sheets[targetSheetName];
  const parsedSheets: ParsedWorkbookSheet[] = [];

  if (ws) {
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
      raw: false,
    });

    const grid = rawRows.map((row) => (Array.isArray(row) ? row.map(cleanCell) : []));
    const canonicalName = isSingleCsvExport ? 'ALL' : targetSheetName;

    // Locate the BTS / JOB / TEAM / STAFF / Notes / Result header row
    let btsHeaderIdx = -1;
    for (let r = 0; r < Math.min(grid.length, 20); r += 1) {
      const row = grid[r];
      const hasBts = row.some((c) => /^(bts|site|site\s*id)$/i.test(c.trim()));
      const hasJob = row.some((c) => /^(job|task|work|trabalho|tarefa)$/i.test(c.trim()));
      if (hasBts && hasJob) {
        btsHeaderIdx = r;
        break;
      }
    }

    if (btsHeaderIdx !== -1) {
      parsedSheets.push(
        parseBtsJobAllSheet(canonicalName, grid, btsHeaderIdx, fallbackMonth, fallbackYear)
      );
    } else {
      parsedSheets.push(
        buildSheetAggregates(
          canonicalName,
          'bts_job_all_sheet',
          [],
          fallbackMonth,
          fallbackYear,
          [
            `Expected columns BTS, JOB, TEAM, STAFF, Notes, Result in sheet "${canonicalName}".`,
          ]
        )
      );
    }
  }

  const primarySheet = parsedSheets[0];
  const hasAllSheet = Boolean(primarySheet && primarySheet.tasks.length > 0);
  const evaluationMonth = primarySheet?.evaluationMonth ?? fallbackMonth;
  const evaluationYear = primarySheet?.evaluationYear ?? fallbackYear;
  const evaluationPeriod = formatPeriodCode(evaluationYear, evaluationMonth);
  const totalTasks = primarySheet?.tasks.length ?? 0;
  const totalStandardScore = primarySheet?.notesTotal ?? 0;

  return {
    fileName,
    companyName: primarySheet?.companyName ?? '',
    departmentName: primarySheet?.departmentName ?? '',
    evaluationMonth,
    evaluationYear,
    evaluationPeriod,
    ...(inferredFromName.month || inferredFromName.year ? { filenamePeriod: inferredFromName } : {}),
    hasPeriodMismatch: false,
    hasAllSheet,
    missingAllSheet: false,
    ...(isSingleCsvExport ? { isCsvAllFallback: true } : {}),
    ...(primarySheet ? { primarySheetName: primarySheet.sheetName } : {}),
    availableSheetNames,
    skippedSheetNames,
    sheets: parsedSheets,
    totalTasks,
    totalStandardScore,
  };
}

export function normalizeSpreadsheetShareUrl(rawUrl: string): {
  fetchUrl: string;
  suggestedFileName: string;
} {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('INVALID_URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('INVALID_URL');
  }

  if (parsed.hostname.includes('docs.google.com') && parsed.pathname.includes('/spreadsheets/d/')) {
    const idMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      return {
        fetchUrl: `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=xlsx`,
        suggestedFileName: `google-sheet-${idMatch[1].slice(0, 8)}.xlsx`,
      };
    }
  }

  if (
    (parsed.hostname.includes('sharepoint.com') || parsed.hostname.includes('onedrive.live.com')) &&
    !parsed.searchParams.has('download')
  ) {
    parsed.searchParams.set('download', '1');
  }

  const pathSeg = parsed.pathname.split('/').filter(Boolean).pop() || 'monthly-plan.xlsx';
  const suggestedFileName = /\.(xlsx|xls|xlsm|csv)$/i.test(pathSeg)
    ? pathSeg
    : 'shared-monthly-plan.xlsx';

  return {
    fetchUrl: parsed.toString(),
    suggestedFileName,
  };
}

export async function fetchSpreadsheetFromUrl(
  rawUrl: string
): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const { fetchUrl, suggestedFileName } = normalizeSpreadsheetShareUrl(rawUrl);

  let response: Response;
  try {
    response = await fetch(fetchUrl, { method: 'GET' });
  } catch {
    throw new Error('CORS_OR_NETWORK');
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('ACCESS_DENIED');
    }
    throw new Error(`HTTP_${response.status}`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const buffer = await response.arrayBuffer();

  if (contentType.includes('text/html')) {
    throw new Error('PRIVATE_OR_HTML');
  }

  const headBytes = new Uint8Array(buffer.slice(0, 32));
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(headBytes)
    .trim()
    .toLowerCase();
  if (headText.startsWith('<!doctype html') || headText.startsWith('<html')) {
    throw new Error('PRIVATE_OR_HTML');
  }

  return { buffer, fileName: suggestedFileName };
}
