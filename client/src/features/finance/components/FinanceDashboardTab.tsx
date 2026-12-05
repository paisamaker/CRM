import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Landmark,
  Users,
  AlertTriangle,
  DollarSign,
  RefreshCw,
} from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { api, getErrorMessage } from '@/lib/api';
import { formatCurrency, formatDate, cn } from '@/lib/utils';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { TableShell, Skeleton } from '@/components/ui/Card';
import {
  financeDashCacheParts,
  readFinanceDashCache,
  writeFinanceDashCache,
} from '../financeCache';

const PIE_COLORS = ['#0d9488', '#dc2626', '#d97706', '#0284c7', '#7c3aed', '#db2777', '#4f46e5'];

function toMonthValue(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthValue(yyyyMm: string, delta: number) {
  const [y, m] = yyyyMm.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return toMonthValue(d);
}

function monthBoundsIso(yyyyMm: string) {
  const [y, m] = yyyyMm.split('-').map(Number);
  const start = `${yyyyMm}-01`;
  const lastDay = new Date(y, m, 0).getDate();
  const end = `${yyyyMm}-${String(lastDay).padStart(2, '0')}`;
  return { from: start, to: end };
}

function monthChipLabel(yyyyMm: string) {
  const [y, m] = yyyyMm.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'short', year: 'numeric' });
}

interface Props {
  onOpenIncomeModal: () => void;
  onOpenExpenseModal: () => void;
  onOpenBillModal: () => void;
  onOpenSalaryModal: () => void;
  onNavigateTab: (tabId: string) => void;
}

type Tone = 'teal' | 'rose' | 'amber' | 'blue' | 'purple' | 'orange';

const toneStyles: Record<Tone, { wrap: string; icon: string; label: string; chip: string; link: string; border: string }> = {
  teal: {
    wrap: 'from-[var(--teal-soft)] via-white to-white border-[var(--teal-border)]',
    icon: 'bg-[var(--teal-soft)] text-[var(--teal-text)]',
    label: 'text-[var(--teal-text)]',
    chip: 'bg-[var(--teal-soft)] text-[var(--teal-text)]',
    link: 'text-[var(--teal-text)]',
    border: 'border-[var(--teal-border)]',
  },
  rose: {
    wrap: 'from-rose-50 via-white to-white border-rose-200',
    icon: 'bg-rose-50 text-rose-700',
    label: 'text-rose-700',
    chip: 'bg-rose-50 text-rose-700',
    link: 'text-rose-700',
    border: 'border-rose-100',
  },
  amber: {
    wrap: 'from-[var(--orange-soft)] via-white to-white border-[var(--orange-border)]',
    icon: 'bg-[var(--orange-soft)] text-[var(--orange-text)]',
    label: 'text-[var(--orange-text)]',
    chip: 'bg-[var(--orange-soft)] text-[var(--orange-text)]',
    link: 'text-[var(--orange-text)]',
    border: 'border-[var(--orange-border)]',
  },
  blue: {
    wrap: 'from-[var(--info-bg)] via-white to-white border-sky-200',
    icon: 'bg-[var(--info-bg)] text-sky-700',
    label: 'text-sky-700',
    chip: 'bg-[var(--info-bg)] text-sky-700',
    link: 'text-sky-700',
    border: 'border-sky-100',
  },
  purple: {
    wrap: 'from-[var(--purple-soft)] via-white to-white border-[var(--purple-border)]',
    icon: 'bg-[var(--purple-soft)] text-[var(--purple-text)]',
    label: 'text-[var(--purple-text)]',
    chip: 'bg-[var(--purple-soft)] text-[var(--purple-text)]',
    link: 'text-[var(--purple-text)]',
    border: 'border-[var(--purple-border)]',
  },
  orange: {
    wrap: 'from-[var(--orange-soft)] via-white to-white border-[var(--orange-border)]',
    icon: 'bg-[var(--orange-soft)] text-[var(--orange-text)]',
    label: 'text-[var(--orange-text)]',
    chip: 'bg-[var(--orange-soft)] text-[var(--orange-text)]',
    link: 'text-[var(--orange-text)]',
    border: 'border-[var(--orange-border)]',
  },
};

