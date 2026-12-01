import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, Search, Eye, RefreshCw, Pencil, Trash2 } from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { formatCurrency, formatDate, cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, TableShell } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuthStore } from '@/stores/auth';
import { ForexRequestModal } from './ForexRequestModal';
import { ForexRequestDetailModal } from './ForexRequestDetailModal';
import { ForexAnalyticsPanel } from './ForexAnalyticsPanel';
import { syncFinanceQueries } from '../financeSync';
import {
  forexStatusLabel,
  forexStatusTone,
  refName,
  type ForexRequestItem,
} from '../forexTypes';

function TransactionRow({
  item,
  onOpen,
  onEdit,
  onDelete,
  canManage = false,
  compact = false,
  deleting = false,
}: {
  item: ForexRequestItem;
  onOpen: (id: string) => void;
  onEdit?: (item: ForexRequestItem) => void;
  onDelete?: (item: ForexRequestItem) => void;
  canManage?: boolean;
  compact?: boolean;
  deleting?: boolean;
}) {
  const remaining = item.remainingUsd ?? item.requestedUsdAmount;
  const sent = item.totalUsdSent || 0;
  const progress =
    item.requestedUsdAmount > 0
      ? Math.min(100, Math.round((sent / item.requestedUsdAmount) * 100))
      : 0;

  return (
    <div
      className={cn(
        'transition-colors hover:bg-[var(--surface-sunken)]',
        compact ? 'px-3 py-2.5' : 'px-4 py-3.5'
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpen(item._id)}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('font-semibold tracking-tight', compact ? 'text-xs' : 'text-sm')}>
              {item.transactionId}
            </span>
            <Badge tone={forexStatusTone(item.status)}>{forexStatusLabel(item.status)}</Badge>
            {item.status === 'AWAITING_CEO_APPROVAL' ||
            (item.transfers || []).some((t) => t.status === 'pending_approval') ? (
              <Badge tone="warning">Payment approval</Badge>
            ) : null}
          </div>
          <div
            className={cn(
              'mt-0.5 truncate text-[var(--fg-secondary)]',
              compact ? 'text-[11px]' : 'text-xs'
            )}
          >
            {item.paymentPurpose}
            <span className="text-[var(--fg-muted)]"> · {item.forexProvider}</span>
          </div>
          <div className="mt-1 text-[10px] text-[var(--fg-muted)]">
            {refName(item.assignedTo)} · Due {formatDate(item.dueDate)}
          </div>
          {!compact ? (
            <div className="mt-2 h-1.5 max-w-xs overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          ) : null}
        </button>
        <div className="flex flex-col items-end gap-1.5">
          <div className="text-right">
            <div className={cn('font-bold tabular-nums', compact ? 'text-xs' : 'text-sm')}>
              {formatCurrency(item.requestedUsdAmount, 'USD')}
            </div>
            <div className="mt-0.5 text-[10px] tabular-nums text-[var(--fg-muted)]">
              Sent {formatCurrency(sent, 'USD')}
            </div>
            {remaining > 0 ? (
              <div className="mt-1 inline-flex rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                Due {formatCurrency(remaining, 'USD')}
              </div>
            ) : (
              <div className="mt-1 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                Paid
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => onOpen(item._id)}
              className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
              title="Open"
            >
              <Eye className="h-3 w-3" /> Open
            </button>
            {canManage ? (
              <>
                <button
                  type="button"
                  onClick={() => onEdit?.(item)}
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
                  title="Edit"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => onDelete?.(item)}
                  disabled={deleting}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                  title="Delete"
                >
                  <Trash2 className="h-3 w-3" /> Delete
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ForexRequestsTab() {
  const role = useAuthStore((s) => s.user?.role);
  const qc = useQueryClient();
  const isAdmin = role === 'ceo' || role === 'manager';
  const canCreate = isAdmin;
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [due, setDue] = useState('all');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<ForexRequestItem | null>(null);
  const [detailId, setDetailId] = useState<string | null>(searchParams.get('id'));

  useEffect(() => {
    const id = searchParams.get('id');
    if (id) setDetailId(id);
  }, [searchParams]);

  const recentQuery = useQuery({
    queryKey: ['forex-requests', 'recent', isAdmin],
    queryFn: async () => {
      const params: Record<string, string | number> = { page: 1, limit: 5 };
      return (await api.get('/finance/forex', { params })).data.data as {
        items: ForexRequestItem[];
        pagination: { page: number; pages: number; total: number };
        statusCounts: Record<string, number>;
      };
    },
  });

  const allQuery = useQuery({
    queryKey: ['forex-requests', 'all', search, status, due, page, isAdmin],
    queryFn: async () => {
      const params: Record<string, string | number> = {
        page,
        limit: isAdmin ? 50 : 20,
      };
      if (search.trim()) params.search = search.trim();
      if (status !== 'all') params.status = status;
      if (due !== 'all') params.due = due;
      return (await api.get('/finance/forex', { params })).data.data as {
        items: ForexRequestItem[];
        pagination: { page: number; pages: number; total: number };
        statusCounts: Record<string, number>;
      };
    },
  });

  const recentItems = recentQuery.data?.items || [];
  const items = allQuery.data?.items || [];
  const counts = allQuery.data?.statusCounts || recentQuery.data?.statusCounts || {};
  const totalPending = useMemo(
    () =>
      (counts.PENDING_FOREX_APPROVAL || 0) +
      (counts.INFO_REQUESTED || 0) +
      (counts.AWAITING_CEO_APPROVAL || 0),
    [counts]
  );

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => (await api.delete(`/finance/forex/${id}`)).data.data,
    onSuccess: async (data) => {
      toast.success(`Deleted ${data?.transactionId || 'Forex request'}`);
      if (detailId) {
        setDetailId(null);
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete('id');
          return next;
        });
      }
      await syncFinanceQueries(qc);
      await Promise.all([
        recentQuery.refetch(),
        allQuery.refetch(),
        isAdmin ? qc.invalidateQueries({ queryKey: ['forex-analytics'] }) : Promise.resolve(),
      ]);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  async function handleDelete(item: ForexRequestItem) {
    const ok = await confirmDialog({
      title: 'Delete Forex transaction?',
      description:
        'This permanently removes the request and its transfer history. This cannot be undone.',
      detail: (
        <span>
          <span className="font-semibold">{item.transactionId}</span>
          <span className="text-[var(--fg-muted)]">
            {' '}
            · {formatCurrency(item.requestedUsdAmount, 'USD')}
          </span>
        </span>
      ),
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (ok) deleteMutation.mutate(item._id);
  }

  function openCreate() {
    setEditItem(null);
    setModalOpen(true);
  }

  function openEdit(item: ForexRequestItem) {
    setEditItem(item);
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setEditItem(null);
  }

  function openDetail(id: string) {
    setDetailId(id);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('id', id);
      next.delete('view');
      return next;
    });
  }

  function closeDetail() {
    setDetailId(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('id');
      return next;
    });
  }

  function scrollToAllTransactions() {
    document.getElementById('forex-all-transactions')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  async function refreshAll() {
    await Promise.all([
      recentQuery.refetch(),
      allQuery.refetch(),
      isAdmin ? qc.invalidateQueries({ queryKey: ['forex-analytics'] }) : Promise.resolve(),
    ]);
  }

  const kpis = [
    {
      label: 'Actionable',
      value: totalPending,
      className: 'from-amber-50 to-white border-amber-200/80',
      valueClass: 'text-amber-800',
    },
    {
      label: 'Forex approved',
      value: counts.FOREX_APPROVED || 0,
      className: 'from-sky-50 to-white border-sky-200/80',
      valueClass: 'text-sky-800',
    },
    {
      label: 'In progress',
      value: (counts.PARTIALLY_PAID || 0) + (counts.AWAITING_CEO_APPROVAL || 0),
      className: 'from-violet-50 to-white border-violet-200/80',
      valueClass: 'text-violet-800',
    },
    {
      label: 'Completed',
      value: counts.COMPLETED || 0,
      className: 'from-emerald-50 to-white border-emerald-200/80',
      valueClass: 'text-emerald-700',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className={cn(
              'rounded-2xl border bg-gradient-to-br p-3.5 shadow-[var(--shadow-sm)]',
              k.className
            )}
          >
            <div className="text-[11px] font-medium text-[var(--fg-muted)]">{k.label}</div>
            <div className={cn('mt-1 text-2xl font-bold tracking-tight', k.valueClass)}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--fg)]">Recent transactions</h2>
            <p className="text-[11px] text-[var(--fg-secondary)]">
              Latest Forex requests ·{' '}
              <button
                type="button"
                className="font-semibold text-[var(--brand)] hover:underline"
                onClick={scrollToAllTransactions}
              >
                View all
              </button>
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshAll()}
              disabled={recentQuery.isFetching || allQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  'mr-1 h-3.5 w-3.5',
                  (recentQuery.isFetching || allQuery.isFetching) && 'animate-spin'
                )}
              />
              Refresh
            </Button>
            {canCreate ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Create Forex Request
              </Button>
            ) : null}
          </div>
        </div>

        <TableShell>
          {recentQuery.isLoading ? (
            <div className="p-6 text-center text-sm text-[var(--fg-muted)]">Loading…</div>
          ) : recentItems.length === 0 ? (
            <EmptyState
              title="No recent Forex requests"
              description={
                canCreate
                  ? 'Create a request and assign a FOREX designation employee.'
                  : 'Assigned Forex requests will appear here.'
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {recentItems.map((item) => (
                <TransactionRow
                  key={item._id}
                  item={item}
                  onOpen={openDetail}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                  canManage={canCreate}
                  deleting={deleteMutation.isPending}
                  compact
                />
              ))}
            </div>
          )}
        </TableShell>
      </div>

      {isAdmin ? (
        <ForexAnalyticsPanel onShowAllTransactions={scrollToAllTransactions} />
      ) : null}

      <div id="forex-all-transactions" className="space-y-3 scroll-mt-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--fg)]">All transactions</h2>
          <p className="text-[11px] text-[var(--fg-secondary)]">
            {isAdmin
              ? `Every Forex request across the company${
                  allQuery.data?.pagination?.total != null
                    ? ` · ${allQuery.data.pagination.total} total`
                    : ''
                }`
              : 'All requests assigned to you'}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-sm)]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
                <Input
                  className="pl-9"
                  placeholder="Search ID, provider, purpose…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                className="sm:w-48"
              >
                <option value="all">All statuses</option>
                <option value="PENDING_FOREX_APPROVAL">Pending Forex</option>
                <option value="INFO_REQUESTED">Info requested</option>
                <option value="FOREX_APPROVED">Forex approved</option>
                <option value="PARTIALLY_PAID">Partially paid</option>
                <option value="AWAITING_CEO_APPROVAL">Awaiting approval</option>
                <option value="COMPLETED">Completed</option>
                <option value="FOREX_REJECTED">Rejected</option>
              </Select>
              <Select
                value={due}
                onChange={(e) => {
                  setDue(e.target.value);
                  setPage(1);
                }}
                className="sm:w-40"
              >
                <option value="all">All due dates</option>
                <option value="overdue">Overdue</option>
                <option value="upcoming">Due in 7 days</option>
              </Select>
            </div>
          </div>
        </div>

        <TableShell>
          {allQuery.isLoading ? (
            <div className="p-8 text-center text-sm text-[var(--fg-muted)]">Loading…</div>
          ) : items.length === 0 ? (
            <EmptyState
              title="No Forex transactions"
              description="Try clearing filters, or create a new Forex request."
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {items.map((item) => (
                <TransactionRow
                  key={item._id}
                  item={item}
                  onOpen={openDetail}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                  canManage={canCreate}
                  deleting={deleteMutation.isPending}
                />
              ))}
            </div>
          )}
        </TableShell>

        {allQuery.data?.pagination && allQuery.data.pagination.pages > 1 ? (
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--fg-muted)]">
              Page {allQuery.data.pagination.page} of {allQuery.data.pagination.pages} ·{' '}
              {allQuery.data.pagination.total} total
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= allQuery.data.pagination.pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <ForexRequestModal open={modalOpen} onClose={closeModal} editItem={editItem} />
      <ForexRequestDetailModal id={detailId} onClose={closeDetail} />
    </div>
  );
}
