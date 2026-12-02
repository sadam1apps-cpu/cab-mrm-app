import React, { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type {
  AuthenticatedUser,
  DailyTask,
  DailyTaskStatus,
  MonthlyTask,
  NavSection,
  NocCategory,
  NocEvent,
  StaffMember,
} from '../types/operations';
import {
  getAvailabilityTextClass,
  getPriorityTextClass,
  getStatusSquareClass,
  getStatusTextClass,
} from '../utils/formatters';
import { AssignmentScopeFilter, type AssignmentScope } from './AssignmentScopeFilter';
import { canEditAssignedTask } from '../utils/permissions';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatWeekShort,
  getNocCategoryMeta,
  translateValue,
} from '../i18n/translations';

interface DashboardViewProps {
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents: NocEvent[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEdit: boolean;
  canCreateAndAssign: boolean;
  canViewStaffRoster: boolean;
  onNavigate: (section: NavSection, nocFilter?: NocCategory) => void;
  onUpdateDailyStatus: (id: string, status: DailyTaskStatus) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  dailyTasks,
  monthlyTasks,
  nocEvents,
  staff,
  currentUser,
  canEdit,
  canCreateAndAssign,
  canViewStaffRoster,
  onNavigate,
  onUpdateDailyStatus,
}) => {
  const { lang, tr } = useLanguage();
  const [queueScope, setQueueScope] = useState<AssignmentScope>('all');
  const totalDaily = dailyTasks.length;
  const totalMonthly = monthlyTasks.length;
  const totalTasks = totalDaily + totalMonthly;

  const completedToday = dailyTasks.filter((t) => t.status === 'Completed').length;
  const completedMonthly = monthlyTasks.filter((t) => t.status === 'Completed').length;
  const totalCompleted = completedToday + completedMonthly;

  const overdueDaily = dailyTasks.filter((t) => t.status === 'Overdue').length;
  const overdueMonthly = monthlyTasks.filter((t) => t.status === 'Overdue').length;
  const totalOverdue = overdueDaily + overdueMonthly;

  const completionRate = totalTasks > 0 ? Math.round((totalCompleted / totalTasks) * 100) : 0;
  const dailyCompletionRate =
    totalDaily > 0 ? Math.round((completedToday / totalDaily) * 100) : 0;

  const staffMap = new Map(staff.map((s) => [s.id, s]));

  const nocCategories: NocCategory[] = [
    'site_down',
    'cell_link_downtime',
    'recovery_rescue',
    'single_cell_down',
  ];

  const openDailyMineCount = useMemo(
    () =>
      dailyTasks.filter(
        (t) => t.status !== 'Completed' && t.assigneeId === currentUser.staffId
      ).length,
    [dailyTasks, currentUser.staffId]
  );

  const priorityQueue = [...dailyTasks]
    .filter((t) => {
      if (t.status === 'Completed') return false;
      if (queueScope === 'mine' && t.assigneeId !== currentUser.staffId) return false;
      if (queueScope === 'others' && t.assigneeId === currentUser.staffId) return false;
      return true;
    })
    .sort((a, b) => {
      const order: Record<string, number> = {
        Overdue: 0,
        'In Progress': 1,
        Pending: 2,
      };
      return (order[a.status] ?? 3) - (order[b.status] ?? 3);
    })
    .slice(0, 5);

  const weeklyDistribution = ([1, 2, 3, 4] as const).map((week) => {
    const items = monthlyTasks.filter((t) => t.weekOfMonth === week);
    const done = items.filter((t) => t.status === 'Completed').length;
    const overdue = items.filter((t) => t.status === 'Overdue').length;
    const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;
    return { week, total: items.length, done, overdue, pct };
  });

  const activeStaff = staff
    .filter((s) => s.availability === 'On Shift' || s.availability === 'Field Dispatched')
    .slice(0, 4);

  return (
    <div className="space-y-3">
      {/* Top 4 Headline KPIs */}
      <section aria-label={tr('Task Control Key Indicators', 'Indicadores Principais de Controlo de Tarefas')}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">{tr('Total Tasks', 'Total de Tarefas')}</div>
            <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
                {totalTasks}
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {totalDaily}D · {totalMonthly}M
              </span>
            </div>
          </div>

          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">{tr('Completed Today', 'Concluídas Hoje')}</div>
            <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <span className="text-xl font-semibold text-emerald-700 font-mono tabular-nums">
                {completedToday}
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {dailyCompletionRate}% {tr('daily', 'diário')}
              </span>
            </div>
          </div>

          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="text-xs font-medium text-slate-500">{tr('Overdue', 'Em Atraso')}</div>
            <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <span
                className={`text-xl font-semibold font-mono tabular-nums ${
                  totalOverdue > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {totalOverdue}
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {overdueDaily}D · {overdueMonthly}M
              </span>
            </div>
          </div>

          <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">{tr('Completion', 'Conclusão')}</span>
              <span className="text-xs font-semibold text-slate-900 font-mono tabular-nums">
                {completionRate}%
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
              <div
                className="h-full bg-blue-700 transition-all duration-200"
                style={{ width: `${completionRate}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* NOC Shift Strip */}
      <section aria-label={tr('NOC Shift Operational Breakdown', 'Resumo Operacional do Turno NOC')} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-2 bg-slate-50/70 border-b border-slate-200">
          <h2 className="text-xs font-semibold text-slate-800">{tr('NOC Shift', 'Turno NOC')}</h2>
          <button
            type="button"
            onClick={() => onNavigate('noc-shift')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
          >
            <span>{tr('Open Console', 'Abrir Consola')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200">
          {nocCategories.map((cat) => {
            const events = nocEvents.filter((e) => e.category === cat);
            const activeCount = events.filter((e) => e.status !== 'Restored').length;
            const meta = getNocCategoryMeta(lang, cat);

            return (
              <button
                key={cat}
                type="button"
                onClick={() => onNavigate('noc-shift', cat)}
                className="group bg-white text-left px-3.5 sm:px-4 py-2.5 hover:bg-blue-50/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-700"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-slate-900 group-hover:text-blue-700 truncate transition-colors">
                    {meta.label}
                  </span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                      activeCount > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {activeCount} {tr('open', 'abertas')}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                  {events.length} total
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Split: Daily Priority Queue & Weekly Plan + Active Staff */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 items-stretch">
        {/* Daily Priority Queue (2 cols) */}
        <section className="xl:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 sm:px-4 py-2 border-b border-slate-200">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 whitespace-nowrap">
                {tr('Open Daily Queue', 'Fila Diária em Aberto')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('daily-tasks')}
                className="sm:hidden inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
              >
                <span>{tr('All Tasks', 'Todas')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-3">
              <AssignmentScopeFilter
                value={queueScope}
                onChange={setQueueScope}
                mineCount={openDailyMineCount}
                label={tr('Filter open queue by assignee', 'Filtrar fila em aberto por responsável')}
              />
              <button
                type="button"
                onClick={() => onNavigate('daily-tasks')}
                className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
              >
                <span>{tr('All Daily Tasks', 'Todas as Tarefas')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {priorityQueue.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              {queueScope === 'mine'
                ? tr('No open daily tasks assigned to you.', 'Sem tarefas diárias em aberto atribuídas a si.')
                : queueScope === 'others'
                  ? tr('No open daily tasks assigned to others.', 'Sem tarefas diárias em aberto atribuídas à equipa.')
                  : dailyTasks.length === 0
                    ? tr('No daily tasks scheduled.', 'Nenhuma tarefa diária agendada.')
                    : tr('All daily tasks completed.', 'Todas as tarefas diárias concluídas.')}
            </div>
          ) : (
            <>
              {/* Desktop Table (compact single-line rows, zero scroll) */}
              <div className="hidden lg:block flex-1">
                <table className="w-full text-left border-collapse table-fixed">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                      <th className="py-2 px-4 w-[68px]">{tr('Time', 'Hora')}</th>
                      <th className="py-2 px-3">{tr('Task', 'Tarefa')}</th>
                      <th className="py-2 px-3 w-[135px]">{tr('Assignee', 'Responsável')}</th>
                      <th className="py-2 px-3 w-[80px]">{tr('Priority', 'Prioridade')}</th>
                      <th className="py-2 px-4 w-[132px]">{tr('Status', 'Estado')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {priorityQueue.map((task) => {
                      const member = staffMap.get(task.assigneeId);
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
                        <tr key={task.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums">
                            {task.scheduledTime}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900 truncate" title={task.title}>
                            {task.title}
                          </td>
                          <td
                            className={`py-2.5 px-3 truncate ${
                              task.assigneeId === currentUser.staffId
                                ? 'font-semibold text-blue-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {member?.name ?? tr('Unassigned', 'Não atribuído')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={getPriorityTextClass(task.priority)}>
                              {translateValue(lang, task.priority)}
                            </span>
                          </td>
                          <td className="py-2.5 px-4">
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
                                    onUpdateDailyStatus(task.id, e.target.value as DailyTaskStatus)
                                  }
                                  className={`w-full text-xs bg-slate-50/70 hover:bg-white border border-slate-200 hover:border-slate-300 rounded px-2 py-1 cursor-pointer focus:outline-none focus:border-blue-700 ${getStatusTextClass(
                                    task.status
                                  )}`}
                                >
                                  <option value="Pending">{translateValue(lang, 'Pending')}</option>
                                  <option value="In Progress">{translateValue(lang, 'In Progress')}</option>
                                  <option value="Completed">{translateValue(lang, 'Completed')}</option>
                                  <option value="Overdue">{translateValue(lang, 'Overdue')}</option>
                                </select>
                              ) : (
                                <span className={getStatusTextClass(task.status)}>
                                  {translateValue(lang, task.status)}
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

              {/* Mobile & Tablet Stacked List (zero side scroll) */}
              <ul className="lg:hidden divide-y divide-slate-200">
                {priorityQueue.map((task) => {
                  const member = staffMap.get(task.assigneeId);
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
                    <li key={task.id} className="p-3.5 space-y-2">
                      <div className="text-sm font-medium text-slate-900 leading-snug">
                        {task.title}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-500">
                          <span className="font-mono text-slate-700 tabular-nums">
                            {task.scheduledTime}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              task.assigneeId === currentUser.staffId
                                ? 'font-semibold text-blue-700'
                                : ''
                            }
                          >
                            {member?.name ?? tr('Unassigned', 'Não atribuído')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={getPriorityTextClass(task.priority)}>
                            {translateValue(lang, task.priority)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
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
                                onUpdateDailyStatus(task.id, e.target.value as DailyTaskStatus)
                              }
                              className={`min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded px-2.5 py-1 focus:outline-none focus:border-blue-700 ${getStatusTextClass(
                                task.status
                              )}`}
                            >
                              <option value="Pending">{translateValue(lang, 'Pending')}</option>
                              <option value="In Progress">{translateValue(lang, 'In Progress')}</option>
                              <option value="Completed">{translateValue(lang, 'Completed')}</option>
                              <option value="Overdue">{translateValue(lang, 'Overdue')}</option>
                            </select>
                          ) : (
                            <span className={`text-xs ${getStatusTextClass(task.status)}`}>
                              {translateValue(lang, task.status)}
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        {/* Right Column: Monthly Plan & Active Staff */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-3">
          <section className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">{tr('Monthly Plan', 'Plano Mensal')}</h2>
              <button
                type="button"
                onClick={() => onNavigate('monthly-plan')}
                className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
              >
                {tr('View Plan', 'Ver Plano')}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {weeklyDistribution.map((w) => (
                <div key={w.week} className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-medium text-slate-700">{formatWeekShort(lang, w.week)}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {w.done}/{w.total} ({w.pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        w.overdue > 0 ? 'bg-amber-600' : 'bg-emerald-600'
                      }`}
                      style={{ width: `${w.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">{tr('On-Shift Staff', 'Equipa em Turno')}</h2>
              {canViewStaffRoster && (
                <button
                  type="button"
                  onClick={() => onNavigate('staff')}
                  className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
                >
                  {tr('Roster', 'Escala')} ({staff.length})
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-200">
              {activeStaff.length === 0 ? (
                <li className="px-4 py-6 text-center text-xs text-slate-500">
                  {tr('No active staff on shift.', 'Sem colaboradores ativos em turno.')}
                </li>
              ) : (
                activeStaff.map((member) => (
                  <li
                    key={member.id}
                    className="px-4 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-slate-900">{member.name}</span>
                      <span className="text-slate-400 ml-1.5">· {translateValue(lang, member.shift)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-xs ${
                          member.availability === 'On Shift' ? 'bg-emerald-600' : 'bg-blue-700'
                        }`}
                        aria-hidden="true"
                      />
                      <span className={getAvailabilityTextClass(member.availability)}>
                        {translateValue(lang, member.availability)}
                      </span>
                    </div>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