function KpiCard({
  tone,
  icon,
  title,
  subtitle,
  chip,
  value,
  footerLeft,
  footerRight,
  onClick,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  subtitle: string;
  chip?: string;
  value: string;
  footerLeft: ReactNode;
  footerRight?: ReactNode;
  onClick?: () => void;
}) {
  const t = toneStyles[tone];
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'flex h-full flex-col rounded-xl border bg-gradient-to-br p-3 text-left shadow-[var(--shadow-sm)] transition',
        t.wrap,
        onClick &&
          'cursor-pointer hover:shadow-[var(--shadow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)]'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
              t.icon
            )}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className={cn('text-[10px] font-bold uppercase tracking-wide', t.label)}>
              {title}
            </div>
            <div className="truncate text-[10px] text-[var(--fg-secondary)]">{subtitle}</div>
          </div>
        </div>
        {chip ? (
          <span
            className={cn(
              'shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-semibold',
              t.chip
            )}
          >
            {chip}
          </span>
        ) : null}
      </div>

      <div className="mt-2.5 text-lg font-bold tracking-tight tabular-nums text-[var(--fg)] sm:text-xl">
        {value}
      </div>

      <div
        className={cn(
          'mt-2 flex items-center justify-between gap-2 border-t pt-2 text-[10px]',
          t.border
        )}
      >
        <span className="min-w-0 truncate text-[var(--fg-secondary)]">{footerLeft}</span>
        {footerRight ? (
          <span className={cn('shrink-0 font-semibold', t.link)}>{footerRight}</span>
        ) : null}
      </div>
    </Comp>
  );
}

