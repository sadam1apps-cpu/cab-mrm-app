import {
  DailyTaskStatus,
  IncidentStatus,
  MonthlyTaskStatus,
  NocCategory,
  NocEventStatus,
  SeverityLevel,
  StaffAvailability,
  TaskPriority,
} from '../types/operations';

export function getStatusTextClass(
  status: DailyTaskStatus | MonthlyTaskStatus | NocEventStatus | IncidentStatus
): string {
  switch (status) {
    case 'Completed':
    case 'Restored':
    case 'Closed':
      return 'text-emerald-700 font-medium';
    case 'In Progress':
    case 'Investigating':
    case 'Mitigated':
      return 'text-amber-700 font-medium';
    case 'Dispatched':
      return 'text-blue-700 font-medium';
    case 'Overdue':
    case 'Active':
    case 'Open':
      return 'text-red-700 font-semibold';
    case 'Pending':
    case 'Planned':
    default:
      return 'text-slate-600 font-medium';
  }
}

export function getStatusSquareClass(
  status: DailyTaskStatus | MonthlyTaskStatus | NocEventStatus | IncidentStatus
): string {
  switch (status) {
    case 'Completed':
    case 'Restored':
    case 'Closed':
      return 'bg-emerald-600';
    case 'In Progress':
    case 'Investigating':
    case 'Mitigated':
      return 'bg-amber-600';
    case 'Dispatched':
      return 'bg-blue-700';
    case 'Overdue':
    case 'Active':
    case 'Open':
      return 'bg-red-600';
    case 'Pending':
    case 'Planned':
    default:
      return 'bg-slate-400';
  }
}

export function getPriorityTextClass(priority: TaskPriority | SeverityLevel): string {
  switch (priority) {
    case 'Critical':
      return 'text-red-700 font-semibold';
    case 'High':
    case 'Major':
      return 'text-amber-700 font-semibold';
    case 'Medium':
    case 'Minor':
      return 'text-slate-800 font-medium';
    case 'Low':
    default:
      return 'text-slate-500 font-medium';
  }
}

export function getAvailabilityTextClass(availability: StaffAvailability): string {
  switch (availability) {
    case 'On Shift':
      return 'text-emerald-700 font-medium';
    case 'Field Dispatched':
      return 'text-blue-700 font-medium';
    case 'On Leave':
      return 'text-amber-700 font-medium';
    case 'Off Duty':
    default:
      return 'text-slate-500 font-medium';
  }
}

export const NOC_CATEGORY_META: Record<
  NocCategory,
  { label: string; shortLabel: string; description: string }
> = {
  site_down: {
    label: 'Site Down',
    shortLabel: 'Site Down',
    description: 'Full site outages caused by commercial power loss, battery exhaustion, or transport cut.',
  },
  cell_link_downtime: {
    label: 'Cell / Link Downtime',
    shortLabel: 'Cell / Link',
    description: 'Microwave, fiber backhaul, or multi-sector link degradation and packet loss events.',
  },
  recovery_rescue: {
    label: 'Recovery / Rescue',
    shortLabel: 'Recovery / Rescue',
    description: 'Active field dispatch operations: generator deployment, fiber splicing, and hardware swaps.',
  },
  single_cell_down: {
    label: 'Single Cell Down',
    shortLabel: 'Single Cell',
    description: 'Standalone cell outages isolated to an individual sector, RRU, CPRI link, or carrier.',
  },
};
