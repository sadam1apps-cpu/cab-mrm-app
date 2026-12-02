export type NavSection =
  | 'dashboard'
  | 'daily-tasks'
  | 'monthly-tasks'
  | 'monthly-plan'
  | 'reports'
  | 'noc-shift'
  | 'staff';

export type TaskPriority = 'Critical' | 'High' | 'Medium' | 'Low';
export type DailyTaskStatus = 'Pending' | 'In Progress' | 'Completed' | 'Overdue';
export type MonthlyTaskStatus = 'Planned' | 'In Progress' | 'Completed' | 'Overdue';

export type DailyTaskType =
  | 'Preventive Check'
  | 'Transmission Audit'
  | 'RF Optimization'
  | 'Power & Battery'
  | 'Core Inspection'
  | 'NOC Handover'
  | 'Hardware Service';

export interface DailyTask {
  id: string;
  title: string;
  type: DailyTaskType;
  assigneeId: string;
  priority: TaskPriority;
  scheduledTime: string; // HH:MM 24h
  status: DailyTaskStatus;
  notes: string;
}

export type WeekNumber = 1 | 2 | 3 | 4;

export interface MonthlyTask {
  id: string;
  title: string;
  category: string;
  weekOfMonth: WeekNumber;
  dueDate: string; // YYYY-MM-DD
  assigneeId: string;
  status: MonthlyTaskStatus;
  evidenceTitle: string;
  evidenceSummary: string;
  evidenceReference: string;
}

export type NocCategory =
  | 'site_down'
  | 'cell_link_downtime'
  | 'recovery_rescue'
  | 'single_cell_down';

export type ShiftWindow = 'Morning' | 'Afternoon' | 'Night';
export type NocEventStatus = 'Active' | 'Investigating' | 'Dispatched' | 'Restored';
export type SeverityLevel = 'Critical' | 'Major' | 'Minor';

export interface NocEvent {
  id: string;
  category: NocCategory;
  siteOrCellId: string;
  region: string;
  shift: ShiftWindow;
  startedAt: string;
  durationMinutes: number;
  severity: SeverityLevel;
  status: NocEventStatus;
  assigneeId: string;
  summary: string;
  recoveryAction: string;
}

export type IncidentStatus = 'Open' | 'Mitigated' | 'Closed';

export interface IncidentRecord {
  id: string;
  timestamp: string;
  category: string;
  severity: SeverityLevel;
  siteOrLink: string;
  rootCause: string;
  mttrMinutes: number;
  status: IncidentStatus;
  ownerId: string;
}

export type StaffShift = 'Morning' | 'Afternoon' | 'Night' | 'Day';
export type StaffAvailability = 'On Shift' | 'Field Dispatched' | 'Off Duty' | 'On Leave';
export type AccessPrivilegeRole = 'Admin' | 'Supervisor' | 'Operator' | 'Viewer';

export interface CustomBasicPrivileges {
  canEditOperations?: boolean;
  canCreateAndAssignTasks?: boolean;
  canExportReports?: boolean;
  canManageStaffShifts?: boolean;
  canManageStaffProfiles?: boolean;
  canManageCompanyInfo?: boolean;
}

export interface StaffMember {
  id: string;
  name: string;
  role: string;
  specialty: string;
  shift: StaffShift;
  phoneExt: string;
  radioId: string;
  availability: StaffAvailability;
  email?: string;
  accessRole?: AccessPrivilegeRole;
  customPrivileges?: CustomBasicPrivileges;
}

export interface AuthenticatedUser {
  staffId: string;
  name: string;
  role: string;
  shift: StaffShift;
  radioId: string;
  email?: string;
  accessRole: AccessPrivilegeRole;
  isAdmin: boolean;
  customPrivileges?: CustomBasicPrivileges;
}

export interface SetupStaffOption {
  id: string;
  name: string;
  radioId: string;
}

export interface AuthStatusPayload {
  needsInitialSetup: boolean;
  envPasscodeActive: boolean;
  setupStaffOptions?: SetupStaffOption[];
  companyLogoDataUrl?: string | null;
  companyName?: string;
}

export interface CompanyProfile {
  companyName: string;
  departmentName: string;
  contactInfo: string;
  logoDataUrl: string | null;
}

export interface WorkspacePayload {
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents: NocEvent[];
  incidents: IncidentRecord[];
  staff: StaffMember[];
  companyProfile?: CompanyProfile;
  staffCredentialIds: string[];
  staffPendingResetIds?: string[];
  adminStaffId: string | null;
  currentUser?: AuthenticatedUser;
}
