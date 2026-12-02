import type {
  AccessPrivilegeRole,
  CustomBasicPrivileges,
  NavSection,
} from '../types/operations';

export type BasicPrivilegeKey = keyof CustomBasicPrivileges;

export interface RolePermissions {
  allowedSections: NavSection[];
  canEditOperations: boolean;
  canCreateAndAssignTasks: boolean;
  canManageStaffProfiles: boolean;
  canManageStaffShifts: boolean;
  canManageCompanyInfo: boolean;
  canExportReports: boolean;
  canCustomizeBasicPrivileges: boolean;
}

export interface BasicPrivilegeDefinition {
  key: BasicPrivilegeKey;
  label: string;
  description: string;
  adminOnlyToGrant: boolean;
}

export const BASIC_PRIVILEGE_DEFINITIONS: BasicPrivilegeDefinition[] = [
  {
    key: 'canCreateAndAssignTasks',
    label: 'Create & Assign Tasks',
    description: 'Create, assign, reschedule, and remove daily or monthly tasks',
    adminOnlyToGrant: false,
  },
  {
    key: 'canEditOperations',
    label: 'Edit NOC & Incidents',
    description: 'Update assigned tasks, NOC shift events, and log incidents',
    adminOnlyToGrant: false,
  },
  {
    key: 'canExportReports',
    label: 'Pull Excel Reports',
    description: 'Build and export Excel (.xlsx) reports under Report & Indicators',
    adminOnlyToGrant: false,
  },
  {
    key: 'canManageStaffShifts',
    label: 'Manage Staff Shifts',
    description: 'View Staff roster and update shift windows or availability',
    adminOnlyToGrant: false,
  },
  {
    key: 'canManageStaffProfiles',
    label: 'Manage Staff & Logins',
    description: 'Add new staff, enable logins, and trigger password resets',
    adminOnlyToGrant: true,
  },
  {
    key: 'canManageCompanyInfo',
    label: 'Manage Company Info',
    description: 'Edit company name, department, contact info, and report logo',
    adminOnlyToGrant: true,
  },
];

const CORE_SECTIONS: NavSection[] = [
  'dashboard',
  'noc-shift',
  'daily-tasks',
  'monthly-tasks',
  'monthly-plan',
  'reports',
];

export const ROLE_PERMISSIONS: Record<AccessPrivilegeRole, RolePermissions> = {
  Admin: {
    allowedSections: [...CORE_SECTIONS, 'staff'],
    canEditOperations: true,
    canCreateAndAssignTasks: true,
    canManageStaffProfiles: true,
    canManageStaffShifts: true,
    canManageCompanyInfo: true,
    canExportReports: true,
    canCustomizeBasicPrivileges: true,
  },
  Supervisor: {
    allowedSections: [...CORE_SECTIONS, 'staff'],
    canEditOperations: true,
    canCreateAndAssignTasks: true,
    canManageStaffProfiles: false,
    canManageStaffShifts: true,
    canManageCompanyInfo: false,
    canExportReports: true,
    canCustomizeBasicPrivileges: false,
  },
  Operator: {
    allowedSections: [...CORE_SECTIONS],
    canEditOperations: true,
    canCreateAndAssignTasks: false,
    canManageStaffProfiles: false,
    canManageStaffShifts: false,
    canManageCompanyInfo: false,
    canExportReports: false,
    canCustomizeBasicPrivileges: false,
  },
  Viewer: {
    allowedSections: [...CORE_SECTIONS],
    canEditOperations: false,
    canCreateAndAssignTasks: false,
    canManageStaffProfiles: false,
    canManageStaffShifts: false,
    canManageCompanyInfo: false,
    canExportReports: false,
    canCustomizeBasicPrivileges: false,
  },
};

export function getRolePermissions(role?: AccessPrivilegeRole): RolePermissions {
  return ROLE_PERMISSIONS[role ?? 'Operator'] ?? ROLE_PERMISSIONS.Operator;
}

