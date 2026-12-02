import React, { useMemo, useState } from 'react';
import type {
  AuthenticatedUser,
  MonthlyTask,
  StaffMember,
  WeekNumber,
} from '../types/operations';
import { getStatusSquareClass, getStatusTextClass } from '../utils/formatters';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatWeekLabel,
  formatWeekShort,
  translateValue,
} from '../i18n/translations';

type MonthlyPlanTab = 'my-tasks' | 'others';

interface MonthlyPlanViewProps {
  tasks: MonthlyTask[];
  staff: StaffMember[];
  currentUser: AuthenticatedUser;
  canEdit: boolean;
  onMoveTaskWeek: (taskId: string, week: WeekNumber) => void;
}

const getCurrentMonthWeeks = (
  lang: 'en' | 'pt',
  locale: string
): { week: WeekNumber; label: string; dateRange: string }[] => {
  const now = new Date();
  const monthShort = now.toLocaleDateString(locale, { month: 'short' });
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return [
    { week: 1, label: formatWeekLabel(lang, 1), dateRange: `${monthShort} 01–07` },
    { week: 2, label: formatWeekLabel(lang, 2), dateRange: `${monthShort} 08–14` },
    { week: 3, label: formatWeekLabel(lang, 3), dateRange: `${monthShort} 15–21` },
    { week: 4, label: formatWeekLabel(lang, 4), dateRange: `${monthShort} 22–${lastDay}` },
  ];
};

