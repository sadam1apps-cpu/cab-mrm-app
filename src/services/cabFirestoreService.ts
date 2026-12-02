import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  initializeAuth,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  Timestamp,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  CAB_WORKSPACE_ID,
  OperationType,
  auth,
  db,
  firebaseConfig,
  handleFirestoreError,
  testFirestoreConnection,
} from '../firebase';
import type {
  AccessPrivilegeRole,
  AuthenticatedUser,
  CompanyProfile,
  CustomBasicPrivileges,
  DailyTask,
  IncidentRecord,
  MonthlyTask,
  NocEvent,
  StaffMember,
} from '../types/operations';
import { sanitizeCustomPrivileges } from '../utils/permissions';
import {
  mergeDeltaRecordsById,
  type CachedWorkspaceSnapshot,
  type PendingSyncMutation,
} from '../utils/workspaceLocalCache';

const WORKSPACE_PATH = `cab_workspaces/${CAB_WORKSPACE_ID}`;

const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: 'CAB Operations',
  departmentName: 'Technical Department',
  contactInfo: 'Network Operations & Field Engineering',
  logoDataUrl: null,
};

function sanitizeShortId(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  return cleaned || fallback;
}

function sanitizeTime(raw: string): string {
  const trimmed = raw.trim();
  const padded = /^\d:[0-5]\d$/.test(trimmed) ? `0${trimmed}` : trimmed;
  return /^[0-2][0-9]:[0-5][0-9]$/.test(padded) ? padded : '09:00';
}

function sanitizeIsoDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return new Date().toISOString().slice(0, 10);
}

function sanitizeMemberUids(memberUids: string[], fallbackUid: string): string[] {
  const unique = Array.from(
    new Set(
      [...memberUids, fallbackUid].filter(
        (u) => typeof u === 'string' && u.length >= 1 && u.length <= 128
      )
    )
  ).slice(0, 50);
  return unique.length > 0 ? unique : [fallbackUid];
}

