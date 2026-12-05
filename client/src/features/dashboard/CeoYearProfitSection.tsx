import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { formatCurrency, cn } from '@/lib/utils';
import { Input } from '@/components/ui/Input';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatAxis(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1_00_00_000) return `${(value / 1_00_00_000).toFixed(1)}Cr`;
  if (abs >= 1_00_000) return `${(value / 1_00_000).toFixed(1)}L`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return String(value);
}

function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthTitle(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
}

export function CeoYearProfitSection() {
  const year = new Date().getFullYear();
  const liveMonth = currentMonthKey();
  const [viewMonth, setViewMonth] = useState(liveMonth);

  const { data, isLoading } = useQuery({
    queryKey: ['ceo-year-profit', year],
    queryFn: async () =>
      (await api.get('/finance/reports', { params: { period: 'this_year' } })).data.data,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const {
    data: monthDash,
    isFetching: monthFetching,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['ceo-month-profit', viewMonth],
    queryFn: async () =>
      (
        await api.get('/finance/dashboard-summary', {
          params: { period: 'select_month', month: viewMonth },
        })
      ).data.data,
    staleTime: viewMonth === liveMonth ? 5_000 : 30_000,
    refetchInterval: viewMonth === liveMonth ? 20_000 : false,
    refetchOnWindowFocus: true,
  });

  const summary = data?.summary || {
    totalIncome: 0,
    totalExpenses: 0,
    netProfit: 0,
    margin: 0,
  };

  const monthCards = monthDash?.cards || {
    totalIncome: 0,
    totalExpenses: 0,
    netProfit: 0,
  };
  const monthMargin =
    Number(monthCards.totalIncome) > 0
      ? (Number(monthCards.netProfit) / Number(monthCards.totalIncome)) * 100
      : 0;

  const chartData = useMemo(() => {
    const trends: Array<{ month: string; income: number; expense: number; profit: number }> =
      data?.monthlyTrends || [];
    const byKey = new Map(trends.map((t) => [t.month, t]));
    const selectedIdx = Number(viewMonth.split('-')[1] || 0) - 1;

    return MONTH_LABELS.map((label, idx) => {
      const key = `${year}-${String(idx + 1).padStart(2, '0')}`;
      const row = byKey.get(key);
      const income = Number(row?.income || 0);
      const expense = Number(row?.expense || 0);
      return {
        month: label,
        income,
        expense,
        profit: Number(row?.profit ?? income - expense),
        selected: idx === selectedIdx && Number(viewMonth.slice(0, 4)) === year,
      };
    });
  }, [data?.monthlyTrends, year, viewMonth]);

  const isProfit = Number(summary.netProfit) >= 0;
  const isMonthProfit = Number(monthCards.netProfit) >= 0;
  const isLive = viewMonth === liveMonth;

  if (isLoading && !data) {
    return (
      <div className="h-full min-h-[240px] animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]" />
    );
  }

  return (
    <div className="h-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-sm)]">
      <div className="border-b border-[var(--border)] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
              Full year · {year}
            </div>
            <h3 className="text-sm font-bold tracking-tight text-[var(--fg)] sm:text-base">
              Year-to-date profit overview
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              type="month"
              className="h-7 w-32 text-[11px]"
              value={viewMonth}
              max={liveMonth}
              onChange={(e) => setViewMonth(e.target.value || liveMonth)}
              title="Select month"
            />
            <Link
              to="/finance"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[10px] font-semibold text-[var(--fg-secondary)] hover:border-[var(--brand)]/30 hover:text-[var(--brand)]"
            >
              Finance <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        <div className="mt-3 rounded-lg border border-teal-200/60 bg-teal-50/30 px-2.5 py-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
            <div className="text-[10px] font-semibold text-teal-900">
              {monthTitle(viewMonth)}
            </div>
            {isLive ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">
                <span
                  className={cn(
                    'h-1 w-1 rounded-full bg-emerald-500',
                    monthFetching && 'animate-pulse'
                  )}
                />
                Live · {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString() : '—'}
              </span>
            ) : (
              <span className="text-[9px] font-medium text-[var(--fg-muted)]">Selected month</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-md border border-[var(--border)] bg-white/90 px-2 py-1.5">
              <div className="text-[9px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                Revenue
              </div>
              <div className="mt-0.5 text-xs font-bold tabular-nums text-emerald-700 sm:text-sm">
                {formatCurrency(Number(monthCards.totalIncome || 0))}
              </div>
            </div>
            <div className="rounded-md border border-[var(--border)] bg-white/90 px-2 py-1.5">
              <div className="text-[9px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                Expenses
              </div>
              <div className="mt-0.5 text-xs font-bold tabular-nums text-rose-700 sm:text-sm">
                {formatCurrency(Number(monthCards.totalExpenses || 0))}
              </div>
            </div>
            <div className="rounded-md border border-[var(--border)] bg-white/90 px-2 py-1.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-[9px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                  Net
                </div>
                <span className="text-[9px] font-bold text-[var(--fg-secondary)]">
                  {monthMargin.toFixed(0)}%
                </span>
              </div>
              <div
                className={cn(
                  'mt-0.5 text-xs font-bold tabular-nums sm:text-sm',
                  isMonthProfit ? 'text-emerald-700' : 'text-rose-700'
                )}
              >
                {formatCurrency(Math.abs(Number(monthCards.netProfit || 0)))}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 px-2 py-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              Revenue YTD
            </div>
            <div className="mt-0.5 text-xs font-bold tabular-nums text-emerald-700 sm:text-sm">
              {formatCurrency(Number(summary.totalIncome || 0))}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 px-2 py-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              Expenses YTD
            </div>
            <div className="mt-0.5 text-xs font-bold tabular-nums text-rose-700 sm:text-sm">
              {formatCurrency(Number(summary.totalExpenses || 0))}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 px-2 py-1.5">
            <div className="flex items-center justify-between gap-1">
              <div className="text-[9px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                Net YTD
              </div>
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-bold',
                  isProfit ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                )}
              >
                {isProfit ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                {Number(summary.margin || 0).toFixed(0)}%
              </span>
            </div>
            <div
              className={cn(
                'mt-0.5 flex items-center gap-1 text-xs font-bold tabular-nums sm:text-sm',
                isProfit ? 'text-emerald-700' : 'text-rose-700'
              )}
            >
              <Wallet className="h-3 w-3 opacity-60" />
              {formatCurrency(Math.abs(Number(summary.netProfit || 0)))}
            </div>
          </div>
        </div>
      </div>

      <div className="px-2 pb-2.5 pt-1.5 sm:px-3">
        <div className="mb-1 flex flex-wrap items-center gap-2.5 px-1.5 text-[9px] font-semibold text-[var(--fg-muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-sm bg-emerald-500/80" /> Revenue
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-sm bg-rose-400/80" /> Expenses
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0d9488]" /> Net
          </span>
        </div>
        <div className="h-[180px] w-full min-w-0 sm:h-[210px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="ceoYearProfitFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0d9488" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#0d9488" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: 'var(--fg-muted)' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatAxis}
                tick={{ fontSize: 10, fill: 'var(--fg-muted)' }}
                axisLine={false}
                tickLine={false}
                width={42}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: 12,
                  border: '1px solid var(--border)',
                  fontSize: 12,
                  background: 'var(--bg-elevated)',
                }}
                formatter={(value, name) => [
                  formatCurrency(Number(value ?? 0)),
                  name === 'income' ? 'Revenue' : name === 'expense' ? 'Expenses' : 'Net profit',
                ]}
              />
              <Bar dataKey="income" name="income" fillOpacity={0.55} radius={[3, 3, 0, 0]} maxBarSize={18}>
                {chartData.map((entry, i) => (
                  <Cell key={`inc-${i}`} fill={entry.selected ? '#059669' : '#10b981'} />
                ))}
              </Bar>
              <Bar dataKey="expense" name="expense" fillOpacity={0.55} radius={[3, 3, 0, 0]} maxBarSize={18}>
                {chartData.map((entry, i) => (
                  <Cell key={`exp-${i}`} fill={entry.selected ? '#e11d48' : '#fb7185'} />
                ))}
              </Bar>
              <Area
                type="monotone"
                dataKey="profit"
                name="profit"
                stroke="transparent"
                fill="url(#ceoYearProfitFill)"
              />
              <Line
                type="monotone"
                dataKey="profit"
                name="profit"
                stroke="#0d9488"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#0d9488', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
