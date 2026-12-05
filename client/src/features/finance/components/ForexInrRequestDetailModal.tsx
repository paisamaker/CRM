import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Clock, Upload, XCircle, FileImage, Trash2 } from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useAuthStore } from '@/stores/auth';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { syncFinanceQueries } from '../financeSync';
import type { ForexInrRequestItem } from './ForexInrRequestsTab';

interface Props {
  open: boolean;
  onClose: () => void;
  item: ForexInrRequestItem | null;
  onDeleted?: () => void;
}

function statusTone(status: string): 'default' | 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'paid':
      return 'success';
    case 'approved':
      return 'info';
    case 'pending':
    case 'awaiting_final_approval':
      return 'warning';
    case 'rejected':
    case 'disputed':
      return 'danger';
    default:
      return 'default';
  }
}

function statusLabel(status: string) {
  switch (status) {
    case 'pending':
      return 'Pending CEO Approval';
    case 'approved':
      return 'Approved · Pay INR';
    case 'rejected':
      return 'Rejected';
    case 'awaiting_final_approval':
      return 'Awaiting Final Approval';
    case 'paid':
      return 'Paid';
    case 'disputed':
      return 'Disputed';
    default:
      return status;
  }
}

function personName(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value && 'name' in value) {
    return String((value as { name?: string }).name || '—');
  }
  return '—';
}