function isBootstrapEmail(email?: string | null): boolean {
  return (email ?? '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
}

export function buildFirestoreStaffDoc(
  member: StaffMember,
  authUid: string,
  memberUids: string[],
  actorUid: string
) {
  const safeId = sanitizeShortId(member.id, `st-${Date.now()}`);
  return {
    id: safeId,
    name: member.name.trim().slice(0, 120) || 'Engineer',
    role: member.role.trim().slice(0, 120) || 'Technical Engineer',
    specialty: member.specialty.trim().slice(0, 160) || 'Technical Operations',
    shift: member.shift,
    radioId: member.radioId.trim().slice(0, 40) || '—',
    availability: member.availability,
    accessRole: member.accessRole ?? 'Operator',
    authUid: authUid.slice(0, 128),
    memberUids: sanitizeMemberUids(memberUids, actorUid),
    createdByUid: actorUid,
  };
}

export function buildFirestoreStaffPrivateDoc(
  member: StaffMember,
  authUid: string,
  actorUid: string,
  options?: { loginEnabled?: boolean; passwordResetRequestedAt?: string }
) {
  const safeId = sanitizeShortId(member.id, `st-${Date.now()}`);
  const customPrivs = sanitizeCustomPrivileges(
    member.customPrivileges,
    member.accessRole ?? 'Operator',
    true
  );
  const loginEnabled = options?.loginEnabled ?? Boolean(authUid);
  return {
    staffId: safeId,
    authUid: authUid.slice(0, 128),
    email: (member.email ?? '').trim().toLowerCase().slice(0, 120),
    phoneExt: (member.phoneExt ?? '').trim().slice(0, 40),
    loginEnabled,
    ...(options?.passwordResetRequestedAt
      ? { passwordResetRequestedAt: options.passwordResetRequestedAt.slice(0, 40) }
      : {}),
    ...(customPrivs ? { customPrivileges: customPrivs } : {}),
    createdByUid: actorUid,
  };
}

export function buildFirestoreDailyTaskDoc(
  task: DailyTask,
  assigneeUid: string,
  memberUids: string[],
  actorUid: string
) {
  return {
    id: sanitizeShortId(task.id, `dt-${Date.now()}`),
    title: task.title.trim().slice(0, 240) || 'Operational task',
    type: task.type,
    assigneeId: sanitizeShortId(task.assigneeId, 'st-1'),
    assigneeUid: assigneeUid.slice(0, 128),
    priority: task.priority,
    scheduledTime: sanitizeTime(task.scheduledTime),
    status: task.status,
    notes: (task.notes ?? '').slice(0, 1000),
    memberUids: sanitizeMemberUids(memberUids, actorUid),
    createdByUid: actorUid,
  };
}

export function buildFirestoreMonthlyTaskDoc(
  task: MonthlyTask,
  assigneeUid: string,
  memberUids: string[],
  actorUid: string
) {
  return {
    id: sanitizeShortId(task.id, `mt-${Date.now()}`),
    title: task.title.trim().slice(0, 240) || 'Monthly milestone',
    category: task.category.trim().slice(0, 80) || 'Operations',
    weekOfMonth: Math.min(4, Math.max(1, Math.round(task.weekOfMonth))),
    dueDate: sanitizeIsoDate(task.dueDate),
    assigneeId: sanitizeShortId(task.assigneeId, 'st-1'),
    assigneeUid: assigneeUid.slice(0, 128),
    status: task.status,
    evidenceTitle: (task.evidenceTitle ?? '').slice(0, 200),
    evidenceSummary: (task.evidenceSummary ?? '').slice(0, 1000),
    evidenceReference: (task.evidenceReference ?? '').slice(0, 160),
    memberUids: sanitizeMemberUids(memberUids, actorUid),
    createdByUid: actorUid,
  };
}

export function buildFirestoreNocEventDoc(
  ev: NocEvent,
  memberUids: string[],
  actorUid: string
) {
  return {
    id: sanitizeShortId(ev.id, `noc-${Date.now()}`),
    category: ev.category,
    siteOrCellId: ev.siteOrCellId.trim().slice(0, 80) || 'CAB-SITE',
    region: ev.region.trim().slice(0, 80) || 'Core Region',
    shift: ev.shift,
    startedAt: ev.startedAt.trim().slice(0, 32) || new Date().toISOString().slice(0, 16).replace('T', ' '),
    durationMinutes: Math.max(0, Number(ev.durationMinutes) || 0),
    severity: ev.severity,
    status: ev.status,
    assigneeId: sanitizeShortId(ev.assigneeId, 'st-1'),
    summary: (ev.summary ?? '').slice(0, 1000),
    recoveryAction: (ev.recoveryAction ?? '').slice(0, 1000),
    memberUids: sanitizeMemberUids(memberUids, actorUid),
    createdByUid: actorUid,
  };
}

export function buildFirestoreIncidentDoc(
  inc: IncidentRecord,
  memberUids: string[],
  actorUid: string
) {
  return {
    id: sanitizeShortId(inc.id, `INC-${Date.now()}`),
    timestamp: inc.timestamp.trim().slice(0, 32) || new Date().toISOString().slice(0, 16).replace('T', ' '),
    category: inc.category.trim().slice(0, 80) || 'Site Down (Power)',
    severity: inc.severity,
    siteOrLink: inc.siteOrLink.trim().slice(0, 80) || 'CAB-SITE',
    rootCause: inc.rootCause.trim().slice(0, 500) || 'Investigating fault',
    mttrMinutes: Math.max(1, Number(inc.mttrMinutes) || 15),
    status: inc.status,
    ownerId: sanitizeShortId(inc.ownerId, 'st-1'),
    memberUids: sanitizeMemberUids(memberUids, actorUid),
    createdByUid: actorUid,
  };
}

export interface BootstrapAdminProfileInput {
  name?: string;
  role?: string;
}

export async function ensureCabWorkspaceInitialized(
  firebaseUser: FirebaseUser,
  bootstrapProfile?: BootstrapAdminProfileInput
): Promise<boolean> {
  const uid = firebaseUser.uid;
  const workspaceRef = doc(db, 'cab_workspaces', CAB_WORKSPACE_ID);
  let snap = null;
  try {
    snap = await getDoc(workspaceRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, WORKSPACE_PATH);
  }

  let canSeed = isBootstrapEmail(firebaseUser.email) || (!snap.exists() && Boolean(bootstrapProfile));
  if (!canSeed) {
    try {
      const adminSnap = await getDoc(doc(db, 'cab_admins', uid));
      canSeed = adminSnap.exists();
    } catch {
      canSeed = false;
    }
  }

  const cleanEmail = (firebaseUser.email ?? BOOTSTRAP_ADMIN_EMAIL).trim().toLowerCase().slice(0, 120);

  if (snap.exists()) {
    if (canSeed) {
      // Ensure bootstrap/admin has admin marker, membership doc, and initial st-1 profile if workspace has none
      try {
        const adminDocRef = doc(db, 'cab_admins', uid);
        const adminSnap = await getDoc(adminDocRef);
        if (!adminSnap.exists()) {
          await setDoc(adminDocRef, {
            uid,
            email: cleanEmail,
            staffId: 'st-1',
            grantedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore if non-admin or already set
      }
      try {
        const memberRef = doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'members', uid);
        const memberSnap = await getDoc(memberRef);
        if (!memberSnap.exists()) {
          await setDoc(memberRef, {
            uid,
            staffId: 'st-1',
            accessRole: 'Admin',
            active: true,
            createdByUid: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore
      }
      try {
        const wsData = snap.data();
        const currentMemberUids = Array.isArray(wsData?.memberUids) ? wsData.memberUids : [];
        if (!currentMemberUids.includes(uid)) {
          await updateDoc(workspaceRef, {
            memberUids: arrayUnion(uid),
            updatedByUid: uid,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore
      }
    }
    return true;
  }

  if (!canSeed) {
    return false;
  }

  const memberUids = [uid];

  // 1. Register admin & create root workspace doc first so subcollection rules pass workspaceExists()
  try {
    await setDoc(doc(db, 'cab_admins', uid), {
      uid,
      email: cleanEmail,
      staffId: 'st-1',
      grantedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cab_admins/${uid}`);
  }

  try {
    await setDoc(workspaceRef, {
      workspaceId: CAB_WORKSPACE_ID,
      companyName: DEFAULT_COMPANY_PROFILE.companyName,
      departmentName: DEFAULT_COMPANY_PROFILE.departmentName,
      contactInfo: DEFAULT_COMPANY_PROFILE.contactInfo,
      logoDataUrl: '',
      ownerUid: uid,
      memberUids,
      updatedByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, WORKSPACE_PATH);
  }

  try {
    await setDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'members', uid), {
      uid,
      staffId: 'st-1',
      accessRole: 'Admin',
      active: true,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${WORKSPACE_PATH}/members/${uid}`);
  }

  // 2. Seed Lead Administrator staff profile + private record so Staff roster & task assignment work immediately
  const adminDisplayName =
    bootstrapProfile?.name?.trim().slice(0, 120) ||
    firebaseUser.displayName?.trim().slice(0, 120) ||
    'Lead Administrator';
  const adminRoleTitle =
    bootstrapProfile?.role?.trim().slice(0, 120) || 'Lead NOC Engineer';

  try {
    const leadStaffRef = doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_profiles', 'st-1');
    const leadSnap = await getDoc(leadStaffRef);
    if (!leadSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(leadStaffRef, {
        id: 'st-1',
        name: adminDisplayName,
        role: adminRoleTitle,
        specialty: 'Department Administration',
        shift: 'Day',
        radioId: 'CAB-ADM-01',
        availability: 'On Shift',
        accessRole: 'Admin',
        authUid: uid,
        memberUids,
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', 'st-1'), {
        staffId: 'st-1',
        authUid: uid,
        email: cleanEmail,
        phoneExt: '—',
        loginEnabled: true,
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${WORKSPACE_PATH}/staff_profiles/st-1`);
  }

  return true;
}

let compositeDeltaIndexSupported = true;

function extractMillis(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function isMissingIndexError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('failed-precondition') || msg.includes('requires an index');
}

async function fetchDeltaDocs(params: {
  collectionName: string;
  scopeField: 'memberUids' | 'authUid';
  scopeOp: 'array-contains' | '==';
  uid: string;
  bootstrapAdmin: boolean;
  sinceMs: number | null;
}): Promise<{ docs: QueryDocumentSnapshot<DocumentData>[]; maxUpdatedAtMs: number | null; isFullSnapshot: boolean }> {
  const { collectionName, scopeField, scopeOp, uid, bootstrapAdmin, sinceMs } = params;
  const colPath = `${WORKSPACE_PATH}/${collectionName}`;
  const colRef = collection(db, 'cab_workspaces', CAB_WORKSPACE_ID, collectionName);

  const canQueryDelta =
    sinceMs !== null && sinceMs > 0 && (bootstrapAdmin || compositeDeltaIndexSupported);

  let q: Query<DocumentData>;
  let isFullSnapshot = false;

  if (canQueryDelta && sinceMs !== null) {
    const sinceTs = Timestamp.fromMillis(sinceMs);
    q = bootstrapAdmin
      ? query(colRef, where('updatedAt', '>', sinceTs))
      : query(colRef, where(scopeField, scopeOp, uid), where('updatedAt', '>', sinceTs));
  } else {
    isFullSnapshot = true;
    q = bootstrapAdmin ? colRef : query(colRef, where(scopeField, scopeOp, uid));
  }

  let snap;
  try {
    snap = await getDocs(q);
  } catch (error) {
    if (!bootstrapAdmin && canQueryDelta && isMissingIndexError(error)) {
      compositeDeltaIndexSupported = false;
      isFullSnapshot = true;
      try {
        snap = await getDocs(query(colRef, where(scopeField, scopeOp, uid)));
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, colPath);
      }
    } else {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  }

  let maxUpdatedAtMs: number | null = sinceMs;
  snap.docs.forEach((d) => {
    const ms = extractMillis(d.data().updatedAt);
    if (ms > (maxUpdatedAtMs ?? 0)) {
      maxUpdatedAtMs = ms;
    }
  });
  if (isFullSnapshot && maxUpdatedAtMs === null) {
    maxUpdatedAtMs = Date.now();
  }

  return { docs: snap.docs, maxUpdatedAtMs, isFullSnapshot };
}

export async function flushPendingMutationsToFirestore(
  firebaseUser: FirebaseUser,
  snapshot: CachedWorkspaceSnapshot
): Promise<{
  remainingMutations: PendingSyncMutation[];
  pushedCount: number;
  lastError: Error | null;
}> {
  if (snapshot.pendingMutations.length === 0) {
    return { remainingMutations: [], pushedCount: 0, lastError: null };
  }

  const remaining: PendingSyncMutation[] = [];
  let pushedCount = 0;
  let lastError: Error | null = null;

  for (let i = 0; i < snapshot.pendingMutations.length; i += 1) {
    const mutation = snapshot.pendingMutations[i];
    try {
      if (mutation.collection === 'daily_tasks') {
        if (mutation.action === 'create' && mutation.data) {
          await createDailyTaskInFirestore(
            mutation.data,
            mutation.assigneeUid ?? '',
            snapshot.memberUids.length > 0 ? snapshot.memberUids : [firebaseUser.uid],
            firebaseUser.uid
          );
        } else if (mutation.action === 'update' && mutation.patch) {
          await updateDailyTaskInFirestore(mutation.id, mutation.patch);
        } else if (mutation.action === 'delete') {
          await deleteDailyTaskFromFirestore(mutation.id);
        }
      } else if (mutation.collection === 'monthly_tasks') {
        if (mutation.action === 'create' && mutation.data) {
          await createMonthlyTaskInFirestore(
            mutation.data,
            mutation.assigneeUid ?? '',
            snapshot.memberUids.length > 0 ? snapshot.memberUids : [firebaseUser.uid],
            firebaseUser.uid
          );
        } else if (mutation.action === 'update' && mutation.patch) {
          await updateMonthlyTaskInFirestore(mutation.id, mutation.patch);
        } else if (mutation.action === 'delete') {
          await deleteMonthlyTaskFromFirestore(mutation.id);
        }
      } else if (mutation.collection === 'noc_events') {
        if (mutation.action === 'create' && mutation.data) {
          await createNocEventInFirestore(
            mutation.data,
            snapshot.memberUids.length > 0 ? snapshot.memberUids : [firebaseUser.uid],
            firebaseUser.uid
          );
        } else if (mutation.action === 'update' && mutation.patch) {
          await updateNocEventInFirestore(mutation.id, mutation.patch);
        } else if (mutation.action === 'delete') {
          await deleteNocEventFromFirestore(mutation.id);
        }
      } else if (mutation.collection === 'incidents') {
        if (mutation.action === 'create' && mutation.data) {
          await createIncidentInFirestore(
            mutation.data,
            snapshot.memberUids.length > 0 ? snapshot.memberUids : [firebaseUser.uid],
            firebaseUser.uid
          );
        } else if (mutation.action === 'update' && mutation.patch) {
          await updateIncidentInFirestore(mutation.id, mutation.patch);
        }
      } else if (mutation.collection === 'staff') {
        if (mutation.action === 'create' && mutation.data) {
          await createStaffInFirestore(
            mutation.data,
            snapshot.memberUids.length > 0 ? snapshot.memberUids : [firebaseUser.uid],
            firebaseUser.uid
          );
        } else if (mutation.action === 'update' && mutation.patch) {
          await updateStaffInFirestore(mutation.id, mutation.patch);
        } else if (mutation.action === 'privileges') {
          await updateStaffPrivilegesInFirestore(
            mutation.id,
            mutation.accessRole,
            mutation.customPrivileges
          );
        }
      } else if (mutation.collection === 'workspace_meta') {
        await updateCompanyProfileInFirestore(mutation.profile, firebaseUser.uid);
      }
      pushedCount += 1;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      remaining.push(...snapshot.pendingMutations.slice(i));
      break;
    }
  }

  return { remainingMutations: remaining, pushedCount, lastError };
}

export interface DeltaSyncResult {
  snapshot: CachedWorkspaceSnapshot;
  fetchedDocCount: number;
  pushedCount: number;
}

export async function syncCabWorkspaceDelta(
  firebaseUser: FirebaseUser,
  currentSnapshot: CachedWorkspaceSnapshot,
  options?: { forceFullSync?: boolean; bootstrapProfile?: BootstrapAdminProfileInput }
): Promise<DeltaSyncResult> {
  await testFirestoreConnection();

  const uid = firebaseUser.uid;
  const bootstrapAdmin = isBootstrapEmail(firebaseUser.email);
  const forceFull = Boolean(options?.forceFullSync);

  // 1. Flush any unsynced local mutations first so local changes reach Firestore cleanly
  const flushResult = await flushPendingMutationsToFirestore(firebaseUser, currentSnapshot);
  const remainingMutations = flushResult.remainingMutations;

  const protectedByCollection = (col: PendingSyncMutation['collection']) =>
    new Set(remainingMutations.filter((m) => m.collection === col).map((m) => m.id));

  // 2. Initialize workspace once if not yet recorded in local cache
  let workspaceInitialized = currentSnapshot.workspaceInitialized;
  if (!workspaceInitialized) {
    workspaceInitialized = await ensureCabWorkspaceInitialized(
      firebaseUser,
      options?.bootstrapProfile
    );
  }

  if (!workspaceInitialized) {
    throw new Error(
      'Workspace is not initialized yet. Use Lead Admin Setup to create the initial Administrator account.'
    );
  }

  let isAdminRecord = currentSnapshot.isAdminRecord;
  if (bootstrapAdmin) {
    isAdminRecord = true;
  } else if (!isAdminRecord || forceFull) {
    try {
      const adminSnap = await getDoc(doc(db, 'cab_admins', uid));
      isAdminRecord = adminSnap.exists();
    } catch {
      isAdminRecord = Boolean(isAdminRecord);
    }
  }

  const useAdminListScope = bootstrapAdmin || Boolean(isAdminRecord);

  let fetchedDocCount = 0;

  // 3. Read root workspace metadata (1 read; only apply if updatedAt changed)
  let nextProfile = currentSnapshot.companyProfile;
  let nextMemberUids =
    currentSnapshot.memberUids.length > 0 ? currentSnapshot.memberUids : [uid];
  let workspaceUpdatedAtMs = currentSnapshot.watermarks.workspaceUpdatedAtMs;

  if (remainingMutations.every((m) => m.collection !== 'workspace_meta')) {
    try {
      const wsSnap = await getDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID));
      if (wsSnap.exists()) {
        const d = wsSnap.data();
        const remoteWsMs = extractMillis(d.updatedAt);
        if (
          forceFull ||
          workspaceUpdatedAtMs === null ||
          remoteWsMs === 0 ||
          remoteWsMs > workspaceUpdatedAtMs
        ) {
          fetchedDocCount += 1;
          nextProfile = {
            companyName:
              typeof d.companyName === 'string' ? d.companyName : DEFAULT_COMPANY_PROFILE.companyName,
            departmentName:
              typeof d.departmentName === 'string'
                ? d.departmentName
                : DEFAULT_COMPANY_PROFILE.departmentName,
            contactInfo: typeof d.contactInfo === 'string' ? d.contactInfo : '',
            logoDataUrl: typeof d.logoDataUrl === 'string' && d.logoDataUrl ? d.logoDataUrl : null,
          };
          const mUids = Array.isArray(d.memberUids)
            ? d.memberUids.filter((u): u is string => typeof u === 'string')
            : [uid];
          nextMemberUids = mUids.length > 0 ? mUids : [uid];
          workspaceUpdatedAtMs = remoteWsMs || Date.now();
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, WORKSPACE_PATH);
    }
  }

  // 4. Incremental delta queries (only new or updated documents since last watermark)
  const [dailyRes, monthlyRes, nocRes, incRes, staffRes, privRes] = await Promise.all([
    fetchDeltaDocs({
      collectionName: 'daily_tasks',
      scopeField: 'memberUids',
      scopeOp: 'array-contains',
      uid,
      bootstrapAdmin: useAdminListScope,
      sinceMs: forceFull ? null : currentSnapshot.watermarks.dailyTasksUpdatedAtMs,
    }),
    fetchDeltaDocs({
      collectionName: 'monthly_tasks',
      scopeField: 'memberUids',
      scopeOp: 'array-contains',
      uid,
      bootstrapAdmin: useAdminListScope,
      sinceMs: forceFull ? null : currentSnapshot.watermarks.monthlyTasksUpdatedAtMs,
    }),
    fetchDeltaDocs({
      collectionName: 'noc_events',
      scopeField: 'memberUids',
      scopeOp: 'array-contains',
      uid,
      bootstrapAdmin: useAdminListScope,
      sinceMs: forceFull ? null : currentSnapshot.watermarks.nocEventsUpdatedAtMs,
    }),
    fetchDeltaDocs({
      collectionName: 'incidents',
      scopeField: 'memberUids',
      scopeOp: 'array-contains',
      uid,
      bootstrapAdmin: useAdminListScope,
      sinceMs: forceFull ? null : currentSnapshot.watermarks.incidentsUpdatedAtMs,
    }),
    fetchDeltaDocs({
      collectionName: 'staff_profiles',
      scopeField: 'memberUids',
      scopeOp: 'array-contains',
      uid,
      bootstrapAdmin: useAdminListScope,
      sinceMs: forceFull ? null : currentSnapshot.watermarks.staffUpdatedAtMs,
    }),
    fetchDeltaDocs({
      collectionName: 'staff_private',
      scopeField: 'authUid',
      scopeOp: '==',
      uid,
      bootstrapAdmin: useAdminListScope,
      sinceMs: forceFull ? null : currentSnapshot.watermarks.staffPrivateUpdatedAtMs,
    }),
  ]);

  fetchedDocCount +=
    dailyRes.docs.length +
    monthlyRes.docs.length +
    nocRes.docs.length +
    incRes.docs.length +
    staffRes.docs.length +
    privRes.docs.length;

  const incomingDaily: DailyTask[] = dailyRes.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      title: String(data.title || ''),
      type: data.type,
      assigneeId: String(data.assigneeId || ''),
      priority: data.priority,
      scheduledTime: String(data.scheduledTime || '09:00'),
      status: data.status,
      notes: String(data.notes || ''),
    };
  });

  const incomingMonthly: MonthlyTask[] = monthlyRes.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      title: String(data.title || ''),
      category: String(data.category || ''),
      weekOfMonth: Number(data.weekOfMonth || 1) as MonthlyTask['weekOfMonth'],
      dueDate: String(data.dueDate || ''),
      assigneeId: String(data.assigneeId || ''),
      status: data.status,
      evidenceTitle: String(data.evidenceTitle || ''),
      evidenceSummary: String(data.evidenceSummary || ''),
      evidenceReference: String(data.evidenceReference || ''),
    };
  });

  const incomingNoc: NocEvent[] = nocRes.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      category: data.category,
      siteOrCellId: String(data.siteOrCellId || ''),
      region: String(data.region || ''),
      shift: data.shift,
      startedAt: String(data.startedAt || ''),
      durationMinutes: Number(data.durationMinutes || 0),
      severity: data.severity,
      status: data.status,
      assigneeId: String(data.assigneeId || ''),
      summary: String(data.summary || ''),
      recoveryAction: String(data.recoveryAction || ''),
    };
  });

  const incomingIncidents: IncidentRecord[] = incRes.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      timestamp: String(data.timestamp || ''),
      category: String(data.category || ''),
      severity: data.severity,
      siteOrLink: String(data.siteOrLink || ''),
      rootCause: String(data.rootCause || ''),
      mttrMinutes: Number(data.mttrMinutes || 15),
      status: data.status,
      ownerId: String(data.ownerId || ''),
    };
  });

  const existingStaffById = new Map(currentSnapshot.staff.map((m) => [m.id, m]));
  const incomingPublicStaff: StaffMember[] = staffRes.docs.map((d) => {
    const data = d.data();
    const id = String(data.id || d.id);
    const prev = existingStaffById.get(id);
    return {
      id,
      name: String(data.name || ''),
      role: String(data.role || ''),
      specialty: String(data.specialty || ''),
      shift: data.shift,
      phoneExt: prev?.phoneExt || '—',
      radioId: String(data.radioId || ''),
      availability: data.availability,
      accessRole: data.accessRole,
      ...(prev?.email ? { email: prev.email } : {}),
      ...(prev?.customPrivileges ? { customPrivileges: prev.customPrivileges } : {}),
    };
  });

  const staffProtected = protectedByCollection('staff');
  const nextDaily = dailyRes.isFullSnapshot
    ? mergeDeltaRecordsById(
        currentSnapshot.dailyTasks.filter((t) => protectedByCollection('daily_tasks').has(t.id)),
        incomingDaily,
        protectedByCollection('daily_tasks')
      )
    : mergeDeltaRecordsById(currentSnapshot.dailyTasks, incomingDaily, protectedByCollection('daily_tasks'));

  const nextMonthly = monthlyRes.isFullSnapshot
    ? mergeDeltaRecordsById(
        currentSnapshot.monthlyTasks.filter((t) => protectedByCollection('monthly_tasks').has(t.id)),
        incomingMonthly,
        protectedByCollection('monthly_tasks')
      )
    : mergeDeltaRecordsById(
        currentSnapshot.monthlyTasks,
        incomingMonthly,
        protectedByCollection('monthly_tasks')
      );

  const nextNoc = nocRes.isFullSnapshot
    ? mergeDeltaRecordsById(
        currentSnapshot.nocEvents.filter((e) => protectedByCollection('noc_events').has(e.id)),
        incomingNoc,
        protectedByCollection('noc_events')
      )
    : mergeDeltaRecordsById(currentSnapshot.nocEvents, incomingNoc, protectedByCollection('noc_events'));

  const nextIncidents = incRes.isFullSnapshot
    ? mergeDeltaRecordsById(
        currentSnapshot.incidents.filter((inc) => protectedByCollection('incidents').has(inc.id)),
        incomingIncidents,
        protectedByCollection('incidents')
      )
    : mergeDeltaRecordsById(
        currentSnapshot.incidents,
        incomingIncidents,
        protectedByCollection('incidents')
      );

  let mergedStaff = staffRes.isFullSnapshot
    ? mergeDeltaRecordsById(
        currentSnapshot.staff.filter((m) => staffProtected.has(m.id)),
        incomingPublicStaff,
        staffProtected
      )
    : mergeDeltaRecordsById(currentSnapshot.staff, incomingPublicStaff, staffProtected);

  const nextAuthUidMap: Record<string, string> = { ...currentSnapshot.staffAuthUids };
  const privMap = new Map<
    string,
    {
      email: string;
      phoneExt: string;
      authUid: string;
      loginEnabled: boolean;
      passwordResetRequestedAt: string;
      customPrivileges?: CustomBasicPrivileges;
    }
  >();
  privRes.docs.forEach((d) => {
    const data = d.data();
    const staffId = String(data.staffId || d.id);
    const authUid = typeof data.authUid === 'string' ? data.authUid : '';
    if (authUid) {
      nextAuthUidMap[staffId] = authUid;
    }
    const loginEnabled =
      typeof data.loginEnabled === 'boolean' ? data.loginEnabled : Boolean(authUid);
    const passwordResetRequestedAt =
      typeof data.passwordResetRequestedAt === 'string' ? data.passwordResetRequestedAt : '';
    privMap.set(staffId, {
      email: typeof data.email === 'string' ? data.email : '',
      phoneExt: typeof data.phoneExt === 'string' ? data.phoneExt : '',
      authUid,
      loginEnabled,
      passwordResetRequestedAt,
      customPrivileges:
        data.customPrivileges && typeof data.customPrivileges === 'object'
          ? (data.customPrivileges as CustomBasicPrivileges)
          : undefined,
    });
  });

  if (privMap.size > 0) {
    mergedStaff = mergedStaff.map((member) => {
      if (staffProtected.has(member.id)) return member;
      const priv = privMap.get(member.id);
      if (!priv) return member;
      return {
        ...member,
        phoneExt: priv.phoneExt || member.phoneExt || '—',
        ...(priv.email ? { email: priv.email } : {}),
        ...(priv.customPrivileges ? { customPrivileges: priv.customPrivileges } : {}),
      };
    });
  }

  // isAdminRecord resolved prior to delta fetch so promoted/lead admins receive full workspace collections

  const credentialIdSet = new Set(currentSnapshot.staffCredentialIds);
  const pendingResetSet = new Set(currentSnapshot.staffPendingResetIds);
  privMap.forEach((priv, staffId) => {
    if (priv.loginEnabled || Boolean(priv.authUid)) {
      credentialIdSet.add(staffId);
    } else {
      credentialIdSet.delete(staffId);
    }
    if (priv.passwordResetRequestedAt) {
      pendingResetSet.add(staffId);
    } else {
      pendingResetSet.delete(staffId);
    }
  });
  mergedStaff.forEach((member) => {
    if (nextAuthUidMap[member.id]) {
      credentialIdSet.add(member.id);
    }
  });

  const leadAdminMember =
    mergedStaff.find((m) => nextAuthUidMap[m.id] === uid) ??
    mergedStaff.find((m) => m.id === 'st-1') ??
    mergedStaff.find((m) => m.accessRole === 'Admin');

  const nextSnapshot: CachedWorkspaceSnapshot = {
    hasSeededData: true,
    workspaceInitialized,
    isAdminRecord,
    memberUids: nextMemberUids,
    companyProfile: nextProfile,
    dailyTasks: nextDaily,
    monthlyTasks: nextMonthly,
    nocEvents: nextNoc,
    incidents: nextIncidents,
    staff: mergedStaff,
    staffAuthUids: nextAuthUidMap,
    staffCredentialIds: Array.from(credentialIdSet),
    staffPendingResetIds: Array.from(pendingResetSet),
    adminStaffId: leadAdminMember?.id ?? currentSnapshot.adminStaffId ?? 'st-1',
    watermarks: {
      workspaceUpdatedAtMs,
      dailyTasksUpdatedAtMs: dailyRes.maxUpdatedAtMs,
      monthlyTasksUpdatedAtMs: monthlyRes.maxUpdatedAtMs,
      nocEventsUpdatedAtMs: nocRes.maxUpdatedAtMs,
      incidentsUpdatedAtMs: incRes.maxUpdatedAtMs,
      staffUpdatedAtMs: staffRes.maxUpdatedAtMs,
      staffPrivateUpdatedAtMs: privRes.maxUpdatedAtMs,
      lastSyncedAtIso: new Date().toISOString(),
    },
    pendingMutations: remainingMutations,
  };

  return {
    snapshot: nextSnapshot,
    fetchedDocCount,
    pushedCount: flushResult.pushedCount,
  };
}

export async function resolveFirebaseAuthenticatedUser(
  firebaseUser: FirebaseUser,
  staffList: StaffMember[],
  authUidMap: Record<string, string>,
  cachedIsAdmin?: boolean
): Promise<AuthenticatedUser | null> {
  const emailLower = (firebaseUser.email ?? '').trim().toLowerCase();
  const matchedByUid = staffList.find((m) => authUidMap[m.id] === firebaseUser.uid);
  const matchedByEmail = emailLower
    ? staffList.find((m) => m.email?.trim().toLowerCase() === emailLower)
    : undefined;
  let member = matchedByUid ?? matchedByEmail;

  const isBootAdmin = isBootstrapEmail(firebaseUser.email);
  if (!member && isBootAdmin) {
    member = staffList.find((m) => m.accessRole === 'Admin') ?? staffList[0];
  }

  let isAdminRecord = isBootAdmin || Boolean(cachedIsAdmin);
  if (!isAdminRecord && cachedIsAdmin === undefined) {
    try {
      const adminSnap = await getDoc(doc(db, 'cab_admins', firebaseUser.uid));
      isAdminRecord = adminSnap.exists();
    } catch {
      isAdminRecord = false;
    }
  }

  if (member) {
    const accessRole: AccessPrivilegeRole = isAdminRecord
      ? 'Admin'
      : member.accessRole ?? 'Operator';
    return {
      staffId: member.id,
      name: member.name,
      role: member.role,
      shift: member.shift,
      radioId: member.radioId,
      email: member.email ?? firebaseUser.email ?? undefined,
      accessRole,
      isAdmin: isAdminRecord || accessRole === 'Admin',
      ...(member.customPrivileges ? { customPrivileges: member.customPrivileges } : {}),
    };
  }

  if (isAdminRecord) {
    return {
      staffId: 'st-1',
      name: firebaseUser.displayName?.trim() || 'Lead Administrator',
      role: 'Lead NOC Engineer',
      shift: 'Day',
      radioId: 'CAB-ADM-01',
      email: firebaseUser.email ?? undefined,
      accessRole: 'Admin',
      isAdmin: true,
    };
  }

  return null;
}

// -----------------------------------------------------------------------------
// CRUD Operations (Strict Schema + Server Timestamps + Structured Error Handler)
// -----------------------------------------------------------------------------
export async function createDailyTaskInFirestore(
  task: DailyTask,
  assigneeUid: string,
  memberUids: string[],
  actorUid: string
): Promise<void> {
  const docData = buildFirestoreDailyTaskDoc(task, assigneeUid, memberUids, actorUid);
  const path = `${WORKSPACE_PATH}/daily_tasks/${docData.id}`;
  try {
    await setDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'daily_tasks', docData.id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDailyTaskInFirestore(
  taskId: string,
  patch: Partial<DailyTask> & { assigneeUid?: string }
): Promise<void> {
  const path = `${WORKSPACE_PATH}/daily_tasks/${taskId}`;
  const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) updatePayload.title = patch.title.trim().slice(0, 240) || 'Task';
  if (patch.type !== undefined) updatePayload.type = patch.type;
  if (patch.assigneeId !== undefined)
    updatePayload.assigneeId = sanitizeShortId(patch.assigneeId, 'st-1');
  if (patch.assigneeUid !== undefined)
    updatePayload.assigneeUid = patch.assigneeUid.slice(0, 128);
  if (patch.priority !== undefined) updatePayload.priority = patch.priority;
  if (patch.scheduledTime !== undefined)
    updatePayload.scheduledTime = sanitizeTime(patch.scheduledTime);
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.notes !== undefined) updatePayload.notes = patch.notes.slice(0, 1000);

  if (Object.keys(updatePayload).length <= 1) {
    return;
  }

  try {
    await updateDoc(
      doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'daily_tasks', taskId),
      updatePayload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDailyTaskFromFirestore(taskId: string): Promise<void> {
  const path = `${WORKSPACE_PATH}/daily_tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'daily_tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createMonthlyTaskInFirestore(
  task: MonthlyTask,
  assigneeUid: string,
  memberUids: string[],
  actorUid: string
): Promise<void> {
  const docData = buildFirestoreMonthlyTaskDoc(task, assigneeUid, memberUids, actorUid);
  const path = `${WORKSPACE_PATH}/monthly_tasks/${docData.id}`;
  try {
    await setDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'monthly_tasks', docData.id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMonthlyTaskInFirestore(
  taskId: string,
  patch: Partial<MonthlyTask> & { assigneeUid?: string }
): Promise<void> {
  const path = `${WORKSPACE_PATH}/monthly_tasks/${taskId}`;
  const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) updatePayload.title = patch.title.trim().slice(0, 240) || 'Milestone';
  if (patch.category !== undefined)
    updatePayload.category = patch.category.trim().slice(0, 80) || 'Operations';
  if (patch.weekOfMonth !== undefined)
    updatePayload.weekOfMonth = Math.min(4, Math.max(1, Math.round(patch.weekOfMonth)));
  if (patch.dueDate !== undefined) updatePayload.dueDate = sanitizeIsoDate(patch.dueDate);
  if (patch.assigneeId !== undefined)
    updatePayload.assigneeId = sanitizeShortId(patch.assigneeId, 'st-1');
  if (patch.assigneeUid !== undefined)
    updatePayload.assigneeUid = patch.assigneeUid.slice(0, 128);
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.evidenceTitle !== undefined)
    updatePayload.evidenceTitle = patch.evidenceTitle.slice(0, 200);
  if (patch.evidenceSummary !== undefined)
    updatePayload.evidenceSummary = patch.evidenceSummary.slice(0, 1000);
  if (patch.evidenceReference !== undefined)
    updatePayload.evidenceReference = patch.evidenceReference.slice(0, 160);

  if (Object.keys(updatePayload).length <= 1) {
    return;
  }

  try {
    await updateDoc(
      doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'monthly_tasks', taskId),
      updatePayload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMonthlyTaskFromFirestore(taskId: string): Promise<void> {
  const path = `${WORKSPACE_PATH}/monthly_tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'monthly_tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createNocEventInFirestore(
  ev: NocEvent,
  memberUids: string[],
  actorUid: string
): Promise<void> {
  const docData = buildFirestoreNocEventDoc(ev, memberUids, actorUid);
  const path = `${WORKSPACE_PATH}/noc_events/${docData.id}`;
  try {
    await setDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'noc_events', docData.id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNocEventInFirestore(
  eventId: string,
  patch: Partial<NocEvent>
): Promise<void> {
  const path = `${WORKSPACE_PATH}/noc_events/${eventId}`;
  const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.category !== undefined) updatePayload.category = patch.category;
  if (patch.siteOrCellId !== undefined)
    updatePayload.siteOrCellId = patch.siteOrCellId.trim().slice(0, 80) || 'CAB-SITE';
  if (patch.region !== undefined)
    updatePayload.region = patch.region.trim().slice(0, 80) || 'Core Region';
  if (patch.shift !== undefined) updatePayload.shift = patch.shift;
  if (patch.startedAt !== undefined) updatePayload.startedAt = patch.startedAt.slice(0, 32);
  if (patch.durationMinutes !== undefined)
    updatePayload.durationMinutes = Math.max(0, Number(patch.durationMinutes) || 0);
  if (patch.severity !== undefined) updatePayload.severity = patch.severity;
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.assigneeId !== undefined)
    updatePayload.assigneeId = sanitizeShortId(patch.assigneeId, 'st-1');
  if (patch.summary !== undefined) updatePayload.summary = patch.summary.slice(0, 1000);
  if (patch.recoveryAction !== undefined)
    updatePayload.recoveryAction = patch.recoveryAction.slice(0, 1000);

  if (Object.keys(updatePayload).length <= 1) {
    return;
  }

  try {
    await updateDoc(
      doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'noc_events', eventId),
      updatePayload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNocEventFromFirestore(eventId: string): Promise<void> {
  const path = `${WORKSPACE_PATH}/noc_events/${eventId}`;
  try {
    await deleteDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'noc_events', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createIncidentInFirestore(
  inc: IncidentRecord,
  memberUids: string[],
  actorUid: string
): Promise<void> {
  const docData = buildFirestoreIncidentDoc(inc, memberUids, actorUid);
  const path = `${WORKSPACE_PATH}/incidents/${docData.id}`;
  try {
    await setDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'incidents', docData.id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateIncidentInFirestore(
  incidentId: string,
  patch: Partial<IncidentRecord>
): Promise<void> {
  const path = `${WORKSPACE_PATH}/incidents/${incidentId}`;
  const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.mttrMinutes !== undefined)
    updatePayload.mttrMinutes = Math.max(1, Number(patch.mttrMinutes) || 15);
  if (patch.rootCause !== undefined)
    updatePayload.rootCause = patch.rootCause.trim().slice(0, 500) || 'Updated';
  if (patch.severity !== undefined) updatePayload.severity = patch.severity;
  if (patch.ownerId !== undefined) updatePayload.ownerId = sanitizeShortId(patch.ownerId, 'st-1');

  if (Object.keys(updatePayload).length <= 1) {
    return;
  }

  try {
    await updateDoc(
      doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'incidents', incidentId),
      updatePayload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function generateTemporaryProvisionPassword(): string {
  const bytes = new Uint8Array(24);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `Cab#${hex}9!`;
}

async function provisionStaffAuthAccount(
  email: string,
  displayName: string
): Promise<{ ok: true; uid: string } | { ok: false; error: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const appName = `cab-staff-provision-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });

  try {
    const tempPassword = generateTemporaryProvisionPassword();
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, tempPassword);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) });
    }
    await sendPasswordResetEmail(secondaryAuth, cleanEmail);
    return { ok: true, uid: cred.user.uid };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/email-already-in-use') {
      return {
        ok: false,
        error: 'A Firebase Auth account already exists for this work email.',
      };
    }
    if (code === 'auth/invalid-email') {
      return { ok: false, error: 'Please enter a valid work email address.' };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        error:
          'Enable Email/Password authentication in Firebase Console (Authentication → Sign-in method) first.',
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not provision Firebase login account.',
    };
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore cleanup errors
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // Ignore cleanup errors
    }
  }
}

async function syncNewMemberAcrossWorkspace(
  newUid: string,
  staffId: string,
  actorUid: string
): Promise<void> {
  if (!newUid) return;

  try {
    await updateDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID), {
      memberUids: arrayUnion(newUid),
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if workspace doc already updated or caller lacks permission
  }

  const colNames = [
    'staff_profiles',
    'daily_tasks',
    'monthly_tasks',
    'noc_events',
    'incidents',
  ] as const;

  for (const colName of colNames) {
    try {
      const snap = await getDocs(collection(db, 'cab_workspaces', CAB_WORKSPACE_ID, colName));
      if (snap.empty) continue;
      let batch = writeBatch(db);
      let opCount = 0;

      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        const updates: Record<string, unknown> = {};
        const existingMemberUids = Array.isArray(data.memberUids) ? data.memberUids : [];
        if (!existingMemberUids.includes(newUid) && existingMemberUids.length < 50) {
          updates.memberUids = arrayUnion(newUid);
        }
        if (
          (colName === 'daily_tasks' || colName === 'monthly_tasks') &&
          data.assigneeId === staffId &&
          data.assigneeUid !== newUid
        ) {
          updates.assigneeUid = newUid;
        }
        if (Object.keys(updates).length > 0) {
          updates.updatedAt = serverTimestamp();
          batch.update(docSnap.ref, updates);
          opCount += 1;
          if (opCount >= 400) {
            await batch.commit();
            batch = writeBatch(db);
            opCount = 0;
          }
        }
      }

      if (opCount > 0) {
        await batch.commit();
      }
    } catch {
      // Non-fatal best-effort backfill
    }
  }
}

export async function createStaffInFirestore(
  member: StaffMember,
  memberUids: string[],
  actorUid: string,
  options?: { enableLogin?: boolean }
): Promise<{ ok: boolean; authUid?: string; passwordResetSentAt?: string; error?: string }> {
  let provisionedUid = '';
  let passwordResetRequestedAt: string | undefined;

  if (options?.enableLogin && member.email) {
    const authRes = await provisionStaffAuthAccount(member.email, member.name);
    if (!authRes.ok) {
      return { ok: false, error: authRes.error };
    }
    provisionedUid = authRes.uid;
    passwordResetRequestedAt = new Date().toISOString();
  }

  const nextMemberUids = provisionedUid
    ? sanitizeMemberUids([...memberUids, provisionedUid], actorUid)
    : sanitizeMemberUids(memberUids, actorUid);

  const staffData = buildFirestoreStaffDoc(member, provisionedUid, nextMemberUids, actorUid);
  const privData = buildFirestoreStaffPrivateDoc(member, provisionedUid, actorUid, {
    loginEnabled: Boolean(provisionedUid),
    passwordResetRequestedAt,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_profiles', staffData.id), {
      ...staffData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', privData.staffId), {
      ...privData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (provisionedUid) {
      batch.set(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'members', provisionedUid), {
        uid: provisionedUid,
        staffId: staffData.id,
        accessRole: staffData.accessRole,
        active: true,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (staffData.accessRole === 'Admin') {
        batch.set(doc(db, 'cab_admins', provisionedUid), {
          uid: provisionedUid,
          email: privData.email,
          staffId: staffData.id,
          grantedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `${WORKSPACE_PATH}/staff_profiles/${staffData.id}`
    );
  }

  if (provisionedUid) {
    await syncNewMemberAcrossWorkspace(provisionedUid, staffData.id, actorUid);
  }

  return {
    ok: true,
    ...(provisionedUid ? { authUid: provisionedUid } : {}),
    ...(passwordResetRequestedAt ? { passwordResetSentAt: passwordResetRequestedAt } : {}),
  };
}

export async function enableStaffLoginInFirestore(params: {
  staffId: string;
  name: string;
  email: string;
  accessRole: AccessPrivilegeRole;
  existingAuthUid?: string;
  actorUid: string;
}): Promise<{ ok: boolean; authUid?: string; passwordResetSentAt?: string; error?: string }> {
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 120);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Please enter a valid work email address.' };
  }

  let targetUid = (params.existingAuthUid ?? '').trim();
  const nowIso = new Date().toISOString();

  if (!targetUid) {
    const authRes = await provisionStaffAuthAccount(cleanEmail, params.name);
    if (!authRes.ok) {
      return { ok: false, error: authRes.error };
    }
    targetUid = authRes.uid;
  } else {
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to send password setup email.',
      };
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_profiles', params.staffId), {
      authUid: targetUid,
      accessRole: params.accessRole,
      memberUids: arrayUnion(targetUid),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', params.staffId), {
      authUid: targetUid,
      email: cleanEmail,
      loginEnabled: true,
      passwordResetRequestedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
    const memberRef = doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'members', targetUid);
    const memberSnap = await getDoc(memberRef);
    if (memberSnap.exists()) {
      batch.update(memberRef, {
        staffId: params.staffId,
        accessRole: params.accessRole,
        active: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(memberRef, {
        uid: targetUid,
        staffId: params.staffId,
        accessRole: params.accessRole,
        active: true,
        createdByUid: params.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (params.accessRole === 'Admin') {
      const adminRef = doc(db, 'cab_admins', targetUid);
      let adminExists = false;
      try {
        const adminSnap = await getDoc(adminRef);
        adminExists = adminSnap.exists();
      } catch {
        adminExists = false;
      }
      if (!adminExists) {
        batch.set(adminRef, {
          uid: targetUid,
          email: cleanEmail,
          staffId: params.staffId,
          grantedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${WORKSPACE_PATH}/staff_private/${params.staffId}`
    );
  }

  await syncNewMemberAcrossWorkspace(targetUid, params.staffId, params.actorUid);

  return { ok: true, authUid: targetUid, passwordResetSentAt: nowIso };
}

export async function triggerStaffPasswordResetInFirebase(
  staffId: string,
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      ok: false,
      error: 'Add a work email to this staff profile before triggering a password reset.',
    };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to send Firebase password reset email.',
    };
  }

  const path = `${WORKSPACE_PATH}/staff_private/${staffId}`;
  try {
    await updateDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', staffId), {
      passwordResetRequestedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return { ok: true };
}

export async function updateStaffInFirestore(
  staffId: string,
  patch: Partial<StaffMember>
): Promise<void> {
  const profilePath = `${WORKSPACE_PATH}/staff_profiles/${staffId}`;
  const profilePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) profilePayload.name = patch.name.trim().slice(0, 120);
  if (patch.role !== undefined) profilePayload.role = patch.role.trim().slice(0, 120);
  if (patch.specialty !== undefined) profilePayload.specialty = patch.specialty.trim().slice(0, 160);
  if (patch.shift !== undefined) profilePayload.shift = patch.shift;
  if (patch.radioId !== undefined) profilePayload.radioId = patch.radioId.trim().slice(0, 40);
  if (patch.availability !== undefined) profilePayload.availability = patch.availability;
  if (patch.accessRole !== undefined) profilePayload.accessRole = patch.accessRole;

  try {
    if (Object.keys(profilePayload).length > 1) {
      await updateDoc(
        doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_profiles', staffId),
        profilePayload
      );
    }
    if (patch.email !== undefined || patch.phoneExt !== undefined || patch.customPrivileges !== undefined) {
      const privPayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (patch.email !== undefined) privPayload.email = patch.email.trim().toLowerCase().slice(0, 120);
      if (patch.phoneExt !== undefined) privPayload.phoneExt = patch.phoneExt.trim().slice(0, 40);
      if (patch.customPrivileges !== undefined) privPayload.customPrivileges = patch.customPrivileges;
      await updateDoc(
        doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', staffId),
        privPayload
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function updateStaffPrivilegesInFirestore(
  staffId: string,
  accessRole?: AccessPrivilegeRole,
  customPrivileges?: CustomBasicPrivileges,
  authUidHint?: string,
  actorUid?: string
): Promise<void> {
  const profilePath = `${WORKSPACE_PATH}/staff_profiles/${staffId}`;
  const privPath = `${WORKSPACE_PATH}/staff_private/${staffId}`;
  try {
    if (accessRole !== undefined) {
      await updateDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_profiles', staffId), {
        accessRole,
        updatedAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', staffId), {
      customPrivileges: customPrivileges ? customPrivileges : deleteField(),
      updatedAt: serverTimestamp(),
    });

    if (accessRole !== undefined) {
      let targetAuthUid = (authUidHint ?? '').trim();
      let targetEmail = '';
      if (!targetAuthUid) {
        try {
          const privSnap = await getDoc(
            doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'staff_private', staffId)
          );
          if (privSnap.exists()) {
            const pData = privSnap.data();
            targetAuthUid = typeof pData.authUid === 'string' ? pData.authUid : '';
            targetEmail = typeof pData.email === 'string' ? pData.email : '';
          }
        } catch {
          // Ignore if non-admin
        }
      }
      if (targetAuthUid) {
        const memberRef = doc(db, 'cab_workspaces', CAB_WORKSPACE_ID, 'members', targetAuthUid);
        try {
          const memberSnap = await getDoc(memberRef);
          if (memberSnap.exists()) {
            await updateDoc(memberRef, {
              accessRole,
              updatedAt: serverTimestamp(),
            });
          } else if (actorUid) {
            await setDoc(memberRef, {
              uid: targetAuthUid,
              staffId,
              accessRole,
              active: true,
              createdByUid: actorUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Non-admin callers cannot update members/{uid}
        }

        const adminRef = doc(db, 'cab_admins', targetAuthUid);
        try {
          let adminExists = false;
          try {
            const adminSnap = await getDoc(adminRef);
            adminExists = adminSnap.exists();
          } catch {
            adminExists = false;
          }
          if (accessRole === 'Admin' && !adminExists) {
            await setDoc(adminRef, {
              uid: targetAuthUid,
              email: targetEmail || 'admin@cab.ops',
              staffId,
              grantedAt: serverTimestamp(),
            });
          } else if (accessRole !== 'Admin' && adminExists && targetAuthUid !== actorUid) {
            await deleteDoc(adminRef);
          }
        } catch {
          // Only bootstrap admin can revoke cab_admins
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${profilePath} / ${privPath}`);
  }
}

export async function updateCompanyProfileInFirestore(
  profile: CompanyProfile,
  actorUid: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'cab_workspaces', CAB_WORKSPACE_ID), {
      companyName: profile.companyName.trim().slice(0, 120) || DEFAULT_COMPANY_PROFILE.companyName,
      departmentName:
        profile.departmentName.trim().slice(0, 120) || DEFAULT_COMPANY_PROFILE.departmentName,
      contactInfo: profile.contactInfo.trim().slice(0, 200),
      logoDataUrl:
        typeof profile.logoDataUrl === 'string' && profile.logoDataUrl.length <= 250000
          ? profile.logoDataUrl
          : '',
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, WORKSPACE_PATH);
  }
}

export async function checkFirestoreWorkspaceSeeded(): Promise<boolean> {
  try {
    const snap = await getDocs(
      query(collection(db, 'cab_workspaces'), where('workspaceId', '==', CAB_WORKSPACE_ID))
    );
    return !snap.empty;
  } catch {
    return false;
  }
}
