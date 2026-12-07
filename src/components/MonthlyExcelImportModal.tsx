import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Link2,
  Loader2,
  Search,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  CompanyProfile,
  MonthlyTask,
  StaffMember,
} from '../types/operations';
import { useLanguage } from '../i18n/LanguageContext';
import {
  UNASSIGNED_STAFF_ID,
  formatJobDisplayLabel,
  getResultStatusPatch,
  getTaskSiteException,
  stripDiacritics,
} from '../utils/allSheetConstants';
import {
  type ParsedMonthlyTaskDraft,
  type ParsedMonthlyWorkbook,
  computeMonthEndDate,
  fetchSpreadsheetFromUrl,
  formatPeriodCode,
  groupRepeatedBtsJobDrafts,
  parseMonthlyWorkbookBuffer,
} from '../utils/monthlyExcelParser';
import { getMonthlyTaskPeriod } from '../utils/taskScoring';
import { PaginationControls } from './PaginationControls';

export interface MonthlyImportPayload {
  createdStaff: StaffMember[];
  createdTasks: MonthlyTask[];
  updatedTasks: { id: string; patch: Partial<MonthlyTask> }[];
  replaceAllData?: boolean;
  reusedStaffIds?: string[];
  companyProfileUpdate?: Partial<CompanyProfile>;
  uploadMeta?: {
    fileName: string;
    period: string;
    importMode: 'replace_all' | 'update' | 'add_new';
  };
}

interface MonthlyExcelImportModalProps {
  isOpen: boolean;
  staff: StaffMember[];
  existingTasks: MonthlyTask[];
  companyProfile: CompanyProfile;
  onImport: (
    payload: MonthlyImportPayload
  ) => Promise<{ ok: boolean; error?: string; queuedOffline?: boolean }>;
  onClose: () => void;
}

type RepeatRowMode = 'keep' | 'group';
type ExistingConflictMode = 'replace_all' | 'update' | 'add_new';
type PreviewResultFilter = 'all' | 'NOK' | 'OK' | 'exceptions';

interface TechMappingEntry {
  mode: string; // '__create__' | '__unassigned__' | existing staff.id
  phone: string;
}

const ATTACHED_ALL_SHEET_URL = '/assets/aistudio/import123_-_ALL_c409a9e5.csv';
const ATTACHED_ALL_SHEET_FILENAME = 'import123 - ALL.csv';