export function FinanceDashboardTab({
  onOpenIncomeModal: _onOpenIncomeModal,
  onOpenExpenseModal: _onOpenExpenseModal,
  onOpenBillModal: _onOpenBillModal,
  onOpenSalaryModal,
  onNavigateTab,
}: Props) {
  const qc = useQueryClient();
  const currentMonthValue = useMemo(() => toMonthValue(new Date()), []);
  const previousMonthValue = useMemo(() => shiftMonthValue(currentMonthValue, -1), [currentMonthValue]);
  const recentMonthOptions = useMemo(
    () => Array.from({ length: 6 }, (_, i) => shiftMonthValue(currentMonthValue, -i)),
    [currentMonthValue]
  );
  const [period, setPeriod] = useState<string>('this_month');
  // Default picker to last month — that's usually where ledger data lives
  const [selectedMonth, setSelectedMonth] = useState(previousMonthValue);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const isLiveMonth =
    period === 'this_month' || (period === 'select_month' && selectedMonth === currentMonthValue);

  const cacheParts = financeDashCacheParts({
    period,
    selectedMonth,
    customFrom,
    customTo,
  });
  const cachedDash = useMemo(
    () => readFinanceDashCache<Record<string, unknown>>(cacheParts),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh when filter identity changes
    [period, selectedMonth, customFrom, customTo]
  );

  const queryKey = ['finance-dashboard-summary', period, selectedMonth, customFrom, customTo] as const;

  const {
    data: dashData,
    isLoading,
    isError,
    error,
    dataUpdatedAt,
    isFetching,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async () => {
      const params: Record<string, string> = { period };
      if (period === 'select_month') {
        const month = selectedMonth || previousMonthValue;
        params.month = month;
        const bounds = monthBoundsIso(month);
        params.from = bounds.from;
        params.to = bounds.to;
      } else if (period === 'custom') {
        if (customFrom) params.from = customFrom;
        if (customTo) params.to = customTo;
      }
      const data = (await api.get('/finance/dashboard-summary', { params })).data.data;
      writeFinanceDashCache(cacheParts, data);
      return data;
    },
    initialData: cachedDash,
    initialDataUpdatedAt: cachedDash ? Date.now() - 60_000 : undefined,
    // Only reuse cache for THIS filter — never keep another month's totals
    placeholderData: cachedDash,
    staleTime: isLiveMonth ? 8_000 : 30_000,
    gcTime: 1000 * 60 * 30,
    refetchInterval: isLiveMonth ? 25_000 : false,
    refetchOnWindowFocus: true,
    retry: 2,
    retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
  });

  // Prefetch current + previous month in the background for snappier switches
  useEffect(() => {
    const targets = [
      { period: 'this_month' as const, month: currentMonthValue },
      { period: 'select_month' as const, month: previousMonthValue },
      { period: 'select_month' as const, month: currentMonthValue },
      { period: 'this_week' as const, month: currentMonthValue },
    ];
    for (const t of targets) {
      const key = [
        'finance-dashboard-summary',
        t.period,
        t.period === 'select_month' ? t.month : currentMonthValue,
        '',
        '',
      ] as const;
      void qc.prefetchQuery({
        queryKey: key,
        queryFn: async () => {
          const params: Record<string, string> = { period: t.period };
          if (t.period === 'select_month') {
            params.month = t.month;
            const bounds = monthBoundsIso(t.month);
            params.from = bounds.from;
            params.to = bounds.to;
          }
          const data = (await api.get('/finance/dashboard-summary', { params })).data.data;
          writeFinanceDashCache(
            financeDashCacheParts({
              period: t.period,
              selectedMonth: t.month,
            }),
            data
          );
          return data;
        },
        staleTime: 60_000,
      });
    }
  }, [qc, currentMonthValue, previousMonthValue]);

  type DashPayload = {
    cards?: {
      totalIncome: number;
      incomeCount: number;
      totalExpenses: number;
      expenseCount: number;
      netProfit: number;
      openingBalance: number;
      availableBalance: number;
      salaryPaid: number;
      salaryPaidCount: number;
      salaryPending: number;
      salaryPendingCount: number;
      pendingBillsPayable: number;
      pendingBillsReceivable: number;
      pendingInvoicesReceivable: number;
      totalPendingLiabilities: number;
    };
    bankAccounts?: Array<{
      _id: string;
      bankName: string;
      accountNumber?: string;
      currentBalance?: number;
      balance?: number;
      openingBalance?: number;
      accountType?: string;
    }>;
    categoryBreakdown?: { expense?: Array<{ category: string; total: number }> };
    recentTransactions?: Array<{
      _id: string;
      type: string;
      date: string;
      title?: string;
      category?: string;
      amount: number;
      client?: { name?: string };
      vendor?: { name?: string };
      employee?: { name?: string };
    }>;
  };

  const dash = dashData as DashPayload | undefined;
  const cards = dash?.cards || {
    totalIncome: 0,
    incomeCount: 0,
    totalExpenses: 0,
    expenseCount: 0,
    netProfit: 0,
    openingBalance: 0,
    availableBalance: 0,
    salaryPaid: 0,
    salaryPaidCount: 0,
    salaryPending: 0,
    salaryPendingCount: 0,
    pendingBillsPayable: 0,
    pendingBillsReceivable: 0,
    pendingInvoicesReceivable: 0,
    totalPendingLiabilities: 0,
  };

  const bankAccounts = dash?.bankAccounts || [];
  const categoryExpenses = dash?.categoryBreakdown?.expense || [];
  const recentTransactions = dash?.recentTransactions || [];

  const monthLabel = (() => {
    if (period !== 'select_month' || !selectedMonth) return '';
    const [y, m] = selectedMonth.split('-').map(Number);
    if (!y || !m) return selectedMonth;
    return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
  })();
  const periodLabel =
    period === 'select_month'
      ? monthLabel || selectedMonth
      : period.replace(/_/g, ' ');
  const isProfit = cards.netProfit >= 0;

  if (isLoading && !dash) {
    return (
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isError && !dash ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-900">
          <div>
            <div className="font-semibold">Couldn’t load finance overview</div>
            <p className="mt-0.5 text-xs text-rose-800/80">
              {getErrorMessage(error) || 'API unreachable. Start the server and retry.'}
            </p>
          </div>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      ) : null}

      {isError && dash ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
          Showing cached figures — live refresh failed. {getErrorMessage(error)}
          <button type="button" className="ml-2 font-semibold underline" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      {/* Period only — actions live in page header to avoid duplication */}
      <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {[
            { id: 'today', label: 'Today' },
            { id: 'this_week', label: 'This week' },
            { id: 'this_month', label: 'This month' },
            { id: 'select_month', label: 'Select month' },
            { id: 'this_year', label: 'This year' },
            { id: 'custom', label: 'Custom' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition',
                period === p.id
                  ? 'bg-[var(--brand)] text-white shadow-sm'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg)]'
              )}
              onClick={() => {
                setPeriod(p.id);
                if (p.id === 'select_month') {
                  setSelectedMonth((prev) => prev || previousMonthValue);
                }
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        {period === 'select_month' ? (
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {recentMonthOptions.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={cn(
                    'rounded-md border px-2 py-1 text-[10px] font-semibold transition',
                    selectedMonth === m
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-secondary)] hover:border-[var(--brand)] hover:text-[var(--fg)]'
                  )}
                  onClick={() => setSelectedMonth(m)}
                >
                  {monthChipLabel(m)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Input
                type="month"
                className="w-40 text-xs"
                value={selectedMonth}
                max={currentMonthValue}
                onChange={(e) => {
                  const next = e.target.value || previousMonthValue;
                  // Guard against empty / malformed month values from the native picker
                  if (/^\d{4}-\d{2}$/.test(next)) setSelectedMonth(next);
                }}
              />
              {isLiveMonth ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  <span className={cn('h-1.5 w-1.5 rounded-full bg-emerald-500', isFetching && 'animate-pulse')} />
                  Live
                </span>
              ) : isFetching ? (
                <span className="text-[10px] font-medium text-[var(--fg-secondary)]">Updating…</span>
              ) : null}
            </div>
          </div>
        ) : period === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" className="w-36 text-xs" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            <span className="text-xs text-[var(--fg-secondary)]">to</span>
            <Input type="date" className="w-36 text-xs" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--fg-secondary)]">
            <p>
              Showing <span className="text-[var(--fg)] capitalize">{periodLabel}</span>
            </p>
            {isLiveMonth ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                <span className={cn('h-1.5 w-1.5 rounded-full bg-emerald-500', isFetching && 'animate-pulse')} />
                Live · updated {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString() : '—'}
              </span>
            ) : null}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-3">
        <KpiCard
          tone="teal"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          title="Total income"
          subtitle="Clients, projects & revenue"
          chip={`${cards.incomeCount} entries`}
          value={formatCurrency(cards.totalIncome)}
          footerLeft={`Period: ${periodLabel}`}
          footerRight="View ledger →"
          onClick={() => onNavigateTab('income')}
        />
        <KpiCard
          tone="rose"
          icon={<TrendingDown className="h-3.5 w-3.5" />}
          title="Total expenses"
          subtitle="Operations, bills & costs"
          chip={`${cards.expenseCount} entries`}
          value={formatCurrency(cards.totalExpenses)}
          footerLeft="Paid & approved costs"
          footerRight="View breakdown →"
          onClick={() => onNavigateTab('expenses')}
        />
        <KpiCard
          tone={isProfit ? 'teal' : 'amber'}
          icon={<DollarSign className="h-3.5 w-3.5" />}
          title={isProfit ? 'Net profit' : 'Net loss'}
          subtitle="Income − expenses"
          chip={
            cards.totalIncome > 0
              ? `${Math.round(((cards.totalIncome - cards.totalExpenses) / cards.totalIncome) * 100)}% margin`
              : '0% margin'
          }
          value={formatCurrency(cards.netProfit)}
          footerLeft={`${formatCurrency(cards.totalIncome)} − ${formatCurrency(cards.totalExpenses)}`}
          footerRight={isProfit ? 'Profitable' : 'Deficit'}
        />
        <KpiCard
          tone="blue"
          icon={<Wallet className="h-3.5 w-3.5" />}
          title="Available balance"
          subtitle="Cash & bank reserves"
          chip="Liquid"
          value={formatCurrency(cards.availableBalance)}
          footerLeft={`Opening ${formatCurrency(cards.openingBalance)}`}
          footerRight="Reconciled"
        />
        <KpiCard
          tone="purple"
          icon={<Users className="h-3.5 w-3.5" />}
          title="Salary paid"
          subtitle="Disbursed to employees"
          chip={`${cards.salaryPaidCount} paid`}
          value={formatCurrency(cards.salaryPaid)}
          footerLeft={`Pending ${formatCurrency(cards.salaryPending)} (${cards.salaryPendingCount})`}
          footerRight="Payroll →"
          onClick={() => onNavigateTab('salary')}
        />
        <KpiCard
          tone="orange"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          title="Pending payments"
          subtitle="Outstanding liabilities"
          chip="Liabilities"
          value={formatCurrency(cards.totalPendingLiabilities)}
          footerLeft={`Bills ${formatCurrency(cards.pendingBillsPayable)} · Salaries ${formatCurrency(cards.salaryPending)}`}
          footerRight="Bills →"
          onClick={() => onNavigateTab('bills')}
        />
      </div>

      {bankAccounts.length > 0 ? (
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-[var(--brand)]" />
              <h3 className="text-sm font-semibold text-[var(--fg)]">Treasury & bank accounts</h3>
            </div>
            <span className="text-xs font-medium text-[var(--fg-secondary)]">
              Total reserves{' '}
              <span className="text-[var(--fg)]">
                {formatCurrency(bankAccounts.reduce((s, b) => s + (b.currentBalance ?? b.balance ?? 0), 0))}
              </span>
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bankAccounts.map((b) => (
              <div
                key={b._id}
                className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-[var(--fg)]">{b.bankName}</span>
                  <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                    ••• {String(b.accountNumber || '').slice(-4) || '----'}
                  </span>
                </div>
                <div className="mt-2 text-lg font-bold text-[var(--brand-deep)]">
                  {formatCurrency(b.currentBalance ?? b.balance ?? 0)}
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-[var(--fg-secondary)]">
                  <span>Opening {formatCurrency(b.openingBalance ?? 0)}</span>
                  <span>{b.accountType || 'Current'}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-sm)] lg:col-span-1">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--fg)]">Expenses by category</h3>
            <span className="text-xs text-[var(--fg-secondary)]">{categoryExpenses.length} categories</span>
          </div>

          <div className="flex h-44 items-center justify-center">
            {categoryExpenses.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryExpenses}
                    dataKey="total"
                    nameKey="category"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={68}
                    paddingAngle={3}
                  >
                    {categoryExpenses.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                      borderRadius: '10px',
                      fontSize: '11px',
                      color: 'var(--fg)',
                    }}
                    formatter={(val) => [formatCurrency(Number(val ?? 0)), 'Amount']}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-[var(--fg-secondary)]">No expenses in this period</p>
            )}
          </div>

          <div className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
            {categoryExpenses.map((c, i) => (
              <div
                key={c.category}
                className="flex items-center justify-between rounded-[8px] px-2 py-1.5 text-xs hover:bg-[var(--bg)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                  />
                  <span className="truncate text-[var(--fg-secondary)]">{c.category}</span>
                </div>
                <span className="shrink-0 font-semibold text-[var(--fg)]">{formatCurrency(c.total)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-sm)] lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">Recent transactions</h3>
              <p className="text-xs text-[var(--fg-secondary)]">Latest verified income and expense postings</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="text-xs font-semibold text-[var(--brand-deep)] hover:underline"
                onClick={onOpenSalaryModal}
              >
                Pay salary
              </button>
              <button
                type="button"
                className="text-xs font-semibold text-[var(--brand-deep)] hover:underline"
                onClick={() => onNavigateTab('income')}
              >
                View all →
              </button>
            </div>
          </div>

          <TableShell>
            {recentTransactions.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-[var(--fg-secondary)]">
                No transactions recorded for this period
              </div>
            ) : (
              <table className="data-table w-full text-left">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Category / Title</th>
                    <th>Party</th>
                    <th className="!text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTransactions.map((tx) => {
                    const isIncome = tx.type === 'revenue';
                    const party = tx.client?.name || tx.vendor?.name || tx.employee?.name || '—';
                    return (
                      <tr key={tx._id} className="transition-colors hover:bg-[var(--bg)]">
                        <td className="text-xs text-[var(--fg-secondary)]">{formatDate(tx.date)}</td>
                        <td>
                          <span
                            className={cn(
                              'inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold',
                              isIncome
                                ? 'bg-[var(--teal-soft)] text-[var(--teal-text)]'
                                : 'bg-rose-50 text-rose-700'
                            )}
                          >
                            {isIncome ? 'Income' : 'Expense'}
                          </span>
                        </td>
                        <td>
                          <div className="text-xs font-semibold text-[var(--fg)]">{tx.title || tx.category}</div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">{tx.category}</div>
                        </td>
                        <td className="max-w-[120px] truncate text-xs text-[var(--fg-secondary)]">{party}</td>
                        <td className="!text-right text-xs font-bold">
                          <span className={isIncome ? 'text-[var(--teal-text)]' : 'text-rose-700'}>
                            {isIncome ? '+' : '-'}
                            {formatCurrency(tx.amount)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </TableShell>
        </section>
      </div>
    </div>
  );
}
