import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  DollarSign,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '@/lib/api';
import { cn, formatCurrency } from '@/lib/utils';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Card';
import { forexStatusLabel } from '../forexTypes';

const PIE_COLORS = ['#0d9488', '#0284c7', '#d97706', '#7c3aed', '#059669', '#e11d48', '#64748b'];

type Tone = 'teal' | 'rose' | 'amber' | 'blue' | 'purple' | 'orange';

const toneStyles: Record<
  Tone,
  { wrap: string; icon: string; label: string; chip: string; link: string; border: string }
> = {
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
        <div className="flex min-w-0 items-start gap-2">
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
            <div className="mt-0.5 truncate text-[10px] text-[var(--fg-secondary)]">{subtitle}</div>
          </div>
        </div>
        {chip ? (
          <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold', t.chip)}>
            {chip}
          </span>
        ) : null}
      </div>
      <div className="mt-2.5 text-lg font-bold tracking-tight tabular-nums text-[var(--fg)] sm:text-xl">
        {value}
      </div>
      <div
        className={cn(
          'mt-auto flex items-center justify-between gap-2 border-t pt-2 text-[10px]',
          t.border
        )}
      >
        <span className="truncate text-[var(--fg-secondary)]">{footerLeft}</span>
        {footerRight ? <span className={cn('shrink-0 font-semibold', t.link)}>{footerRight}</span> : null}
      </div>
    </Comp>
  );
}

type AnalyticsData = {
  period?: string;
  totals: {
    requests: number;
    totalRequestedUsd: number;
    totalSentUsd: number;
    totalDueUsd: number;
    totalInrSent: number;
    pendingTransferUsd: number;
    overdueCount: number;
    completedCount?: number;
    partialCount?: number;
    coveragePct?: number;
  };
  statusBreakdown: { status: string; label: string; count: number }[];
  byAssignee: {
    assigneeId: string;
    name: string;
    count: number;
    requestedUsd: number;
    sentUsd: number;
    dueUsd: number;
  }[];
  monthly: { month: string; requestedUsd: number; sentUsd: number; count: number }[];
  recent: {
    _id: string;
    transactionId: string;
    status: string;
    requestedUsdAmount: number;
    totalUsdSent?: number;
    remainingUsd?: number;
    assignedTo?: { name?: string } | string;
    createdBy?: { name?: string } | string;
    paymentPurpose?: string;
    forexProvider?: string;
    createdAt?: string;
    dueDate?: string;
  }[];
};

type Props = {
  onShowAllTransactions?: () => void;
};

