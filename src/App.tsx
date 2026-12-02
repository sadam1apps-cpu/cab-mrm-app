import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import { Menu, RefreshCw } from 'lucide-react';
import { auth } from './firebase';
import {
  type BootstrapAdminProfileInput,
  createDailyTaskInFirestore,
  createIncidentInFirestore,
  createMonthlyTaskInFirestore,
  createNocEventInFirestore,
  createStaffInFirestore,
  deleteDailyTaskFromFirestore,
  deleteMonthlyTaskFromFirestore,
  deleteNocEventFromFirestore,
  enableStaffLoginInFirestore,
  resolveFirebaseAuthenticatedUser,
  syncCabWorkspaceDelta,
  triggerStaffPasswordResetInFirebase,
  updateCompanyProfileInFirestore,
  updateDailyTaskInFirestore,
  updateIncidentInFirestore,
  updateMonthlyTaskInFirestore,
  updateNocEventInFirestore,
  updateStaffInFirestore,
  updateStaffPrivilegesInFirestore,
} from './services/cabFirestoreService';
import {
  createEmptyWorkspaceCache,
  enqueuePendingMutation,
  loadWorkspaceFromLocalStorage,
  saveWorkspaceToLocalStorage,
  type CachedWorkspaceSnapshot,
  type PendingSyncMutation,
} from './utils/workspaceLocalCache';
import { LoginView } from './components/LoginView';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { DailyTasksView } from './components/DailyTasksView';
import { MonthlyTasksView } from './components/MonthlyTasksView';
import { MonthlyPlanView } from './components/MonthlyPlanView';
import { ReportsIndicatorsView } from './components/ReportsIndicatorsView';
import { NocShiftView } from './components/NocShiftView';
import { StaffView } from './components/StaffView';
import { CompanyInfoModal } from './components/CompanyInfoModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { applyUploadedLogoAsFavicon } from './utils/branding';
import {
  canAccessSection,
  canEditAssignedTask,
  resolveUserPermissions,
} from './utils/permissions';
import { LanguageToggle, useLanguage } from './i18n/LanguageContext';
import { getSectionTitle } from './i18n/translations';
import type {
  AccessPrivilegeRole,
  AuthenticatedUser,
  CompanyProfile,
  CustomBasicPrivileges,
  DailyTask,
  DailyTaskStatus,
  IncidentRecord,
  IncidentStatus,
  MonthlyTask,
  NavSection,
  NocCategory,
  NocEvent,
  StaffAvailability,
  StaffMember,
  StaffShift,
  WeekNumber,
} from './types/operations';

export interface NewStaffInput {
  name: string;
  role: string;
  specialty: string;
  shift: StaffShift;
  phoneExt: string;
  radioId: string;
  availability: StaffAvailability;
  email?: string;
  accessRole: AccessPrivilegeRole;
  enableLogin: boolean;
  customPrivileges?: CustomBasicPrivileges;
}

const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: 'CAB Operations',
  departmentName: 'Technical Department',
  contactInfo: 'Network Operations & Field Engineering',
  logoDataUrl: null,
};

const SECTION_PATHS: Record<NavSection, string> = {
  dashboard: '/dashboard',
  'daily-tasks': '/daily-tasks',
  'monthly-tasks': '/monthly-tasks',
  'monthly-plan': '/monthly-plan',
  reports: '/reports',
  'noc-shift': '/noc-shift',
  staff: '/staff',
};

const BOOTSTRAP_PROFILE_SESSION_KEY = 'cab_bootstrap_admin_profile_v1';

function savePendingBootstrapProfile(profile: BootstrapAdminProfileInput): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(BOOTSTRAP_PROFILE_SESSION_KEY, JSON.stringify(profile));
  } catch {
    // Ignore sessionStorage restrictions
  }
}

function readPendingBootstrapProfile(): BootstrapAdminProfileInput | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.sessionStorage.getItem(BOOTSTRAP_PROFILE_SESSION_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as BootstrapAdminProfileInput;
    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function clearPendingBootstrapProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(BOOTSTRAP_PROFILE_SESSION_KEY);
  } catch {
    // Ignore sessionStorage restrictions
  }
}

function getSectionFromPathname(pathname: string): NavSection | null {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (normalized === '/') return 'dashboard';
  const entry = (Object.entries(SECTION_PATHS) as [NavSection, string][]).find(
    ([, path]) => path === normalized
  );
  return entry ? entry[0] : null;
}

function isPermissionOrAccessError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const code = (err as { code?: string })?.code?.toLowerCase() ?? '';
  return (
    code.includes('permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('not initialized')
  );
}

