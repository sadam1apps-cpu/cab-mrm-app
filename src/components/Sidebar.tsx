import React, { useEffect } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { AuthenticatedUser, NavSection } from '../types/operations';
import type { RolePermissions } from '../utils/permissions';
import { useLanguage } from '../i18n/LanguageContext';
import { translateValue } from '../i18n/translations';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  openNocCount: number;
  overdueCount: number;
  isMobileOpen: boolean;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  currentUser: AuthenticatedUser;
  rolePermissions: RolePermissions;
  onLogout: () => void;
  onOpenCompanyInfoModal: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  openNocCount,
  overdueCount,
  isMobileOpen,
  onOpenMobile,
  onCloseMobile,
  currentUser,
  rolePermissions,
  onLogout,
  onOpenCompanyInfoModal,
}) => {
  const { lang, tr } = useLanguage();

  const navGroups: {
    label: string;
    items: {
      id: NavSection;
      label: string;
      mobileLabel: string;
      description: string;
      icon: React.ComponentType<{ className?: string }>;
    }[];
  }[] = [
    {
      label: tr('Overview', 'Visão Geral'),
      items: [
        {
          id: 'dashboard',
          label: tr('Dashboard', 'Painel'),
          mobileLabel: tr('Home', 'Início'),
          description: tr(
            'Live summary of tasks, NOC outages, and active shift',
            'Resumo em tempo real das tarefas, falhas NOC e turno ativo'
          ),
          icon: LayoutDashboard,
        },
        {
          id: 'noc-shift',
          label: tr('NOC Shift', 'Turno NOC'),
          mobileLabel: 'NOC',
          description: tr(
            'Live network outages, link downtime, and recovery actions',
            'Falhas de rede em tempo real, indisponibilidade de ligações e ações de recuperação'
          ),
          icon: Activity,
        },
      ],
    },
    {
      label: tr('Tasks & Planning', 'Tarefas e Planeamento'),
      items: [
        {
          id: 'daily-tasks',
          label: tr('Daily Tasks', 'Tarefas Diárias'),
          mobileLabel: tr('Daily', 'Diárias'),
          description: tr(
            'Today’s shift assignments and status updates',
            'Atribuições do turno de hoje e atualizações de estado'
          ),
          icon: ClipboardList,
        },
        {
          id: 'monthly-tasks',
          label: tr('Monthly Tasks', 'Tarefas Mensais'),
          mobileLabel: tr('Monthly', 'Mensais'),
          description: tr(
            'Monthly checklist, due dates, and inspection reports',
            'Lista mensal, prazos e relatórios de inspeção'
          ),
          icon: CalendarDays,
        },
        {
          id: 'monthly-plan',
          label: tr('Monthly Plan', 'Plano Mensal'),
          mobileLabel: tr('Plan', 'Plano'),
          description: tr(
            '4-week schedule distribution and team workload',
            'Distribuição pelas 4 semanas e carga de trabalho da equipa'
          ),
          icon: CalendarRange,
        },
      ],
    },
    {
      label: tr('Reports & Team', 'Relatórios e Equipa'),
      items: [
        {
          id: 'reports',
          label: tr('Report & Indicators', 'Relatórios e Indicadores'),
          mobileLabel: tr('Reports', 'Relatórios'),
          description: tr(
            'Performance metrics, incident log, and Excel reports',
            'Métricas de desempenho, registo de incidentes e relatórios Excel'
          ),
          icon: BarChart3,
        },
        {
          id: 'staff',
          label: tr('Staff', 'Equipa'),
          mobileLabel: tr('Staff', 'Equipa'),
          description: tr(
            'Team profiles, shift assignments, and access privileges',
            'Perfis da equipa, atribuição de turnos e privilégios de acesso'
          ),
          icon: Users,
        },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen, onCloseMobile]);

  const visibleItems = allNavItems.filter((item) =>
    rolePermissions.allowedSections.includes(item.id)
  );
  const mobilePrimaryItems = visibleItems.slice(0, 4);
  const isOverflowActive = !mobilePrimaryItems.some((item) => item.id === activeSection);

  const handleNav = (id: NavSection) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full w-full flex-col justify-between bg-slate-900 text-slate-100 border-r border-slate-800 overflow-hidden">
      {/* Top Brand Bar + Grouped Navigation + Standalone Company Info */}
      <div className="min-w-0 flex-1 min-h-0 flex flex-col justify-between overflow-y-auto">
        <div>
          <div className="h-12 sm:h-14 px-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
            <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap truncate">
              CAB
            </span>
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center text-slate-400 hover:text-white rounded-md focus-visible:outline-2 focus-visible:outline-blue-500 shrink-0"
              aria-label={tr('Close navigation menu', 'Fechar menu de navegação')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-2 space-y-1.5" aria-label={tr('Primary Navigation', 'Navegação Principal')}>
            {navGroups.map((group, gIdx) => {
              const allowedInGroup = group.items.filter((item) =>
                rolePermissions.allowedSections.includes(item.id)
              );
              if (allowedInGroup.length === 0) return null;

              return (
                <div
                  key={group.label}
                  className={`space-y-0.5 ${
                    gIdx > 0 ? 'pt-1.5 border-t border-slate-800/80' : ''
                  }`}
                >
                  {allowedInGroup.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    const countIndicator =
                      item.id === 'noc-shift' && openNocCount > 0
                        ? openNocCount
                        : item.id === 'daily-tasks' && overdueCount > 0
                          ? overdueCount
                          : null;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNav(item.id)}
                        title={item.description}
                        className={`w-full min-h-[40px] lg:min-h-[34px] flex items-center justify-between gap-2 px-3 lg:px-2.5 py-2 lg:py-1.5 text-[13px] rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500 ${
                          isActive
                            ? 'bg-blue-700 text-white font-semibold'
                            : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-white' : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {countIndicator !== null && (
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              isActive
                                ? 'text-blue-100'
                                : item.id === 'noc-shift'
                                  ? 'text-red-400 font-semibold'
                                  : 'text-amber-400 font-semibold'
                            }`}
                          >
                            {countIndicator}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Standalone Company Info at Bottom of Left Column */}
        {rolePermissions.canManageCompanyInfo && (
          <div className="px-2 pb-2 lg:pb-1.5 pt-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onOpenCompanyInfoModal();
                onCloseMobile();
              }}
              title={tr(
                'Set organization name, department, contact line, and report logo',
                'Definir nome da empresa, departamento, linha de contacto e logótipo dos relatórios'
              )}
              className="w-full min-h-[40px] lg:min-h-[34px] flex items-center gap-2.5 px-3 lg:px-2.5 py-2 lg:py-1.5 text-[13px] font-medium text-slate-300 hover:bg-slate-800/80 hover:text-white rounded-md transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              <Building2 className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">{tr('Company Info', 'Dados da Empresa')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Compact Operator Identity & Sign Out Footer */}
      <div className="px-3 py-2 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div
            className="text-xs font-medium text-slate-100 truncate"
            title={currentUser.name}
          >
            {currentUser.name}
          </div>
          <div className="text-[10px] font-medium text-slate-400 truncate">
            {translateValue(lang, currentUser.accessRole)}
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          title={tr('Sign Out', 'Terminar Sessão')}
          aria-label={tr('Sign Out', 'Terminar Sessão')}
          className="min-h-[36px] lg:min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 rounded transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3 h-3 shrink-0" />
          <span>{tr('Sign Out', 'Sair')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-52 xl:w-56 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-64 max-w-[82vw] h-full z-10">{navContent}</div>
        </div>
      )}

      {/* Thumb-Zone Mobile Bottom Tab Bar */}
      <nav
        aria-label={tr('Mobile quick navigation', 'Navegação rápida móvel')}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {mobilePrimaryItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const countIndicator =
              item.id === 'noc-shift' && openNocCount > 0
                ? openNocCount
                : item.id === 'daily-tasks' && overdueCount > 0
                  ? overdueCount
                  : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative h-full flex flex-col items-center justify-center gap-0.5 px-1 transition-colors whitespace-nowrap ${
                  isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="w-[18px] h-[18px]" />
                  {countIndicator !== null && (
                    <span
                      className={`ml-0.5 text-[10px] font-mono font-semibold tabular-nums ${
                        item.id === 'noc-shift' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {countIndicator}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-medium tracking-tight leading-none">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onOpenMobile}
            aria-label={tr('More sections and account menu', 'Mais secções e menu da conta')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 px-1 transition-colors whitespace-nowrap ${
              isOverflowActive || isMobileOpen
                ? 'text-blue-700'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <MoreHorizontal className="w-[18px] h-[18px]" />
            <span className="text-[10px] font-medium tracking-tight leading-none">
              {tr('More', 'Mais')}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};
