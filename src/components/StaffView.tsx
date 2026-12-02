import React, { useMemo, useState } from 'react';
import {
  Clock,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  AccessPrivilegeRole,
  AuthenticatedUser,
  CustomBasicPrivileges,
  DailyTask,
  MonthlyTask,
  NocEvent,
  StaffAvailability,
  StaffMember,
  StaffShift,
} from '../types/operations';
import {
  getAvailabilityTextClass,
  getStatusTextClass,
} from '../utils/formatters';
import {
  BASIC_PRIVILEGE_DEFINITIONS,
  type BasicPrivilegeKey,
  type RolePermissions,
  countCustomPrivilegeOverrides,
  getRolePermissions,
  hasCustomPrivileges,
  resolveUserPermissions,
  sanitizeCustomPrivileges,
} from '../utils/permissions';
import type { NewStaffInput } from '../App';
import { PaginationControls } from './PaginationControls';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatWeekShort,
  getNocCategoryMeta,
  translateBasicPrivilege,
  translateValue,
} from '../i18n/translations';

interface StaffViewProps {
  staff: StaffMember[];
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents: NocEvent[];
  currentUser: AuthenticatedUser;
  rolePermissions: RolePermissions;
  staffCredentialIds: string[];
  staffPendingResetIds: string[];
  adminStaffId: string | null;
  onAddStaff: (payload: NewStaffInput) => Promise<{ ok: boolean; error?: string }>;
  onUpdateStaff: (id: string, patch: Partial<StaffMember>) => void;
  onSetStaffCredentials: (payload: {
    staffId: string;
    email?: string;
    accessRole?: AccessPrivilegeRole;
  }) => Promise<{ ok: boolean; error?: string }>;
  onTriggerPasswordReset: (staffId: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveStaffPrivileges: (payload: {
    staffId: string;
    accessRole?: AccessPrivilegeRole;
    customPrivileges?: CustomBasicPrivileges;
  }) => Promise<{ ok: boolean; error?: string }>;
}

type StaffSubTab = 'profiles' | 'shifts' | 'privileges';

const SHIFTS: StaffShift[] = ['Morning', 'Afternoon', 'Night', 'Day'];
const AVAILABILITIES: StaffAvailability[] = [
  'On Shift',
  'Field Dispatched',
  'Off Duty',
  'On Leave',
];
const ACCESS_ROLES: AccessPrivilegeRole[] = ['Admin', 'Supervisor', 'Operator', 'Viewer'];
const SUPERVISOR_ASSIGNABLE_ROLES: AccessPrivilegeRole[] = ['Operator', 'Viewer'];

function buildPrivilegeDraft(
  role: AccessPrivilegeRole,
  customPrivileges?: CustomBasicPrivileges,
  isProtectedLeadAdmin = false
): Record<BasicPrivilegeKey, boolean> {
  const resolved = resolveUserPermissions(role, customPrivileges, isProtectedLeadAdmin);
  return {
    canCreateAndAssignTasks: resolved.canCreateAndAssignTasks,
    canEditOperations: resolved.canEditOperations,
    canExportReports: resolved.canExportReports,
    canManageStaffShifts: resolved.canManageStaffShifts,
    canManageStaffProfiles: resolved.canManageStaffProfiles,
    canManageCompanyInfo: resolved.canManageCompanyInfo,
  };
}

export const StaffView: React.FC<StaffViewProps> = ({
  staff,
  dailyTasks,
  monthlyTasks,
  nocEvents,
  currentUser,
  rolePermissions,
  staffCredentialIds,
  staffPendingResetIds,
  adminStaffId,
  onAddStaff,
  onUpdateStaff,
  onSetStaffCredentials,
  onTriggerPasswordReset,
  onSaveStaffPrivileges,
}) => {
  const { lang } = useLanguage();
  const isPt = lang === 'pt';
  const canManageProfiles = rolePermissions.canManageStaffProfiles;
  const canManageShifts = rolePermissions.canManageStaffShifts;
  const canCustomizePrivileges = rolePermissions.canCustomizeBasicPrivileges;
  const isCallerAdmin = currentUser.isAdmin || currentUser.accessRole === 'Admin';
  const [activeTab, setActiveTab] = useState<StaffSubTab>(
    canManageProfiles ? 'profiles' : 'shifts'
  );
  const effectiveTab: StaffSubTab = canManageProfiles
    ? activeTab === 'privileges'
      ? 'profiles'
      : activeTab
    : canCustomizePrivileges
      ? activeTab === 'profiles'
        ? 'shifts'
        : activeTab
      : 'shifts';
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'All' | StaffShift>('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Enable Login modal state (no password created by admin — puts user into Reset Ready)
  const [credentialTarget, setCredentialTarget] = useState<StaffMember | null>(null);
  const [credEmail, setCredEmail] = useState('');
  const [credAccessRole, setCredAccessRole] = useState<AccessPrivilegeRole>('Operator');
  const [credMessage, setCredMessage] = useState<string | null>(null);
  const [savingCred, setSavingCred] = useState(false);

  // Custom Basic Access Privileges modal state
  const [privilegeTarget, setPrivilegeTarget] = useState<StaffMember | null>(null);
  const [privRole, setPrivRole] = useState<AccessPrivilegeRole>('Operator');
  const [privDraft, setPrivDraft] = useState<Record<BasicPrivilegeKey, boolean>>(() =>
    buildPrivilegeDraft('Operator')
  );
  const [privError, setPrivError] = useState<string | null>(null);
  const [savingPriv, setSavingPriv] = useState(false);

  // New Staff Member form state
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newShift, setNewShift] = useState<StaffShift>('Morning');
  const [newExt, setNewExt] = useState('');
  const [newRadio, setNewRadio] = useState('');
  const [newAvailability, setNewAvailability] = useState<StaffAvailability>('On Shift');
  const [enableNewLogin, setEnableNewLogin] = useState(false);
  const [newAccessRole, setNewAccessRole] = useState<AccessPrivilegeRole>('Operator');
  const [showNewCustomPrivileges, setShowNewCustomPrivileges] = useState(false);
  const [newPrivDraft, setNewPrivDraft] = useState<Record<BasicPrivilegeKey, boolean>>(() =>
    buildPrivilegeDraft('Operator')
  );
  const [addError, setAddError] = useState<string | null>(null);
  const [savingNewStaff, setSavingNewStaff] = useState(false);

  const workloadByStaff = useMemo(() => {
    const map = new Map<
      string,
      { dailyOpen: number; monthlyOpen: number; nocOpen: number; totalOpen: number }
    >();
    for (const member of staff) {
      const dailyOpen = dailyTasks.filter(
        (t) => t.assigneeId === member.id && t.status !== 'Completed'
      ).length;
      const monthlyOpen = monthlyTasks.filter(
        (t) => t.assigneeId === member.id && t.status !== 'Completed'
      ).length;
      const nocOpen = nocEvents.filter(
        (e) => e.assigneeId === member.id && e.status !== 'Restored'
      ).length;
      map.set(member.id, {
        dailyOpen,
        monthlyOpen,
        nocOpen,
        totalOpen: dailyOpen + monthlyOpen + nocOpen,
      });
    }
    return map;
  }, [staff, dailyTasks, monthlyTasks, nocEvents]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staff.filter((m) => {
      if (effectiveTab === 'shifts' && shiftFilter !== 'All' && m.shift !== shiftFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.radioId.toLowerCase().includes(q) ||
        (canManageProfiles && m.email && m.email.toLowerCase().includes(q))
      );
    });
  }, [staff, effectiveTab, shiftFilter, searchQuery, canManageProfiles]);

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedStaff = useMemo(
    () => filteredStaff.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredStaff, safePage, pageSize]
  );

  const selectedMember = useMemo(
    () => staff.find((m) => m.id === selectedStaffId) ?? null,
    [staff, selectedStaffId]
  );

  const resetAddForm = () => {
    setNewName('');
    setNewRole('');
    setNewEmail('');
    setNewShift('Morning');
    setNewExt('');
    setNewRadio('');
    setNewAvailability('On Shift');
    setEnableNewLogin(false);
    setNewAccessRole('Operator');
    setShowNewCustomPrivileges(false);
    setNewPrivDraft(buildPrivilegeDraft('Operator'));
    setAddError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    if (!newName.trim() || !newRole.trim()) {
      setAddError(
        isPt ? 'O nome completo e a função são obrigatórios.' : 'Full name and job role are required.'
      );
      return;
    }

    if (enableNewLogin) {
      const cleanEmail = newEmail.trim();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        setAddError(
          isPt
            ? 'Introduza um email profissional válido para o acesso.'
            : 'Enter a valid work email for staff login.'
        );
        return;
      }
    }

    const customPrivileges =
      enableNewLogin && showNewCustomPrivileges
        ? sanitizeCustomPrivileges(newPrivDraft, newAccessRole, isCallerAdmin)
        : undefined;

    setSavingNewStaff(true);
    const result = await onAddStaff({
      name: newName.trim(),
      role: newRole.trim(),
      specialty: newRole.trim(),
      shift: newShift,
      phoneExt: newExt.trim() || '—',
      radioId: newRadio.trim().toUpperCase() || '—',
      availability: newAvailability,
      email: newEmail.trim() || undefined,
      accessRole: enableNewLogin ? newAccessRole : 'Operator',
      enableLogin: enableNewLogin,
      ...(customPrivileges ? { customPrivileges } : {}),
    });
    setSavingNewStaff(false);

    if (!result.ok) {
      setAddError(
        result.error ||
          (isPt ? 'Não foi possível adicionar o colaborador.' : 'Could not add staff member.')
      );
      return;
    }

    if (enableNewLogin) {
      const targetEmail = newEmail.trim().toLowerCase();
      setActionFeedback({
        type: 'ok',
        text: isPt
          ? `${newName.trim()} adicionado — foi enviado um email de definição de palavra-passe para ${targetEmail}.`
          : `${newName.trim()} added — a password setup email has been sent to ${targetEmail}.`,
      });
    }
    resetAddForm();
    setShowAddModal(false);
  };

  const openEnableLoginModal = (member: StaffMember) => {
    setCredentialTarget(member);
    setCredEmail(member.email ?? '');
    setCredAccessRole(member.accessRole ?? 'Operator');
    setCredMessage(null);
  };

  const handleSaveStaffCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credentialTarget) return;
    setCredMessage(null);

    const cleanEmail = credEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setCredMessage(
        isPt ? 'Por favor, introduza um email profissional válido.' : 'Please enter a valid work email.'
      );
      return;
    }

    setSavingCred(true);
    const result = await onSetStaffCredentials({
      staffId: credentialTarget.id,
      email: cleanEmail,
      accessRole: credAccessRole,
    });
    setSavingCred(false);

    if (result.ok) {
      setActionFeedback({
        type: 'ok',
        text: isPt
          ? `Acesso ativado para ${credentialTarget.name} — foi enviado um email de definição de palavra-passe para ${cleanEmail}.`
          : `Login enabled for ${credentialTarget.name} — a password setup email has been sent to ${cleanEmail}.`,
      });
      setCredentialTarget(null);
    } else {
      setCredMessage(
        result.error || (isPt ? 'Não foi possível ativar o acesso.' : 'Could not enable login.')
      );
    }
  };

  const handleOneClickReset = async (member: StaffMember) => {
    setActionFeedback(null);
    const res = await onTriggerPasswordReset(member.id);
    if (!res.ok) {
      setActionFeedback({
        type: 'err',
        text:
          res.error ||
          (isPt
            ? `Não foi possível redefinir a palavra-passe de ${member.name}.`
            : `Unable to reset password for ${member.name}.`),
      });
      return;
    }
    setActionFeedback({
      type: 'ok',
      text: isPt
        ? `Email de redefinição enviado para ${member.email ?? 'email profissional'} — pode definir uma nova palavra-passe através da caixa de entrada ou em Esqueceu a palavra-passe?.`
        : `Password reset email sent to ${member.email ?? 'work email'} — they can set a new password from their inbox or via Forgot password?.`,
    });
  };

  const summaryCounts = useMemo(() => {
    return {
      total: staff.length,
      onShift: staff.filter((m) => m.availability === 'On Shift').length,
      dispatched: staff.filter((m) => m.availability === 'Field Dispatched').length,
      offDuty: staff.filter(
        (m) => m.availability === 'Off Duty' || m.availability === 'On Leave'
      ).length,
    };
  }, [staff]);

  const hasLoginAccess = (staffId: string) =>
    staffCredentialIds.includes(staffId) || adminStaffId === staffId;

  const isResetPending = (staffId: string) => staffPendingResetIds.includes(staffId);

  const getMemberRole = (member: StaffMember): AccessPrivilegeRole =>
    adminStaffId === member.id ? 'Admin' : (member.accessRole ?? 'Operator');

  const canEditMemberPrivileges = (member: StaffMember): boolean => {
    if (!canCustomizePrivileges || adminStaffId === member.id) return false;
    if (isCallerAdmin) return true;
    const role = getMemberRole(member);
    return role === 'Operator' || role === 'Viewer';
  };

  const openPrivilegeModal = (member: StaffMember) => {
    const role = getMemberRole(member);
    setPrivilegeTarget(member);
    setPrivRole(role);
    setPrivDraft(buildPrivilegeDraft(role, member.customPrivileges, adminStaffId === member.id));
    setPrivError(null);
  };

  const handleSavePrivilegesModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privilegeTarget) return;
    setPrivError(null);
    setSavingPriv(true);
    const customPrivileges = sanitizeCustomPrivileges(privDraft, privRole, isCallerAdmin);
    const res = await onSaveStaffPrivileges({
      staffId: privilegeTarget.id,
      accessRole: privRole,
      customPrivileges,
    });
    setSavingPriv(false);
    if (!res.ok) {
      setPrivError(
        res.error ||
          (isPt ? 'Não foi possível atualizar os privilégios de acesso.' : 'Unable to update access privileges.')
      );
      return;
    }
    setActionFeedback({
      type: 'ok',
      text: isPt
        ? `Privilégios básicos de acesso atualizados para ${privilegeTarget.name}.`
        : `Basic access privileges updated for ${privilegeTarget.name}.`,
    });
    setPrivilegeTarget(null);
  };

  const handleInlineRoleChange = async (member: StaffMember, nextRole: AccessPrivilegeRole) => {
    setActionFeedback(null);
    const res = await onSaveStaffPrivileges({
      staffId: member.id,
      accessRole: nextRole,
      customPrivileges: member.customPrivileges,
    });
    if (!res.ok) {
      setActionFeedback({
        type: 'err',
        text:
          res.error ||
          (isPt
            ? `Não foi possível atualizar o perfil de ${member.name}.`
            : `Unable to update role for ${member.name}.`),
      });
      return;
    }
    setActionFeedback({
      type: 'ok',
      text: isPt
        ? `Perfil de ${member.name} atualizado para ${translateValue(lang, nextRole)}.`
        : `${member.name} role updated to ${nextRole}.`,
    });
  };

  return (
    <div className="space-y-3">
      {/* Compact Symmetrical Availability KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            {isPt ? 'Total de Equipa' : 'Total Staff'}
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono text-slate-900 tabular-nums">
            {summaryCounts.total}
          </div>
        </div>
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            {translateValue(lang, 'On Shift')}
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono text-emerald-700 tabular-nums">
            {summaryCounts.onShift}
          </div>
        </div>
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            {translateValue(lang, 'Field Dispatched')}
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono text-blue-700 tabular-nums">
            {summaryCounts.dispatched}
          </div>
        </div>
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            {isPt ? 'Folga / Licença' : 'Off Duty / Leave'}
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono text-slate-600 tabular-nums">
            {summaryCounts.offDuty}
          </div>
        </div>
      </div>

      {/* Separated Profiles / Shifts / Access Privileges Navigation + Search + Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-lg p-2.5">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
          {/* Sub-section Switcher */}
          {canManageProfiles ? (
            <div
              className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0 self-start sm:self-auto"
              role="tablist"
              aria-label={isPt ? 'Vistas de equipa' : 'Staff views'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'profiles'}
                onClick={() => {
                  setActiveTab('profiles');
                  setPage(1);
                }}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  effectiveTab === 'profiles'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isPt ? 'Perfis de Utilizador' : 'User Profiles'}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'shifts'}
                onClick={() => {
                  setActiveTab('shifts');
                  setPage(1);
                }}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  effectiveTab === 'shifts'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{isPt ? 'Turnos' : 'Shifts'}</span>
              </button>
            </div>
          ) : canCustomizePrivileges ? (
            <div
              className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0 self-start sm:self-auto"
              role="tablist"
              aria-label={isPt ? 'Vistas de equipa' : 'Staff views'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'shifts'}
                onClick={() => {
                  setActiveTab('shifts');
                  setPage(1);
                }}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  effectiveTab === 'shifts'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{isPt ? 'Turnos' : 'Shifts'}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'privileges'}
                onClick={() => {
                  setActiveTab('privileges');
                  setPage(1);
                }}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  effectiveTab === 'privileges'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isPt ? 'Privilégios de Acesso' : 'Access Privileges'}</span>
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-800">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>{isPt ? 'Escala de Turnos' : 'Shift Roster'}</span>
            </span>
          )}

          <div className="relative w-full sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder={
                effectiveTab === 'profiles'
                  ? isPt
                    ? 'Pesquisar nome, email, função...'
                    : 'Search name, email, role...'
                  : effectiveTab === 'privileges'
                    ? isPt
                      ? 'Pesquisar colaborador ou função...'
                      : 'Search member or role...'
                    : isPt
                      ? 'Pesquisar técnico, rádio...'
                      : 'Search engineer, radio...'
              }
              aria-label={isPt ? 'Pesquisar escala de equipa' : 'Search staff roster'}
              className="w-full min-h-[38px] sm:min-h-[36px] pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-700"
            />
          </div>

          {effectiveTab === 'shifts' && (
            <div className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
              {(['All', ...SHIFTS] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setShiftFilter(s);
                    setPage(1);
                  }}
                  className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    shiftFilter === s
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s === 'All' ? (isPt ? 'Todos os Turnos' : 'All Shifts') : translateValue(lang, s)}
                </button>
              ))}
            </div>
          )}
        </div>

        {canManageProfiles && (
          <button
            type="button"
            onClick={() => {
              resetAddForm();
              setShowAddModal(true);
            }}
            className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isPt ? 'Adicionar Colaborador' : 'Add Staff'}</span>
          </button>
        )}
      </div>

      {actionFeedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium rounded-md border ${
            actionFeedback.type === 'ok'
              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
              : 'text-red-700 bg-red-50 border-red-200'
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="p-0.5 opacity-70 hover:opacity-100 shrink-0"
            aria-label={isPt ? 'Dispensar mensagem' : 'Dismiss message'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Separated Views: User Profiles, Access Privileges, vs. Shifts */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredStaff.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            {isPt
              ? 'Nenhum colaborador corresponde à pesquisa ou filtro ativo.'
              : 'No staff members match the active search or filter.'}
          </div>
        ) : effectiveTab === 'profiles' ? (
          <>
            {/* USER PROFILES — Desktop Table */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-3.5 w-[18%]">{isPt ? 'Nome' : 'Name'}</th>
                    <th className="py-2.5 px-2 w-[21%]">
                      {isPt ? 'Email Profissional' : 'Work Email'}
                    </th>
                    <th className="py-2.5 px-2 w-[15%]">{isPt ? 'Função' : 'Job Role'}</th>
                    <th className="py-2.5 px-2 w-[15%]">{isPt ? 'Privilégio' : 'Privilege'}</th>
                    <th className="py-2.5 px-2 w-[10%]">
                      {isPt ? 'Estado de Acesso' : 'Login Status'}
                    </th>
                    <th className="py-2.5 px-3.5 w-[21%] text-right">
                      {isPt ? 'Ações' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedStaff.map((member) => {
                    const loginActive = hasLoginAccess(member.id);
                    const resetPending = isResetPending(member.id);
                    const memberPrivilege = getMemberRole(member);
                    const isCustom = hasCustomPrivileges(memberPrivilege, member.customPrivileges);
                    const editablePrivs = canEditMemberPrivileges(member);

                    return (
                      <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3.5 font-semibold text-slate-900 truncate">
                          {member.name}
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-600 truncate">
                          {member.email || '—'}
                        </td>
                        <td className="py-2 px-2 text-slate-700 truncate">{member.role}</td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {editablePrivs ? (
                              <select
                                aria-label={
                                  isPt
                                    ? `Privilégio de acesso para ${member.name}`
                                    : `Access privilege for ${member.name}`
                                }
                                value={memberPrivilege}
                                onChange={(e) =>
                                  handleInlineRoleChange(
                                    member,
                                    e.target.value as AccessPrivilegeRole
                                  )
                                }
                                className="min-w-0 flex-1 px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded text-slate-700 cursor-pointer focus:outline-none"
                              >
                                {(isCallerAdmin
                                  ? ACCESS_ROLES
                                  : SUPERVISOR_ASSIGNABLE_ROLES
                                ).map((r) => (
                                  <option key={r} value={r}>
                                    {translateValue(lang, r)}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="px-1 text-xs font-medium text-slate-700">
                                {translateValue(lang, memberPrivilege)}
                              </span>
                            )}
                            {isCustom && (
                              <span
                                className="text-[11px] font-medium text-blue-700 shrink-0"
                                title={
                                  isPt
                                    ? 'Privilégios básicos personalizados aplicados'
                                    : 'Custom basic privileges applied'
                                }
                              >
                                · {isPt ? 'Personalizado' : 'Custom'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              resetPending
                                ? 'text-amber-700'
                                : loginActive
                                  ? 'text-emerald-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-xs shrink-0 ${
                                resetPending
                                  ? 'bg-amber-500'
                                  : loginActive
                                    ? 'bg-emerald-600'
                                    : 'bg-slate-300'
                              }`}
                            />
                            <span>
                              {resetPending
                                ? isPt
                                  ? 'Redefinição Enviada'
                                  : 'Reset Sent'
                                : loginActive
                                  ? isPt
                                    ? 'Ativo'
                                    : 'Active'
                                  : isPt
                                    ? 'Desativado'
                                    : 'Disabled'}
                            </span>
                          </span>
                        </td>
                        <td className="py-2 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {editablePrivs && (
                              <button
                                type="button"
                                onClick={() => openPrivilegeModal(member)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-blue-700 bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-blue-200 rounded transition-colors"
                              >
                                {isPt ? 'Privilégios' : 'Privileges'}
                              </button>
                            )}
                            {(isCallerAdmin ||
                              (canManageProfiles && memberPrivilege !== 'Admin')) &&
                              (loginActive ? (
                                <button
                                  type="button"
                                  onClick={() => handleOneClickReset(member)}
                                  className={`px-2 py-1 text-[11px] font-medium border rounded transition-colors ${
                                    resetPending
                                      ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                      : 'text-slate-700 bg-slate-50 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {resetPending
                                    ? isPt
                                      ? 'Reenviar Redefinição'
                                      : 'Resend Reset'
                                    : isPt
                                      ? 'Redefinir'
                                      : 'Reset'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openEnableLoginModal(member)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded transition-colors"
                                >
                                  {isPt ? 'Ativar Acesso' : 'Enable Login'}
                                </button>
                              ))}
                            <button
                              type="button"
                              onClick={() => setSelectedStaffId(member.id)}
                              className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50/70 hover:bg-blue-100/80 border border-blue-200 rounded transition-colors"
                            >
                              {isPt ? 'Inspecionar' : 'Inspect'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* USER PROFILES — Mobile & Tablet Cards */}
            <ul className="lg:hidden divide-y divide-slate-200">
              {paginatedStaff.map((member) => {
                const loginActive = hasLoginAccess(member.id);
                const resetPending = isResetPending(member.id);
                const memberPrivilege = getMemberRole(member);
                const isCustom = hasCustomPrivileges(memberPrivilege, member.customPrivileges);
                const editablePrivs = canEditMemberPrivileges(member);

                return (
                  <li key={member.id} className="p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                            {member.name}
                          </span>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            · {translateValue(lang, memberPrivilege)}
                            {isCustom && (
                              <span className="text-blue-700 font-medium">
                                {' '}
                                · {isPt ? 'Personalizado' : 'Custom'}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                          {member.role}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {member.email || (isPt ? 'Sem email profissional' : 'No work email')}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium shrink-0 ${
                          resetPending
                            ? 'text-amber-700'
                            : loginActive
                              ? 'text-emerald-700'
                              : 'text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-xs ${
                            resetPending
                              ? 'bg-amber-500'
                              : loginActive
                                ? 'bg-emerald-600'
                                : 'bg-slate-300'
                          }`}
                        />
                        <span>
                          {resetPending
                            ? isPt
                              ? 'Redefinição Enviada'
                              : 'Reset Sent'
                            : loginActive
                              ? isPt
                                ? 'Ativo'
                                : 'Active'
                              : isPt
                                ? 'Desativado'
                                : 'Disabled'}
                        </span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {editablePrivs && (
                        <button
                          type="button"
                          onClick={() => openPrivilegeModal(member)}
                          className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{isPt ? 'Privilégios' : 'Privileges'}</span>
                        </button>
                      )}
                      {(isCallerAdmin ||
                        (canManageProfiles && memberPrivilege !== 'Admin')) &&
                        (loginActive ? (
                          <button
                            type="button"
                            onClick={() => handleOneClickReset(member)}
                            className={`inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-medium border rounded ${
                              resetPending
                                ? 'text-amber-800 bg-amber-50 border-amber-200'
                                : 'text-slate-700 bg-slate-50 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>
                              {resetPending
                                ? isPt
                                  ? 'Reenviar Redefinição'
                                  : 'Resend Reset'
                                : isPt
                                  ? 'Redefinir'
                                  : 'Reset'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEnableLoginModal(member)}
                            className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>{isPt ? 'Ativar Acesso' : 'Enable Login'}</span>
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() => setSelectedStaffId(member.id)}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                      >
                        {isPt ? 'Inspecionar' : 'Inspect'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : effectiveTab === 'privileges' ? (
          <>
            {/* ACCESS PRIVILEGES (Supervisor Custom Basic Access View) — Desktop Table */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2 px-3.5 w-[22%]">{isPt ? 'Colaborador' : 'Staff Member'}</th>
                    <th className="py-2 px-2 w-[22%]">{isPt ? 'Função' : 'Job Role'}</th>
                    <th className="py-2 px-2 w-[16%]">{isPt ? 'Perfil Base' : 'Base Role'}</th>
                    <th className="py-2 px-2 w-[24%]">
                      {isPt ? 'Âmbito de Acesso Básico' : 'Basic Access Scope'}
                    </th>
                    <th className="py-2 px-3.5 w-[16%] text-right">
                      {isPt ? 'Ações' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedStaff.map((member) => {
                    const memberPrivilege = getMemberRole(member);
                    const overrideCount = countCustomPrivilegeOverrides(
                      memberPrivilege,
                      member.customPrivileges
                    );
                    const editablePrivs = canEditMemberPrivileges(member);
                    const resolved = resolveUserPermissions(
                      memberPrivilege,
                      member.customPrivileges,
                      adminStaffId === member.id
                    );
                    const activeCaps = BASIC_PRIVILEGE_DEFINITIONS.filter(
                      (d) => resolved[d.key]
                    ).map((d) => translateBasicPrivilege(lang, d.key, d.label, d.description).label);

                    return (
                      <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3.5 font-semibold text-slate-900 truncate">
                          {member.name}
                        </td>
                        <td className="py-2 px-2 text-slate-700 truncate">{member.role}</td>
                        <td className="py-2 px-2">
                          {editablePrivs ? (
                            <select
                              aria-label={
                                isPt
                                  ? `Perfil base de ${member.name}`
                                  : `Base role for ${member.name}`
                              }
                              value={memberPrivilege}
                              onChange={(e) =>
                                handleInlineRoleChange(
                                  member,
                                  e.target.value as AccessPrivilegeRole
                                )
                              }
                              className="w-full px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded text-slate-700 cursor-pointer focus:outline-none"
                            >
                              {SUPERVISOR_ASSIGNABLE_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {translateValue(lang, r)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="px-1.5 text-xs font-medium text-slate-700">
                              {translateValue(lang, memberPrivilege)}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-slate-600 truncate">
                          {overrideCount > 0 ? (
                            <span className="text-blue-700 font-medium">
                              {overrideCount} {isPt ? 'personalizado(s)' : 'custom'}
                              {activeCaps.length > 0 ? ` · ${activeCaps.join(', ')}` : ''}
                            </span>
                          ) : (
                            <span>
                              {isPt ? 'Padrão' : 'Default'}
                              {activeCaps.length > 0
                                ? ` · ${activeCaps.join(', ')}`
                                : isPt
                                  ? ' · Somente leitura'
                                  : ' · Read-only'}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3.5 text-right whitespace-nowrap">
                          {editablePrivs ? (
                            <button
                              type="button"
                              onClick={() => openPrivilegeModal(member)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50/70 hover:bg-blue-100/80 border border-blue-200 rounded transition-colors"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>{isPt ? 'Privilégios' : 'Privileges'}</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {isPt ? 'Protegido' : 'Protected'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* ACCESS PRIVILEGES — Mobile & Tablet Cards */}
            <ul className="lg:hidden divide-y divide-slate-200">
              {paginatedStaff.map((member) => {
                const memberPrivilege = getMemberRole(member);
                const overrideCount = countCustomPrivilegeOverrides(
                  memberPrivilege,
                  member.customPrivileges
                );
                const editablePrivs = canEditMemberPrivileges(member);
                const resolved = resolveUserPermissions(
                  memberPrivilege,
                  member.customPrivileges,
                  adminStaffId === member.id
                );
                const activeCaps = BASIC_PRIVILEGE_DEFINITIONS.filter(
                  (d) => resolved[d.key]
                ).map((d) => translateBasicPrivilege(lang, d.key, d.label, d.description).label);

                return (
                  <li key={member.id} className="p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                            {member.name}
                          </span>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            · {translateValue(lang, memberPrivilege)}
                            {overrideCount > 0 && (
                              <span className="text-blue-700 font-medium">
                                {' '}
                                · {overrideCount} {isPt ? 'personalizado(s)' : 'custom'}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                          {member.role}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {activeCaps.length > 0
                            ? activeCaps.join(' · ')
                            : isPt
                              ? 'Acesso somente leitura'
                              : 'Read-only access'}
                        </div>
                      </div>
                    </div>

                    {editablePrivs ? (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          aria-label={
                            isPt
                              ? `Perfil base de ${member.name}`
                              : `Base role for ${member.name}`
                          }
                          value={memberPrivilege}
                          onChange={(e) =>
                            handleInlineRoleChange(
                              member,
                              e.target.value as AccessPrivilegeRole
                            )
                          }
                          className="w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:bg-white focus:outline-none focus:border-blue-700"
                        >
                          {SUPERVISOR_ASSIGNABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {translateValue(lang, r)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => openPrivilegeModal(member)}
                          className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{isPt ? 'Privilégios' : 'Privileges'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400">
                        {isPt ? 'Gerido pelo Administrador' : 'Managed by Administrator'}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <>
            {/* SHIFTS — Desktop Table */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th className="py-2 px-3.5 w-[22%]">{isPt ? 'Técnico' : 'Engineer'}</th>
                    <th className="py-2 px-2 w-[22%]">{isPt ? 'Função' : 'Role'}</th>
                    <th className="py-2 px-2 w-[14%]">{isPt ? 'Turno' : 'Shift Window'}</th>
                    <th className="py-2 px-2 w-[17%]">{isPt ? 'Rádio · Ext.' : 'Radio · Ext'}</th>
                    <th className="py-2 px-2 w-[9%] text-right">
                      {isPt ? 'Tarefas em Aberto' : 'Open Tasks'}
                    </th>
                    <th className="py-2 px-3.5 w-[16%]">
                      {isPt ? 'Disponibilidade' : 'Availability'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {paginatedStaff.map((member) => {
                    const load = workloadByStaff.get(member.id) ?? {
                      dailyOpen: 0,
                      monthlyOpen: 0,
                      nocOpen: 0,
                      totalOpen: 0,
                    };
                    return (
                      <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3.5 font-semibold text-slate-900 truncate">
                          {member.name}
                        </td>
                        <td className="py-2 px-2 text-slate-700 truncate">{member.role}</td>
                        <td className="py-2 px-2">
                          <select
                            disabled={!canManageShifts}
                            aria-label={
                              isPt ? `Turno de ${member.name}` : `Shift for ${member.name}`
                            }
                            value={member.shift}
                            onChange={(e) =>
                              onUpdateStaff(member.id, { shift: e.target.value as StaffShift })
                            }
                            className="w-full px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded text-slate-700 cursor-pointer focus:outline-none disabled:bg-transparent disabled:border-transparent disabled:cursor-default"
                          >
                            {SHIFTS.map((s) => (
                              <option key={s} value={s}>
                                {translateValue(lang, s)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-600 truncate">
                          {member.radioId} · {member.phoneExt.replace('Ext. ', 'x')}
                        </td>
                        <td
                          className="py-2 px-2 text-right font-mono font-semibold text-slate-900 tabular-nums"
                          title={
                            isPt
                              ? `${load.dailyOpen} Diárias · ${load.monthlyOpen} Mensais · ${load.nocOpen} NOC`
                              : `${load.dailyOpen} Daily · ${load.monthlyOpen} Monthly · ${load.nocOpen} NOC`
                          }
                        >
                          {load.totalOpen}
                        </td>
                        <td className="py-2 px-3.5">
                          <select
                            disabled={!canManageShifts}
                            aria-label={
                              isPt
                                ? `Disponibilidade de ${member.name}`
                                : `Availability for ${member.name}`
                            }
                            value={member.availability}
                            onChange={(e) =>
                              onUpdateStaff(member.id, {
                                availability: e.target.value as StaffAvailability,
                              })
                            }
                            className={`w-full px-1.5 py-1 text-xs bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-700 rounded cursor-pointer focus:outline-none disabled:bg-transparent disabled:border-transparent disabled:cursor-default ${getAvailabilityTextClass(
                              member.availability
                            )}`}
                          >
                            {AVAILABILITIES.map((av) => (
                              <option key={av} value={av} className="text-slate-900 font-normal">
                                {translateValue(lang, av)}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* SHIFTS — Mobile & Tablet Cards */}
            <ul className="lg:hidden divide-y divide-slate-200">
              {paginatedStaff.map((member) => {
                const load = workloadByStaff.get(member.id) ?? {
                  dailyOpen: 0,
                  monthlyOpen: 0,
                  nocOpen: 0,
                  totalOpen: 0,
                };
                return (
                  <li key={member.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {member.name}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                          {member.role} ·{' '}
                          <span className="font-mono">
                            {member.radioId} · {member.phoneExt.replace('Ext. ', 'x')}
                          </span>
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0 text-xs">
                        <span className="font-semibold text-slate-900">{load.totalOpen}</span>{' '}
                        <span className="text-slate-500">{isPt ? 'abertas' : 'open'}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <select
                        disabled={!canManageShifts}
                        aria-label={
                          isPt ? `Turno de ${member.name}` : `Shift for ${member.name}`
                        }
                        value={member.shift}
                        onChange={(e) =>
                          onUpdateStaff(member.id, { shift: e.target.value as StaffShift })
                        }
                        className="w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:bg-white focus:outline-none focus:border-blue-700"
                      >
                        {SHIFTS.map((s) => (
                          <option key={s} value={s}>
                            {translateValue(lang, s)}
                          </option>
                        ))}
                      </select>

                      <select
                        disabled={!canManageShifts}
                        aria-label={
                          isPt
                            ? `Disponibilidade de ${member.name}`
                            : `Availability for ${member.name}`
                        }
                        value={member.availability}
                        onChange={(e) =>
                          onUpdateStaff(member.id, {
                            availability: e.target.value as StaffAvailability,
                          })
                        }
                        className={`w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-blue-700 ${getAvailabilityTextClass(
                          member.availability
                        )}`}
                      >
                        {AVAILABILITIES.map((av) => (
                          <option key={av} value={av} className="text-slate-900 font-normal">
                            {translateValue(lang, av)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <PaginationControls
          totalItems={filteredStaff.length}
          currentPage={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Responsive New Staff Member Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-staff-modal-title"
        >
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-200 shrink-0">
              <h3 id="add-staff-modal-title" className="text-sm font-semibold text-slate-900">
                {isPt ? 'Novo Colaborador' : 'New Staff Member'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded"
                aria-label={isPt ? 'Fechar janela' : 'Close modal'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-2.5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Nome Completo' : 'Full Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Lucas Ferreira"
                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Função' : 'Job Role'}
                  </label>
                  <input
                    type="text"
                    required
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    placeholder={isPt ? 'Técnico de Campo NOC' : 'Field NOC Tech'}
                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Email Profissional' : 'Work Email'}
                  </label>
                  <input
                    type="email"
                    required={enableNewLogin}
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={isPt ? 'nome@cab.ops' : 'name@cab.ops'}
                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Indicativo de Rádio' : 'Radio Call Sign'}
                  </label>
                  <input
                    type="text"
                    value={newRadio}
                    onChange={(e) => setNewRadio(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Turno' : 'Shift'}
                  </label>
                  <select
                    value={newShift}
                    onChange={(e) => setNewShift(e.target.value as StaffShift)}
                    className="w-full min-h-[38px] px-2 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {SHIFTS.map((s) => (
                      <option key={s} value={s}>
                        {translateValue(lang, s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Estado' : 'Status'}
                  </label>
                  <select
                    value={newAvailability}
                    onChange={(e) => setNewAvailability(e.target.value as StaffAvailability)}
                    className="w-full min-h-[38px] px-2 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {AVAILABILITIES.map((a) => (
                      <option key={a} value={a}>
                        {translateValue(lang, a)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Ext.
                  </label>
                  <input
                    type="text"
                    value={newExt}
                    onChange={(e) => setNewExt(e.target.value)}
                    className="w-full min-h-[38px] px-2 py-1.5 text-xs sm:text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              {/* Staff Login Toggle & Access Privilege (no password created by admin; sets Reset Ready) */}
              <div className="border border-slate-200 rounded-md bg-slate-50/70 p-2.5 space-y-2">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="text-xs font-medium text-slate-800">
                    {isPt ? 'Ativar Acesso do Colaborador' : 'Enable Staff Login'}
                  </span>
                  <input
                    type="checkbox"
                    checked={enableNewLogin}
                    onChange={(e) => setEnableNewLogin(e.target.checked)}
                    className="w-4 h-4 accent-blue-700 rounded cursor-pointer"
                  />
                </label>

                {enableNewLogin && (
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          {isPt ? 'Privilégio de Acesso' : 'Access Privilege'}
                        </label>
                        <select
                          value={newAccessRole}
                          onChange={(e) => {
                            const nextRole = e.target.value as AccessPrivilegeRole;
                            setNewAccessRole(nextRole);
                            setNewPrivDraft(buildPrivilegeDraft(nextRole));
                          }}
                          className="w-full min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                        >
                          {(isCallerAdmin ? ACCESS_ROLES : ['Supervisor', 'Operator', 'Viewer'] as AccessPrivilegeRole[]).map(
                            (r) => (
                              <option key={r} value={r}>
                                {translateValue(lang, r)}
                              </option>
                            )
                          )}
                        </select>
                      </div>
                      <div className="min-h-[38px] px-2.5 py-1.5 flex items-center text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
                        {isPt
                          ? 'É enviado um email Firebase para que o colaborador defina a sua própria palavra-passe'
                          : 'A Firebase password setup email is sent so the user sets their own password'}
                      </div>
                    </div>

                    {canCustomizePrivileges && (
                      <div className="pt-1.5 border-t border-slate-200/80 space-y-2">
                        <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                          <span className="text-[11px] font-medium text-slate-700">
                            {isPt
                              ? 'Personalizar Privilégios Básicos'
                              : 'Customize Basic Privileges'}
                          </span>
                          <input
                            type="checkbox"
                            checked={showNewCustomPrivileges}
                            onChange={(e) => setShowNewCustomPrivileges(e.target.checked)}
                            className="w-4 h-4 accent-blue-700 rounded cursor-pointer"
                          />
                        </label>

                        {showNewCustomPrivileges && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {BASIC_PRIVILEGE_DEFINITIONS.filter(
                              (def) => isCallerAdmin || !def.adminOnlyToGrant
                            ).map((def) => {
                              const tr = translateBasicPrivilege(
                                lang,
                                def.key,
                                def.label,
                                def.description
                              );
                              return (
                                <label
                                  key={def.key}
                                  className="flex items-center gap-2 px-2 py-1.5 bg-white border border-slate-200 rounded text-[11px] text-slate-700 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={newPrivDraft[def.key]}
                                    onChange={(e) =>
                                      setNewPrivDraft((prev) => ({
                                        ...prev,
                                        [def.key]: e.target.checked,
                                      }))
                                    }
                                    className="w-3.5 h-3.5 accent-blue-700 rounded shrink-0"
                                  />
                                  <span className="truncate font-medium">{tr.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {addError && (
                <div
                  role="alert"
                  className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
                >
                  {addError}
                </div>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
              >
                {isPt ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingNewStaff}
                className="min-h-[38px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
              >
                {savingNewStaff
                  ? isPt
                    ? 'A guardar...'
                    : 'Saving...'
                  : isPt
                    ? 'Guardar Colaborador'
                    : 'Save Member'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Enable Staff Login Modal (sets Email + Access Privilege and puts user in Reset Ready) */}
      {credentialTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cred-modal-title"
        >
          <form
            onSubmit={handleSaveStaffCredentials}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-md overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div>
                <h3 id="cred-modal-title" className="text-sm font-semibold text-slate-900">
                  {isPt ? 'Ativar Acesso do Colaborador' : 'Enable Staff Login'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {credentialTarget.name} · {credentialTarget.radioId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCredentialTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded"
                aria-label={isPt ? 'Fechar janela de ativação de acesso' : 'Close login setup modal'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isPt ? 'Email Profissional' : 'Work Email'}
                </label>
                <input
                  type="email"
                  required
                  value={credEmail}
                  onChange={(e) => setCredEmail(e.target.value)}
                  placeholder={isPt ? 'nome@cab.ops' : 'name@cab.ops'}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isPt ? 'Privilégio de Acesso' : 'Access Privilege'}
                </label>
                <select
                  value={credAccessRole}
                  onChange={(e) => setCredAccessRole(e.target.value as AccessPrivilegeRole)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                >
                  {(isCallerAdmin ? ACCESS_ROLES : (['Supervisor', 'Operator', 'Viewer'] as AccessPrivilegeRole[])).map(
                    (r) => (
                      <option key={r} value={r}>
                        {translateValue(lang, r)}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
                {isPt
                  ? 'Será enviado um email de definição de palavra-passe para este endereço profissional para que o colaborador defina a sua própria palavra-passe.'
                  : 'A password setup email will be sent to this work email so the staff member can set their own password.'}
              </div>

              {credMessage && (
                <div
                  role="alert"
                  className="px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
                >
                  {credMessage}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCredentialTarget(null)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
              >
                {isPt ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingCred}
                className="min-h-[38px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
              >
                {savingCred
                  ? isPt
                    ? 'A ativar...'
                    : 'Enabling...'
                  : isPt
                    ? 'Ativar e Enviar Email'
                    : 'Enable & Send Setup Email'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Custom Basic Access Privileges Modal (Admin & Supervisor) */}
      {privilegeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="priv-modal-title"
        >
          <form
            onSubmit={handleSavePrivilegesModal}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-lg"
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <h3 id="priv-modal-title" className="text-sm font-semibold text-slate-900">
                  {isPt ? 'Privilégios Básicos de Acesso' : 'Basic Access Privileges'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {privilegeTarget.name} · {privilegeTarget.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrivilegeTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded shrink-0"
                aria-label={isPt ? 'Fechar janela de privilégios' : 'Close privileges modal'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div className="flex flex-wrap items-end justify-between gap-2.5">
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {isPt ? 'Perfil Base' : 'Base Role'}
                  </label>
                  <select
                    value={privRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as AccessPrivilegeRole;
                      setPrivRole(nextRole);
                      setPrivDraft(buildPrivilegeDraft(nextRole));
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    {(isCallerAdmin ? ACCESS_ROLES : SUPERVISOR_ASSIGNABLE_ROLES).map((r) => (
                      <option key={r} value={r}>
                        {translateValue(lang, r)}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setPrivDraft(buildPrivilegeDraft(privRole))}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap"
                >
                  {isPt ? 'Repor Padrão' : 'Reset to Default'}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-600">
                  {isPt ? 'Permissões Básicas Personalizadas' : 'Custom Basic Permissions'}
                </div>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
                  {BASIC_PRIVILEGE_DEFINITIONS.filter(
                    (def) => isCallerAdmin || !def.adminOnlyToGrant
                  ).map((def) => {
                    const roleDefault = getRolePermissions(privRole)[def.key];
                    const checked = privDraft[def.key];
                    const isModified = checked !== roleDefault;
                    const tr = translateBasicPrivilege(lang, def.key, def.label, def.description);

                    return (
                      <label
                        key={def.key}
                        className="flex items-start justify-between gap-3 p-3 bg-white hover:bg-slate-50/70 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-900">
                              {tr.label}
                            </span>
                            {isModified && (
                              <span className="text-[11px] font-medium text-blue-700">
                                · {isPt ? 'Personalizado' : 'Custom'}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                            {tr.description}
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setPrivDraft((prev) => ({
                              ...prev,
                              [def.key]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 mt-0.5 accent-blue-700 rounded shrink-0 cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {privError && (
                <div
                  role="alert"
                  className="px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
                >
                  {privError}
                </div>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPrivilegeTarget(null)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
              >
                {isPt ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingPriv}
                className="min-h-[38px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
              >
                {savingPriv
                  ? isPt
                    ? 'A guardar...'
                    : 'Saving...'
                  : isPt
                    ? 'Guardar Privilégios'
                    : 'Save Privileges'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Staff Assignment Inspection Modal */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="staff-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200">
              <div className="min-w-0">
                <h3 id="staff-modal-title" className="text-sm font-semibold text-slate-900">
                  {selectedMember.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {canManageProfiles
                    ? `${selectedMember.role} · ${translateValue(
                        lang,
                        selectedMember.accessRole ?? 'Operator'
                      )} · ${selectedMember.email || selectedMember.radioId}`
                    : `${selectedMember.role} · ${selectedMember.radioId}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStaffId(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded shrink-0"
                aria-label={
                  isPt ? 'Fechar diálogo de carga do colaborador' : 'Close staff workload dialog'
                }
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
              <div>
                <h4 className="font-semibold text-slate-900 mb-2">
                  {isPt ? 'Tarefas Diárias' : 'Daily Tasks'}
                </h4>
                {dailyTasks.filter((t) => t.assigneeId === selectedMember.id).length === 0 ? (
                  <p className="text-slate-400">
                    {isPt ? 'Sem tarefas diárias atribuídas.' : 'No daily tasks assigned.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                    {dailyTasks
                      .filter((t) => t.assigneeId === selectedMember.id)
                      .map((t) => (
                        <li
                          key={t.id}
                          className="px-3.5 py-2 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{t.title}</div>
                            <div className="text-slate-500 font-mono mt-0.5">
                              {t.scheduledTime} · {translateValue(lang, t.type)}
                            </div>
                          </div>
                          <span className={`shrink-0 ${getStatusTextClass(t.status)}`}>
                            {translateValue(lang, t.status)}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              <div>
                <h4 className="font-semibold text-slate-900 mb-2">
                  {isPt ? 'Tarefas Mensais' : 'Monthly Tasks'}
                </h4>
                {monthlyTasks.filter((t) => t.assigneeId === selectedMember.id).length === 0 ? (
                  <p className="text-slate-400">
                    {isPt ? 'Sem tarefas mensais atribuídas.' : 'No monthly tasks assigned.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                    {monthlyTasks
                      .filter((t) => t.assigneeId === selectedMember.id)
                      .map((t) => (
                        <li
                          key={t.id}
                          className="px-3.5 py-2 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{t.title}</div>
                            <div className="text-slate-500 font-mono mt-0.5">
                              {formatWeekShort(lang, t.weekOfMonth)} · {isPt ? 'Limite' : 'Due'}{' '}
                              {t.dueDate}
                            </div>
                          </div>
                          <span className={`shrink-0 ${getStatusTextClass(t.status)}`}>
                            {translateValue(lang, t.status)}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              <div>
                <h4 className="font-semibold text-slate-900 mb-2">
                  {isPt ? 'Eventos de Turno NOC' : 'NOC Shift Events'}
                </h4>
                {nocEvents.filter((e) => e.assigneeId === selectedMember.id).length === 0 ? (
                  <p className="text-slate-400">
                    {isPt ? 'Sem eventos de turno NOC atribuídos.' : 'No NOC shift events assigned.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                    {nocEvents
                      .filter((e) => e.assigneeId === selectedMember.id)
                      .map((e) => (
                        <li
                          key={e.id}
                          className="px-3.5 py-2 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              <span className="font-mono">{e.siteOrCellId}</span> ·{' '}
                              {getNocCategoryMeta(lang, e.category).shortLabel}
                            </div>
                            <div className="text-slate-500 mt-0.5 truncate">{e.summary}</div>
                          </div>
                          <span className={`shrink-0 ${getStatusTextClass(e.status)}`}>
                            {translateValue(lang, e.status)}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedStaffId(null)}
                className="min-h-[38px] px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
              >
                {isPt ? 'Fechar' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
