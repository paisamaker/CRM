import { useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  CheckSquare,
  Wallet,
  BarChart3,
  ShieldCheck,
  Bell,
  Settings,
  Building2,
  Target,
  ClipboardList,
  Landmark,
  FolderOpen,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MessageSquare,
  FileText,
  CreditCard,
  DollarSign,
  HandCoins,
  Video,
  Plane,
  X,
  LogOut,
  Smartphone,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useUIStore } from '@/stores/ui';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { api } from '@/lib/api';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: string[];
  resource?: string;
  badgeKey?: 'projects' | 'paymentRequests' | 'forexRequests' | 'approvals' | 'chat' | 'meetings' | 'leaves';
}

type SidebarBadges = {
  projects: number;
  paymentRequests: number;
  forexRequests: number;
  approvals: number;
  chat: number;
  meetings: number;
  leaves: number;
};

function formatBadge(count: number): string | number | null {
  if (!count || count <= 0) return null;
  return count > 99 ? '99+' : count;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

const sections: NavSection[] = [
  {
    label: '',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ceo', 'manager', 'finance', 'employee'] },
      { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['ceo', 'finance'], resource: 'analytics' },
      { to: '/alerts', label: 'Alerts', icon: Bell, roles: ['ceo', 'manager', 'finance', 'employee'] },
      { to: '/files', label: 'Files', icon: FolderOpen, roles: ['ceo', 'manager', 'finance', 'employee'], resource: 'files' },
      { to: '/chat', label: 'Chat', icon: MessageSquare, roles: ['ceo', 'manager', 'finance', 'employee'], resource: 'chat', badgeKey: 'chat' },
      {
        to: '/meetings',
        label: 'Meetings',
        icon: Video,
        roles: ['ceo', 'manager', 'finance', 'employee'],
        resource: 'meetings',
        badgeKey: 'meetings',
      },
      { to: '/tasks', label: 'Tasks & Workflow', icon: CheckSquare, roles: ['ceo', 'manager', 'finance', 'employee'] },
      { to: '/projects', label: 'Projects', icon: Briefcase, roles: ['ceo', 'manager', 'finance', 'employee'], badgeKey: 'projects' },
      { to: '/attendance', label: 'Attendance', icon: Clock3, roles: ['ceo', 'manager', 'finance', 'employee'], resource: 'attendance' },
      {
        to: '/leaves',
        label: 'Leave Applications',
        icon: Plane,
        roles: ['ceo', 'manager', 'finance', 'employee'],
        resource: 'leaves',
        badgeKey: 'leaves',
      },
      { to: '/tasks/monitoring', label: 'Task Monitor', icon: ClipboardList, roles: ['ceo'], resource: 'tasks_monitoring' },
    ],
  },
  {
    label: 'CLIENT PIPELINE',
    items: [
      { to: '/clients', label: 'Clients', icon: Building2, roles: ['ceo', 'manager', 'finance', 'employee'] },
      { to: '/leads', label: 'Leads & Deals', icon: Target, roles: ['ceo', 'manager', 'finance', 'employee'] },
    ],
  },
  {
    label: 'FINANCE & P&L',
    items: [
      { to: '/finance', label: 'Finance Overview', icon: Landmark, roles: ['ceo', 'manager', 'finance'], resource: 'finance_overview' },
      { to: '/finance/transactions', label: 'Transactions', icon: Wallet, roles: ['ceo', 'manager', 'finance', 'employee'], resource: 'transactions' },
      { to: '/finance/payment-requests', label: 'Payment Requests', icon: CreditCard, roles: ['ceo', 'manager', 'finance', 'employee'], resource: 'transactions', badgeKey: 'paymentRequests' },
      { to: '/finance/forex', label: 'Forex Dollars', icon: DollarSign, roles: ['ceo', 'manager', 'finance', 'employee'], resource: 'forex_requests', badgeKey: 'forexRequests' },
      { to: '/finance/credit', label: 'Credit & Loans', icon: HandCoins, roles: ['ceo', 'manager'] },
      { to: '/finance/invoices', label: 'Bills & Invoices', icon: FileText, roles: ['ceo', 'manager', 'finance'], resource: 'invoices' },
      { to: '/finance/payroll', label: 'Salary & Payroll', icon: Users, roles: ['ceo', 'finance'], resource: 'payroll' },
      { to: '/approvals', label: 'Approvals Queue', icon: ShieldCheck, roles: ['ceo', 'manager', 'finance', 'employee'], badgeKey: 'approvals' },
    ],
  },
  {
    label: 'ADMINISTRATION',
    items: [
      { to: '/users', label: 'Team & Roles', icon: Users, roles: ['ceo'], resource: 'users' },
      { to: '/download-app', label: 'Download App', icon: Smartphone, roles: ['ceo', 'manager', 'finance', 'employee'] },
      { to: '/settings', label: 'Settings', icon: Settings, roles: ['ceo', 'manager', 'finance', 'employee'] },
      { to: '/audit', label: 'Audit Log', icon: ClipboardList, roles: ['ceo'], resource: 'audit' },
      { to: '/security', label: 'Security & MFA', icon: ShieldCheck, roles: ['ceo', 'manager', 'finance', 'employee'] },
    ],
  },
];