export function ForexAnalyticsPanel({ onShowAllTransactions }: Props) {
  const [period, setPeriod] = useState('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['forex-analytics', period, customFrom, customTo],
    queryFn: async () => {
      const params: Record<string, string> = { period };
      if (period === 'custom') {
        if (customFrom) params.from = customFrom;
        if (customTo) params.to = customTo;
      }
      return (await api.get('/finance/forex/analytics', { params })).data.data as AnalyticsData;
    },
    staleTime: 15_000,
  });

  const periodLabel = period.replace(/_/g, ' ');

  if (isLoading && !data) {
    return (
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  if (!data) {
    return <div className="py-8 text-center text-sm text-[var(--fg-muted)]">No analytics data</div>;
  }

  const t = data.totals;

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {[
            { id: 'today', label: 'Today' },
            { id: 'this_week', label: 'This week' },
            { id: 'this_month', label: 'This month' },
            { id: 'this_year', label: 'This year' },
            { id: 'all', label: 'All time' },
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
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {period === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              className="h-8 w-32 text-[11px]"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <span className="text-[11px] text-[var(--fg-secondary)]">to</span>
            <Input
              type="date"
              className="h-8 w-32 text-[11px]"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
        ) : (
          <p className="px-1 text-[11px] font-medium text-[var(--fg-secondary)]">
            Showing <span className="capitalize text-[var(--fg)]">{periodLabel}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          tone="teal"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          title="Requested USD"
          subtitle="All requests in period"
          chip={`${t.requests}`}
          value={formatCurrency(t.totalRequestedUsd, 'USD')}
          footerLeft={periodLabel}
          footerRight="View all →"
          onClick={onShowAllTransactions}
        />
        <KpiCard
          tone="blue"
          icon={<DollarSign className="h-3.5 w-3.5" />}
          title="USD sent"
          subtitle="Approved transfers"
          chip={`${t.coveragePct ?? 0}%`}
          value={formatCurrency(t.totalSentUsd, 'USD')}
          footerLeft="Cleared payouts"
          footerRight={`${t.completedCount || 0} done`}
        />
        <KpiCard
          tone={t.totalDueUsd > 0 ? 'amber' : 'teal'}
          icon={<TrendingDown className="h-3.5 w-3.5" />}
          title="Due USD"
          subtitle="Requested − sent"
          chip={t.totalDueUsd > 0 ? 'Open' : 'Clear'}
          value={formatCurrency(t.totalDueUsd, 'USD')}
          footerLeft={`${formatCurrency(t.totalRequestedUsd, 'USD')} − ${formatCurrency(t.totalSentUsd, 'USD')}`}
          footerRight={t.totalDueUsd > 0 ? 'Due' : 'Ok'}
        />
        <KpiCard
          tone="purple"
          icon={<Wallet className="h-3.5 w-3.5" />}
          title="INR sent"
          subtitle="Paid to providers"
          chip={`${t.requests}`}
          value={formatCurrency(t.totalInrSent, 'INR')}
          footerLeft="Rupee side"
          footerRight="INR"
        />
        <KpiCard
          tone="orange"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          title="Pending"
          subtitle="Awaiting approval"
          chip={`${t.partialCount || 0}`}
          value={formatCurrency(t.pendingTransferUsd, 'USD')}
          footerLeft="In review"
          footerRight={t.overdueCount > 0 ? `${t.overdueCount} late` : 'Ok'}
        />
        <KpiCard
          tone="rose"
          icon={<Users className="h-3.5 w-3.5" />}
          title="Overdue"
          subtitle="Past due with balance"
          chip="Due"
          value={String(t.overdueCount)}
          footerLeft="Past due date"
          footerRight={t.overdueCount > 0 ? 'Review →' : 'None'}
          onClick={onShowAllTransactions}
        />
      </div>

      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-sm)]">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--fg)]">Status mix</h3>
            <span className="text-[10px] text-[var(--fg-secondary)]">
              {data.statusBreakdown.length} statuses
            </span>
          </div>
          <div className="flex h-32 items-center justify-center">
            {data.statusBreakdown.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.statusBreakdown}
                    dataKey="count"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={34}
                    outerRadius={48}
                    paddingAngle={3}
                  >
                    {data.statusBreakdown.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                      borderRadius: 8,
                      fontSize: 10,
                      color: 'var(--fg)',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-[var(--fg-secondary)]">No requests in this period</p>
            )}
          </div>
          <div className="mt-1 max-h-28 space-y-0.5 overflow-y-auto pr-1">
            {data.statusBreakdown.map((s, i) => (
              <div
                key={s.status}
                className="flex items-center justify-between rounded-md px-1.5 py-1 text-[11px] hover:bg-[var(--bg)]"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                  />
                  <span className="truncate">{forexStatusLabel(s.status)}</span>
                </div>
                <span className="font-semibold tabular-nums">{s.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-sm)]">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--fg)]">Requested vs sent</h3>
            <span className="text-[10px] text-[var(--fg-secondary)]">Monthly</span>
          </div>
          <div className="h-40">
            {data.monthly.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthly} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="month" tick={{ fontSize: 9 }} />
                  <YAxis tick={{ fontSize: 9 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                      borderRadius: 8,
                      fontSize: 10,
                    }}
                    formatter={(val) => formatCurrency(Number(val ?? 0), 'USD')}
                  />
                  <Bar dataKey="requestedUsd" name="Requested" fill="#0d9488" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="sentUsd" name="Sent" fill="#0284c7" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-[var(--fg-secondary)]">
                No monthly data in this period
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-sm)]">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--fg)]">By Forex employee</h3>
            <p className="text-[10px] text-[var(--fg-secondary)]">Assignment load and due</p>
          </div>
          <button
            type="button"
            className="text-[11px] font-semibold text-[var(--brand)] hover:underline"
            onClick={onShowAllTransactions}
          >
            All transactions →
          </button>
        </div>
        {data.byAssignee.length === 0 ? (
          <p className="text-xs text-[var(--fg-secondary)]">No assignments in this period</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[400px] text-left text-[11px]">
              <thead className="border-b border-[var(--border)] text-[9px] uppercase tracking-wide text-[var(--fg-muted)]">
                <tr>
                  <th className="py-1.5 pr-2 font-medium">Employee</th>
                  <th className="py-1.5 pr-2 font-medium">#</th>
                  <th className="py-1.5 pr-2 font-medium">Requested</th>
                  <th className="py-1.5 pr-2 font-medium">Sent</th>
                  <th className="py-1.5 font-medium">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.byAssignee.map((a) => (
                  <tr key={a.assigneeId}>
                    <td className="py-1.5 pr-2 font-semibold">{a.name}</td>
                    <td className="py-1.5 pr-2">{a.count}</td>
                    <td className="py-1.5 pr-2 tabular-nums">
                      {formatCurrency(a.requestedUsd, 'USD')}
                    </td>
                    <td className="py-1.5 pr-2 tabular-nums">
                      {formatCurrency(a.sentUsd, 'USD')}
                    </td>
                    <td className="py-1.5 tabular-nums font-semibold text-amber-800">
                      {formatCurrency(a.dueUsd, 'USD')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
