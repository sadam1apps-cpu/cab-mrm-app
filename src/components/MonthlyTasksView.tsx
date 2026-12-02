import React, { useMemo, useState } from 'react';
import { FileText, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  AuthenticatedUser,
  MonthlyTask,
  MonthlyTaskStatus,
  StaffMember,
  WeekNumber,
} from '../types/operations';
import {
  getStatusSquareClass,
  getStatusTextClass,
} from '../utils/formatters';
import { canEditAssignedTask } from '../utils/permissions';
import { PaginationControls } from './PaginationControls';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatWeekLabel,
  formatWeekShort,
  translateValue,
} from '../i18n/translations';

interface MonthlyTasksViewProps {
  tasks: MonthlyTask[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEdit: boolean;
  canCreateAndAssign: boolean;
  onAddTask: (task: Omit<MonthlyTask, 'id'>) => void;
  onUpdateTask: (id: string, patch: Partial<MonthlyTask>) => void;
  onDeleteTask: (id: string) => void;
}

type MonthlyTaskTab = 'my-tasks' | 'others';

const WEEKS: WeekNumber[] = [1, 2, 3, 4];
const STATUSES: MonthlyTaskStatus[] = ['Planned', 'In Progress', 'Completed', 'Overdue'];
const CATEGORIES = [
  'Power Infrastructure',
  'Core Network',
  'Site Civil & RF',
  'Transmission',
  'RF Optimization',
  'NOC Governance',
  'Transport',
];

export const MonthlyTasksView: React.FC<MonthlyTasksViewProps> = ({
  tasks,
  staff,
  currentUser,
  canEdit,
  canCreateAndAssign,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
}) => {
  const { lang, tr } = useLanguage();
  const [activeTab, setActiveTab] = useState<MonthlyTaskTab>('my-tasks');
  const [weekFilter, setWeekFilter] = useState<'All' | WeekNumber>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | MonthlyTaskStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEvidenceTaskId, setEditingEvidenceTaskId] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState(CATEGORIES[0]);
  const [newWeek, setNewWeek] = useState<WeekNumber>(4);
  const [newDueDate, setNewDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newAssignee, setNewAssignee] = useState(currentUser.staffId || staff[0]?.id || '');
  const [newStatus, setNewStatus] = useState<MonthlyTaskStatus>('Planned');
  const [newEvidenceTitle, setNewEvidenceTitle] = useState('');
  const [newEvidenceRef, setNewEvidenceRef] = useState('');
  const [newEvidenceSummary, setNewEvidenceSummary] = useState('');

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const { myTasksCount, otherTasksCount } = useMemo(() => {
    let mine = 0;
    let others = 0;
    for (const t of tasks) {
      if (t.assigneeId === currentUser.staffId) mine += 1;
      else others += 1;
    }
    return { myTasksCount: mine, otherTasksCount: others };
  }, [tasks, currentUser.staffId]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (activeTab === 'my-tasks' && t.assigneeId !== currentUser.staffId) return false;
        if (activeTab === 'others' && t.assigneeId === currentUser.staffId) return false;
        if (weekFilter !== 'All' && t.weekOfMonth !== weekFilter) return false;
        if (statusFilter !== 'All' && t.status !== statusFilter) return false;
        if (!q) return true;
        const owner = staffMap.get(t.assigneeId)?.name.toLowerCase() ?? '';
        const localizedCat = translateValue(lang, t.category).toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          localizedCat.includes(q) ||
          t.evidenceTitle.toLowerCase().includes(q) ||
          t.evidenceReference.toLowerCase().includes(q) ||
          owner.includes(q)
        );
      })
      .sort((a, b) => a.weekOfMonth - b.weekOfMonth || a.dueDate.localeCompare(b.dueDate));
  }, [tasks, activeTab, currentUser.staffId, weekFilter, statusFilter, searchQuery, staffMap, lang]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedTasks = useMemo(
    () => filteredTasks.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredTasks, safePage, pageSize]
  );

  const activeEvidenceTask = useMemo(
    () => tasks.find((t) => t.id === editingEvidenceTaskId) ?? null,
    [tasks, editingEvidenceTaskId]
  );

  const canEditActiveEvidence = activeEvidenceTask
    ? canEdit &&
      canEditAssignedTask(
        currentUser.accessRole,
        currentUser.staffId,
        activeEvidenceTask.assigneeId,
        currentUser.customPrivileges,
        canCreateAndAssign && currentUser.isAdmin
      )
    : false;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateAndAssign || !newTitle.trim()) return;
    onAddTask({
      title: newTitle.trim(),
      category: newCategory,
      weekOfMonth: newWeek,
      dueDate: newDueDate,
      assigneeId: newAssignee || staff[0]?.id || '',
      status: newStatus,
      evidenceTitle: newEvidenceTitle.trim() || tr('Pending Inspection Report', 'Relatório de Inspeção Pendente'),
      evidenceReference: newEvidenceRef.trim() || tr('TBD', 'A Definir'),
      evidenceSummary: newEvidenceSummary.trim() || tr('Report not yet uploaded.', 'Relatório ainda não carregado.'),
    });
    setNewTitle('');
    setNewEvidenceTitle('');
    setNewEvidenceRef('');
    setNewEvidenceSummary('');
    setShowAddModal(false);
  };

  return (
    <div className="space-y-3.5">
      {/* Unified Dedicated Tabs (My Tasks | Others) + Filters & Actions */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Top Tab Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 border-b border-slate-200 bg-slate-50/50">
          <div role="tablist" aria-label={tr('Monthly task views', 'Vistas de tarefas mensais')} className="flex items-center gap-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'my-tasks'}
              onClick={() => {
                setActiveTab('my-tasks');
                setPage(1);
              }}
              className={`relative min-h-[44px] py-2.5 px-3 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'my-tasks'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>{tr('My Tasks', 'Minhas Tarefas')}</span>
              <span
                className={`ml-1.5 font-mono tabular-nums text-[11px] ${
                  activeTab === 'my-tasks' ? 'text-blue-700' : 'text-slate-400'
                }`}
              >
                {myTasksCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'others'}
              onClick={() => {
                setActiveTab('others');
                setPage(1);
              }}
              className={`relative min-h-[44px] py-2.5 px-3 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'others'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>{tr('Others', 'Equipa')}</span>
              <span
                className={`ml-1.5 font-mono tabular-nums text-[11px] ${
                  activeTab === 'others' ? 'text-blue-700' : 'text-slate-400'
                }`}
              >
                {otherTasksCount}
              </span>
            </button>
          </div>

          {canCreateAndAssign && (
            <div className="flex items-center gap-2 py-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNewAssignee(currentUser.staffId || staff[0]?.id || '');
                  setShowAddModal(true);
                }}
                className="min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Add Task', 'Adicionar Tarefa')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 px-3 sm:px-4 py-2 border-b border-slate-200">
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder={
                activeTab === 'my-tasks'
                  ? tr('Search my monthly tasks...', 'Pesquisar minhas tarefas mensais...')
                  : tr('Search team tasks...', 'Pesquisar tarefas da equipa...')
              }
              aria-label={tr('Search monthly tasks', 'Pesquisar tarefas mensais')}
              className="w-full min-h-[40px] sm:min-h-[34px] pl-8 pr-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-700"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2">
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => {
                  setWeekFilter('All');
                  setPage(1);
                }}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  weekFilter === 'All'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tr('All', 'Todas')}
              </button>
              {WEEKS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    setWeekFilter(w);
                    setPage(1);
                  }}
                  className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    weekFilter === w
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {formatWeekShort(lang, w)}
                </button>
              ))}
            </div>

            <select
              aria-label={tr('Filter by monthly status', 'Filtrar por estado mensal')}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'All' | MonthlyTaskStatus);
                setPage(1);
              }}
              className="flex-1 sm:flex-none min-h-[38px] sm:min-h-[34px] px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
            >
              <option value="All">{tr('All Statuses', 'Todos os Estados')}</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {translateValue(lang, st)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Monthly Tasks Table (Desktop) & Compact Cards (Mobile/Tablet) */}
        {filteredTasks.length === 0 ? (
          <div className="px-6 py-9 text-center space-y-2.5">
            <p className="text-sm text-slate-600">
              {activeTab === 'my-tasks' && myTasksCount === 0
                ? tr('No monthly tasks are currently assigned to you.', 'Não tem tarefas mensais atribuídas no momento.')
                : tr('No monthly tasks match the selected week or status filter.', 'Nenhuma tarefa mensal corresponde à semana ou estado selecionado.')}
            </p>
            {(searchQuery || weekFilter !== 'All' || statusFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setWeekFilter('All');
                  setStatusFilter('All');
                  setPage(1);
                }}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
              >
                {tr('Reset Filters', 'Repor Filtros')}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table (compact single-line rows, zero scroll) */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2 px-3.5 w-[29%]">{tr('Task', 'Tarefa')}</th>
                    <th className="py-2 px-2 w-[9%]">{tr('Week', 'Semana')}</th>
                    <th className="py-2 px-2 w-[13%]">{tr('Due Date', 'Data Limite')}</th>
                    <th className="py-2 px-2 w-[13%]">{tr('Assignee', 'Responsável')}</th>
                    <th className="py-2 px-2 w-[13%]">{tr('Status', 'Estado')}</th>
                    <th className="py-2 px-2 w-[20%]">{tr('Evidence / Report', 'Evidência / Relatório')}</th>
                    <th className="py-2 px-2 w-[3%] text-right">
                      <span className="sr-only">{tr('Delete', 'Eliminar')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedTasks.map((task) => {
                    const assignee = staffMap.get(task.assigneeId);
                    const canEditTask =
                      canEdit &&
                      canEditAssignedTask(
                        currentUser.accessRole,
                        currentUser.staffId,
                        task.assigneeId,
                        currentUser.customPrivileges,
                        canCreateAndAssign && currentUser.isAdmin
                      );
                    return (
                      <tr key={task.id} className="hover:bg-slate-50/70 transition-colors">
                        <td
                          className="py-2 px-3.5 font-medium text-slate-900 truncate"
                          title={`${task.title} (${translateValue(lang, task.category)})`}
                        >
                          {task.title}
                        </td>
                        <td className="py-2 px-2">
                          <select
                            disabled={!canCreateAndAssign}
                            aria-label={`${tr('Week for', 'Semana de')} ${task.title}`}
                            value={task.weekOfMonth}
                            onChange={(e) =>
                              onUpdateTask(task.id, {
                                weekOfMonth: Number(e.target.value) as WeekNumber,
                              })
                            }
                            className="w-full px-1.5 py-1 text-xs font-medium text-slate-700 bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded cursor-pointer focus:outline-none disabled:bg-transparent disabled:border-transparent disabled:opacity-90 disabled:cursor-default"
                          >
                            {WEEKS.map((w) => (
                              <option key={w} value={w}>
                                {formatWeekLabel(lang, w)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="date"
                            disabled={!canCreateAndAssign}
                            aria-label={`${tr('Due date for', 'Data limite de')} ${task.title}`}
                            value={task.dueDate}
                            onChange={(e) => onUpdateTask(task.id, { dueDate: e.target.value })}
                            className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-700 bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded focus:outline-none disabled:bg-transparent disabled:border-transparent disabled:opacity-90 disabled:cursor-default"
                          />
                        </td>
                        <td
                          className={`py-2 px-2 truncate ${
                            task.assigneeId === currentUser.staffId
                              ? 'font-semibold text-blue-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {assignee?.name ?? tr('Unassigned', 'Não atribuído')}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-xs shrink-0 ${getStatusSquareClass(
                                task.status
                              )}`}
                              aria-hidden="true"
                            />
                            {canEditTask ? (
                              <select
                                aria-label={`${tr('Status for', 'Estado de')} ${task.title}`}
                                value={task.status}
                                onChange={(e) =>
                                  onUpdateTask(task.id, {
                                    status: e.target.value as MonthlyTaskStatus,
                                  })
                                }
                                className={`w-full px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded cursor-pointer focus:outline-none ${getStatusTextClass(
                                  task.status
                                )}`}
                              >
                                {STATUSES.map((s) => (
                                  <option key={s} value={s} className="text-slate-900 font-normal">
                                    {translateValue(lang, s)}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className={getStatusTextClass(task.status)}>
                                {translateValue(lang, task.status)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <button
                            type="button"
                            onClick={() => setEditingEvidenceTaskId(task.id)}
                            title={`${task.evidenceTitle} (${task.evidenceReference})`}
                            className="group flex items-center gap-1.5 px-2 py-1 rounded bg-slate-50/70 hover:bg-blue-50/60 border border-slate-200/80 hover:border-blue-200 text-left text-slate-700 hover:text-blue-700 transition-colors w-full min-w-0"
                          >
                            <FileText className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-700 shrink-0" />
                            <span className="truncate font-medium">{task.evidenceTitle}</span>
                          </button>
                        </td>
                        <td className="py-2 px-2 text-right">
                          {canCreateAndAssign && (
                            <button
                              type="button"
                              onClick={() => onDeleteTask(task.id)}
                              aria-label={`${tr('Delete', 'Eliminar')} ${task.title}`}
                              title={tr('Delete task', 'Eliminar tarefa')}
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

            {/* Mobile & Tablet Compact Cards (zero side scroll) */}
            <ul className="lg:hidden divide-y divide-slate-200">
              {paginatedTasks.map((task) => {
                const assignee = staffMap.get(task.assigneeId);
                const canEditTask =
                  canEdit &&
                  canEditAssignedTask(
                    currentUser.accessRole,
                    currentUser.staffId,
                    task.assigneeId,
                    currentUser.customPrivileges,
                    canCreateAndAssign && currentUser.isAdmin
                  );
                return (
                  <li key={task.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-medium text-slate-900 leading-snug">
                          {task.title}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {assignee?.name ?? tr('Unassigned', 'Não atribuído')} ·{' '}
                          {translateValue(lang, task.category)}
                        </div>
                      </div>
                      {canCreateAndAssign && (
                        <button
                          type="button"
                          onClick={() => onDeleteTask(task.id)}
                          aria-label={`${tr('Delete', 'Eliminar')} ${task.title}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-red-700 rounded shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      <select
                        disabled={!canCreateAndAssign}
                        aria-label={`${tr('Week for', 'Semana de')} ${task.title}`}
                        value={task.weekOfMonth}
                        onChange={(e) =>
                          onUpdateTask(task.id, {
                            weekOfMonth: Number(e.target.value) as WeekNumber,
                          })
                        }
                        className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700 disabled:opacity-80"
                      >
                        {WEEKS.map((w) => (
                          <option key={w} value={w}>
                            {formatWeekLabel(lang, w)}
                          </option>
                        ))}
                      </select>

                      <input
                        type="date"
                        disabled={!canCreateAndAssign}
                        aria-label={`${tr('Due date for', 'Data limite de')} ${task.title}`}
                        value={task.dueDate}
                        onChange={(e) => onUpdateTask(task.id, { dueDate: e.target.value })}
                        className="w-full min-h-[38px] px-2 py-1.5 text-xs font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700 disabled:opacity-80"
                      />

                      <select
                        disabled={!canEditTask}
                        aria-label={`${tr('Status for', 'Estado de')} ${task.title}`}
                        value={task.status}
                        onChange={(e) =>
                          onUpdateTask(task.id, {
                            status: e.target.value as MonthlyTaskStatus,
                          })
                        }
                        className={`col-span-2 sm:col-span-1 w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700 disabled:opacity-80 ${getStatusTextClass(
                          task.status
                        )}`}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s} className="text-slate-900 font-normal">
                            {translateValue(lang, s)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => setEditingEvidenceTaskId(task.id)}
                      className="w-full min-h-[38px] text-left flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded text-xs transition-colors"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="font-medium text-slate-800 truncate">
                          {task.evidenceTitle}
                        </span>
                      </span>
                      <span className="font-medium text-blue-700 shrink-0">
                        {canEditTask ? tr('Report', 'Relatório') : tr('View', 'Ver')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <PaginationControls
              totalItems={filteredTasks.length}
              currentPage={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </div>

      {/* Add Monthly Task Modal */}
      {showAddModal && canCreateAndAssign && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-monthly-task-title"
        >
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 id="add-monthly-task-title" className="text-sm font-semibold text-slate-900">
                {tr('New Monthly Task', 'Nova Tarefa Mensal')}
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
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Task Title', 'Título da Tarefa')}
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={tr(
                    'e.g. UPS autonomy verification at Core POP',
                    'ex. Verificação de autonomia UPS no POP Core'
                  )}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Category', 'Categoria')}
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {translateValue(lang, c)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Week of Month', 'Semana do Mês')}
                  </label>
                  <select
                    value={newWeek}
                    onChange={(e) => setNewWeek(Number(e.target.value) as WeekNumber)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {WEEKS.map((w) => (
                      <option key={w} value={w}>
                        {formatWeekLabel(lang, w)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Due Date', 'Data Limite')}
                  </label>
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Assignee', 'Responsável')}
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
                    {tr('Status', 'Estado')}
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as MonthlyTaskStatus)}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {translateValue(lang, s)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Report Reference', 'Referência do Relatório')}
                  </label>
                  <input
                    type="text"
                    value={newEvidenceRef}
                    onChange={(e) => setNewEvidenceRef(e.target.value)}
                    placeholder={tr('e.g. RPT-NOV-04.pdf', 'ex. REL-NOV-04.pdf')}
                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Evidence / Report Title', 'Título da Evidência / Relatório')}
                </label>
                <input
                  type="text"
                  value={newEvidenceTitle}
                  onChange={(e) => setNewEvidenceTitle(e.target.value)}
                  placeholder={tr('e.g. Inspection Sheet #12', 'ex. Ficha de Inspeção #12')}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Evidence Summary', 'Resumo da Evidência')}
                </label>
                <input
                  type="text"
                  value={newEvidenceSummary}
                  onChange={(e) => setNewEvidenceSummary(e.target.value)}
                  placeholder={tr(
                    'Findings, measurements, or sign-off notes...',
                    'Resultados, medições ou notas de aprovação...'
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
                {tr('Save Task', 'Guardar Tarefa')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Evidence / Report Editor Modal */}
      {activeEvidenceTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="evidence-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div className="min-w-0">
                <h3 id="evidence-modal-title" className="text-sm font-semibold text-slate-900">
                  {tr('Evidence & Technical Report', 'Evidência e Relatório Técnico')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {activeEvidenceTask.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEvidenceTaskId(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded shrink-0"
                aria-label={tr('Close evidence dialog', 'Fechar janela de evidência')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto">
              {!canEditActiveEvidence && (
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-600">
                  {tr(
                    'Read-only — only the assigned engineer, a supervisor, or an admin can update this report.',
                    'Somente leitura — apenas o técnico atribuído, supervisor ou administrador pode atualizar este relatório.'
                  )}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Report / Evidence Title', 'Título do Relatório / Evidência')}
                </label>
                <input
                  type="text"
                  disabled={!canEditActiveEvidence}
                  value={activeEvidenceTask.evidenceTitle}
                  onChange={(e) =>
                    onUpdateTask(activeEvidenceTask.id, { evidenceTitle: e.target.value })
                  }
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Document Reference / File ID', 'Referência do Documento / ID do Ficheiro')}
                </label>
                <input
                  type="text"
                  disabled={!canEditActiveEvidence}
                  value={activeEvidenceTask.evidenceReference}
                  onChange={(e) =>
                    onUpdateTask(activeEvidenceTask.id, { evidenceReference: e.target.value })
                  }
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                />
              </div>

              {canEditActiveEvidence && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Attach File Reference', 'Anexar Referência de Ficheiro')}
                  </label>
                  <input
                    type="file"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onUpdateTask(activeEvidenceTask.id, {
                          evidenceReference: file.name,
                        });
                      }
                    }}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-slate-200 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Inspection Summary / Findings', 'Resumo da Inspeção / Resultados')}
                </label>
                <textarea
                  rows={3}
                  disabled={!canEditActiveEvidence}
                  value={activeEvidenceTask.evidenceSummary}
                  onChange={(e) =>
                    onUpdateTask(activeEvidenceTask.id, { evidenceSummary: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setEditingEvidenceTaskId(null)}
                className="min-h-[36px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
              >
                {tr('Done', 'Concluir')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
