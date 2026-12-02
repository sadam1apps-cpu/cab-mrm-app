import React, { useMemo, useState } from 'react';
import { Eye, FileText, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  AuthenticatedUser,
  DailyTask,
  DailyTaskStatus,
  DailyTaskType,
  StaffMember,
  TaskPriority,
} from '../types/operations';
import {
  getPriorityTextClass,
  getStatusSquareClass,
  getStatusTextClass,
} from '../utils/formatters';
import { canEditAssignedTask } from '../utils/permissions';
import { PaginationControls } from './PaginationControls';
import { useLanguage } from '../i18n/LanguageContext';
import { translateValue } from '../i18n/translations';

interface DailyTasksViewProps {
  tasks: DailyTask[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEditOperations: boolean;
  canCreateAndAssign: boolean;
  onAddTask: (task: Omit<DailyTask, 'id'>) => void;
  onUpdateTask: (id: string, patch: Partial<DailyTask>) => void;
  onDeleteTask: (id: string) => void;
}

type DailyTaskTab = 'my-tasks' | 'others';

const TASK_TYPES: DailyTaskType[] = [
  'Preventive Check',
  'Transmission Audit',
  'RF Optimization',
  'Power & Battery',
  'Core Inspection',
  'NOC Handover',
  'Hardware Service',
];

const PRIORITIES: TaskPriority[] = ['Critical', 'High', 'Medium', 'Low'];
const STATUSES: DailyTaskStatus[] = ['Pending', 'In Progress', 'Completed', 'Overdue'];

export const DailyTasksView: React.FC<DailyTasksViewProps> = ({
  tasks,
  staff,
  currentUser,
  canEditOperations,
  canCreateAndAssign,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
}) => {
  const { lang, tr } = useLanguage();
  const [activeTab, setActiveTab] = useState<DailyTaskTab>('my-tasks');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | DailyTaskStatus>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | TaskPriority>('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<DailyTaskType>('Preventive Check');
  const [newAssignee, setNewAssignee] = useState(currentUser.staffId || staff[0]?.id || '');
  const [newPriority, setNewPriority] = useState<TaskPriority>('Medium');
  const [newTime, setNewTime] = useState('09:00');
  const [newStatus, setNewStatus] = useState<DailyTaskStatus>('Pending');
  const [newNotes, setNewNotes] = useState('');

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
        if (statusFilter !== 'All' && t.status !== statusFilter) return false;
        if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
        if (!q) return true;
        const assigneeName = staffMap.get(t.assigneeId)?.name.toLowerCase() ?? '';
        const localizedType = translateValue(lang, t.type).toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.type.toLowerCase().includes(q) ||
          localizedType.includes(q) ||
          assigneeName.includes(q)
        );
      })
      .sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime));
  }, [
    tasks,
    activeTab,
    currentUser.staffId,
    searchQuery,
    statusFilter,
    priorityFilter,
    staffMap,
    lang,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedTasks = useMemo(
    () => filteredTasks.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredTasks, safePage, pageSize]
  );

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === editingTaskId) ?? null,
    [tasks, editingTaskId]
  );

  const canEditActiveTask = activeTask
    ? canEditOperations &&
      canEditAssignedTask(
        currentUser.accessRole,
        currentUser.staffId,
        activeTask.assigneeId,
        currentUser.customPrivileges,
        canCreateAndAssign && currentUser.isAdmin
      )
    : false;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateAndAssign || !newTitle.trim()) return;
    onAddTask({
      title: newTitle.trim(),
      type: newType,
      assigneeId: newAssignee || staff[0]?.id || '',
      priority: newPriority,
      scheduledTime: newTime || '09:00',
      status: newStatus,
      notes: newNotes.trim(),
    });
    setNewTitle('');
    setNewNotes('');
    setShowAddModal(false);
  };

  return (
    <div className="space-y-3.5">
      {/* Unified Dedicated Tabs (My Tasks | Others) + Filters & Admin/Supervisor Actions */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Top Tab Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 border-b border-slate-200 bg-slate-50/50">
          <div role="tablist" aria-label={tr('Daily task views', 'Vistas de tarefas diárias')} className="flex items-center gap-1">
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
                <span>{tr('Add & Assign', 'Adicionar e Atribuir')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col md:flex-row md:items-center gap-2 px-3 sm:px-4 py-2 border-b border-slate-200">
          <div className="relative w-full md:w-56">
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
                  ? tr('Search my tasks...', 'Pesquisar minhas tarefas...')
                  : tr('Search team tasks...', 'Pesquisar tarefas da equipa...')
              }
              aria-label={tr('Search daily tasks', 'Pesquisar tarefas diárias')}
              className="w-full min-h-[40px] md:min-h-[34px] pl-8 pr-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-700"
            />
          </div>

          <div className="hidden md:flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
            {(['All', ...STATUSES] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'All' ? tr('All', 'Todos') : translateValue(lang, st)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 md:flex items-center gap-2">
            <select
              aria-label={tr('Filter by status', 'Filtrar por estado')}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'All' | DailyTaskStatus);
                setPage(1);
              }}
              className="md:hidden w-full min-h-[40px] px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
            >
              <option value="All">{tr('All Statuses', 'Todos os Estados')}</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {translateValue(lang, st)}
                </option>
              ))}
            </select>

            <select
              aria-label={tr('Filter by priority', 'Filtrar por prioridade')}
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value as 'All' | TaskPriority);
                setPage(1);
              }}
              className="w-full md:w-auto min-h-[40px] md:min-h-[34px] px-2.5 py-1.5 md:py-1 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-700"
            >
              <option value="All">{tr('All Priorities', 'Todas as Prioridades')}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {translateValue(lang, p)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Task List / Table */}
        {filteredTasks.length === 0 ? (
          <div className="px-6 py-9 text-center space-y-2.5">
            <p className="text-sm text-slate-600">
              {activeTab === 'my-tasks' && myTasksCount === 0
                ? tr('No daily tasks are currently assigned to you.', 'Não tem tarefas diárias atribuídas no momento.')
                : tr('No daily tasks match the active filter.', 'Nenhuma tarefa diária corresponde ao filtro ativo.')}
            </p>
            {(searchQuery || statusFilter !== 'All' || priorityFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('All');
                  setPriorityFilter('All');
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
            {/* Desktop Clean Table */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-3 w-[8%]">{tr('Time', 'Hora')}</th>
                    <th className="py-2.5 px-2 w-[33%]">{tr('Task', 'Tarefa')}</th>
                    <th className="py-2.5 px-2 w-[14%]">{tr('Type', 'Tipo')}</th>
                    <th className="py-2.5 px-2 w-[14%]">{tr('Assignee', 'Responsável')}</th>
                    <th className="py-2.5 px-2 w-[8%]">{tr('Priority', 'Prioridade')}</th>
                    <th className="py-2.5 px-2 w-[12%]">{tr('Status', 'Estado')}</th>
                    <th className="py-2.5 px-3 w-[11%] text-right">{tr('Actions', 'Ações')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedTasks.map((task) => {
                    const assignee = staffMap.get(task.assigneeId);
                    const isMine = task.assigneeId === currentUser.staffId;
                    const rowEditable =
                      canEditOperations &&
                      canEditAssignedTask(
                        currentUser.accessRole,
                        currentUser.staffId,
                        task.assigneeId,
                        currentUser.customPrivileges,
                        canCreateAndAssign && currentUser.isAdmin
                      );
                    return (
                      <tr key={task.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                          {task.scheduledTime}
                        </td>
                        <td className="py-2 px-2">
                          <button
                            type="button"
                            onClick={() => setEditingTaskId(task.id)}
                            title={task.notes ? `${task.title} — ${task.notes}` : task.title}
                            className="w-full flex items-center gap-1.5 text-left font-medium text-slate-900 hover:text-blue-700 transition-colors min-w-0"
                          >
                            <span className="truncate">{task.title}</span>
                            {task.notes && (
                              <FileText
                                className="w-3 h-3 text-slate-400 shrink-0"
                                aria-label={tr('Has notes', 'Tem notas')}
                              />
                            )}
                          </button>
                        </td>
                        <td className="py-2 px-2 text-slate-600 truncate">
                          {translateValue(lang, task.type)}
                        </td>
                        <td
                          className={`py-2 px-2 truncate ${
                            isMine ? 'font-semibold text-blue-700' : 'text-slate-700'
                          }`}
                        >
                          {assignee?.name ?? tr('Unassigned', 'Não atribuído')}
                        </td>
                        <td className="py-2 px-2">
                          <span className={getPriorityTextClass(task.priority)}>
                            {translateValue(lang, task.priority)}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-xs shrink-0 ${getStatusSquareClass(
                                task.status
                              )}`}
                              aria-hidden="true"
                            />
                            {rowEditable ? (
                              <select
                                aria-label={`${tr('Status for', 'Estado de')} ${task.title}`}
                                value={task.status}
                                onChange={(e) =>
                                  onUpdateTask(task.id, {
                                    status: e.target.value as DailyTaskStatus,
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
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingTaskId(task.id)}
                              aria-label={
                                rowEditable
                                  ? `${tr('Edit', 'Editar')} ${task.title}`
                                  : `${tr('View', 'Ver')} ${task.title}`
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-blue-700 bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-blue-200 rounded transition-colors"
                            >
                              {rowEditable ? (
                                <>
                                  <Pencil className="w-3 h-3" />
                                  <span>{tr('Edit', 'Editar')}</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3" />
                                  <span>{tr('View', 'Ver')}</span>
                                </>
                              )}
                            </button>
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
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Clean 2-Line Rows */}
            <ul className="lg:hidden divide-y divide-slate-200">
              {paginatedTasks.map((task) => {
                const assignee = staffMap.get(task.assigneeId);
                const isMine = task.assigneeId === currentUser.staffId;
                const rowEditable =
                  canEditOperations &&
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
                      <button
                        type="button"
                        onClick={() => setEditingTaskId(task.id)}
                        className="flex items-baseline gap-2 min-w-0 text-left flex-1"
                      >
                        <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                          {task.scheduledTime}
                        </span>
                        <span className="text-xs sm:text-sm font-medium text-slate-900 leading-snug">
                          {task.title}
                        </span>
                      </button>
                      <span
                        className={`text-[11px] shrink-0 pt-0.5 ${getPriorityTextClass(task.priority)}`}
                      >
                        {translateValue(lang, task.priority)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-slate-500 min-w-0 truncate">
                        <span className={isMine ? 'font-semibold text-blue-700' : 'text-slate-600'}>
                          {assignee?.name ?? tr('Unassigned', 'Não atribuído')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{translateValue(lang, task.type)}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {rowEditable ? (
                          <select
                            aria-label={`${tr('Status for', 'Estado de')} ${task.title}`}
                            value={task.status}
                            onChange={(e) =>
                              onUpdateTask(task.id, {
                                status: e.target.value as DailyTaskStatus,
                              })
                            }
                            className={`min-h-[38px] px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700 ${getStatusTextClass(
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
                          <span className={`text-xs ${getStatusTextClass(task.status)}`}>
                            {translateValue(lang, task.status)}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => setEditingTaskId(task.id)}
                          aria-label={
                            rowEditable
                              ? `${tr('Edit', 'Editar')} ${task.title}`
                              : `${tr('Details for', 'Detalhes de')} ${task.title}`
                          }
                          className="min-h-[38px] px-2.5 py-1 inline-flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{tr('Details', 'Detalhes')}</span>
                        </button>

                        {canCreateAndAssign && (
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task.id)}
                            aria-label={`${tr('Delete', 'Eliminar')} ${task.title}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-red-700 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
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

      {/* Add & Assign Daily Task Modal (Admin & Supervisor only) */}
      {showAddModal && canCreateAndAssign && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-daily-task-title"
        >
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-200 shrink-0">
              <h3 id="add-daily-task-title" className="text-sm font-semibold text-slate-900">
                {tr('Create & Assign Daily Task', 'Criar e Atribuir Tarefa Diária')}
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

            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Task Description', 'Descrição da Tarefa')}
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={tr(
                    'e.g. Inspect fiber patch panel at Hub 03',
                    'ex. Inspecionar painel de fibra no Hub 03'
                  )}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Type', 'Tipo')}
                  </label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as DailyTaskType)}
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {TASK_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {translateValue(lang, type)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Assign To', 'Atribuir a')}
                  </label>
                  <select
                    value={newAssignee}
                    onChange={(e) => setNewAssignee(e.target.value)}
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Priority', 'Prioridade')}
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {translateValue(lang, p)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Scheduled Time', 'Hora Agendada')}
                  </label>
                  <input
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Status', 'Estado')}
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as DailyTaskStatus)}
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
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
                  {tr('Notes', 'Notas')}
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder={tr(
                    'Site ID, permit details, operational notes...',
                    'ID do site, autorizações, notas operacionais...'
                  )}
                  className="w-full min-h-[36px] px-3 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[34px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
              >
                {tr('Cancel', 'Cancelar')}
              </button>
              <button
                type="submit"
                className="min-h-[34px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                {tr('Create & Assign', 'Criar e Atribuir')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Task Details / Edit Modal */}
      {activeTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-daily-task-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-lg">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <h3 id="edit-daily-task-title" className="text-sm font-semibold text-slate-900">
                  {canEditActiveTask
                    ? tr('Edit Daily Task', 'Editar Tarefa Diária')
                    : tr('Daily Task Details', 'Detalhes da Tarefa Diária')}
                </h3>
                {!canEditActiveTask && (
                  <p className="text-[11px] text-slate-500">
                    {tr(
                      'Read-only — only the assigned engineer, a Supervisor, or Admin can edit.',
                      'Somente leitura — apenas o técnico atribuído, Supervisor ou Administrador pode editar.'
                    )}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setEditingTaskId(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded shrink-0"
                aria-label={tr('Close modal', 'Fechar janela')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Task Description', 'Descrição da Tarefa')}
                </label>
                <input
                  type="text"
                  disabled={!canEditActiveTask}
                  value={activeTask.title}
                  onChange={(e) => onUpdateTask(activeTask.id, { title: e.target.value })}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Type', 'Tipo')}
                  </label>
                  <select
                    disabled={!canEditActiveTask}
                    value={activeTask.type}
                    onChange={(e) =>
                      onUpdateTask(activeTask.id, { type: e.target.value as DailyTaskType })
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                  >
                    {TASK_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {translateValue(lang, type)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Assignee', 'Responsável')}
                  </label>
                  <select
                    disabled={!canCreateAndAssign}
                    value={activeTask.assigneeId}
                    onChange={(e) => onUpdateTask(activeTask.id, { assigneeId: e.target.value })}
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                  >
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Priority', 'Prioridade')}
                  </label>
                  <select
                    disabled={!canEditActiveTask}
                    value={activeTask.priority}
                    onChange={(e) =>
                      onUpdateTask(activeTask.id, { priority: e.target.value as TaskPriority })
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {translateValue(lang, p)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr('Scheduled Time', 'Hora Agendada')}
                  </label>
                  <input
                    type="time"
                    disabled={!canEditActiveTask}
                    value={activeTask.scheduledTime}
                    onChange={(e) =>
                      onUpdateTask(activeTask.id, { scheduledTime: e.target.value })
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr('Status', 'Estado')}
                </label>
                <select
                  disabled={!canEditActiveTask}
                  value={activeTask.status}
                  onChange={(e) =>
                    onUpdateTask(activeTask.id, { status: e.target.value as DailyTaskStatus })
                  }
                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700 disabled:bg-slate-50"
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
                  {tr('Notes', 'Notas')}
                </label>
                <textarea
                  rows={2}
                  disabled={!canEditActiveTask}
                  value={activeTask.notes}
                  onChange={(e) => onUpdateTask(activeTask.id, { notes: e.target.value })}
                  placeholder={tr('No operational notes recorded.', 'Sem notas operacionais registadas.')}
                  className="w-full px-3 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 disabled:bg-slate-50 resize-none"
                />
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setEditingTaskId(null)}
                className="min-h-[34px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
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
