import {
  CAB_WORKSPACE_ID,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
} from '../firebase';
import type {
  AccessPrivilegeRole,
  CompanyProfile,
  CustomBasicPrivileges,
  DailyTask,
  IncidentRecord,
  MonthlyTask,
  NocEvent,
  StaffMember,
} from '../types/operations';

const CACHE_VERSION = 'cab_workspace_cache_v1';

export interface SyncWatermarks {
  workspaceUpdatedAtMs: number | null;
  dailyTasksUpdatedAtMs: number | null;
  monthlyTasksUpdatedAtMs: number | null;
  nocEventsUpdatedAtMs: number | null;
  incidentsUpdatedAtMs: number | null;
  staffUpdatedAtMs: number | null;
  staffPrivateUpdatedAtMs: number | null;
  lastSyncedAtIso: string | null;
}

export type PendingSyncMutation =
  | {
      key: string;
      collection: 'daily_tasks';
      action: 'create' | 'update' | 'delete';
      id: string;
      data?: DailyTask;
      patch?: Partial<DailyTask> & { assigneeUid?: string };
      assigneeUid?: string;
      queuedAt: number;
    }
  | {
      key: string;
      collection: 'monthly_tasks';
      action: 'create' | 'update' | 'delete';
      id: string;
      data?: MonthlyTask;
      patch?: Partial<MonthlyTask> & { assigneeUid?: string };
      assigneeUid?: string;
      queuedAt: number;
    }
  | {
      key: string;
      collection: 'noc_events';
      action: 'create' | 'update' | 'delete';
      id: string;
      data?: NocEvent;
      patch?: Partial<NocEvent>;
      queuedAt: number;
    }
  | {
      key: string;
      collection: 'incidents';
      action: 'create' | 'update';
      id: string;
      data?: IncidentRecord;
      patch?: Partial<IncidentRecord>;
      queuedAt: number;
    }
  | {
      key: string;
      collection: 'staff';
      action: 'create' | 'update' | 'privileges';
      id: string;
      data?: StaffMember;
      patch?: Partial<StaffMember>;
      accessRole?: AccessPrivilegeRole;
      customPrivileges?: CustomBasicPrivileges;
      queuedAt: number;
    }
  | {
      key: string;
      collection: 'workspace_meta';
      action: 'update';
      id: string;
      profile: CompanyProfile;
      queuedAt: number;
    }
  | {
      key: string;
      collection: 'express_workspace';
      action: 'put';
      id: string;
      queuedAt: number;
    };

export interface CachedWorkspaceSnapshot {
  hasSeededData: boolean;
  workspaceInitialized: boolean;
  isAdminRecord?: boolean;
  memberUids: string[];
  companyProfile: CompanyProfile;
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents: NocEvent[];
  incidents: IncidentRecord[];
  staff: StaffMember[];
  staffAuthUids: Record<string, string>;
  staffCredentialIds: string[];
  staffPendingResetIds: string[];
  adminStaffId: string | null;
  watermarks: SyncWatermarks;
  pendingMutations: PendingSyncMutation[];
}

const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: 'CAB Operations',
  departmentName: 'Technical Department',
  contactInfo: 'Network Operations & Field Engineering',
  logoDataUrl: null,
};

export function createEmptyWatermarks(): SyncWatermarks {
  return {
    workspaceUpdatedAtMs: null,
    dailyTasksUpdatedAtMs: null,
    monthlyTasksUpdatedAtMs: null,
    nocEventsUpdatedAtMs: null,
    incidentsUpdatedAtMs: null,
    staffUpdatedAtMs: null,
    staffPrivateUpdatedAtMs: null,
    lastSyncedAtIso: null,
  };
}

export function createEmptyWorkspaceCache(): CachedWorkspaceSnapshot {
  return {
    hasSeededData: false,
    workspaceInitialized: false,
    memberUids: [],
    companyProfile: { ...DEFAULT_COMPANY_PROFILE },
    dailyTasks: [],
    monthlyTasks: [],
    nocEvents: [],
    incidents: [],
    staff: [],
    staffAuthUids: {},
    staffCredentialIds: [],
    staffPendingResetIds: [],
    adminStaffId: null,
    watermarks: createEmptyWatermarks(),
    pendingMutations: [],
  };
}

