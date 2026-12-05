import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Plus,
  Search,
  Eye,
  CheckCircle2,
  Clock,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import { formatCurrency, formatDate, cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, TableShell } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { useAuthStore } from '@/stores/auth';
import { isForexDesignation } from '@/lib/forex';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { ForexInrRequestModal } from './ForexInrRequestModal';
import { ForexInrRequestDetailModal } from './ForexInrRequestDetailModal';
import { syncFinanceQueries } from '../financeSync';

export interface ForexInrRequestItem {
  _id: string;
  requestNumber: number;
  usdAmount: number;
  exchangeRate: number;
  inrAmount: number;
  approvedInrAmount?: number;
  approvedExchangeRate?: number;
  payeeName: string;
  paymentDetails?: {
    upiId?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankName?: string;
    accountHolderName?: string;
    qrCode?: { name?: string; url?: string };
    notes?: string;
  };
  purpose: string;
  description?: string;
  status: string;
  screenshot?: { name?: string; url?: string };
  transactionId?: string;
  createdBy?: string | { _id?: string; name?: string; email?: string };
  history?: { action: string; by: unknown; at: string; note?: string }[];
  createdAt?: string;
}

function creatorId(item: ForexInrRequestItem) {
  if (!item.createdBy) return '';
  return typeof item.createdBy === 'string' ? item.createdBy : item.createdBy._id || '';
}

function statusTone(status: string) {
  switch (status) {
    case 'paid':
      return 'success' as const;
    case 'approved':
      return 'info' as const;
    case 'pending':
    case 'awaiting_final_approval':
      return 'warning' as const;
    case 'rejected':
    case 'disputed':
      return 'danger' as const;
    default:
      return 'default' as const;
  }
}

function shortStatus(status: string) {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'approved':
      return 'Approved · Pay INR';
    case 'rejected':
      return 'Rejected';
    case 'awaiting_final_approval':
      return 'Awaiting Final';
    case 'paid':
      return 'Paid';
    case 'disputed':
      return 'Disputed';
    default:
      return status;
  }
}

interface TabProps {
  /** When provided, parent owns the create modal (shared Request INR button). */
  onRequestNew?: () => void;
}