export const MonthlyPlanView: React.FC<MonthlyPlanViewProps> = ({
  tasks,
  staff,
  currentUser,
  canEdit,
  onMoveTaskWeek,
}) => {
  const { lang, locale, tr } = useLanguage();
  const weeks = useMemo(() => getCurrentMonthWeeks(lang, locale), [lang, locale]);
  const [activeTab, setActiveTab] = useState<MonthlyPlanTab>('my-tasks');
  const [mobileWeek, setMobileWeek] = useState<'all' | WeekNumber>('all');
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

  const scopedTasks = useMemo(() => {
    if (activeTab === 'my-tasks') {
      return tasks.filter((t) => t.assigneeId === currentUser.staffId);
    }
    return tasks.filter((t) => t.assigneeId !== currentUser.staffId);
  }, [tasks, activeTab, currentUser.staffId]);

  const weeklySummary = useMemo(() => {
    return weeks.map((w) => {
      const items = scopedTasks.filter((t) => t.weekOfMonth === w.week);
      const completed = items.filter((t) => t.status === 'Completed').length;
      const inProgress = items.filter((t) => t.status === 'In Progress').length;
      const overdue = items.filter((t) => t.status === 'Overdue').length;
      const pct = items.length > 0 ? Math.round((completed / items.length) * 100) : 0;
      return { ...w, items, completed, inProgress, overdue, pct };
    });
  }, [scopedTasks, weeks]);

  const staffDistribution = useMemo(() => {
    return staff
      .map((member) => {
        const assigned = scopedTasks.filter((t) => t.assigneeId === member.id);
        const byWeek = weeks.map(
          (w) => assigned.filter((t) => t.weekOfMonth === w.week).length
        );
        return {
          member,
          total: assigned.length,
          byWeek,
        };
      })
      .filter((row) => row.total > 0);
  }, [staff, scopedTasks, weeks]);

  const completedTotal = scopedTasks.filter((t) => t.status === 'Completed').length;

  return (
    <div className="space-y-3.5">
        {/* Dedicated My Tasks | Others Tab Header */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4">
            <div role="tablist" aria-label={tr('Monthly plan views', 'Vistas do plano mensal')} className="flex items-center gap-1">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'my-tasks'}
                onClick={() => setActiveTab('my-tasks')}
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
                onClick={() => setActiveTab('others')}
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

            <div className="flex items-center gap-4 py-2 shrink-0">
              <div className="hidden md:flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-xs bg-emerald-600" aria-hidden="true" />
                  <span>{translateValue(lang, 'Completed')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-xs bg-amber-500" aria-hidden="true" />
                  <span>{translateValue(lang, 'In Progress')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-xs bg-red-600" aria-hidden="true" />
                  <span>{translateValue(lang, 'Overdue')}</span>
                </span>
              </div>
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                {completedTotal}/{scopedTasks.length} {tr('completed', 'concluídas')}
              </span>
            </div>
          </div>

          {/* Mobile Week Jump Strip */}
          <div className="md:hidden px-3 py-2 border-t border-slate-200 bg-slate-50/60 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500 shrink-0">
              {tr('Week Focus', 'Foco Semanal')}
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md">
              <button
                type="button"
                onClick={() => setMobileWeek('all')}
                className={`min-h-[30px] px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  mobileWeek === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tr('All', 'Todas')}
              </button>
              {weeks.map((wk) => (
                <button
                  key={wk.week}
                  type="button"
                  onClick={() => setMobileWeek(wk.week)}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    mobileWeek === wk.week
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {formatWeekShort(lang, wk.week)}
                </button>
              ))}
            </div>
          </div>
        </div>

      {/* 4-Week Distribution Board with Integrated Progress Headers */}
      <section aria-label={tr('Tasks Distributed by Week', 'Tarefas Distribuídas por Semana')}>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
          {weeklySummary.map((w) => (
            <div
              key={w.week}
              className={`bg-white border border-slate-200 rounded-lg overflow-hidden flex-col ${
                mobileWeek === 'all' || mobileWeek === w.week ? 'flex' : 'hidden md:flex'
              }`}
            >
              <div className="px-3.5 py-2.5 bg-slate-50/80 border-b border-slate-200 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-900">{w.label}</span>
                    <span className="text-[11px] font-mono text-slate-500">{w.dateRange}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums shrink-0">
                    {w.items.length} · {w.pct}%
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-200/80 rounded-sm overflow-hidden flex">
                  {w.items.length > 0 && (
                    <>
                      <div
                        className="h-full bg-emerald-600"
                        style={{ width: `${(w.completed / w.items.length) * 100}%` }}
                      />
                      <div
                        className="h-full bg-amber-500"
                        style={{ width: `${(w.inProgress / w.items.length) * 100}%` }}
                      />
                      <div
                        className="h-full bg-red-600"
                        style={{ width: `${(w.overdue / w.items.length) * 100}%` }}
                      />
                    </>
                  )}
                </div>
              </div>

              {w.items.length === 0 ? (
                <div className="px-3.5 py-6 text-center text-xs text-slate-400">
                  {tr('No tasks allocated.', 'Sem tarefas alocadas.')}
                </div>
              ) : (
                <ul className="divide-y divide-slate-200 flex-1">
                  {w.items.map((task) => {
                    const member = staffMap.get(task.assigneeId);
                    const isMine = task.assigneeId === currentUser.staffId;
                    return (
                      <li key={task.id} className="px-3.5 py-2.5 space-y-1.5">
                        <div
                          className="text-xs font-medium text-slate-900 leading-snug line-clamp-2"
                          title={`${task.title} — ${translateValue(lang, task.category)}`}
                        >
                          {task.title}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span
                            className={`truncate ${isMine ? 'font-semibold text-blue-700' : ''}`}
                          >
                            {member?.name ?? tr('Unassigned', 'Não atribuído')}
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            {task.dueDate.slice(5)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <span
                              className={`w-1.5 h-1.5 rounded-xs shrink-0 ${getStatusSquareClass(
                                task.status
                              )}`}
                              aria-hidden="true"
                            />
                            <span className={getStatusTextClass(task.status)}>
                              {translateValue(lang, task.status)}
                            </span>
                          </span>

                          {canEdit ? (
                            <select
                              aria-label={`${tr('Move', 'Mover')} ${task.title} ${tr('to another week', 'para outra semana')}`}
                              value={task.weekOfMonth}
                              onChange={(e) =>
                                onMoveTaskWeek(task.id, Number(e.target.value) as WeekNumber)
                              }
                              className="min-h-[32px] lg:min-h-[26px] px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 hover:border-slate-300 rounded cursor-pointer focus:outline-none focus:border-blue-700"
                            >
                              {weeks.map((wk) => (
                                <option key={wk.week} value={wk.week}>
                                  {formatWeekShort(lang, wk.week)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] font-mono text-slate-500">
                              {formatWeekShort(lang, task.weekOfMonth)}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Compact Engineer Load Distribution Matrix */}
      {staffDistribution.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-xs font-semibold text-slate-800">
              {tr('Engineer Workload by Week', 'Carga de Trabalho por Semana')}
            </h2>
          </div>

          <div className="hidden md:block">
            <table className="w-full text-left border-collapse table-fixed">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                  <th className="py-2 px-4 w-[28%]">{tr('Engineer', 'Técnico')}</th>
                  <th className="py-2 px-3 w-[32%]">{tr('Role', 'Função')}</th>
                  <th className="py-2 px-3 w-[8%] text-right">{formatWeekShort(lang, 1)}</th>
                  <th className="py-2 px-3 w-[8%] text-right">{formatWeekShort(lang, 2)}</th>
                  <th className="py-2 px-3 w-[8%] text-right">{formatWeekShort(lang, 3)}</th>
                  <th className="py-2 px-3 w-[8%] text-right">{formatWeekShort(lang, 4)}</th>
                  <th className="py-2 px-4 w-[8%] text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {staffDistribution.map(({ member, total, byWeek }) => (
                  <tr key={member.id} className="hover:bg-slate-50/70">
                    <td
                      className={`py-1.5 px-4 font-medium truncate ${
                        member.id === currentUser.staffId ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {member.name}
                    </td>
                    <td className="py-1.5 px-3 text-slate-600 truncate">{member.role}</td>
                    {byWeek.map((count, idx) => (
                      <td
                        key={idx}
                        className={`py-1.5 px-3 text-right font-mono tabular-nums ${
                          count > 0 ? 'text-slate-900 font-medium' : 'text-slate-300'
                        }`}
                      >
                        {count}
                      </td>
                    ))}
                    <td className="py-1.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="md:hidden divide-y divide-slate-200">
            {staffDistribution.map(({ member, total, byWeek }) => (
              <li key={member.id} className="p-3 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-semibold truncate ${
                        member.id === currentUser.staffId ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {member.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{member.role}</div>
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                    {total} total
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px] tabular-nums">
                  {byWeek.map((count, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between px-2 py-1 rounded bg-slate-50 border border-slate-200"
                    >
                      <span className="text-slate-400">{formatWeekShort(lang, idx + 1)}</span>
                      <span className={count > 0 ? 'text-slate-900 font-semibold' : 'text-slate-300'}>
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