export default function App() {
  const { lang, locale, tr } = useLanguage();
  const todayLabel = new Date().toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [firebaseMemberUids, setFirebaseMemberUids] = useState<string[]>([]);
  const [firebaseStaffAuthUids, setFirebaseStaffAuthUids] = useState<Record<string, string>>({});
  const [bootError, setBootError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>(() =>
    typeof window !== 'undefined'
      ? getSectionFromPathname(window.location.pathname) ?? 'dashboard'
      : 'dashboard'
  );
  const [nocFilterFromDash, setNocFilterFromDash] = useState<'all' | NocCategory>('all');
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [showCompanyInfoModal, setShowCompanyInfoModal] = useState(false);

  // Operational workspace state backed by Firebase Firestore + offline localStorage cache
  const [dailyTasks, setDailyTasks] = useState<DailyTask[]>([]);
  const [monthlyTasks, setMonthlyTasks] = useState<MonthlyTask[]>([]);
  const [nocEvents, setNocEvents] = useState<NocEvent[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(DEFAULT_COMPANY_PROFILE);
  const [staffCredentialIds, setStaffCredentialIds] = useState<string[]>([]);
  const [staffPendingResetIds, setStaffPendingResetIds] = useState<string[]>([]);
  const [adminStaffId, setAdminStaffId] = useState<string | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  const cacheSnapshotRef = useRef<CachedWorkspaceSnapshot>(createEmptyWorkspaceCache());
  const userScopeRef = useRef<string | null>(null);
  const bootstrapProfileRef = useRef<BootstrapAdminProfileInput | undefined>(
    readPendingBootstrapProfile()
  );

  const applySnapshotToState = useCallback(
    (snapshot: CachedWorkspaceSnapshot, scope?: string | null) => {
      cacheSnapshotRef.current = snapshot;
      if (scope !== undefined) {
        userScopeRef.current = scope;
      }
      const activeScope = scope ?? userScopeRef.current;
      if (activeScope) {
        saveWorkspaceToLocalStorage(activeScope, snapshot);
      }
      setDailyTasks(snapshot.dailyTasks);
      setMonthlyTasks(snapshot.monthlyTasks);
      setNocEvents(snapshot.nocEvents);
      setIncidents(snapshot.incidents);
      setStaff(snapshot.staff);
      setCompanyProfile(snapshot.companyProfile);
      setFirebaseMemberUids(snapshot.memberUids);
      setFirebaseStaffAuthUids(snapshot.staffAuthUids);
      setStaffCredentialIds(snapshot.staffCredentialIds);
      setStaffPendingResetIds(snapshot.staffPendingResetIds);
      setAdminStaffId(snapshot.adminStaffId);
      setPendingSyncCount(snapshot.pendingMutations.length);
    },
    []
  );

  const commitLocalSnapshot = useCallback(
    (
      updater: (prev: CachedWorkspaceSnapshot) => CachedWorkspaceSnapshot,
      pendingMutation?: PendingSyncMutation
    ): CachedWorkspaceSnapshot => {
      const prev = cacheSnapshotRef.current;
      const updated = updater(prev);
      const next: CachedWorkspaceSnapshot = {
        ...updated,
        hasSeededData: true,
        pendingMutations: pendingMutation
          ? enqueuePendingMutation(updated.pendingMutations, pendingMutation)
          : updated.pendingMutations,
      };
      applySnapshotToState(next);
      return next;
    },
    [applySnapshotToState]
  );

  const dequeueMutationByKey = useCallback((mutationKey: string) => {
    const prev = cacheSnapshotRef.current;
    if (!prev.pendingMutations.some((m) => m.key === mutationKey)) return;
    const next: CachedWorkspaceSnapshot = {
      ...prev,
      pendingMutations: prev.pendingMutations.filter((m) => m.key !== mutationKey),
    };
    cacheSnapshotRef.current = next;
    if (userScopeRef.current) {
      saveWorkspaceToLocalStorage(userScopeRef.current, next);
    }
    setPendingSyncCount(next.pendingMutations.length);
  }, []);

  const enqueueFailedMutation = useCallback((mutation: PendingSyncMutation) => {
    const prev = cacheSnapshotRef.current;
    const next: CachedWorkspaceSnapshot = {
      ...prev,
      pendingMutations: enqueuePendingMutation(prev.pendingMutations, mutation),
    };
    cacheSnapshotRef.current = next;
    if (userScopeRef.current) {
      saveWorkspaceToLocalStorage(userScopeRef.current, next);
    }
    setPendingSyncCount(next.pendingMutations.length);
  }, []);

  // Keep browser tab favicon synchronized with the uploaded company logo
  useEffect(() => {
    applyUploadedLogoAsFavicon(companyProfile.logoDataUrl);
  }, [companyProfile.logoDataUrl]);

  // Support browser Back/Forward navigation across menu routes
  useEffect(() => {
    const handlePopState = () => {
      const next = getSectionFromPathname(window.location.pathname);
      if (next) {
        setActiveSection(next);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const loadFirebaseWorkspace = useCallback(
    async (fbUser: FirebaseUser, isCancelled?: () => boolean) => {
      const scope = `fb_${fbUser.uid}`;
      const cached = loadWorkspaceFromLocalStorage(scope);
      setAuthNotice(null);

      if (cached && cached.hasSeededData && cached.workspaceInitialized) {
        const cachedUser = await resolveFirebaseAuthenticatedUser(
          fbUser,
          cached.staff,
          cached.staffAuthUids,
          cached.isAdminRecord
        );
        if (cachedUser) {
          applySnapshotToState(cached, scope);
          if (!isCancelled?.()) {
            setCurrentUser(cachedUser);
          }
          if (typeof navigator === 'undefined' || navigator.onLine) {
            void syncCabWorkspaceDelta(fbUser, cached, {
              bootstrapProfile: bootstrapProfileRef.current,
            })
              .then(async ({ snapshot }) => {
                if (isCancelled?.()) return;
                clearPendingBootstrapProfile();
                bootstrapProfileRef.current = undefined;
                const resolved = await resolveFirebaseAuthenticatedUser(
                  fbUser,
                  snapshot.staff,
                  snapshot.staffAuthUids,
                  snapshot.isAdminRecord
                );
                if (!resolved) {
                  await signOut(auth);
                  if (!isCancelled?.()) {
                    setCurrentUser(null);
                    setFirebaseUser(null);
                    setAuthNotice(
                      tr(
                        'This account no longer has access to the CAB workspace. Ask an Administrator to review your Staff entry.',
                        'Esta conta já não tem acesso à área de trabalho CAB. Peça a um Administrador para rever o seu registo em Equipa.'
                      )
                    );
                  }
                  return;
                }
                applySnapshotToState(snapshot, scope);
                if (!isCancelled?.()) {
                  setCurrentUser(resolved);
                }
              })
              .catch(async (err) => {
                if (!isCancelled?.() && isPermissionOrAccessError(err)) {
                  clearPendingBootstrapProfile();
                  bootstrapProfileRef.current = undefined;
                  try {
                    await signOut(auth);
                  } catch {
                    // Ignore sign-out errors
                  }
                  if (!isCancelled?.()) {
                    setCurrentUser(null);
                    setFirebaseUser(null);
                    setAuthNotice(
                      tr(
                        'This account does not have access to the existing CAB workspace. Sign in as an Administrator or ask an Admin to add your email under Staff.',
                        'Esta conta não tem acesso à área de trabalho CAB existente. Inicie sessão como Administrador ou peça a um Administrador para adicionar o seu email em Equipa.'
                      )
                    );
                  }
                }
              });
          }
          return;
        }
      }

      setLoadingWorkspace(true);
      setBootError(null);
      try {
        const seedBase = cached ?? createEmptyWorkspaceCache();
        const { snapshot } = await syncCabWorkspaceDelta(fbUser, seedBase, {
          bootstrapProfile: bootstrapProfileRef.current,
        });
        if (isCancelled?.()) return;
        const hadBootstrapAttempt = Boolean(bootstrapProfileRef.current);
        clearPendingBootstrapProfile();
        bootstrapProfileRef.current = undefined;
        const resolved = await resolveFirebaseAuthenticatedUser(
          fbUser,
          snapshot.staff,
          snapshot.staffAuthUids,
          snapshot.isAdminRecord
        );
        if (!resolved) {
          await signOut(auth);
          if (!isCancelled?.()) {
            setCurrentUser(null);
            setFirebaseUser(null);
            setAuthNotice(
              hadBootstrapAttempt
                ? tr(
                    'A CAB workspace already exists. Ask an existing Administrator to add your work email under Staff, or sign in with an Admin account.',
                    'Já existe uma área de trabalho CAB. Peça a um Administrador existente para adicionar o seu email em Equipa, ou inicie sessão com uma conta Admin.'
                  )
                : tr(
                    'This account is not registered in the CAB workspace. Ask an Administrator to enable your access under Staff.',
                    'Esta conta não está registada na área de trabalho CAB. Peça a um Administrador para ativar o seu acesso em Equipa.'
                  )
            );
          }
          return;
        }
        applySnapshotToState(snapshot, scope);
        if (!isCancelled?.()) {
          setCurrentUser(resolved);
        }
      } catch (err) {
        if (!isCancelled?.()) {
          const hadBootstrapAttempt = Boolean(bootstrapProfileRef.current);
          clearPendingBootstrapProfile();
          bootstrapProfileRef.current = undefined;
          if (isPermissionOrAccessError(err)) {
            try {
              await signOut(auth);
            } catch {
              // Ignore sign-out errors
            }
            if (!isCancelled?.()) {
              setCurrentUser(null);
              setFirebaseUser(null);
              setAuthNotice(
                hadBootstrapAttempt
                  ? tr(
                      'A CAB workspace has already been initialized. Sign in with an existing Administrator account, or ask an Admin to add your email under Staff.',
                      'A área de trabalho CAB já foi inicializada. Inicie sessão com uma conta de Administrador existente ou peça a um Admin para adicionar o seu email em Equipa.'
                    )
                  : tr(
                      'This account does not have access to the CAB workspace. Ask an Administrator to enable your login under Staff.',
                      'Esta conta não tem acesso à área de trabalho CAB. Peça a um Administrador para ativar o seu acesso em Equipa.'
                    )
              );
            }
          } else if (err instanceof Error && err.message.includes('Quota exceeded')) {
            setBootError(
              tr(
                'Firestore daily quota reached. Cached local mode remains available.',
                'Quota diária do Firestore atingida. O modo local em cache continua disponível.'
              )
            );
          } else {
            setBootError(
              err instanceof Error && err.message
                ? tr(
                    `Unable to load CAB workspace: ${err.message}`,
                    `Não foi possível carregar a área de trabalho CAB: ${err.message}`
                  )
                : tr(
                    'Unable to load workspace from Firestore. Please check your connection and try again.',
                    'Não foi possível carregar a área de trabalho do Firestore. Verifique a sua ligação e tente novamente.'
                  )
            );
          }
        }
      } finally {
        if (!isCancelled?.()) {
          setLoadingWorkspace(false);
        }
      }
    },
    [applySnapshotToState, tr]
  );

  // Firebase Auth listener: gates Firestore access on authenticated Firebase Auth session
  useEffect(() => {
    let cancelled = false;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (cancelled) return;
      setFirebaseUser(fbUser);
      setFirebaseAuthReady(true);

      if (!fbUser) {
        setCurrentUser(null);
        return;
      }

      await loadFirebaseWorkspace(fbUser, () => cancelled);
    });

    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, [loadFirebaseWorkspace]);

  const handleBootstrapAdminProfile = useCallback((profile: BootstrapAdminProfileInput) => {
    bootstrapProfileRef.current = profile;
    savePendingBootstrapProfile(profile);
  }, []);

  const handleManualSync = useCallback(async () => {
    if (isSyncing || !firebaseUser) return;
    setIsSyncing(true);
    try {
      const scope = `fb_${firebaseUser.uid}`;
      const { snapshot } = await syncCabWorkspaceDelta(firebaseUser, cacheSnapshotRef.current, {
        forceFullSync: true,
        bootstrapProfile: bootstrapProfileRef.current,
      });
      applySnapshotToState(snapshot, scope);
      const resolved = await resolveFirebaseAuthenticatedUser(
        firebaseUser,
        snapshot.staff,
        snapshot.staffAuthUids,
        snapshot.isAdminRecord
      );
      if (resolved) {
        setCurrentUser(resolved);
      }
    } catch {
      // Keep cached localStorage state and queued pending mutations intact for the next Sync
    } finally {
      setIsSyncing(false);
    }
  }, [applySnapshotToState, firebaseUser, isSyncing]);

  const handleLogout = async () => {
    clearPendingBootstrapProfile();
    bootstrapProfileRef.current = undefined;
    setBootError(null);
    setAuthNotice(null);
    if (firebaseUser) {
      try {
        await signOut(auth);
      } catch {
        // Proceed with client memory clear
      }
    }
    cacheSnapshotRef.current = createEmptyWorkspaceCache();
    userScopeRef.current = null;
    setPendingSyncCount(0);
    setFirebaseUser(null);
    setCurrentUser(null);
    setActiveSection('dashboard');
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    document.title = tr(
      'CAB · Technical Department – Task Control',
      'CAB · Departamento Técnico – Controlo de Tarefas'
    );
  };

  const isProtectedLeadAdmin = Boolean(
    currentUser?.isAdmin && adminStaffId && currentUser?.staffId === adminStaffId
  );
  const rolePermissions = resolveUserPermissions(
    currentUser?.accessRole,
    currentUser?.customPrivileges,
    isProtectedLeadAdmin
  );

  const handleNavigate = (section: NavSection, nocFilter?: NocCategory) => {
    if (
      currentUser &&
      !canAccessSection(
        currentUser.accessRole,
        section,
        currentUser.customPrivileges,
        isProtectedLeadAdmin
      )
    ) {
      return;
    }
    setNocFilterFromDash(nocFilter ?? 'all');
    setActiveSection(section);
    const targetPath = SECTION_PATHS[section];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ section }, '', targetPath);
    }
  };

  const syncEntityWrite = useCallback(
    (mutation: PendingSyncMutation, remoteAction: () => Promise<unknown>) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        enqueueFailedMutation(mutation);
        return;
      }
      void remoteAction()
        .then(() => {
          dequeueMutationByKey(mutation.key);
        })
        .catch(() => {
          enqueueFailedMutation(mutation);
        });
    },
    [dequeueMutationByKey, enqueueFailedMutation]
  );

  const handleSetStaffCredentials = async (payload: {
    staffId: string;
    email?: string;
    accessRole?: AccessPrivilegeRole;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: tr('Authentication required.', 'Autenticação necessária.') };
    const target = staff.find((s) => s.id === payload.staffId);
    if (!target) return { ok: false, error: tr('Staff member not found.', 'Colaborador não encontrado.') };
    const nextEmail = (payload.email ?? target.email ?? '').trim().toLowerCase();
    if (!nextEmail || !nextEmail.includes('@') || nextEmail.length > 120) {
      return {
        ok: false,
        error: tr('Please enter a valid work email address.', 'Introduza um endereço de email profissional válido.'),
      };
    }
    const nextRole = payload.accessRole ?? target.accessRole ?? 'Operator';

    try {
      const result = await enableStaffLoginInFirestore({
        staffId: target.id,
        name: target.name,
        email: nextEmail,
        accessRole: nextRole,
        existingAuthUid: firebaseStaffAuthUids[target.id],
        actorUid: firebaseUser.uid,
      });

      if (!result.ok) {
        return {
          ok: false,
          error: result.error || tr('Could not enable staff login.', 'Não foi possível ativar o acesso do colaborador.'),
        };
      }

      commitLocalSnapshot((prev) => ({
        ...prev,
        staff: prev.staff.map((m) =>
          m.id === target.id ? { ...m, email: nextEmail, accessRole: nextRole } : m
        ),
        ...(result.authUid
          ? {
              staffAuthUids: { ...prev.staffAuthUids, [target.id]: result.authUid },
              memberUids: Array.from(new Set([...prev.memberUids, result.authUid])),
            }
          : {}),
        staffCredentialIds: Array.from(new Set([...prev.staffCredentialIds, target.id])),
        staffPendingResetIds: Array.from(new Set([...prev.staffPendingResetIds, target.id])),
      }));

      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : tr('Could not enable staff login.', 'Não foi possível ativar o acesso do colaborador.'),
      };
    }
  };

  const handleTriggerPasswordReset = async (
    staffId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: tr('Authentication required.', 'Autenticação necessária.') };
    const target = staff.find((s) => s.id === staffId);
    if (!target) return { ok: false, error: tr('Staff member not found.', 'Colaborador não encontrado.') };

    try {
      const res = await triggerStaffPasswordResetInFirebase(staffId, target.email ?? '');
      if (!res.ok) {
        return res;
      }

      commitLocalSnapshot((prev) => ({
        ...prev,
        staffPendingResetIds: Array.from(new Set([...prev.staffPendingResetIds, staffId])),
      }));
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : tr('Unable to send password reset email.', 'Não foi possível enviar o email de redefinição.'),
      };
    }
  };

  const handleSaveStaffPrivileges = async (payload: {
    staffId: string;
    accessRole?: AccessPrivilegeRole;
    customPrivileges?: CustomBasicPrivileges;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: tr('Authentication required.', 'Autenticação necessária.') };

    try {
      await updateStaffPrivilegesInFirestore(
        payload.staffId,
        payload.accessRole,
        payload.customPrivileges,
        firebaseStaffAuthUids[payload.staffId],
        firebaseUser.uid
      );

      commitLocalSnapshot((prev) => ({
        ...prev,
        staff: prev.staff.map((m) =>
          m.id === payload.staffId
            ? {
                ...m,
                ...(payload.accessRole ? { accessRole: payload.accessRole } : {}),
                customPrivileges: payload.customPrivileges,
              }
            : m
        ),
      }));

      if (currentUser?.staffId === payload.staffId) {
        setCurrentUser((prev) =>
          prev
            ? {
                ...prev,
                ...(payload.accessRole ? { accessRole: payload.accessRole } : {}),
                isAdmin: payload.accessRole ? payload.accessRole === 'Admin' : prev.isAdmin,
                customPrivileges: payload.customPrivileges,
              }
            : prev
        );
      }

      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : tr('Unable to update access privileges.', 'Não foi possível atualizar os privilégios de acesso.'),
      };
    }
  };

  // Daily tasks CRUD
  const addDailyTask = (task: Omit<DailyTask, 'id'>) => {
    if (!firebaseUser || !rolePermissions.canCreateAndAssignTasks) return;
    const newTask: DailyTask = { ...task, id: `dt-${Date.now()}` };
    commitLocalSnapshot((prev) => ({
      ...prev,
      dailyTasks: [newTask, ...prev.dailyTasks],
    }));
    const assigneeUid = firebaseStaffAuthUids[newTask.assigneeId] ?? '';
    syncEntityWrite(
      {
        key: `daily_tasks:${newTask.id}`,
        collection: 'daily_tasks',
        action: 'create',
        id: newTask.id,
        data: newTask,
        assigneeUid,
        queuedAt: Date.now(),
      },
      () => createDailyTaskInFirestore(newTask, assigneeUid, firebaseMemberUids, firebaseUser.uid)
    );
  };

  const updateDailyTask = (id: string, patch: Partial<DailyTask>) => {
    if (!firebaseUser) return;
    const existingTask = cacheSnapshotRef.current.dailyTasks.find((t) => t.id === id);
    if (!existingTask) return;
    if (
      !canEditAssignedTask(
        currentUser?.accessRole,
        currentUser?.staffId,
        existingTask.assigneeId,
        currentUser?.customPrivileges,
        isProtectedLeadAdmin
      )
    ) {
      return;
    }
    const safePatch: Partial<DailyTask> = rolePermissions.canCreateAndAssignTasks
      ? patch
      : (({ assigneeId: _ignored, ...rest }) => rest)(patch);

    const changedPatch: Partial<DailyTask> = {};
    (Object.keys(safePatch) as (keyof DailyTask)[]).forEach((k) => {
      if (safePatch[k] !== undefined && safePatch[k] !== existingTask[k]) {
        (changedPatch as Record<string, unknown>)[k] = safePatch[k];
      }
    });
    if (Object.keys(changedPatch).length === 0) return;

    commitLocalSnapshot((prev) => ({
      ...prev,
      dailyTasks: prev.dailyTasks.map((t) => (t.id === id ? { ...t, ...changedPatch } : t)),
    }));
    const nextAssigneeId = changedPatch.assigneeId;
    const assigneeUid =
      nextAssigneeId !== undefined ? (firebaseStaffAuthUids[nextAssigneeId] ?? '') : undefined;
    const firestorePatch = {
      ...changedPatch,
      ...(assigneeUid !== undefined ? { assigneeUid } : {}),
    };
    syncEntityWrite(
      {
        key: `daily_tasks:${id}`,
        collection: 'daily_tasks',
        action: 'update',
        id,
        patch: firestorePatch,
        queuedAt: Date.now(),
      },
      () => updateDailyTaskInFirestore(id, firestorePatch)
    );
  };

  const deleteDailyTask = (id: string) => {
    if (!firebaseUser || !rolePermissions.canCreateAndAssignTasks) return;
    commitLocalSnapshot((prev) => ({
      ...prev,
      dailyTasks: prev.dailyTasks.filter((t) => t.id !== id),
    }));
    syncEntityWrite(
      {
        key: `daily_tasks:${id}`,
        collection: 'daily_tasks',
        action: 'delete',
        id,
        queuedAt: Date.now(),
      },
      () => deleteDailyTaskFromFirestore(id)
    );
  };

  // Monthly tasks CRUD
  const addMonthlyTask = (task: Omit<MonthlyTask, 'id'>) => {
    if (!firebaseUser || !rolePermissions.canCreateAndAssignTasks) return;
    const newTask: MonthlyTask = { ...task, id: `mt-${Date.now()}` };
    commitLocalSnapshot((prev) => ({
      ...prev,
      monthlyTasks: [newTask, ...prev.monthlyTasks],
    }));
    const assigneeUid = firebaseStaffAuthUids[newTask.assigneeId] ?? '';
    syncEntityWrite(
      {
        key: `monthly_tasks:${newTask.id}`,
        collection: 'monthly_tasks',
        action: 'create',
        id: newTask.id,
        data: newTask,
        assigneeUid,
        queuedAt: Date.now(),
      },
      () => createMonthlyTaskInFirestore(newTask, assigneeUid, firebaseMemberUids, firebaseUser.uid)
    );
  };

  const updateMonthlyTask = (id: string, patch: Partial<MonthlyTask>) => {
    if (!firebaseUser) return;
    const existingTask = cacheSnapshotRef.current.monthlyTasks.find((t) => t.id === id);
    if (!existingTask) return;
    if (
      !canEditAssignedTask(
        currentUser?.accessRole,
        currentUser?.staffId,
        existingTask.assigneeId,
        currentUser?.customPrivileges,
        isProtectedLeadAdmin
      )
    ) {
      return;
    }
    const safePatch: Partial<MonthlyTask> = rolePermissions.canCreateAndAssignTasks
      ? patch
      : (({ assigneeId: _ignored, ...rest }) => rest)(patch);

    const changedPatch: Partial<MonthlyTask> = {};
    (Object.keys(safePatch) as (keyof MonthlyTask)[]).forEach((k) => {
      if (safePatch[k] !== undefined && safePatch[k] !== existingTask[k]) {
        (changedPatch as Record<string, unknown>)[k] = safePatch[k];
      }
    });
    if (Object.keys(changedPatch).length === 0) return;

    commitLocalSnapshot((prev) => ({
      ...prev,
      monthlyTasks: prev.monthlyTasks.map((t) => (t.id === id ? { ...t, ...changedPatch } : t)),
    }));
    const nextAssigneeId = changedPatch.assigneeId;
    const assigneeUid =
      nextAssigneeId !== undefined ? (firebaseStaffAuthUids[nextAssigneeId] ?? '') : undefined;
    const firestorePatch = {
      ...changedPatch,
      ...(assigneeUid !== undefined ? { assigneeUid } : {}),
    };
    syncEntityWrite(
      {
        key: `monthly_tasks:${id}`,
        collection: 'monthly_tasks',
        action: 'update',
        id,
        patch: firestorePatch,
        queuedAt: Date.now(),
      },
      () => updateMonthlyTaskInFirestore(id, firestorePatch)
    );
  };

  const deleteMonthlyTask = (id: string) => {
    if (!firebaseUser || !rolePermissions.canCreateAndAssignTasks) return;
    commitLocalSnapshot((prev) => ({
      ...prev,
      monthlyTasks: prev.monthlyTasks.filter((t) => t.id !== id),
    }));
    syncEntityWrite(
      {
        key: `monthly_tasks:${id}`,
        collection: 'monthly_tasks',
        action: 'delete',
        id,
        queuedAt: Date.now(),
      },
      () => deleteMonthlyTaskFromFirestore(id)
    );
  };

  // NOC events CRUD
  const addNocEvent = (event: Omit<NocEvent, 'id'>) => {
    if (!firebaseUser || !rolePermissions.canEditOperations) return;
    const newEv: NocEvent = { ...event, id: `noc-${Date.now()}` };
    commitLocalSnapshot((prev) => ({
      ...prev,
      nocEvents: [newEv, ...prev.nocEvents],
    }));
    syncEntityWrite(
      {
        key: `noc_events:${newEv.id}`,
        collection: 'noc_events',
        action: 'create',
        id: newEv.id,
        data: newEv,
        queuedAt: Date.now(),
      },
      () => createNocEventInFirestore(newEv, firebaseMemberUids, firebaseUser.uid)
    );
  };

  const updateNocEvent = (id: string, patch: Partial<NocEvent>) => {
    if (!firebaseUser || !rolePermissions.canEditOperations) return;
    const existingEv = cacheSnapshotRef.current.nocEvents.find((e) => e.id === id);
    if (!existingEv) return;
    const changedPatch: Partial<NocEvent> = {};
    (Object.keys(patch) as (keyof NocEvent)[]).forEach((k) => {
      if (patch[k] !== undefined && patch[k] !== existingEv[k]) {
        (changedPatch as Record<string, unknown>)[k] = patch[k];
      }
    });
    if (Object.keys(changedPatch).length === 0) return;

    commitLocalSnapshot((prev) => ({
      ...prev,
      nocEvents: prev.nocEvents.map((e) => (e.id === id ? { ...e, ...changedPatch } : e)),
    }));
    syncEntityWrite(
      {
        key: `noc_events:${id}`,
        collection: 'noc_events',
        action: 'update',
        id,
        patch: changedPatch,
        queuedAt: Date.now(),
      },
      () => updateNocEventInFirestore(id, changedPatch)
    );
  };

  const deleteNocEvent = (id: string) => {
    if (!firebaseUser || !rolePermissions.canCreateAndAssignTasks) return;
    commitLocalSnapshot((prev) => ({
      ...prev,
      nocEvents: prev.nocEvents.filter((e) => e.id !== id),
    }));
    syncEntityWrite(
      {
        key: `noc_events:${id}`,
        collection: 'noc_events',
        action: 'delete',
        id,
        queuedAt: Date.now(),
      },
      () => deleteNocEventFromFirestore(id)
    );
  };

  // Incidents CRUD
  const addIncident = (incident: Omit<IncidentRecord, 'id'>) => {
    if (!firebaseUser || !rolePermissions.canEditOperations) return;
    const year = new Date().getFullYear();
    const seq = String(cacheSnapshotRef.current.incidents.length + 1).padStart(3, '0');
    const newInc: IncidentRecord = { ...incident, id: `INC-${year}-${seq}` };
    commitLocalSnapshot((prev) => ({
      ...prev,
      incidents: [newInc, ...prev.incidents],
    }));
    syncEntityWrite(
      {
        key: `incidents:${newInc.id}`,
        collection: 'incidents',
        action: 'create',
        id: newInc.id,
        data: newInc,
        queuedAt: Date.now(),
      },
      () => createIncidentInFirestore(newInc, firebaseMemberUids, firebaseUser.uid)
    );
  };

  const updateIncidentStatus = (id: string, status: IncidentStatus) => {
    if (!firebaseUser || !rolePermissions.canEditOperations) return;
    const existingInc = cacheSnapshotRef.current.incidents.find((i) => i.id === id);
    if (!existingInc || existingInc.status === status) return;
    commitLocalSnapshot((prev) => ({
      ...prev,
      incidents: prev.incidents.map((i) => (i.id === id ? { ...i, status } : i)),
    }));
    syncEntityWrite(
      {
        key: `incidents:${id}`,
        collection: 'incidents',
        action: 'update',
        id,
        patch: { status },
        queuedAt: Date.now(),
      },
      () => updateIncidentInFirestore(id, { status })
    );
  };

  // Staff CRUD
  const addStaff = async (
    payload: NewStaffInput
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: tr('Authentication required.', 'Autenticação necessária.') };
    const cleanEmail = payload.email?.trim().toLowerCase() ?? '';
    if (payload.enableLogin && !cleanEmail) {
      return {
        ok: false,
        error: tr('Work email is required when login is enabled.', 'O email profissional é obrigatório quando o acesso está ativo.'),
      };
    }
    if (cleanEmail && staff.some((s) => s.email?.trim().toLowerCase() === cleanEmail)) {
      return {
        ok: false,
        error: tr('A staff member with this email already exists.', 'Já existe um colaborador com este email.'),
      };
    }

    const newMember: StaffMember = {
      id: `st-${Date.now()}`,
      name: payload.name.trim(),
      role: payload.role.trim(),
      specialty: payload.specialty.trim() || 'Technical Operations',
      shift: payload.shift,
      phoneExt: payload.phoneExt.trim() || '—',
      radioId: payload.radioId.trim().toUpperCase() || '—',
      availability: payload.availability,
      ...(cleanEmail ? { email: cleanEmail } : {}),
      accessRole: payload.accessRole,
      ...(payload.customPrivileges ? { customPrivileges: payload.customPrivileges } : {}),
    };

    try {
      const res = await createStaffInFirestore(newMember, firebaseMemberUids, firebaseUser.uid, {
        enableLogin: payload.enableLogin,
      });
      if (!res.ok) {
        return {
          ok: false,
          error: res.error || tr('Could not add staff member.', 'Não foi possível adicionar o colaborador.'),
        };
      }

      commitLocalSnapshot((prev) => ({
        ...prev,
        staff: [...prev.staff, newMember],
        ...(res.authUid
          ? {
              staffAuthUids: { ...prev.staffAuthUids, [newMember.id]: res.authUid },
              memberUids: Array.from(new Set([...prev.memberUids, res.authUid])),
            }
          : {}),
        staffCredentialIds:
          payload.enableLogin && res.authUid
            ? Array.from(new Set([...prev.staffCredentialIds, newMember.id]))
            : prev.staffCredentialIds,
        staffPendingResetIds: res.passwordResetSentAt
          ? Array.from(new Set([...prev.staffPendingResetIds, newMember.id]))
          : prev.staffPendingResetIds,
      }));

      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : tr('Could not add staff member.', 'Não foi possível adicionar o colaborador.'),
      };
    }
  };

  const updateStaff = (id: string, patch: Partial<StaffMember>) => {
    if (!firebaseUser) return;
    const existingMember = cacheSnapshotRef.current.staff.find((m) => m.id === id);
    if (!existingMember) return;
    const changedPatch: Partial<StaffMember> = {};
    (Object.keys(patch) as (keyof StaffMember)[]).forEach((k) => {
      if (patch[k] !== undefined && patch[k] !== existingMember[k]) {
        (changedPatch as Record<string, unknown>)[k] = patch[k];
      }
    });
    if (Object.keys(changedPatch).length === 0) return;

    commitLocalSnapshot((prev) => ({
      ...prev,
      staff: prev.staff.map((m) => (m.id === id ? { ...m, ...changedPatch } : m)),
    }));
    syncEntityWrite(
      {
        key: `staff:${id}`,
        collection: 'staff',
        action: 'update',
        id,
        patch: changedPatch,
        queuedAt: Date.now(),
      },
      () => updateStaffInFirestore(id, changedPatch)
    );
  };

  const isSignedIn = Boolean(firebaseAuthReady && firebaseUser && currentUser);

  const effectiveSection: NavSection =
    currentUser &&
    canAccessSection(
      currentUser.accessRole,
      activeSection,
      currentUser.customPrivileges,
      isProtectedLeadAdmin
    )
      ? activeSection
      : 'dashboard';

  // Keep URL bar and document title synchronized with the active menu route
  useEffect(() => {
    if (!isSignedIn) return;
    const expectedPath = SECTION_PATHS[effectiveSection];
    if (window.location.pathname !== expectedPath) {
      window.history.replaceState({ section: effectiveSection }, '', expectedPath);
    }
    const brandName = companyProfile.companyName?.trim() || 'CAB';
    document.title = `${getSectionTitle(lang, effectiveSection)} · ${brandName}`;
  }, [isSignedIn, effectiveSection, companyProfile.companyName, lang]);

  if (bootError) {
    return (
      <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md w-full space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-base font-semibold text-slate-900">
              {tr('Database Sync Notice', 'Aviso de Sincronização da Base de Dados')}
            </div>
            <LanguageToggle />
          </div>
          <p className="text-sm text-slate-600">{bootError}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBootError(null);
                if (firebaseUser) {
                  void loadFirebaseWorkspace(firebaseUser);
                }
              }}
              className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              {tr('Retry Sync', 'Tentar Sincronizar')}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              {tr('Back to Sign In', 'Voltar ao Início de Sessão')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseAuthReady) {
    return (
      <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-4">
        <div className="text-sm text-slate-500">
          {tr('Loading CAB Task Control...', 'A carregar Controlo de Tarefas CAB...')}
        </div>
      </div>
    );
  }

  if (!isSignedIn || !currentUser) {
    return (
      <>
        <LoginView
          onBootstrapAdminProfile={handleBootstrapAdminProfile}
          externalError={authNotice}
          onClearExternalError={() => setAuthNotice(null)}
        />
        <OfflineIndicator />
      </>
    );
  }

  const openNocCount = nocEvents.filter((e) => e.status !== 'Restored').length;
  const overdueCount =
    dailyTasks.filter((t) => t.status === 'Overdue').length +
    monthlyTasks.filter((t) => t.status === 'Overdue').length;
  const currentSectionTitle = getSectionTitle(lang, effectiveSection);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={effectiveSection}
        onSelectSection={(sec) => handleNavigate(sec)}
        openNocCount={openNocCount}
        overdueCount={overdueCount}
        isMobileOpen={isMobileNavOpen}
        onOpenMobile={() => setIsMobileNavOpen(true)}
        onCloseMobile={() => setIsMobileNavOpen(false)}
        currentUser={currentUser}
        rolePermissions={rolePermissions}
        onLogout={handleLogout}
        onOpenCompanyInfoModal={() => {
          if (rolePermissions.canManageCompanyInfo) {
            setShowCompanyInfoModal(true);
          }
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileNavOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] -ml-1 flex items-center justify-center text-slate-700 hover:text-slate-900 rounded-md shrink-0"
              aria-label={tr('Open navigation menu', 'Abrir menu de navegação')}
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label={tr('Breadcrumb', 'Navegação estrutural')} className="flex items-center gap-1.5 sm:gap-2 text-sm min-w-0">
              <span className="font-bold text-slate-900 whitespace-nowrap shrink-0">CAB</span>
              <span className="text-slate-300 shrink-0" aria-hidden="true">
                /
              </span>
              <span className="text-slate-500 hidden md:inline whitespace-nowrap shrink-0">
                {tr('Technical Department', 'Departamento Técnico')}
              </span>
              <span className="text-slate-300 hidden md:inline shrink-0" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {currentSectionTitle}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden xl:inline font-mono text-xs text-slate-500 whitespace-nowrap">
              {todayLabel}
            </span>
            <LanguageToggle />
            <button
              type="button"
              onClick={() => void handleManualSync()}
              disabled={isSyncing}
              title={
                pendingSyncCount > 0
                  ? tr(
                      `Sync ${pendingSyncCount} unsynced change(s) and fetch new updates`,
                      `Sincronizar ${pendingSyncCount} alteração(ões) pendente(s) e obter atualizações`
                    )
                  : tr('Sync updates from Firestore', 'Sincronizar atualizações do Firestore')
              }
              className="min-h-[34px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-700' : ''}`} />
              <span>{isSyncing ? tr('Syncing...', 'A sincronizar...') : tr('Sync', 'Sincronizar')}</span>
              {pendingSyncCount > 0 && !isSyncing && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 text-[10px] font-semibold bg-amber-100 text-amber-800 rounded">
                  {pendingSyncCount}
                </span>
              )}
            </button>
            <PWAInstallButton />
            {effectiveSection !== 'noc-shift' ? (
              <button
                type="button"
                onClick={() => handleNavigate('noc-shift')}
                className="min-h-[34px] sm:min-h-[36px] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {tr('NOC Shift', 'Turno NOC')} ({openNocCount})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="min-h-[34px] sm:min-h-[36px] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {tr('Dashboard', 'Painel')}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-4 pb-20 lg:pb-4 max-w-[1440px] w-full mx-auto">
          <h1 className="sr-only">{currentSectionTitle}</h1>

          {loadingWorkspace ? (
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
              {tr(
                'Loading department task control workspace...',
                'A carregar a área de trabalho de controlo de tarefas do departamento...'
              )}
            </div>
          ) : (
            <>
              {effectiveSection === 'dashboard' && (
                <DashboardView
                  dailyTasks={dailyTasks}
                  monthlyTasks={monthlyTasks}
                  nocEvents={nocEvents}
                  staff={staff}
                  currentUser={currentUser}
                  canEdit={rolePermissions.canEditOperations}
                  canCreateAndAssign={rolePermissions.canCreateAndAssignTasks}
                  canViewStaffRoster={canAccessSection(
                    currentUser.accessRole,
                    'staff',
                    currentUser.customPrivileges,
                    isProtectedLeadAdmin
                  )}
                  onNavigate={handleNavigate}
                  onUpdateDailyStatus={(id: string, status: DailyTaskStatus) =>
                    updateDailyTask(id, { status })
                  }
                />
              )}

              {effectiveSection === 'daily-tasks' && (
                <DailyTasksView
                  tasks={dailyTasks}
                  staff={staff}
                  currentUser={currentUser}
                  canEditOperations={rolePermissions.canEditOperations}
                  canCreateAndAssign={rolePermissions.canCreateAndAssignTasks}
                  onAddTask={addDailyTask}
                  onUpdateTask={updateDailyTask}
                  onDeleteTask={deleteDailyTask}
                />
              )}

              {effectiveSection === 'monthly-tasks' && (
                <MonthlyTasksView
                  tasks={monthlyTasks}
                  staff={staff}
                  currentUser={currentUser}
                  canEdit={rolePermissions.canEditOperations}
                  canCreateAndAssign={rolePermissions.canCreateAndAssignTasks}
                  onAddTask={addMonthlyTask}
                  onUpdateTask={updateMonthlyTask}
                  onDeleteTask={deleteMonthlyTask}
                />
              )}

              {effectiveSection === 'monthly-plan' && (
                <MonthlyPlanView
                  tasks={monthlyTasks}
                  staff={staff}
                  currentUser={currentUser}
                  canEdit={rolePermissions.canCreateAndAssignTasks}
                  onMoveTaskWeek={(taskId: string, week: WeekNumber) =>
                    updateMonthlyTask(taskId, { weekOfMonth: week })
                  }
                />
              )}

              {effectiveSection === 'reports' && (
                <ReportsIndicatorsView
                  dailyTasks={dailyTasks}
                  monthlyTasks={monthlyTasks}
                  nocEvents={nocEvents}
                  incidents={incidents}
                  staff={staff}
                  currentUser={currentUser}
                  canEdit={rolePermissions.canEditOperations}
                  canExport={rolePermissions.canExportReports}
                  preparedBy={currentUser.name}
                  companyProfile={companyProfile}
                  onAddIncident={addIncident}
                  onUpdateIncidentStatus={updateIncidentStatus}
                />
              )}

              {effectiveSection === 'noc-shift' && (
                <NocShiftView
                  key={nocFilterFromDash}
                  events={nocEvents}
                  staff={staff}
                  currentUser={currentUser}
                  canEdit={rolePermissions.canEditOperations}
                  initialCategoryFilter={nocFilterFromDash}
                  onAddEvent={addNocEvent}
                  onUpdateEvent={updateNocEvent}
                  onDeleteEvent={deleteNocEvent}
                />
              )}

              {effectiveSection === 'staff' &&
                canAccessSection(
                  currentUser.accessRole,
                  'staff',
                  currentUser.customPrivileges,
                  isProtectedLeadAdmin
                ) && (
                  <StaffView
                    staff={staff}
                    dailyTasks={dailyTasks}
                    monthlyTasks={monthlyTasks}
                    nocEvents={nocEvents}
                    currentUser={currentUser}
                    rolePermissions={rolePermissions}
                    staffCredentialIds={staffCredentialIds}
                    staffPendingResetIds={staffPendingResetIds}
                    adminStaffId={adminStaffId}
                    onAddStaff={addStaff}
                    onUpdateStaff={updateStaff}
                    onSetStaffCredentials={handleSetStaffCredentials}
                    onTriggerPasswordReset={handleTriggerPasswordReset}
                    onSaveStaffPrivileges={handleSaveStaffPrivileges}
                  />
                )}
            </>
          )}
        </main>
      </div>

      {rolePermissions.canManageCompanyInfo && (
        <CompanyInfoModal
          isOpen={showCompanyInfoModal}
          companyProfile={companyProfile}
          onUpdateCompanyProfile={(nextProfile) => {
            if (!firebaseUser) return;
            const prevProfile = cacheSnapshotRef.current.companyProfile;
            if (
              prevProfile.companyName === nextProfile.companyName &&
              prevProfile.departmentName === nextProfile.departmentName &&
              prevProfile.contactInfo === nextProfile.contactInfo &&
              prevProfile.logoDataUrl === nextProfile.logoDataUrl
            ) {
              return;
            }
            commitLocalSnapshot((prev) => ({
              ...prev,
              companyProfile: nextProfile,
            }));
            syncEntityWrite(
              {
                key: 'workspace_meta:profile',
                collection: 'workspace_meta',
                action: 'update',
                id: 'profile',
                profile: nextProfile,
                queuedAt: Date.now(),
              },
              () => updateCompanyProfileInFirestore(nextProfile, firebaseUser.uid)
            );
          }}
          onClose={() => setShowCompanyInfoModal(false)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