export function resolveUserPermissions(
  role?: AccessPrivilegeRole,
  customPrivileges?: CustomBasicPrivileges,
  isProtectedLeadAdmin?: boolean
): RolePermissions {
  const effectiveRole: AccessPrivilegeRole = isProtectedLeadAdmin
    ? 'Admin'
    : (role ?? 'Operator');
  const base = getRolePermissions(effectiveRole);

  if (isProtectedLeadAdmin || !customPrivileges) {
    return base;
  }

  const canEditOperations =
    typeof customPrivileges.canEditOperations === 'boolean'
      ? customPrivileges.canEditOperations
      : base.canEditOperations;
  const canCreateAndAssignTasks =
    typeof customPrivileges.canCreateAndAssignTasks === 'boolean'
      ? customPrivileges.canCreateAndAssignTasks
      : base.canCreateAndAssignTasks;
  const canManageStaffProfiles =
    typeof customPrivileges.canManageStaffProfiles === 'boolean'
      ? customPrivileges.canManageStaffProfiles
      : base.canManageStaffProfiles;
  const canManageStaffShifts =
    typeof customPrivileges.canManageStaffShifts === 'boolean'
      ? customPrivileges.canManageStaffShifts
      : base.canManageStaffShifts;
  const canManageCompanyInfo =
    typeof customPrivileges.canManageCompanyInfo === 'boolean'
      ? customPrivileges.canManageCompanyInfo
      : base.canManageCompanyInfo;
  const canExportReports =
    typeof customPrivileges.canExportReports === 'boolean'
      ? customPrivileges.canExportReports
      : base.canExportReports;

  const canCustomizeBasicPrivileges =
    effectiveRole === 'Admin' || canManageStaffProfiles;

  const canSeeStaff =
    effectiveRole === 'Admin' ||
    effectiveRole === 'Supervisor' ||
    canManageStaffProfiles ||
    canManageStaffShifts ||
    canCustomizeBasicPrivileges;

  return {
    allowedSections: canSeeStaff ? [...CORE_SECTIONS, 'staff'] : [...CORE_SECTIONS],
    canEditOperations,
    canCreateAndAssignTasks,
    canManageStaffProfiles,
    canManageStaffShifts,
    canManageCompanyInfo,
    canExportReports,
    canCustomizeBasicPrivileges,
  };
}

export function sanitizeCustomPrivileges(
  raw: unknown,
  baseRole: AccessPrivilegeRole,
  allowAdminOnlyKeys = true
): CustomBasicPrivileges | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const base = getRolePermissions(baseRole);
  const input = raw as Record<string, unknown>;
  const cleaned: CustomBasicPrivileges = {};

  for (const def of BASIC_PRIVILEGE_DEFINITIONS) {
    if (!allowAdminOnlyKeys && def.adminOnlyToGrant) continue;
    const val = input[def.key];
    if (typeof val === 'boolean' && val !== base[def.key]) {
      cleaned[def.key] = val;
    }
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function hasCustomPrivileges(
  role?: AccessPrivilegeRole,
  customPrivileges?: CustomBasicPrivileges
): boolean {
  if (!customPrivileges) return false;
  const base = getRolePermissions(role);
  return BASIC_PRIVILEGE_DEFINITIONS.some((def) => {
    const val = customPrivileges[def.key];
    return typeof val === 'boolean' && val !== base[def.key];
  });
}

export function countCustomPrivilegeOverrides(
  role?: AccessPrivilegeRole,
  customPrivileges?: CustomBasicPrivileges
): number {
  if (!customPrivileges) return 0;
  const base = getRolePermissions(role);
  return BASIC_PRIVILEGE_DEFINITIONS.filter((def) => {
    const val = customPrivileges[def.key];
    return typeof val === 'boolean' && val !== base[def.key];
  }).length;
}

export function canAccessSection(
  role: AccessPrivilegeRole | undefined,
  section: NavSection,
  customPrivileges?: CustomBasicPrivileges,
  isProtectedLeadAdmin?: boolean
): boolean {
  return resolveUserPermissions(role, customPrivileges, isProtectedLeadAdmin).allowedSections.includes(
    section
  );
}

/**
 * Staff with task creation/assignment privilege can edit any operational task;
 * Operators with edit privilege can edit ONLY tasks assigned to them;
 * Read-only Viewers (or revoked edit privilege) cannot edit.
 */
export function canEditAssignedTask(
  role: AccessPrivilegeRole | undefined,
  userStaffId: string | undefined,
  taskAssigneeId: string,
  customPrivileges?: CustomBasicPrivileges,
  isProtectedLeadAdmin?: boolean
): boolean {
  const perms = resolveUserPermissions(role, customPrivileges, isProtectedLeadAdmin);
  if (!perms.canEditOperations) return false;
  if (perms.canCreateAndAssignTasks) return true;
  return Boolean(userStaffId) && taskAssigneeId === userStaffId;
}