const MONTH_OPTIONS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_OPTIONS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const MonthlyExcelImportModal: React.FC<MonthlyExcelImportModalProps> = ({
  isOpen,
  staff,
  existingTasks,
  onImport,
  onClose,
}) => {
  const { lang, tr } = useLanguage();
  const isPt = lang === 'pt';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [sourceUrl, setSourceUrl] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedMonthlyWorkbook | null>(null);

  // Import controls
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [repeatMode, setRepeatMode] = useState<RepeatRowMode>('keep');
  const [conflictMode, setConflictMode] = useState<ExistingConflictMode>('replace_all');

  // Technician mapping
  const [showTechMapping, setShowTechMapping] = useState(false);
  const [techMappings, setTechMappings] = useState<Record<string, TechMappingEntry>>({});

  // Per-row quick overrides in preview
  const [resultOverrides, setResultOverrides] = useState<Record<string, 'OK' | 'NOK'>>({});

  // Paginated preview filters
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewTeam, setPreviewTeam] = useState<'All' | string>('All');
  const [previewJob, setPreviewJob] = useState<'All' | string>('All');
  const [previewResult, setPreviewResult] = useState<PreviewResultFilter>('all');
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState(20);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  const resetPreviewState = () => {
    setParsed(null);
    setSourceError(null);
    setSubmitError(null);
    setTechMappings({});
    setShowTechMapping(false);
    setResultOverrides({});
    setPreviewSearch('');
    setPreviewTeam('All');
    setPreviewJob('All');
    setPreviewResult('all');
    setPreviewPage(1);
  };

  const applyParsedWorkbook = (wb: ParsedMonthlyWorkbook) => {
    setParsed(wb);
    setSourceError(null);
    setSubmitError(null);
    setSelectedMonth(wb.evaluationMonth);
    setSelectedYear(wb.evaluationYear);
    setRepeatMode('keep');
    setConflictMode('replace_all');
    setResultOverrides({});
    setPreviewSearch('');
    setPreviewTeam('All');
    setPreviewJob('All');
    setPreviewResult('all');
    setPreviewPage(1);

    const sheet = wb.sheets[0];
    if (sheet && sheet.technicians.length > 0) {
      const staffByNormName = new Map<string, StaffMember>();
      for (const s of staff) {
        staffByNormName.set(stripDiacritics(s.name), s);
      }
      const nextMap: Record<string, TechMappingEntry> = {};
      for (const tech of sheet.technicians) {
        const matched = staffByNormName.get(tech.key);
        nextMap[tech.key] = {
          mode: matched ? matched.id : '__create__',
          phone: matched?.phone ?? '',
        };
      }
      setTechMappings(nextMap);
    } else {
      setTechMappings({});
    }
  };

  const handleBuffer = (buffer: ArrayBuffer, fileName: string) => {
    try {
      const wb = parseMonthlyWorkbookBuffer(buffer, fileName);
      applyParsedWorkbook(wb);
    } catch {
      setSourceError(
        tr(
          'Could not read this file. Upload a valid .xlsx, .xls, .xlsm, or .csv spreadsheet containing the ALL sheet.',
          'Não foi possível ler este ficheiro. Carregue uma folha .xlsx, .xls, .xlsm ou .csv válida com o separador ALL.'
        )
      );
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setLoadingSource(true);
    setSourceError(null);
    try {
      const buffer = await file.arrayBuffer();
      handleBuffer(buffer, file.name);
    } catch {
      setSourceError(
        tr('Unable to read the selected file.', 'Não foi possível ler o ficheiro selecionado.')
      );
    } finally {
      setLoadingSource(false);
    }
  };

  const handleLoadFromUrl = async () => {
    const trimmed = sourceUrl.trim();
    if (!trimmed) return;
    setLoadingSource(true);
    setSourceError(null);
    try {
      const { buffer, fileName } = await fetchSpreadsheetFromUrl(trimmed);
      handleBuffer(buffer, fileName);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_URL') {
        setSourceError(
          tr('Enter a valid http(s) spreadsheet link.', 'Introduza um link http(s) válido.')
        );
      } else if (code === 'ACCESS_DENIED' || code === 'PRIVATE_OR_HTML') {
        setSourceError(
          tr(
            'This link requires sign-in or returned a web page. Set sharing to "Anyone with link" or download the file and upload it.',
            'Este link exige autenticação ou devolveu uma página web. Partilhe como público ou transfira e carregue o ficheiro.'
          )
        );
      } else {
        setSourceError(
          tr(
            'Could not download from that link (network or CORS restriction). Download the Excel file and upload it below.',
            'Não foi possível transferir a partir desse link (rede ou CORS). Transfira o ficheiro Excel e carregue-o abaixo.'
          )
        );
      }
    } finally {
      setLoadingSource(false);
    }
  };

  const handleLoadAttachedSample = async () => {
    setLoadingSource(true);
    setSourceError(null);
    try {
      const res = await fetch(ATTACHED_ALL_SHEET_URL, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const buffer = await res.arrayBuffer();
      handleBuffer(buffer, ATTACHED_ALL_SHEET_FILENAME);
    } catch {
      setSourceError(
        tr(
          'Could not load the attached ALL sheet file. Upload your file manually.',
          'Não foi possível carregar a folha ALL anexa. Carregue o ficheiro manualmente.'
        )
      );
    } finally {
      setLoadingSource(false);
    }
  };

  const primarySheet = parsed?.sheets[0] ?? null;

  const workingDrafts = useMemo<ParsedMonthlyTaskDraft[]>(() => {
    if (!primarySheet || primarySheet.tasks.length === 0) return [];
    const base =
      repeatMode === 'group'
        ? groupRepeatedBtsJobDrafts(primarySheet.tasks)
        : primarySheet.tasks;
    return base;
  }, [primarySheet, repeatMode]);

  const effectiveResult = (d: ParsedMonthlyTaskDraft): 'OK' | 'NOK' =>
    resultOverrides[d.rowKey] ?? d.resultCode;

  const summaryStats = useMemo(() => {
    let ok = 0;
    let nok = 0;
    let notesSum = 0;
    let exceptions = 0;
    for (const d of workingDrafts) {
      const res = resultOverrides[d.rowKey] ?? d.resultCode;
      if (res === 'OK') ok += 1;
      else nok += 1;
      notesSum += d.notesCount;
      if (d.siteException) exceptions += 1;
    }
    return {
      rows: workingDrafts.length,
      ok,
      nok,
      notesSum,
      exceptions,
    };
  }, [workingDrafts, resultOverrides]);

  const newTechsToCreateCount = useMemo(() => {
    if (!primarySheet) return 0;
    return primarySheet.technicians.filter((t) => {
      const entry = techMappings[t.key];
      return !entry || entry.mode === '__create__';
    }).length;
  }, [primarySheet, techMappings]);

  const filteredPreview = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    return workingDrafts.filter((d) => {
      if (previewTeam !== 'All') {
        if (previewTeam === '__missing__') {
          if (d.teamName) return false;
        } else if (d.teamName !== previewTeam) {
          return false;
        }
      }
      if (previewJob !== 'All' && d.job !== previewJob) return false;
      const res = resultOverrides[d.rowKey] ?? d.resultCode;
      if (previewResult === 'OK' && res !== 'OK') return false;
      if (previewResult === 'NOK' && res !== 'NOK') return false;
      if (previewResult === 'exceptions' && !d.siteException) return false;
      if (!q) return true;
      return (
        d.bts.toLowerCase().includes(q) ||
        d.job.toLowerCase().includes(q) ||
        d.teamName.toLowerCase().includes(q) ||
        d.rawStaffLabel.toLowerCase().includes(q) ||
        d.note.toLowerCase().includes(q)
      );
    });
  }, [workingDrafts, previewTeam, previewJob, previewResult, previewSearch, resultOverrides]);

  const totalPreviewPages = Math.max(1, Math.ceil(filteredPreview.length / previewPageSize));
  const safePreviewPage = Math.min(previewPage, totalPreviewPages);
  const paginatedPreview = useMemo(() => {
    const start = (safePreviewPage - 1) * previewPageSize;
    return filteredPreview.slice(start, start + previewPageSize);
  }, [filteredPreview, safePreviewPage, previewPageSize]);

  const periodCode = formatPeriodCode(selectedYear, selectedMonth);

  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const handleConfirmImport = async () => {
    if (!parsed || !primarySheet || workingDrafts.length === 0) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const ts = Date.now().toString(36);
      const createdStaff: StaffMember[] = [];
      const resolvedStaffIdByKey = new Map<string, string>();

      const reusedStaffIds: string[] = [];
      primarySheet.technicians.forEach((tech, idx) => {
        const mapping = techMappings[tech.key];
        const mode = mapping?.mode ?? '__create__';
        if (mode === '__unassigned__') {
          resolvedStaffIdByKey.set(tech.key, UNASSIGNED_STAFF_ID);
          return;
        }
        if (mode !== '__create__' && staffById.has(mode)) {
          resolvedStaffIdByKey.set(tech.key, mode);
          reusedStaffIds.push(mode);
          return;
        }
        const newId = `st-${ts}-${idx + 1}`;
        const locationLabel = tech.primaryTeam || '';
        const phoneClean = mapping?.phone?.trim() || '';
        createdStaff.push({
          id: newId,
          name: tech.name,
          role: 'Field Staff',
          specialty: locationLabel || '—',
          shift: 'Day',
          phoneExt: '—',
          ...(phoneClean ? { phone: phoneClean } : {}),
          radioId: 'ALL',
          availability: 'On Shift',
          accessRole: 'Operator',
        });
        resolvedStaffIdByKey.set(tech.key, newId);
      });

      // Build occurrence-indexed lookup of existing tasks in the target period
      // so identical (BTS, JOB, assigneeId) rows (e.g. 7 External alarms on CAB0326) map 1-to-1
      const existingBuckets = new Map<string, MonthlyTask[]>();
      if (conflictMode === 'update') {
        for (const t of existingTasks) {
          if (getMonthlyTaskPeriod(t) !== periodCode) continue;
          const baseKey = `${periodCode}::${t.title.trim().toUpperCase()}::${t.category
            .trim()
            .toLowerCase()}::${t.assigneeId || UNASSIGNED_STAFF_ID}`;
          const list = existingBuckets.get(baseKey);
          if (list) list.push(t);
          else existingBuckets.set(baseKey, [t]);
        }
      }

      const incomingOccurrenceCounter = new Map<string, number>();
      const createdTasks: MonthlyTask[] = [];
      const updatedTasks: { id: string; patch: Partial<MonthlyTask> }[] = [];
      const safeRef = parsed.fileName.slice(0, 80);

      workingDrafts.forEach((draft, idx) => {
        const assigneeId = draft.siteException
          ? UNASSIGNED_STAFF_ID
          : draft.assigneeHint
            ? (resolvedStaffIdByKey.get(stripDiacritics(draft.assigneeHint)) ?? UNASSIGNED_STAFF_ID)
            : UNASSIGNED_STAFF_ID;

        const resCode = effectiveResult(draft);
        const statusPatch = getResultStatusPatch(resCode);
        const dueDate = computeMonthEndDate(selectedYear, selectedMonth);
        const reasonText = draft.note.trim() || (draft.siteException ?? '');

        const baseKey = `${periodCode}::${draft.bts.toUpperCase()}::${draft.job.toLowerCase()}::${assigneeId}`;
        const occIdx = incomingOccurrenceCounter.get(baseKey) ?? 0;
        incomingOccurrenceCounter.set(baseKey, occIdx + 1);

        const bucket = existingBuckets.get(baseKey);
        const matchedExisting =
          conflictMode === 'update' && bucket && occIdx < bucket.length ? bucket[occIdx] : null;

        if (matchedExisting) {
          updatedTasks.push({
            id: matchedExisting.id,
            patch: {
              title: draft.bts,
              category: draft.job,
              teamName: draft.teamName,
              assigneeId,
              unit: 'job',
              targetValue: String(draft.notesCount),
              standardScore: draft.notesCount,
              completionResult: statusPatch.completionResult,
              status: statusPatch.status,
              score: statusPatch.score,
              weekOfMonth: 1,
              dueDate,
              evaluationPeriod: periodCode,
              sourceSheet: 'ALL',
              reason: reasonText,
              evidenceTitle: `${draft.job} — ${draft.bts}`.slice(0, 120),
              evidenceSummary: (reasonText || `Imported from ALL sheet (${periodCode})`).slice(
                0,
                240
              ),
              evidenceReference: safeRef,
            },
          });
        } else {
          createdTasks.push({
            id: `mt-${ts}-${idx + 1}`,
            title: draft.bts,
            category: draft.job,
            teamName: draft.teamName,
            assigneeId,
            weekOfMonth: 1,
            dueDate,
            status: statusPatch.status,
            completionResult: statusPatch.completionResult,
            score: statusPatch.score,
            unit: 'job',
            targetValue: String(draft.notesCount),
            standardScore: draft.notesCount,
            evaluationPeriod: periodCode,
            sourceSheet: 'ALL',
            ...(reasonText ? { reason: reasonText } : {}),
            evidenceTitle: `${draft.job} — ${draft.bts}`.slice(0, 120),
            evidenceSummary: (reasonText || `Imported from ALL sheet (${periodCode})`).slice(
              0,
              240
            ),
            evidenceReference: safeRef,
          });
        }
      });

      const res = await onImport({
        createdStaff,
        createdTasks,
        updatedTasks,
        replaceAllData: conflictMode === 'replace_all',
        reusedStaffIds,
        uploadMeta: {
          fileName: parsed.fileName,
          period: periodCode,
          importMode: conflictMode,
        },
      });

      if (!res.ok) {
        setSubmitError(
          res.error ||
            tr(
              'Import failed. Please check your connection and try again.',
              'Falha na importação. Verifique a ligação e tente novamente.'
            )
        );
        return;
      }

      resetPreviewState();
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : tr('Unexpected error during import.', 'Erro inesperado durante a importação.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const monthNames = isPt ? MONTH_OPTIONS_PT : MONTH_OPTIONS_EN;
  const currentYear = new Date().getFullYear();
  const yearOptions = [currentYear - 1, currentYear, currentYear + 1, currentYear + 2];
  const hasMissingTeamRows = workingDrafts.some((d) => !d.teamName);
  const existingPeriodCount = existingTasks.filter(
    (t) => getMonthlyTaskPeriod(t) === periodCode
  ).length;
  const existingExceptionPreview = primarySheet
    ? Object.entries(primarySheet.siteExceptionCounts)
    : [];
  // Keep reference to helper clean
  void getTaskSiteException;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-all-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet className="w-4 h-4 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h2
                id="import-all-modal-title"
                className="text-sm font-semibold text-slate-900 truncate"
              >
                {tr('Import Monthly ALL Sheet', 'Importar Folha Mensal ALL')}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {tr(
                  'Reads only the ALL tab · BTS, JOB, TEAM (Location), STAFF (Name), Notes, Result',
                  'Lê apenas o separador ALL · BTS, JOB, TEAM (Localização), STAFF (Nome), Notes, Result'
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {parsed && (
              <button
                type="button"
                disabled={submitting}
                onClick={resetPreviewState}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded whitespace-nowrap shrink-0"
              >
                {tr('Change File', 'Trocar Ficheiro')}
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label={tr('Close import dialog', 'Fechar importação')}
              className="p-1.5 text-slate-400 hover:text-slate-900 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {!parsed ? (
            <div className="space-y-4">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  void handleFileSelected(file);
                }}
                className={`border-2 border-dashed rounded-lg p-6 sm:p-8 text-center transition-colors ${
                  isDragging
                    ? 'border-blue-700 bg-blue-50/40'
                    : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.xlsm,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileSelected(f);
                  }}
                />
                <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2.5" />
                <p className="text-sm font-medium text-slate-900">
                  {tr(
                    'Drop your monthly Excel or CSV file here',
                    'Arraste o ficheiro Excel ou CSV mensal para aqui'
                  )}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {tr(
                    'Supports .xlsx, .xls, .xlsm, and single-sheet .csv exports. Multi-sheet workbooks import strictly from the ALL tab.',
                    'Suporta .xlsx, .xls, .xlsm e exportações .csv. Livros com várias folhas importam apenas o separador ALL.'
                  )}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={loadingSource}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap shrink-0"
                  >
                    {loadingSource ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{tr('Select File', 'Selecionar Ficheiro')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={loadingSource}
                    onClick={() => void handleLoadAttachedSample()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-60 rounded-md whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
                    <span>{tr('Load attached ALL sheet', 'Carregar folha ALL anexa')}</span>
                  </button>
                </div>
              </div>

              {/* Spreadsheet Link Input */}
              <div className="border border-slate-200 rounded-lg p-3.5 bg-white space-y-2">
                <label
                  htmlFor="sheet-share-url"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
                >
                  <Link2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>{tr('Or load from Spreadsheet Link', 'Ou carregar de link de folha')}</span>
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="sheet-share-url"
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="flex-1 min-h-[36px] px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-700"
                  />
                  <button
                    type="button"
                    disabled={loadingSource || !sourceUrl.trim()}
                    onClick={() => void handleLoadFromUrl()}
                    className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
                  >
                    {loadingSource
                      ? tr('Loading...', 'A carregar...')
                      : tr('Load Link', 'Carregar Link')}
                  </button>
                </div>
              </div>

              {sourceError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{sourceError}</span>
                </div>
              )}
            </div>
          ) : parsed.missingAllSheet ? (
            <div
              role="alert"
              className="border border-red-200 bg-red-50 rounded-lg p-4 space-y-2 text-xs text-red-800"
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {tr(
                    'Sheet named "ALL" was not found in this workbook.',
                    'Separador com nome "ALL" não encontrado neste ficheiro.'
                  )}
                </span>
              </div>
              <p>
                {tr(
                  'Monthly imports pull data strictly from the sheet named ALL. Rename your consolidated sheet to ALL (or export it as a single .csv file) and upload again.',
                  'A importação mensal lê apenas o separador ALL. Renomeie a folha consolidada para ALL (ou exporte em .csv) e carregue novamente.'
                )}
              </p>
              {parsed.availableSheetNames.length > 0 && (
                <p className="font-mono text-[11px] text-red-700">
                  {tr('Sheets found:', 'Separadores encontrados:')}{' '}
                  {parsed.availableSheetNames.join(', ')}
                </p>
              )}
            </div>
          ) : !primarySheet || primarySheet.tasks.length === 0 ? (
            <div
              role="alert"
              className="border border-amber-200 bg-amber-50 rounded-lg p-4 space-y-1.5 text-xs text-amber-900"
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {tr(
                    'No job rows found in the ALL sheet.',
                    'Nenhuma linha de trabalho encontrada na folha ALL.'
                  )}
                </span>
              </div>
              <p>
                {primarySheet?.warnings[0] ||
                  tr(
                    'Verify the header row contains columns: BTS, JOB, TEAM, STAFF, Notes, Result.',
                    'Verifique se o cabeçalho contém as colunas: BTS, JOB, TEAM, STAFF, Notes, Result.'
                  )}
              </p>
            </div>
          ) : (
            <>
              {/* Compact Summary Strip */}
              <div className="border border-slate-200 rounded-lg bg-slate-50/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-700 font-mono tabular-nums">
                  <span className="font-sans font-semibold text-slate-900">
                    {tr('Sheet:', 'Folha:')} {primarySheet.sheetName}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {summaryStats.rows} {tr('rows', 'linhas')}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {primarySheet.uniqueBtsCount} BTS
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {primarySheet.jobsDetected.length} {tr('jobs', 'trabalhos')}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {primarySheet.teamsDetected.length} {tr('locations', 'locais')}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {primarySheet.technicians.length} {tr('staff', 'colaboradores')}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    <strong className="text-emerald-700">{summaryStats.ok} OK</strong> /{' '}
                    <strong className="text-amber-700">{summaryStats.nok} NOK</strong>
                  </span>
                  {summaryStats.exceptions > 0 && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">
                        {summaryStats.exceptions} {tr('exceptions', 'exceções')}
                      </span>
                    </>
                  )}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate max-w-full">
                  {parsed.fileName}
                  {parsed.skippedSheetNames.length > 0 && (
                    <span className="ml-2 text-slate-400">
                      ({parsed.skippedSheetNames.length}{' '}
                      {tr('other tabs ignored', 'outros separadores ignorados')})
                    </span>
                  )}
                </div>
              </div>

              {/* 3 Compact Import Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="border border-slate-200 rounded-md p-2.5 bg-white">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {tr('Period (Month / Year)', 'Período (Mês / Ano)')}
                  </label>
                  <div className="grid grid-cols-5 gap-1.5">
                    <select
                      aria-label={tr('Import month', 'Mês de importação')}
                      value={selectedMonth}
                      onChange={(e) => setSelectedMonth(Number(e.target.value))}
                      className="col-span-3 min-h-[32px] px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-blue-700"
                    >
                      {monthNames.map((name, i) => (
                        <option key={name} value={i + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={tr('Import year', 'Ano de importação')}
                      value={selectedYear}
                      onChange={(e) => setSelectedYear(Number(e.target.value))}
                      className="col-span-2 min-h-[32px] px-1.5 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-blue-700"
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md p-2.5 bg-white">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {tr('Repeat BTS+JOB Rows', 'Linhas BTS+JOB Repetidas')}
                  </label>
                  <select
                    aria-label={tr('Repeat row handling', 'Tratamento de linhas repetidas')}
                    value={repeatMode}
                    onChange={(e) => {
                      setRepeatMode(e.target.value as RepeatRowMode);
                      setPreviewPage(1);
                    }}
                    className="w-full min-h-[32px] px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-blue-700"
                  >
                    <option value="keep">
                      {tr(
                        `Keep all ${primarySheet.totalRows} rows`,
                        `Manter todas as ${primarySheet.totalRows} linhas`
                      )}
                    </option>
                    {primarySheet.duplicateComboRows > 0 && (
                      <option value="group">
                        {tr(
                          `Group & sum Notes (${primarySheet.uniqueComboCount} rows)`,
                          `Agrupar e somar Notes (${primarySheet.uniqueComboCount} linhas)`
                        )}
                      </option>
                    )}
                  </select>
                </div>

                <div className="border border-slate-200 rounded-md p-2.5 bg-white">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {tr('Existing Data', 'Dados Existentes')}
                    {existingPeriodCount > 0 && (
                      <span className="ml-1 font-mono text-slate-400">({existingPeriodCount})</span>
                    )}
                  </label>
                  <select
                    aria-label={tr('Existing task handling', 'Tratamento de dados existentes')}
                    value={conflictMode}
                    onChange={(e) => setConflictMode(e.target.value as ExistingConflictMode)}
                    className="w-full min-h-[32px] px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-blue-700"
                  >
                    <option value="replace_all">
                      {tr('Replace all with ALL sheet', 'Substituir tudo pela folha ALL')}
                    </option>
                    <option value="update">
                      {tr('Update matching', 'Atualizar correspondentes')}
                    </option>
                    <option value="add_new">
                      {tr('Add all as new', 'Adicionar todas como novas')}
                    </option>
                  </select>
                </div>
              </div>

              {/* Collapsible Technician Roster Mapping */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => setShowTechMapping((v) => !v)}
                  className="w-full px-3.5 py-2.5 bg-slate-50/70 hover:bg-slate-50 flex items-center justify-between gap-2 text-left text-xs transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {showTechMapping ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                    <Users className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="font-semibold text-slate-900 truncate">
                      {tr('Staff Roster Mapping', 'Mapeamento de Staff')} (
                      {primarySheet.technicians.length})
                    </span>
                    {newTechsToCreateCount > 0 && (
                      <span className="font-mono text-[11px] text-blue-700 whitespace-nowrap">
                        · +{newTechsToCreateCount} {tr('auto-create (no login)', 'criar (sem acesso)')}
                      </span>
                    )}
                  </span>
                  {existingExceptionPreview.length > 0 && (
                    <span className="hidden sm:inline text-[11px] text-slate-500 font-mono truncate">
                      {existingExceptionPreview.map(([k, v]) => `${v} ${k}`).join(' · ')} →{' '}
                      {tr('Unassigned', 'Não atribuído')}
                    </span>
                  )}
                </button>

                {showTechMapping && (
                  <div className="border-t border-slate-200 p-3 space-y-2">
                    {existingExceptionPreview.length > 0 && (
                      <p className="text-[11px] text-slate-500">
                        {tr(
                          'Site exception markers stay Unassigned (no fake technician accounts created):',
                          'Marcadores de exceção ficam Não atribuídos (não criam técnicos fictícios):'
                        )}{' '}
                        <span className="font-mono text-slate-700">
                          {existingExceptionPreview.map(([k, v]) => `${k} (${v})`).join(' · ')}
                        </span>
                      </p>
                    )}
                    <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-md">
                      <table className="w-full table-fixed text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                            <th className="py-1.5 px-2.5 w-[28%]">
                              {tr('Staff Name (STAFF)', 'Nome (STAFF)')}
                            </th>
                            <th className="py-1.5 px-2 w-[15%]">
                              {tr('Location (TEAM)', 'Local (TEAM)')}
                            </th>
                            <th className="py-1.5 px-2 w-[9%] text-right">{tr('Jobs', 'Trab.')}</th>
                            <th className="py-1.5 px-2 w-[28%]">{tr('Map To', 'Associar a')}</th>
                            <th className="py-1.5 px-2.5 w-[20%]">{tr('Phone (opt.)', 'Tel. (opc.)')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {primarySheet.technicians.map((tech) => {
                            const entry = techMappings[tech.key] ?? { mode: '__create__', phone: '' };
                            return (
                              <tr key={tech.key}>
                                <td className="py-1.5 px-2.5 font-medium text-slate-900 truncate" title={tech.name}>
                                  {tech.name}
                                </td>
                                <td className="py-1.5 px-2 text-slate-600 truncate">
                                  {tech.primaryTeam || '—'}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700">
                                  {tech.jobCount}
                                </td>
                                <td className="py-1.5 px-2">
                                  <select
                                    aria-label={`Map ${tech.name}`}
                                    value={entry.mode}
                                    onChange={(e) => {
                                      const nextMode = e.target.value;
                                      const matched = staffById.get(nextMode);
                                      setTechMappings((prev) => ({
                                        ...prev,
                                        [tech.key]: {
                                          mode: nextMode,
                                          phone: matched?.phone ?? prev[tech.key]?.phone ?? '',
                                        },
                                      }));
                                    }}
                                    className="w-full px-1.5 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded text-slate-800 focus:outline-none focus:border-blue-700"
                                  >
                                    <option value="__create__">
                                      + {tr('Auto-create staff (no login)', 'Criar staff (sem acesso)')}
                                    </option>
                                    <option value="__unassigned__">
                                      {tr('Leave Unassigned', 'Deixar não atribuído')}
                                    </option>
                                    {staff.map((m) => (
                                      <option key={m.id} value={m.id}>
                                        {m.name}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="py-1.5 px-2.5">
                                  <input
                                    type="tel"
                                    disabled={entry.mode !== '__create__'}
                                    value={entry.phone}
                                    onChange={(e) =>
                                      setTechMappings((prev) => ({
                                        ...prev,
                                        [tech.key]: {
                                          mode: entry.mode,
                                          phone: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder="+258..."
                                    className="w-full px-1.5 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-blue-700"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Paginated Preview Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <div className="px-3 py-2 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={previewSearch}
                      onChange={(e) => {
                        setPreviewSearch(e.target.value);
                        setPreviewPage(1);
                      }}
                      placeholder={tr(
                        'Search BTS, staff name, location, JOB...',
                        'Pesquisar BTS, nome, local, JOB...'
                      )}
                      className="w-full min-h-[30px] pl-8 pr-2.5 py-1 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <select
                    aria-label={tr(
                      'Filter preview by location',
                      'Filtrar pré-visualização por localização'
                    )}
                    value={previewTeam}
                    onChange={(e) => {
                      setPreviewTeam(e.target.value);
                      setPreviewPage(1);
                    }}
                    className="min-h-[30px] px-2 py-1 text-xs bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-blue-700"
                  >
                    <option value="All">{tr('All Locations', 'Todos os Locais')}</option>
                    {primarySheet.teamsDetected.map((team) => (
                      <option key={team} value={team}>
                        {team}
                      </option>
                    ))}
                    {hasMissingTeamRows && (
                      <option value="__missing__">#N/A</option>
                    )}
                  </select>
                  <select
                    aria-label={tr('Filter preview by JOB', 'Filtrar pré-visualização por JOB')}
                    value={previewJob}
                    onChange={(e) => {
                      setPreviewJob(e.target.value);
                      setPreviewPage(1);
                    }}
                    className="min-h-[30px] px-2 py-1 text-xs bg-white border border-slate-200 rounded text-slate-700 max-w-[175px] focus:outline-none focus:border-blue-700"
                  >
                    <option value="All">{tr('All JOBs', 'Todos os JOBs')}</option>
                    {primarySheet.jobsDetected.map((job) => (
                      <option key={job} value={job}>
                        {formatJobDisplayLabel(job, lang)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={tr('Filter preview by Result', 'Filtrar pré-visualização por Result')}
                    value={previewResult}
                    onChange={(e) => {
                      setPreviewResult(e.target.value as PreviewResultFilter);
                      setPreviewPage(1);
                    }}
                    className="min-h-[30px] px-2 py-1 text-xs bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-blue-700"
                  >
                    <option value="all">{tr('All Results', 'Todos os Resultados')}</option>
                    <option value="NOK">NOK</option>
                    <option value="OK">OK</option>
                    <option value="exceptions">{tr('Exceptions', 'Exceções')}</option>
                  </select>
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block">
                  <table className="w-full table-fixed text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] font-semibold text-slate-500">
                        <th className="py-2 pl-3 pr-2 w-[14%]">BTS</th>
                        <th className="py-2 px-2 w-[25%]">JOB</th>
                        <th className="py-2 px-2 w-[16%]" title="Sheet column: TEAM">
                          {tr('Location', 'Localização')}
                        </th>
                        <th className="py-2 px-2 w-[27%]" title="Sheet column: STAFF">
                          {tr('Staff Name', 'Nome do Staff')}
                        </th>
                        <th className="py-2 px-2 w-[8%] text-right">Notes</th>
                        <th className="py-2 pl-2 pr-3 w-[10%] text-center">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {paginatedPreview.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-400">
                            {tr(
                              'No rows match the current filter.',
                              'Nenhuma linha corresponde ao filtro atual.'
                            )}
                          </td>
                        </tr>
                      ) : (
                        paginatedPreview.map((d) => {
                          const resCode = effectiveResult(d);
                          return (
                            <tr key={d.rowKey} className="hover:bg-slate-50/70">
                              <td className="py-1.5 pl-3 pr-2 font-mono font-semibold text-slate-900 truncate">
                                {d.bts}
                              </td>
                              <td
                                className="py-1.5 px-2 text-slate-700 truncate"
                                title={d.job}
                              >
                                {formatJobDisplayLabel(d.job, lang)}
                              </td>
                              <td className="py-1.5 px-2 text-slate-600 truncate">
                                {d.teamName || (
                                  <span className="font-mono text-slate-400">#N/A</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 truncate" title={d.rawStaffLabel}>
                                {d.siteException ? (
                                  <span className="text-amber-700 italic">{d.siteException}</span>
                                ) : (
                                  <span className="text-slate-800">{d.assigneeHint}</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700">
                                {d.notesCount}
                              </td>
                              <td className="py-1.5 pl-2 pr-3 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setResultOverrides((prev) => ({
                                      ...prev,
                                      [d.rowKey]: resCode === 'OK' ? 'NOK' : 'OK',
                                    }))
                                  }
                                  title={tr('Click to toggle OK / NOK', 'Clique para alternar OK / NOK')}
                                  className={`px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded border transition-colors ${
                                    resCode === 'OK'
                                      ? 'text-emerald-700 border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100'
                                      : 'text-amber-800 border-amber-200 bg-amber-50/60 hover:bg-amber-100'
                                  }`}
                                >
                                  {resCode}
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Mobile List */}
                <ul className="md:hidden divide-y divide-slate-200 text-xs">
                  {paginatedPreview.map((d) => {
                    const resCode = effectiveResult(d);
                    return (
                      <li key={d.rowKey} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono">
                            <span className="font-semibold text-slate-900">{d.bts}</span>
                            <span className="text-slate-300">·</span>
                            <span className="font-sans text-slate-700 truncate">
                              {formatJobDisplayLabel(d.job, lang)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {d.teamName || '#N/A'} ·{' '}
                            {d.siteException ? (
                              <span className="text-amber-700 italic">{d.siteException}</span>
                            ) : (
                              d.assigneeHint
                            )}{' '}
                            · Notes: {d.notesCount}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setResultOverrides((prev) => ({
                              ...prev,
                              [d.rowKey]: resCode === 'OK' ? 'NOK' : 'OK',
                            }))
                          }
                          className={`px-2 py-1 text-[11px] font-mono font-semibold rounded border shrink-0 ${
                            resCode === 'OK'
                              ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
                              : 'text-amber-800 border-amber-200 bg-amber-50'
                          }`}
                        >
                          {resCode}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <PaginationControls
                  totalItems={filteredPreview.length}
                  currentPage={safePreviewPage}
                  pageSize={previewPageSize}
                  onPageChange={setPreviewPage}
                  onPageSizeChange={setPreviewPageSize}
                  pageSizeOptions={[10, 20, 50]}
                  minItemsToShow={11}
                />
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
                >
                  {submitError}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
            {primarySheet && workingDrafts.length > 0
              ? `${periodCode} · ${workingDrafts.length} ${tr('rows', 'linhas')} · ${summaryStats.notesSum} Notes${
                  newTechsToCreateCount > 0
                    ? ` · +${newTechsToCreateCount} ${tr('techs', 'técnicos')}`
                    : ''
                }`
              : tr('Only the ALL sheet is imported.', 'Apenas a folha ALL é importada.')}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
            >
              {tr('Cancel', 'Cancelar')}
            </button>
            <button
              type="button"
              disabled={submitting || !primarySheet || workingDrafts.length === 0}
              onClick={() => void handleConfirmImport()}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {submitting
                  ? tr('Importing...', 'A importar...')
                  : tr(
                      `Import ${workingDrafts.length || ''} ALL Rows`.trim(),
                      `Importar ${workingDrafts.length || ''} Linhas ALL`.trim()
                    )}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
