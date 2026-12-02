import type { NavSection, NocCategory } from '../types/operations';
import type { BasicPrivilegeKey } from '../utils/permissions';

export type AppLanguage = 'en' | 'pt';

export const LANGUAGE_STORAGE_KEY = 'cab_app_language';

export function getStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === 'pt' ? 'pt' : 'en';
  } catch {
    return 'en';
  }
}

export function getLocaleForLanguage(lang: AppLanguage): string {
  return lang === 'pt' ? 'pt-PT' : 'en-US';
}

const SECTION_TITLES_PT: Record<NavSection, string> = {
  dashboard: 'Painel',
  'daily-tasks': 'Tarefas Diárias',
  'monthly-tasks': 'Tarefas Mensais',
  'monthly-plan': 'Plano Mensal',
  reports: 'Relatórios e Indicadores',
  'noc-shift': 'Turno NOC',
  staff: 'Equipa',
};

const SECTION_TITLES_EN: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  'daily-tasks': 'Daily Tasks',
  'monthly-tasks': 'Monthly Tasks',
  'monthly-plan': 'Monthly Plan',
  reports: 'Report & Indicators',
  'noc-shift': 'NOC Shift',
  staff: 'Staff',
};

export function getSectionTitle(lang: AppLanguage, section: NavSection): string {
  return lang === 'pt' ? SECTION_TITLES_PT[section] : SECTION_TITLES_EN[section];
}

const DOMAIN_VALUE_PT: Record<string, string> = {
  // Task & Operational Statuses
  Pending: 'Pendente',
  'In Progress': 'Em Curso',
  Completed: 'Concluída',
  Overdue: 'Em Atraso',
  Planned: 'Planeada',

  // NOC Event Statuses
  Active: 'Ativo',
  Investigating: 'Em Investigação',
  Dispatched: 'Em Campo',
  Restored: 'Restaurado',

  // Incident Statuses
  Open: 'Aberto',
  Mitigated: 'Mitigado',
  Closed: 'Encerrado',

  // Priorities & Severities
  Critical: 'Crítica',
  High: 'Alta',
  Medium: 'Média',
  Low: 'Baixa',
  Major: 'Grave',
  Minor: 'Menor',

  // Shifts
  Morning: 'Manhã',
  Afternoon: 'Tarde',
  Night: 'Noite',
  Day: 'Dia',

  // Staff Availability
  'On Shift': 'Em Turno',
  'Field Dispatched': 'Em Campo',
  'Off Duty': 'Fora de Serviço',
  'On Leave': 'De Licença',

  // Access Roles
  Admin: 'Administrador',
  Supervisor: 'Supervisor',
  Operator: 'Operador',
  Viewer: 'Observador',

  // Daily Task Types
  'Preventive Check': 'Verificação Preventiva',
  'Transmission Audit': 'Auditoria de Transmissão',
  'RF Optimization': 'Otimização RF',
  'Power & Battery': 'Energia e Baterias',
  'Core Inspection': 'Inspeção de Core',
  'NOC Handover': 'Passagem de Turno NOC',
  'Hardware Service': 'Manutenção de Hardware',

  // Monthly Categories
  'Power Infrastructure': 'Infraestrutura de Energia',
  'Core Network': 'Rede Core',
  'Site Civil & RF': 'Infraestrutura Civil e RF',
  Transmission: 'Transmissão',
  'NOC Governance': 'Governança NOC',
  Transport: 'Transporte',

  // Incident Categories
  'Site Down (Power)': 'Site Fora (Energia)',
  'Site Down (Backhaul)': 'Site Fora (Backhaul)',
  'Cell / Link Downtime': 'Falha de Célula / Ligação',
  'Recovery / Rescue': 'Recuperação / Resgate',
  'Single Cell Down': 'Célula Única Fora',

  // NOC Category Labels
  'Site Down': 'Site Fora',
  'Cell / Link': 'Célula / Ligação',
  'Single Cell': 'Célula Única',
};

export function translateValue(lang: AppLanguage, value: string): string {
  if (lang === 'en') return value;
  return DOMAIN_VALUE_PT[value] ?? value;
}

const NOC_META_PT: Record<
  NocCategory,
  { label: string; shortLabel: string; description: string }
> = {
  site_down: {
    label: 'Site Fora',
    shortLabel: 'Site Fora',
    description:
      'Interrupções totais de site causadas por falha de energia comercial, esgotamento de baterias ou corte de transporte.',
  },
  cell_link_downtime: {
    label: 'Falha de Célula / Ligação',
    shortLabel: 'Célula / Ligação',
    description:
      'Degradação e perda de pacotes em micro-ondas, backhaul de fibra ou ligações multissetor.',
  },
  recovery_rescue: {
    label: 'Recuperação / Resgate',
    shortLabel: 'Recuperação / Resgate',
    description:
      'Operações ativas em campo: envio de geradores, fusão de fibra e substituição de hardware.',
  },
  single_cell_down: {
    label: 'Célula Única Fora',
    shortLabel: 'Célula Única',
    description:
      'Interrupções isoladas numa célula individual, setor, RRU, ligação CPRI ou portadora.',
  },
};

