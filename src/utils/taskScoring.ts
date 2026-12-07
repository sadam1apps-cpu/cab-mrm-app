import type { MonthlyTask } from '../types/operations';

export function getMonthlyTaskPeriod(task: Pick<MonthlyTask, 'evaluationPeriod' | 'dueDate'>): string {
  if (task.evaluationPeriod && /^\d{4}-\d{2}$/.test(task.evaluationPeriod.trim())) {
    return task.evaluationPeriod.trim();
  }
  return /^\d{4}-\d{2}/.test(task.dueDate) ? task.dueDate.slice(0, 7) : '';
}

export function getMonthlyPeriodOptions(monthlyTasks: MonthlyTask[]): string[] {
  const periods = new Set<string>();
  for (const t of monthlyTasks) {
    const p = getMonthlyTaskPeriod(t);
    if (p) periods.add(p);
  }
  return Array.from(periods).sort((a, b) => b.localeCompare(a));
}