export function ForexInrRequestDetailModal({ open, onClose, item, onDeleted }: Props) {
  const role = useAuthStore((s) => s.user?.role);
  const userId = useAuthStore((s) => s.user?.id);
  const isCeo = role === 'ceo';
  const isFinance = role === 'finance';
  const qc = useQueryClient();
  const [rejectReason, setRejectReason] = useState('');
  const [txnId, setTxnId] = useState('');
  const [screenshot, setScreenshot] = useState<File | null>(null);

  const refresh = async () => {
    await syncFinanceQueries(qc);
    qc.invalidateQueries({ queryKey: ['forex-inr-requests'] });
  };

  const creatorId =
    !item?.createdBy
      ? ''
      : typeof item.createdBy === 'string'
        ? item.createdBy
        : item.createdBy._id || '';

  const canUpload =
    item?.status === 'approved' &&
    (!!userId && (creatorId === userId || isCeo || isFinance || role === 'manager'));

  const approveAmount = useMutation({
    mutationFn: async () =>
      (await api.post(`/finance/forex-inr-requests/${item!._id}/approve-amount`)).data,
    onSuccess: async () => {
      toast.success('Amount approved — pay INR to the forex person');
      await refresh();
      onClose();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err)),
  });

  const rejectMut = useMutation({
    mutationFn: async () =>
      (
        await api.post(`/finance/forex-inr-requests/${item!._id}/reject`, {
          reason: rejectReason,
        })
      ).data,
    onSuccess: async () => {
      toast.success('Request rejected');
      setRejectReason('');
      await refresh();
      onClose();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err)),
  });

  const uploadMut = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('screenshot', screenshot!);
      if (txnId.trim()) fd.append('transactionId', txnId.trim());
      return (
        await api.post(`/finance/forex-inr-requests/${item!._id}/upload-screenshot`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data;
    },
    onSuccess: async (res) => {
      toast.success(res?.meta?.message || 'Proof uploaded');
      setScreenshot(null);
      await refresh();
      onClose();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err)),
  });

  const approveProof = useMutation({
    mutationFn: async () =>
      (await api.post(`/finance/forex-inr-requests/${item!._id}/approve-proof`)).data,
    onSuccess: async () => {
      toast.success('INR settlement confirmed — added to Finance');
      await refresh();
      onClose();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err)),
  });

  const deleteMut = useMutation({
    mutationFn: async () => (await api.delete(`/finance/forex-inr-requests/${item!._id}`)).data,
    onSuccess: async () => {
      toast.success('Request deleted');
      await refresh();
      onDeleted?.();
      onClose();
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err)),
  });

  if (!item) return null;

  const pd = item.paymentDetails || {};

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`FXI #${item.requestNumber}`}
      description={item.purpose}
      size="lg"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone(item.status)}>{statusLabel(item.status)}</Badge>
          <span className="text-xs text-[var(--fg-muted)]">
            by {personName(item.createdBy)}
            {item.createdAt ? ` · ${formatDateTime(item.createdAt)}` : ''}
          </span>
        </div>

        <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 sm:grid-cols-3">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              USD to send
            </div>
            <div className="mt-0.5 text-lg font-bold tabular-nums">
              {formatCurrency(item.usdAmount, 'USD')}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              Rate
            </div>
            <div className="mt-0.5 text-lg font-bold tabular-nums">
              {item.approvedExchangeRate ?? item.exchangeRate}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              INR requested
            </div>
            <div className="mt-0.5 text-lg font-bold tabular-nums text-teal-700">
              {formatCurrency(item.approvedInrAmount ?? item.inrAmount, 'INR')}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] p-3 text-sm">
          <div className="font-semibold">{item.payeeName}</div>
          {item.description ? (
            <p className="mt-1 text-xs text-[var(--fg-secondary)]">{item.description}</p>
          ) : null}
          <div className="mt-2 space-y-1 text-xs text-[var(--fg-secondary)]">
            {pd.upiId ? <div>UPI: {pd.upiId}</div> : null}
            {pd.bankAccountNumber ? (
              <div>
                Bank: {pd.bankAccountNumber}
                {pd.bankIfsc ? ` · ${pd.bankIfsc}` : ''}
                {pd.bankName ? ` · ${pd.bankName}` : ''}
              </div>
            ) : null}
            {pd.accountHolderName ? <div>Holder: {pd.accountHolderName}</div> : null}
            {pd.qrCode?.url ? (
              <a
                href={pd.qrCode.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-teal-700 underline"
              >
                View QR
              </a>
            ) : null}
          </div>
        </div>

        {item.screenshot?.url ? (
          <div className="rounded-xl border border-[var(--border)] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
              <FileImage className="h-3.5 w-3.5" /> Payment proof
            </div>
            <a href={item.screenshot.url} target="_blank" rel="noreferrer">
              <img
                src={item.screenshot.url}
                alt="Proof"
                className="max-h-48 rounded-lg border object-contain"
              />
            </a>
            {item.transactionId ? (
              <div className="mt-2 text-xs text-[var(--fg-secondary)]">
                UTR / Txn: {item.transactionId}
              </div>
            ) : null}
          </div>
        ) : null}

        {isCeo && item.status === 'pending' ? (
          <div className="flex flex-wrap gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <Button
              size="sm"
              className="gap-1.5"
              disabled={approveAmount.isPending}
              onClick={() => approveAmount.mutate()}
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Approve amount
            </Button>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <Input
                className="min-w-[160px] flex-1 text-xs"
                placeholder="Reject reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-rose-700"
                disabled={rejectMut.isPending}
                onClick={() => rejectMut.mutate()}
              >
                <XCircle className="h-3.5 w-3.5" /> Reject
              </Button>
            </div>
          </div>
        ) : null}

        {canUpload ? (
          <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-900">
              <Upload className="h-3.5 w-3.5" /> Upload INR payment screenshot
            </div>
            <Input
              placeholder="UTR / Transaction ID (optional)"
              value={txnId}
              onChange={(e) => setTxnId(e.target.value)}
            />
            <Label className="text-xs">Screenshot</Label>
            <Input
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setScreenshot(e.target.files?.[0] || null)}
            />
            <Button
              size="sm"
              disabled={!screenshot || uploadMut.isPending}
              onClick={() => uploadMut.mutate()}
              className="gap-1.5"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploadMut.isPending ? 'Uploading…' : 'Submit proof'}
            </Button>
          </div>
        ) : null}

        {isCeo && item.status === 'awaiting_final_approval' ? (
          <div className="flex flex-wrap gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <Button
              size="sm"
              className="gap-1.5"
              disabled={approveProof.isPending}
              onClick={() => approveProof.mutate()}
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Confirm paid
            </Button>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <Input
                className="min-w-[160px] flex-1 text-xs"
                placeholder="Reject proof reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-rose-700"
                disabled={rejectMut.isPending}
                onClick={() => rejectMut.mutate()}
              >
                <XCircle className="h-3.5 w-3.5" /> Reject proof
              </Button>
            </div>
          </div>
        ) : null}

        {item.history && item.history.length > 0 ? (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
              <Clock className="h-3.5 w-3.5" /> History
            </div>
            <ul className="space-y-1.5 text-xs text-[var(--fg-secondary)]">
              {item.history
                .slice()
                .reverse()
                .map((h, i) => (
                  <li key={`${h.at}-${i}`} className="rounded-md border border-[var(--border)] px-2 py-1.5">
                    <span className="font-medium text-[var(--fg)]">{h.action}</span>
                    {h.note ? ` — ${h.note}` : ''}
                    <div className="text-[10px] text-[var(--fg-muted)]">
                      {personName(h.by)} · {formatDateTime(h.at)}
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        ) : null}

        {(isCeo ||
          isFinance ||
          (creatorId === userId && ['pending', 'rejected'].includes(item.status))) &&
        item.status !== 'paid' ? (
          <div className="border-t border-[var(--border)] pt-3">
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 text-rose-700"
              disabled={deleteMut.isPending}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: 'Delete this request?',
                  description: `FXI #${item.requestNumber} will be permanently removed.`,
                  confirmLabel: 'Delete',
                  tone: 'danger',
                });
                if (ok) deleteMut.mutate();
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