const NOC_META_EN: Record<
  NocCategory,
  { label: string; shortLabel: string; description: string }
> = {
  site_down: {
    label: 'Site Down',
    shortLabel: 'Site Down',
    description:
      'Full site outages caused by commercial power loss, battery exhaustion, or transport cut.',
  },
  cell_link_downtime: {
    label: 'Cell / Link Downtime',
    shortLabel: 'Cell / Link',
    description:
      'Microwave, fiber backhaul, or multi-sector link degradation and packet loss events.',
  },
  recovery_rescue: {
    label: 'Recovery / Rescue',
    shortLabel: 'Recovery / Rescue',
    description:
      'Active field dispatch operations: generator deployment, fiber splicing, and hardware swaps.',
  },
  single_cell_down: {
    label: 'Single Cell Down',
    shortLabel: 'Single Cell',
    description:
      'Standalone cell outages isolated to an individual sector, RRU, CPRI link, or carrier.',
  },
};

export function getNocCategoryMeta(
  lang: AppLanguage,
  category: NocCategory
): { label: string; shortLabel: string; description: string } {
  return lang === 'pt' ? NOC_META_PT[category] : NOC_META_EN[category];
}

const BASIC_PRIV_PT: Record<BasicPrivilegeKey, { label: string; description: string }> = {
  canCreateAndAssignTasks: {
    label: 'Criar e Atribuir Tarefas',
    description: 'Criar, atribuir, reagendar e remover tarefas diárias ou mensais',
  },
  canEditOperations: {
    label: 'Editar NOC e Incidentes',
    description: 'Atualizar tarefas atribuídas, eventos de turno NOC e registar incidentes',
  },
  canExportReports: {
    label: 'Gerar Relatórios Excel',
    description: 'Preparar e exportar relatórios Excel (.xlsx) em Relatórios e Indicadores',
  },
  canManageStaffShifts: {
    label: 'Gerir Turnos da Equipa',
    description: 'Consultar a escala da equipa e atualizar turnos ou disponibilidade',
  },
  canManageStaffProfiles: {
    label: 'Gerir Equipa e Acessos',
    description: 'Adicionar colaboradores, ativar acessos e enviar redefinições de palavra-passe',
  },
  canManageCompanyInfo: {
    label: 'Gerir Dados da Empresa',
    description: 'Editar nome da empresa, departamento, contactos e logótipo dos relatórios',
  },
};

export function translateBasicPrivilege(
  lang: AppLanguage,
  key: BasicPrivilegeKey,
  fallbackLabel: string,
  fallbackDescription: string
): { label: string; description: string } {
  if (lang === 'en') {
    return { label: fallbackLabel, description: fallbackDescription };
  }
  return BASIC_PRIV_PT[key] ?? { label: fallbackLabel, description: fallbackDescription };
}

export function formatWeekLabel(lang: AppLanguage, week: number): string {
  return lang === 'pt' ? `Semana ${week}` : `Week ${week}`;
}

export function formatWeekShort(lang: AppLanguage, week: number): string {
  return lang === 'pt' ? `S${week}` : `W${week}`;
}

export function mapFirebaseAuthError(err: unknown, fallback: string, lang: AppLanguage): string {
  const code = (err as { code?: string })?.code ?? '';
  if (lang === 'pt') {
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Email profissional ou palavra-passe inválidos.';
      case 'auth/invalid-email':
        return 'Introduza um endereço de email profissional válido.';
      case 'auth/email-already-in-use':
        return 'Já existe uma conta com este email profissional. Inicie sessão ou redefina a palavra-passe.';
      case 'auth/weak-password':
        return 'A palavra-passe deve ter pelo menos 8 caracteres com boa complexidade.';
      case 'auth/too-many-requests':
        return 'Demasiadas tentativas. Aguarde alguns minutos e tente novamente.';
      case 'auth/user-disabled':
        return 'Esta conta de colaborador foi desativada.';
      case 'auth/operation-not-allowed':
        return 'O início de sessão por Email/Palavra-passe ainda não está ativo na Consola Firebase (Authentication → Sign-in method).';
      case 'auth/network-request-failed':
        return 'Erro de rede ao contactar a Autenticação Firebase. Verifique a ligação e tente novamente.';
      default:
        return fallback;
    }
  }

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid work email or password.';
    case 'auth/invalid-email':
      return 'Please enter a valid work email address.';
    case 'auth/email-already-in-use':
      return 'An account with this work email already exists. Please sign in or reset your password.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters with strong complexity.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This staff account has been disabled.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method).';
    case 'auth/network-request-failed':
      return 'Network error while reaching Firebase Authentication. Check your connection and try again.';
    default:
      return fallback;
  }
}