export function ForexInrRequestsTab({ onRequestNew }: TabProps = {}) {
  const role = useAuthStore((s) => s.user?.role);
  const userId = useAuthStore((s) => s.user?.id);
  const designation = useAuthStore((s) => s.user?.designation);
  const isCeo = role === 'ceo';
  const isFinance = role === 'finance';
  const canCreate =
    isForexDesignation(designation) ||
    role === 'ceo' ||
    role === 'manager' ||
    role === 'finance' ||
    role === 'employee';
  const qc = useQueryClient();

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<ForexInrRequestItem | null>(null);

  const openCreate = () => {
    if (onRequestNew) onRequestNew();
    else setCreateOpen(true);
  };
  const [syncing, setSyncing] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<ForexInrRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const canReject = (item: ForexInrRequestItem) =>
    isCeo && ['pending', 'awaiting_final_approval'].includes(item.status);

  const canDelete = (item: ForexInrRequestItem) => {
    if (item.status === 'paid') return false;
    if (isCeo || isFinance || role === 'manager') {
      return ['pending', 'approved', 'awaiting_final_approval', 'rejected', 'disputed'].includes(
        item.status
      );
    }
    return (
      !!userId &&
      creatorId(item) === userId &&
      ['pending', 'rejected'].includes(item.status)
    );
  };

  const { data, isLoading } = useQuery({
    queryKey: ['forex-inr-requests', statusFilter, search, page],
    queryFn: async () => {
      const params: Record<string, string | number> = { page, limit: 30 };
      if (statusFilter !== 'all') params.status = statusFilter;
      if (search.trim()) params.search = search.trim();
      return (await api.get('/finance/forex-inr-requests', { params })).data.data;
    },
  });

  const items: ForexInrRequestItem[] = data?.items || [];
  const pagination = data?.pagination;
  const statusCounts: Record<string, number> = data?.statusCounts || {};

  const pendingCount = statusCounts.pending || 0;
  const awaitingFinal = statusCounts.awaiting_final_approval || 0;
  const paidCount = statusCounts.paid || 0;
  const approvedCount = statusCounts.approved || 0;

  const summaryCards = useMemo(
    () => [
      { label: 'Approval Pending', value: pendingCount, icon: Clock, tone: 'amber' },
      { label: 'Awaiting Final', value: awaitingFinal, icon: Clock, tone: 'orange' },
      { label: 'Approved · Unpaid', value: approvedCount, icon: CheckCircle2, tone: 'teal' },
      { label: 'Paid', value: paidCount, icon: CheckCircle2, tone: 'green' },
    ],
    [pendingCount, awaitingFinal, approvedCount, paidCount]
  );

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncFinanceQueries(qc);
      await qc.invalidateQueries({ queryKey: ['forex-inr-requests'] });
      toast.success('USD→INR requests synchronized');
    } catch {
      toast.error('Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const refreshList = async () => {
    await syncFinanceQueries(qc);
    await qc.invalidateQueries({ queryKey: ['forex-inr-requests'] });
  };

  const rejectMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post(`/finance/forex-inr-requests/${rejectTarget!._id}/reject`, {
          reason: rejectReason.trim(),
        })
      ).data,
    onSuccess: async () => {
      const id = rejectTarget?._id;
      toast.success('Request rejected');
      setRejectTarget(null);
      setRejectReason('');
      if (id && selected?._id === id) setSelected(null);
      await refreshList();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err) || 'Reject failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => (await api.delete(`/finance/forex-inr-requests/${id}`)).data,
    onSuccess: async () => {
      toast.success('Request deleted');
      setSelected(null);
      await refreshList();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err) || 'Delete failed'),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <ArrowLeftRight className="h-4 w-4 text-teal-700" />
            USD → INR (ask CEO)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
            Forex staff request Indian rupees from the CEO against dollars they send — same approval
            flow as Payment Requests.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={syncing}
            onClick={() => void handleSync()}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', syncing && 'animate-spin')} />
            Refresh
          </Button>
          {canCreate ? (
            <Button size="sm" className="gap-1.5" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> New INR Request
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {summaryCards.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                {c.label}
              </span>
              <c.icon className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
          <Input
            className="pl-8 text-xs"
            placeholder="Search payee, purpose, #…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select
          className="w-full text-xs sm:w-44"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved · Unpaid</option>
          <option value="awaiting_final_approval">Awaiting Final</option>
          <option value="paid">Paid</option>
          <option value="rejected">Rejected</option>
          <option value="disputed">Disputed</option>
        </Select>
      </div>

      {isLoading ? (
        <div className="rounded-xl border border-[var(--border)] p-8 text-center text-sm text-[var(--fg-muted)]">
          Loading…
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No USD→INR requests"
          description="Forex staff can request INR from the CEO against dollars they will send."
          action={
            canCreate ? (
              <Button size="sm" className="gap-1.5" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> New INR Request
              </Button>
            ) : undefined
          }
        />
      ) : (
        <TableShell>
          <div className="divide-y divide-[var(--border)]">
            {items.map((item) => (
              <div
                key={item._id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-sunken)]"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setSelected(item)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">FXI #{item.requestNumber}</span>
                    <Badge tone={statusTone(item.status)}>{shortStatus(item.status)}</Badge>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--fg-secondary)]">
                    {item.payeeName} · {item.purpose}
                  </div>
                  <div className="mt-1 text-[10px] text-[var(--fg-muted)]">
                    {formatDate(item.createdAt)} · Rate {item.exchangeRate}
                  </div>
                </button>
                <div className="flex flex-col items-end gap-1.5">
                  <div className="text-right text-sm font-bold tabular-nums">
                    {formatCurrency(item.usdAmount, 'USD')}
                  </div>
                  <div className="text-xs tabular-nums text-teal-700">
                    {formatCurrency(item.approvedInrAmount ?? item.inrAmount, 'INR')}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0"
                      onClick={() => setSelected(item)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                    {canReject(item) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-rose-700"
                        onClick={() => {
                          setRejectTarget(item);
                          setRejectReason('');
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                    {canDelete(item) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-rose-700"
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: 'Delete request?',
                            description: `FXI #${item.requestNumber} will be removed.`,
                            confirmLabel: 'Delete',
                            tone: 'danger',
                          });
                          if (ok) deleteMutation.mutate(item._id);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {pagination && pagination.pages > 1 ? (
            <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2 text-xs">
              <span className="text-[var(--fg-muted)]">
                Page {pagination.page} of {pagination.pages}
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
                  disabled={page >= pagination.pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </TableShell>
      )}

      {!onRequestNew ? (
        <ForexInrRequestModal open={createOpen} onClose={() => setCreateOpen(false)} />
      ) : null}
      <ForexInrRequestDetailModal
        open={!!selected}
        item={selected}
        onClose={() => setSelected(null)}
        onDeleted={() => setSelected(null)}
      />

      <Modal
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title={`Reject FXI #${rejectTarget?.requestNumber || ''}`}
      >
        <div className="space-y-3">
          <div>
            <Label>Reason</Label>
            <Input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional reason"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-rose-600 hover:bg-rose-700"
              disabled={rejectMutation.isPending}
              onClick={() => rejectMutation.mutate()}
            >
              Reject
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