function NavContent({
  onNavigate,
  forceExpanded = false,
  onClose,
}: {
  onNavigate?: () => void;
  forceExpanded?: boolean;
  onClose?: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const can = useAuthStore((s) => s.can);
  const clearSession = useAuthStore((s) => s.clearSession);
  const storeCollapsed = useUIStore((s) => s.sidebarCollapsed);
  const setCollapsed = useUIStore((s) => s.setSidebarCollapsed);
  const navigate = useNavigate();
  const collapsed = forceExpanded ? false : storeCollapsed;

  const qc = useQueryClient();

  const { data: badges } = useQuery({
    queryKey: ['sidebar-badges'],
    queryFn: async () =>
      (await api.get('/alerts/sidebar-badges')).data.data as SidebarBadges,
    enabled: !!user,
    refetchInterval: 20_000,
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });

  const badgeMap: SidebarBadges = {
    projects: badges?.projects || 0,
    paymentRequests: badges?.paymentRequests || 0,
    forexRequests: badges?.forexRequests || 0,
    approvals: badges?.approvals || 0,
    chat: badges?.chat || 0,
    meetings: badges?.meetings || 0,
    leaves: badges?.leaves || 0,
  };

  async function ackSidebarScope(scope?: NavItem['badgeKey']) {
    if (!scope) return;
    try {
      await api.post('/alerts/sidebar-badges/ack', { scopes: [scope] });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['sidebar-badges'] }),
        qc.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } catch {
      /* non-fatal */
    }
  }

  async function logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      /* ignore */
    }
    clearSession();
    onNavigate?.();
    navigate('/login');
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-sidebar)] text-[var(--sidebar-fg)]">
      {/* Brand */}
      <div
        className={cn(
          'relative z-10 flex shrink-0 items-center border-b border-[var(--sidebar-border)]',
          forceExpanded ? 'gap-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]' : 'px-3 py-3'
        )}
      >
        {!collapsed ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-white shadow-xs">
              <img
                src="/images/starmedia_logo.webp"
                alt="Star Media"
                className="h-full w-full object-contain p-0.5"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight text-[var(--fg)]">
                Star Media
              </div>
              <div className="truncate text-[11px] text-[var(--fg-muted)]">Agency CRM</div>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 justify-center">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-white">
              <img
                src="/images/starmedia_logo.webp"
                alt="Star Media"
                className="h-full w-full object-contain p-0.5"
              />
            </div>
          </div>
        )}
        {onClose ? (
          <button
            type="button"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--fg-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--fg)]"
            onClick={onClose}
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {/* Nav links — scrollable */}
      <nav
        className={cn(
          'relative z-10 min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-3',
          forceExpanded
            ? '[scrollbar-width:thin] [-webkit-overflow-scrolling:touch]'
            : '[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
        )}
      >
        {sections.map((section, idx) => {
          const items = section.items.filter((item) => {
            if (!user) return false;
            if (!item.roles.includes(user.role)) return false;
            if (
              item.resource &&
              !can(item.resource, 'read') &&
              user.role !== 'ceo' &&
              !(item.resource === 'meetings' && ['manager', 'finance', 'employee'].includes(user.role))
            ) {
              return false;
            }
            return true;
          });
          if (!items.length) return null;
          return (
            <div key={section.label || idx}>
              {!collapsed && section.label ? (
                <div className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--fg-muted)]">
                  {section.label}
                </div>
              ) : null}
              <div className={cn('space-y-0.5', forceExpanded && 'space-y-1')}>
                {items.map((item) => {
                  const badgeValue = item.badgeKey
                    ? formatBadge(badgeMap[item.badgeKey])
                    : null;
                  const hasAlert = !!badgeValue;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={
                        collapsed
                          ? hasAlert
                            ? `${item.label} (${badgeValue} new)`
                            : item.label
                          : undefined
                      }
                      onClick={() => {
                        void ackSidebarScope(item.badgeKey);
                        onNavigate?.();
                      }}
                      className={({ isActive }) =>
                        cn(
                          'group relative flex items-center gap-3 rounded-xl px-3 font-medium transition-colors',
                          forceExpanded ? 'min-h-11 py-2.5 text-[14px]' : 'py-2 text-[13px]',
                          isActive
                            ? 'bg-[var(--sidebar-active)] font-semibold text-white shadow-sm'
                            : 'text-[var(--sidebar-fg)] hover:bg-[var(--sidebar-bg-hover)] hover:text-[var(--sidebar-fg-hover)]',
                          collapsed && 'justify-center px-0',
                          hasAlert && !isActive && 'bg-rose-50'
                        )
                      }
                    >
                      <span className="relative shrink-0">
                        <item.icon className={forceExpanded ? 'h-[18px] w-[18px]' : 'h-4 w-4'} />
                        {hasAlert ? (
                          <span
                            className={cn(
                              'absolute -right-1 -top-1 rounded-full bg-rose-500 ring-2 ring-[var(--bg-sidebar)]',
                              collapsed ? 'h-2.5 w-2.5' : 'h-2 w-2'
                            )}
                          />
                        ) : null}
                      </span>
                      {!collapsed ? <span className="flex-1 truncate">{item.label}</span> : null}
                      {!collapsed && hasAlert ? (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-rose-500 px-1.5 text-[10px] font-semibold text-white">
                          {badgeValue}
                        </span>
                      ) : null}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer */}
      <div
        className={cn(
          'relative z-10 shrink-0 border-t border-[var(--sidebar-border)]',
          forceExpanded
            ? 'px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3'
            : 'p-3'
        )}
      >
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)]/60 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <UserAvatar
              name={user?.name || 'User'}
              avatar={user?.avatar}
              className="h-9 w-9 shrink-0 rounded-full text-xs"
            />
            {!collapsed && (
              <div className="min-w-0 text-left">
                <div className="truncate text-xs font-semibold text-[var(--fg)]">
                  {user?.name || 'User'}
                </div>
                <div className="text-[11px] capitalize text-[var(--fg-muted)]">
                  {user?.role || 'Member'}
                </div>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => void logout()}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--fg-muted)] transition hover:bg-rose-50 hover:text-rose-600"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut className="h-4 w-4" />
            </button>
            {!forceExpanded ? (
              <button
                type="button"
                onClick={() => setCollapsed(!storeCollapsed)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--fg-muted)] transition hover:bg-[var(--sidebar-bg-hover)] hover:text-[var(--fg)]"
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const mobileNavOpen = useUIStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUIStore((s) => s.setMobileNavOpen);

  useEffect(() => {
    if (!mobileNavOpen) return;
    document.body.classList.add('modal-open');
    const prevOverflow = document.body.style.overflow;
    const prevTouch = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    return () => {
      document.body.classList.remove('modal-open');
      document.body.style.overflow = prevOverflow || '';
      document.body.style.touchAction = prevTouch || '';
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileNavOpen(false);
    }
    function onResize() {
      if (window.matchMedia('(min-width: 768px)').matches) setMobileNavOpen(false);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [mobileNavOpen, setMobileNavOpen]);

  return (
    <>
      {/* Desktop */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--sidebar-border)] bg-[var(--bg-sidebar)] transition-[width] duration-200 md:flex',
          collapsed ? 'w-[72px]' : 'w-[235px]'
        )}
      >
        <NavContent />
      </aside>

      {/* Mobile drawer — mount only when open so it never blocks page scroll */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 md:hidden" role="presentation">
          <div
            className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            className="absolute inset-y-0 left-0 flex w-[min(100vw-2.5rem,20rem)] max-w-[320px] flex-col border-r border-[var(--sidebar-border)] bg-[var(--bg-sidebar)] shadow-2xl animate-[slideInLeft_200ms_ease-out]"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <NavContent
              forceExpanded
              onClose={() => setMobileNavOpen(false)}
              onNavigate={() => setMobileNavOpen(false)}
            />
          </aside>
          <style>{`
            @keyframes slideInLeft {
              from { transform: translateX(-100%); }
              to { transform: translateX(0); }
            }
          `}</style>
        </div>
      ) : null}
    </>
  );
}
