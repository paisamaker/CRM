import { Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandPalette } from './CommandPalette';
import { InstallApkPrompt } from '@/components/apk/InstallApkPrompt';
import { useUIStore } from '@/stores/ui';
import { cn } from '@/lib/utils';
import { useEffect } from 'react';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { useAuthStore } from '@/stores/auth';
import { api } from '@/lib/api';
import {
  financeDashCacheParts,
  writeFinanceDashCache,
} from '@/features/finance/financeCache';

const titles: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/analytics': 'Analytics',
  '/alerts': 'Alerts & Notifications',
  '/files': 'Files',
  '/tasks': 'Tasks & Workflow',
  '/tasks/monitoring': 'Task Monitoring',
  '/projects': 'Projects',
  '/attendance': 'Attendance',
  '/leaves': 'Leave Applications',
  '/chat': 'Chat',
  '/meetings': 'Meetings',
  '/clients': 'Clients',
  '/leads': 'Leads',
  '/finance': 'Finance Overview',
  '/finance/transactions': 'Transactions',
  '/finance/payment-requests': 'Payment Requests',
  '/finance/forex': 'Forex Dollars',
  '/finance/credit': 'Credit & Loans',
  '/finance/invoices': 'Bills',
  '/finance/payroll': 'Salary & Payroll',
  '/approvals': 'Approvals',
  '/users': 'Users',
  '/download-app': 'Download App',
  '/settings': 'Settings',
  '/audit': 'Audit Log',
  '/security': 'Security',
};

export function AppShell() {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const accessToken = useAuthStore((s) => s.accessToken);
  const can = useAuthStore((s) => s.can);
  const setPermissions = useAuthStore((s) => s.setPermissions);
  const location = useLocation();
  const qc = useQueryClient();

  useEffect(() => {
    if (!accessToken) return;
    api
      .get('/auth/me')
      .then((res) => {
        if (res.data?.data?.permissions) setPermissions(res.data.data.permissions);
      })
      .catch(() => undefined);
  }, [accessToken, setPermissions]);

  useEffect(() => {
    if (accessToken) connectSocket();
    return () => disconnectSocket();
  }, [accessToken]);

  // Predata: warm finance overview cache while user is in the app
  useEffect(() => {
    if (!accessToken) return;
    if (!can('finance_overview', 'read') && !can('transactions', 'read')) return;
    const d = new Date();
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const prevMonth = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const monthBounds = (yyyyMm: string) => {
      const [y, m] = yyyyMm.split('-').map(Number);
      return {
        from: `${yyyyMm}-01`,
        to: `${yyyyMm}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`,
      };
    };
    const warm = [
      { period: 'this_month' as const, selectedMonth: month },
      { period: 'select_month' as const, selectedMonth: prevMonth },
      { period: 'select_month' as const, selectedMonth: month },
    ];
    for (const t of warm) {
      void qc.prefetchQuery({
        queryKey: [
          'finance-dashboard-summary',
          t.period,
          t.selectedMonth,
          '',
          '',
        ],
        queryFn: async () => {
          const params: Record<string, string> = { period: t.period };
          if (t.period === 'select_month') {
            params.month = t.selectedMonth;
            Object.assign(params, monthBounds(t.selectedMonth));
          }
          const data = (await api.get('/finance/dashboard-summary', { params })).data.data;
          writeFinanceDashCache(
            financeDashCacheParts({ period: t.period, selectedMonth: t.selectedMonth }),
            data
          );
          return data;
        },
        staleTime: 60_000,
      });
    }
  }, [accessToken, can, qc]);

  const title =
    titles[location.pathname] ||
    [...Object.entries(titles)]
      .filter(([k]) => k !== '/' && location.pathname.startsWith(k + '/'))
      .sort((a, b) => b[0].length - a[0].length)[0]?.[1] ||
    titles[Object.keys(titles).find((k) => location.pathname === k) || ''] ||
    'STAR MEDIA CRM';

  const isChatRoute = location.pathname.startsWith('/chat');
  const isMeetingRoom = location.pathname.startsWith('/meetings/room/');
  const chatThreadOpen = isChatRoute && new URLSearchParams(location.search).has('c');

  if (isMeetingRoom) {
    return (
      <div className="h-[100dvh] max-h-[100dvh] overflow-hidden bg-[#202124]">
        <Outlet />
        <CommandPalette />
      </div>
    );
  }

  const contentPad = collapsed ? 'md:pl-[72px]' : 'md:pl-[235px]';

  return (
    <div className="flex h-full max-h-full min-h-0 max-w-[100vw] flex-col overflow-hidden bg-[var(--bg)]">
      {/* WhatsApp-style: hide CRM chrome on mobile while a chat thread is open */}
      <div className={cn(chatThreadOpen && 'max-md:hidden')}>
        <Sidebar />
      </div>
      <div
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col transition-[padding] duration-200',
          contentPad,
          'pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]'
        )}
      >
        <div className={cn('shrink-0', chatThreadOpen && 'max-md:hidden')}>
          <Topbar title={title} breadcrumb="Workspace" />
        </div>
        <main
          className={cn(
            'min-h-0 min-w-0 flex-1',
            isChatRoute
              ? cn(
                  'w-full overflow-hidden p-0',
                  chatThreadOpen ? 'h-full' : 'h-full'
                )
              : cn(
                  'overflow-y-auto overflow-x-hidden overscroll-y-contain',
                  '[-webkit-overflow-scrolling:touch] [touch-action:pan-y]',
                  'mx-auto w-full max-w-[1440px]',
                  'px-3.5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
                  'sm:px-5 sm:py-5 md:px-6 md:py-6 lg:px-8'
                )
          )}
        >
          <Outlet />
        </main>
      </div>
      <CommandPalette />
      <InstallApkPrompt />
    </div>
  );
}