function getCacheStorageKey(userScope: string): string {
  const safeScope = userScope.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
  return `${CACHE_VERSION}:${FIREBASE_PROJECT_ID}:${FIRESTORE_DATABASE_ID}:${CAB_WORKSPACE_ID}:${safeScope}`;
}

export function loadWorkspaceFromLocalStorage(userScope: string): CachedWorkspaceSnapshot | null {
  if (typeof window === 'undefined' || !userScope) return null;
  try {
    const raw = window.localStorage.getItem(getCacheStorageKey(userScope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedWorkspaceSnapshot>;
    if (!parsed || typeof parsed !== 'object' || !parsed.hasSeededData) {
      return null;
    }

    const base = createEmptyWorkspaceCache();
    return {
      hasSeededData: Boolean(parsed.hasSeededData),
      workspaceInitialized: Boolean(parsed.workspaceInitialized),
      ...(typeof parsed.isAdminRecord === 'boolean' ? { isAdminRecord: parsed.isAdminRecord } : {}),
      memberUids: Array.isArray(parsed.memberUids)
        ? parsed.memberUids.filter((u): u is string => typeof u === 'string')
        : [],
      companyProfile:
        parsed.companyProfile && typeof parsed.companyProfile === 'object'
          ? {
              companyName:
                typeof parsed.companyProfile.companyName === 'string'
                  ? parsed.companyProfile.companyName
                  : DEFAULT_COMPANY_PROFILE.companyName,
              departmentName:
                typeof parsed.companyProfile.departmentName === 'string'
                  ? parsed.companyProfile.departmentName
                  : DEFAULT_COMPANY_PROFILE.departmentName,
              contactInfo:
                typeof parsed.companyProfile.contactInfo === 'string'
                  ? parsed.companyProfile.contactInfo
                  : '',
              logoDataUrl:
                typeof parsed.companyProfile.logoDataUrl === 'string'
                  ? parsed.companyProfile.logoDataUrl
                  : null,
            }
          : base.companyProfile,
      dailyTasks: Array.isArray(parsed.dailyTasks) ? parsed.dailyTasks : [],
      monthlyTasks: Array.isArray(parsed.monthlyTasks) ? parsed.monthlyTasks : [],
      nocEvents: Array.isArray(parsed.nocEvents) ? parsed.nocEvents : [],
      incidents: Array.isArray(parsed.incidents) ? parsed.incidents : [],
      staff: Array.isArray(parsed.staff) ? parsed.staff : [],
      staffAuthUids:
        parsed.staffAuthUids && typeof parsed.staffAuthUids === 'object'
          ? parsed.staffAuthUids
          : {},
      staffCredentialIds: Array.isArray(parsed.staffCredentialIds)
        ? parsed.staffCredentialIds
        : [],
      staffPendingResetIds: Array.isArray(parsed.staffPendingResetIds)
        ? parsed.staffPendingResetIds
        : [],
      adminStaffId: typeof parsed.adminStaffId === 'string' ? parsed.adminStaffId : null,
      watermarks:
        parsed.watermarks && typeof parsed.watermarks === 'object'
          ? {
              ...createEmptyWatermarks(),
              ...parsed.watermarks,
            }
          : createEmptyWatermarks(),
      pendingMutations: Array.isArray(parsed.pendingMutations) ? parsed.pendingMutations : [],
    };
  } catch {
    return null;
  }
}

export function saveWorkspaceToLocalStorage(
  userScope: string,
  snapshot: CachedWorkspaceSnapshot
): void {
  if (typeof window === 'undefined' || !userScope) return;
  const key = getCacheStorageKey(userScope);
  try {
    window.localStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Fallback if storage quota is tight due to large base64 logo
    try {
      const compact: CachedWorkspaceSnapshot = {
        ...snapshot,
        companyProfile: { ...snapshot.companyProfile, logoDataUrl: null },
      };
      window.localStorage.setItem(key, JSON.stringify(compact));
    } catch {
      // Ignore storage failures safely
    }
  }
}

export function enqueuePendingMutation(
  queue: PendingSyncMutation[],
  incoming: PendingSyncMutation
): PendingSyncMutation[] {
  const existingIdx = queue.findIndex((item) => item.key === incoming.key);
  if (existingIdx === -1) {
    return [...queue, incoming];
  }

  const existing = queue[existingIdx];
  const nextQueue = [...queue];

  if (existing.collection === 'express_workspace' && incoming.collection === 'express_workspace') {
    nextQueue[existingIdx] = incoming;
    return nextQueue;
  }

  if (existing.collection === 'workspace_meta' && incoming.collection === 'workspace_meta') {
    nextQueue[existingIdx] = incoming;
    return nextQueue;
  }

  // Coalesce entity mutations so unsynced offline edits never generate redundant Firestore writes
  if (
    (existing.collection === 'daily_tasks' ||
      existing.collection === 'monthly_tasks' ||
      existing.collection === 'noc_events') &&
    existing.collection === incoming.collection
  ) {
    if (existing.action === 'create' && incoming.action === 'delete') {
      // Created and deleted locally before ever hitting Firebase -> 0 remote writes
      nextQueue.splice(existingIdx, 1);
      return nextQueue;
    }
    if (existing.action === 'create' && incoming.action === 'update') {
      nextQueue[existingIdx] = {
        ...existing,
        data: existing.data ? ({ ...existing.data, ...incoming.patch } as typeof existing.data) : existing.data,
        assigneeUid:
          'assigneeUid' in incoming && incoming.patch && 'assigneeUid' in incoming.patch
            ? incoming.patch.assigneeUid
            : 'assigneeUid' in existing
              ? existing.assigneeUid
              : undefined,
        queuedAt: incoming.queuedAt,
      } as PendingSyncMutation;
      return nextQueue;
    }
    if (existing.action === 'update' && incoming.action === 'update') {
      nextQueue[existingIdx] = {
        ...existing,
        patch: { ...existing.patch, ...incoming.patch },
        queuedAt: incoming.queuedAt,
      } as PendingSyncMutation;
      return nextQueue;
    }
    if (existing.action === 'update' && incoming.action === 'delete') {
      nextQueue[existingIdx] = incoming;
      return nextQueue;
    }
  }

  if (existing.collection === 'incidents' && incoming.collection === 'incidents') {
    if (existing.action === 'create' && incoming.action === 'update') {
      nextQueue[existingIdx] = {
        ...existing,
        data: existing.data ? { ...existing.data, ...incoming.patch } : existing.data,
        queuedAt: incoming.queuedAt,
      };
      return nextQueue;
    }
    if (existing.action === 'update' && incoming.action === 'update') {
      nextQueue[existingIdx] = {
        ...existing,
        patch: { ...existing.patch, ...incoming.patch },
        queuedAt: incoming.queuedAt,
      };
      return nextQueue;
    }
  }

  if (existing.collection === 'staff' && incoming.collection === 'staff') {
    if (existing.action === 'create' && incoming.action === 'update' && existing.data) {
      nextQueue[existingIdx] = {
        ...existing,
        data: { ...existing.data, ...incoming.patch },
        queuedAt: incoming.queuedAt,
      };
      return nextQueue;
    }
    if (existing.action === 'update' && incoming.action === 'update') {
      nextQueue[existingIdx] = {
        ...existing,
        patch: { ...existing.patch, ...incoming.patch },
        queuedAt: incoming.queuedAt,
      };
      return nextQueue;
    }
  }

  nextQueue[existingIdx] = incoming;
  return nextQueue;
}

export function mergeDeltaRecordsById<T extends { id: string }>(
  existing: T[],
  incoming: T[],
  protectedIds: Set<string>
): T[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<string, T>();
  existing.forEach((item) => {
    byId.set(item.id, item);
  });
  incoming.forEach((item) => {
    if (protectedIds.has(item.id)) return;
    byId.set(item.id, item);
  });
  // Preserve incoming new items near top, followed by existing updated/unchanged order
  const existingIds = new Set(existing.map((e) => e.id));
  const brandNew = incoming.filter((item) => !existingIds.has(item.id) && !protectedIds.has(item.id));
  const updatedExisting = existing.map((item) => byId.get(item.id) ?? item);
  return [...brandNew, ...updatedExisting];
}
