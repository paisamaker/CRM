import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CheckCircle2,
  DollarSign,
  FileText,
  History,
  MessageSquare,
  Paperclip,
  Send,
  UserRound,
  XCircle,
} from 'lucide-react';
import { api, getAuthenticatedFileUrl, getErrorMessage } from '@/lib/api';
import { cn, formatCurrency, formatDate } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label, Textarea } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useAuthStore } from '@/stores/auth';
import { isForexDesignation } from '@/lib/forex';
import { syncFinanceQueries } from '../financeSync';
import {
  forexStatusLabel,
  forexStatusTone,
  refId,
  refName,
  type ForexRequestItem,
} from '../forexTypes';

function Panel({
  title,
  hint,
  icon: Icon,
  children,
  className,
}: {
  title: string;
  hint?: string;
  icon?: typeof DollarSign;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]',
        className
      )}
    >
      <div className="flex items-start gap-2 border-b border-[var(--border)] bg-[linear-gradient(120deg,var(--brand-soft)_0%,transparent_60%)] px-4 py-2.5">
        {Icon ? (
          <div className="mt-0.5 rounded-lg bg-white/80 p-1.5 text-[var(--brand)] border border-[var(--border)]">
            <Icon className="h-3.5 w-3.5" />
          </div>
        ) : null}
        <div>
          <div className="text-sm font-semibold text-[var(--fg)]">{title}</div>
          {hint ? <p className="text-[11px] text-[var(--fg-secondary)]">{hint}</p> : null}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-muted)]">
        {label}
      </div>
      <div className="mt-0.5 text-sm font-semibold text-[var(--fg)] break-words">{children}</div>
    </div>
  );
}

type Props = {
  id: string | null;
  onClose: () => void;
};

export function ForexRequestDetailModal({ id, onClose }: Props) {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const isCeoOrManager = role === 'ceo' || role === 'manager';
  const isForexStaff = isForexDesignation(user?.designation);

  const [decisionNote, setDecisionNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [infoNote, setInfoNote] = useState('');
  const [comment, setComment] = useState('');
  const [transfer, setTransfer] = useState({
    usdAmountSent: '',
    transferDate: new Date().toISOString().slice(0, 10),
    actualExchangeRate: '',
    forexCharges: '',
    bankTransferDetails: '',
    transactionReference: '',
    comments: '',
  });
  const [dollarShot, setDollarShot] = useState<File | null>(null);
  const [bankReceipt, setBankReceipt] = useState<File | null>(null);
  const [provideInfoNote, setProvideInfoNote] = useState('');
  const [provideFiles, setProvideFiles] = useState<FileList | null>(null);

  const { data: item, isLoading } = useQuery({
    queryKey: ['forex-request', id],
    queryFn: async () =>
      (await api.get(`/finance/forex/${id}`)).data.data as ForexRequestItem,
    enabled: !!id,
    refetchOnMount: 'always',
    staleTime: 0,
  });

  const assignedToMe = !!item && refId(item.assignedTo) === user?.id;

  const money = useMemo(() => {
    const requested = Number(item?.requestedUsdAmount) || 0;
    const approved = (item?.transfers || [])
      .filter((t) => t.status === 'approved')
      .reduce((s, t) => s + (Number(t.usdAmountSent) || 0), 0);
    const pending = (item?.transfers || [])
      .filter((t) => t.status === 'pending_approval')
      .reduce((s, t) => s + (Number(t.usdAmountSent) || 0), 0);
    const due = Math.max(0, Math.round((requested - approved) * 100) / 100);
    const available = Math.max(0, Math.round((due - pending) * 100) / 100);
    return { requested, approved, pending, due, available };
  }, [item]);

  const pendingTransfers = useMemo(
    () => (item?.transfers || []).filter((t) => t.status === 'pending_approval'),
    [item]
  );
  const sortedTransfers = useMemo(() => {
    const list = [...(item?.transfers || [])];
    const rank = (s: string) =>
      s === 'pending_approval' ? 0 : s === 'approved' ? 1 : 2;
    return list.sort((a, b) => {
      const byStatus = rank(a.status) - rank(b.status);
      if (byStatus !== 0) return byStatus;
      return new Date(b.transferDate || 0).getTime() - new Date(a.transferDate || 0).getTime();
    });
  }, [item]);

  const canForexDecide =
    isForexStaff &&
    assignedToMe &&
    !!item &&
    ['PENDING_FOREX_APPROVAL', 'INFO_REQUESTED'].includes(item.status);
  const canTransfer =
    isForexStaff &&
    assignedToMe &&
    !!item &&
    ['FOREX_APPROVED', 'PARTIALLY_PAID', 'AWAITING_CEO_APPROVAL'].includes(item.status) &&
    money.available > 0;
  const canProvideInfo = isCeoOrManager && item?.status === 'INFO_REQUESTED';
  const canReviewTransfers = isCeoOrManager && pendingTransfers.length > 0;

  // Auto-fill next transfer with remaining due (minus pending)
  useEffect(() => {
    if (!canTransfer || !item) return;
    setTransfer((t) => {
      if (String(t.usdAmountSent || '').trim()) return t;
      return {
        ...t,
        usdAmountSent: money.available > 0 ? String(money.available) : '',
        actualExchangeRate:
          t.actualExchangeRate ||
          (item.exchangeRate ? String(item.exchangeRate) : ''),
      };
    });
  }, [canTransfer, item?._id, money.available, item?.exchangeRate]);

  async function refresh() {
    await syncFinanceQueries(qc);
    await qc.invalidateQueries({ queryKey: ['forex-request', id] });
    await qc.invalidateQueries({ queryKey: ['forex-requests'] });
  }

  const decisionMut = useMutation({
    mutationFn: async (decision: 'approve' | 'reject' | 'request_info') => {
      const payload: Record<string, string> = { decision };
      if (decision === 'reject') payload.reason = rejectReason.trim();
      if (decision === 'request_info') payload.note = infoNote.trim();
      if (decision === 'approve' && decisionNote.trim()) payload.note = decisionNote.trim();
      return (await api.post(`/finance/forex/${id}/forex-decision`, payload)).data.data;
    },
    onSuccess: async () => {
      toast.success('Decision saved');
      setDecisionNote('');
      setRejectReason('');
      setInfoNote('');
      await refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const transferMut = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      Object.entries(transfer).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') fd.append(k, String(v));
      });
      if (dollarShot) fd.append('dollarPaymentScreenshot', dollarShot);
      if (bankReceipt) fd.append('bankTransferReceipt', bankReceipt);
      return (await api.post(`/finance/forex/${id}/transfers`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })).data.data;
    },
    onSuccess: async () => {
      toast.success('USD transfer submitted for approval');
      setTransfer({
        usdAmountSent: '',
        transferDate: new Date().toISOString().slice(0, 10),
        actualExchangeRate: item?.exchangeRate ? String(item.exchangeRate) : '',
        forexCharges: '',
        bankTransferDetails: '',
        transactionReference: '',
        comments: '',
      });
      setDollarShot(null);
      setBankReceipt(null);
      await refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const transferDecisionMut = useMutation({
    mutationFn: async ({
      transferId,
      decision,
      note,
    }: {
      transferId: string;
      decision: 'approve' | 'reject';
      note?: string;
    }) =>
      (
        await api.post(`/finance/forex/${id}/transfers/${transferId}/decision`, {
          decision,
          note,
        })
      ).data.data,
    onSuccess: async () => {
      toast.success('Transfer reviewed');
      await refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const commentMut = useMutation({
    mutationFn: async () =>
      (await api.post(`/finance/forex/${id}/comments`, { body: comment.trim() })).data.data,
    onSuccess: async () => {
      setComment('');
      toast.success('Comment added');
      await refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const provideInfoMut = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('note', provideInfoNote.trim());
      if (provideFiles) Array.from(provideFiles).forEach((f) => fd.append('attachments', f));
      return (await api.post(`/finance/forex/${id}/provide-info`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })).data.data;
    },
    onSuccess: async () => {
      toast.success('Information sent — awaiting Forex review');
      setProvideInfoNote('');
      setProvideFiles(null);
      await refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  function FileLink({ file }: { file?: { name: string; url: string } | null }) {
    if (!file?.url) return <span className="text-[var(--fg-muted)]">—</span>;
    return (
      <a
        className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
        href={getAuthenticatedFileUrl(file.url)}
        target="_blank"
        rel="noreferrer"
      >
        <Paperclip className="h-3 w-3" />
        {file.name || 'View file'}
      </a>
    );
  }

  const requested = money.requested;
  const sent = money.approved;
  const remaining = money.due;
  const progress = requested > 0 ? Math.min(100, Math.round((sent / requested) * 100)) : 0;

  return (
    <Modal
      open={!!id}
      onClose={onClose}
      size="xl"
      variant="dialog"
      title={
        item ? (
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-[var(--brand-soft)] p-2.5 text-[var(--brand)]">
              <DollarSign className="h-5 w-5" />
            </div>
            <div>
              <div className="font-semibold text-[var(--fg)]">{item.transactionId}</div>
              <div className="text-xs font-normal text-[var(--fg-secondary)]">
                Forex request · {refName(item.assignedTo) || 'Unassigned'}
              </div>
            </div>
          </div>
        ) : (
          'Forex request'
        )
      }
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {item ? (
            <Badge tone={forexStatusTone(item.status)}>{forexStatusLabel(item.status)}</Badge>
          ) : (
            <span />
          )}
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {isLoading || !item ? (
        <div className="py-10 text-center text-sm text-[var(--fg-muted)]">Loading…</div>
      ) : (
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-teal-200/70 bg-gradient-to-br from-teal-50 to-white p-3.5">
              <div className="text-[10px] font-medium uppercase tracking-wide text-teal-800/70">
                Requested USD
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-teal-950">
                {formatCurrency(requested, 'USD')}
              </div>
            </div>
            <div className="rounded-2xl border border-sky-200/70 bg-gradient-to-br from-sky-50 to-white p-3.5">
              <div className="text-[10px] font-medium uppercase tracking-wide text-sky-800/70">
                Total USD sent
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-sky-950">
                {formatCurrency(sent, 'USD')}
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200/70 bg-gradient-to-br from-amber-50 to-white p-3.5">
              <div className="text-[10px] font-medium uppercase tracking-wide text-amber-800/70">
                Due USD
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-amber-900">
                {formatCurrency(remaining, 'USD')}
              </div>
              {money.pending > 0 ? (
                <div className="mt-1 text-[10px] font-medium text-amber-800/80">
                  Pending approval {formatCurrency(money.pending, 'USD')} · available{' '}
                  {formatCurrency(money.available, 'USD')}
                </div>
              ) : null}
            </div>
          </div>

          {remaining > 0 ? (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="font-semibold">
                Due {formatCurrency(remaining, 'USD')}
                {money.pending > 0
                  ? ` · ${formatCurrency(money.pending, 'USD')} awaiting approval`
                  : ''}
              </div>
              <p className="mt-0.5 text-amber-900/80">
                {money.available > 0
                  ? `Requested ${formatCurrency(requested, 'USD')} − sent ${formatCurrency(sent, 'USD')}. Next transfer auto-fills ${formatCurrency(money.available, 'USD')}.`
                  : `Full due amount is covered by pending transfer(s). Waiting for CEO/Manager approval.`}
              </p>
            </div>
          ) : sent > 0 ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
              <div className="font-semibold">Fully covered — no USD due</div>
            </div>
          ) : null}

          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
            <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
              <span>Payment progress (approved)</span>
              <span className="font-semibold text-[var(--fg-secondary)]">{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {canReviewTransfers ? (
            <Panel
              title="Pending payment approvals"
              hint={`${pendingTransfers.length} USD transfer${pendingTransfers.length > 1 ? 's' : ''} waiting for CEO/Manager`}
              icon={CheckCircle2}
              className="border-amber-300 ring-1 ring-amber-200"
            >
              <div className="space-y-3">
                {pendingTransfers.map((t) => (
                  <div
                    key={t._id || `${t.usdAmountSent}-${t.submittedAt}`}
                    className="rounded-xl border border-amber-200 bg-amber-50/60 p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-base font-bold tabular-nums text-amber-950">
                          {formatCurrency(t.usdAmountSent, 'USD')}
                        </div>
                        <div className="mt-0.5 text-[11px] text-amber-900/80">
                          Submitted {formatDate(t.submittedAt || t.transferDate)} · Ref:{' '}
                          {t.transactionReference || '—'}
                        </div>
                        {t.comments ? (
                          <p className="mt-1 text-[11px] text-amber-900/70">{t.comments}</p>
                        ) : null}
                      </div>
                      <Badge tone="warning">pending approval</Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <FileLink file={t.dollarPaymentScreenshot} />
                      <FileLink file={t.bankTransferReceipt} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-amber-200 pt-2">
                      <Button
                        size="sm"
                        disabled={transferDecisionMut.isPending || !t._id}
                        onClick={() =>
                          transferDecisionMut.mutate({
                            transferId: String(t._id),
                            decision: 'approve',
                          })
                        }
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        Approve payment
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={transferDecisionMut.isPending || !t._id}
                        onClick={() => {
                          const note = window.prompt('Rejection note') || '';
                          if (!note.trim()) return;
                          transferDecisionMut.mutate({
                            transferId: String(t._id),
                            decision: 'reject',
                            note,
                          });
                        }}
                      >
                        <XCircle className="mr-1 h-3.5 w-3.5" />
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}

          <Panel title="Transfers" hint="All USD payments under this request (pending first)" icon={DollarSign}>
            {sortedTransfers.length === 0 ? (
              <p className="text-xs text-[var(--fg-muted)]">No USD transfers yet.</p>
            ) : (
              <div className="space-y-2">
                {sortedTransfers.map((t) => (
                  <div
                    key={t._id || `${t.usdAmountSent}-${t.transferDate}-${t.status}`}
                    className={cn(
                      'rounded-xl border bg-[var(--bg)] p-3 text-xs',
                      t.status === 'pending_approval'
                        ? 'border-amber-300 bg-amber-50/40'
                        : 'border-[var(--border)]'
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-sm">
                        {formatCurrency(t.usdAmountSent, 'USD')}
                        <span className="ml-2 font-normal text-[var(--fg-muted)]">
                          {formatDate(t.transferDate)}
                        </span>
                      </div>
                      <Badge
                        tone={
                          t.status === 'approved'
                            ? 'success'
                            : t.status === 'rejected'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {t.status.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    <div className="mt-1 text-[var(--fg-muted)]">
                      Ref: {t.transactionReference || '—'} · Charges:{' '}
                      {t.forexCharges != null ? formatCurrency(t.forexCharges, 'USD') : '—'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <FileLink file={t.dollarPaymentScreenshot} />
                      <FileLink file={t.bankTransferReceipt} />
                    </div>
                    {isCeoOrManager && t.status === 'pending_approval' ? (
                      <div className="mt-2 flex gap-2 border-t border-[var(--border)] pt-2">
                        <Button
                          size="sm"
                          disabled={transferDecisionMut.isPending || !t._id}
                          onClick={() =>
                            transferDecisionMut.mutate({
                              transferId: String(t._id),
                              decision: 'approve',
                            })
                          }
                        >
                          Approve payment
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={transferDecisionMut.isPending || !t._id}
                          onClick={() => {
                            const note = window.prompt('Rejection note') || '';
                            if (!note.trim()) return;
                            transferDecisionMut.mutate({
                              transferId: String(t._id),
                              decision: 'reject',
                              note,
                            });
                          }}
                        >
                          Reject
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Request details" hint="Amounts, provider, and purpose" icon={FileText}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Meta label="INR sent">{formatCurrency(item.inrAmountSent || 0, 'INR')}</Meta>
              <Meta label="Exchange rate">
                {item.exchangeRate ? `1 USD = ₹${item.exchangeRate}` : '—'}
              </Meta>
              <Meta label="Due date">{formatDate(item.dueDate)}</Meta>
              <Meta label="Provider">{item.forexProvider || '—'}</Meta>
              <Meta label="Payment method">{item.paymentMethod || '—'}</Meta>
              <Meta label="INR reference">{item.inrPaymentReference || '—'}</Meta>
              <div className="sm:col-span-2 lg:col-span-3">
                <Meta label="Purpose">{item.paymentPurpose || '—'}</Meta>
              </div>
              {item.description ? (
                <div className="sm:col-span-2 lg:col-span-3">
                  <Meta label="Description">{item.description}</Meta>
                </div>
              ) : null}
              <Meta label="Created by">{refName(item.createdBy)}</Meta>
              <Meta label="Assigned to">
                <span className="inline-flex items-center gap-1.5">
                  <UserRound className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  {refName(item.assignedTo) || 'Unassigned'}
                </span>
              </Meta>
              <Meta label="Request date">{formatDate(item.requestDate)}</Meta>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-muted)]">
                  INR receipt
                </div>
                <div className="mt-1">
                  <FileLink file={item.inrPaymentScreenshot} />
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-muted)]">
                  Attachments
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {(item.attachments || []).length === 0 ? (
                    <span className="text-sm text-[var(--fg-muted)]">—</span>
                  ) : (
                    item.attachments!.map((a, i) => <FileLink key={`${a.url}-${i}`} file={a} />)
                  )}
                </div>
              </div>
            </div>
          </Panel>

          {item.infoRequestNote ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="font-semibold">More information requested</div>
              <p className="mt-1">{item.infoRequestNote}</p>
            </div>
          ) : null}

          {canForexDecide ? (
            <Panel
              title="Forex review"
              hint="Approve, reject, or ask the requester for more details"
              icon={CheckCircle2}
            >
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label>Approval note</Label>
                  <Input
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Optional note when approving"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Rejection reason</Label>
                  <Input
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Required only if rejecting"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Request more information</Label>
                  <Textarea
                    rows={2}
                    value={infoNote}
                    onChange={(e) => setInfoNote(e.target.value)}
                    placeholder="Tell the requester what is missing…"
                  />
                </div>
                <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                  <Button
                    size="sm"
                    className="gap-1.5"
                    disabled={decisionMut.isPending}
                    onClick={() => decisionMut.mutate('approve')}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve request
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={decisionMut.isPending || !rejectReason.trim()}
                    onClick={() => decisionMut.mutate('reject')}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={decisionMut.isPending || !infoNote.trim()}
                    onClick={() => decisionMut.mutate('request_info')}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Request more info
                  </Button>
                </div>
              </div>
            </Panel>
          ) : null}

          {canProvideInfo ? (
            <Panel title="Provide additional information" hint="Reply to the Forex employee" icon={Send}>
              <div className="space-y-3">
                <Textarea
                  rows={3}
                  value={provideInfoNote}
                  onChange={(e) => setProvideInfoNote(e.target.value)}
                  placeholder="Add clarifications / details…"
                />
                <Input
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  onChange={(e) => setProvideFiles(e.target.files)}
                />
                <Button
                  size="sm"
                  disabled={!provideInfoNote.trim() || provideInfoMut.isPending}
                  onClick={() => provideInfoMut.mutate()}
                >
                  Send to Forex employee
                </Button>
              </div>
            </Panel>
          ) : null}

          {canTransfer ? (
            <Panel
              title="Submit USD transfer"
              hint={`Due ${formatCurrency(remaining, 'USD')} · available to send ${formatCurrency(money.available, 'USD')} (auto-filled)`}
              icon={DollarSign}
              className="border-teal-200"
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-[11px] text-teal-900">
                <span className="font-semibold">Auto due fill:</span>
                <span>
                  {formatCurrency(money.available, 'USD')} of {formatCurrency(remaining, 'USD')} due
                </span>
                <button
                  type="button"
                  className="ml-auto rounded-full border border-teal-300 bg-white px-2 py-0.5 font-semibold text-teal-800 hover:bg-teal-100"
                  onClick={() =>
                    setTransfer((t) => ({
                      ...t,
                      usdAmountSent: money.available > 0 ? String(money.available) : '',
                    }))
                  }
                >
                  Fill due amount
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>USD amount sent</Label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={transfer.usdAmountSent}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^\d.]/g, '');
                      const [w, ...r] = cleaned.split('.');
                      setTransfer({
                        ...transfer,
                        usdAmountSent: r.length ? `${w}.${r.join('').replace(/\./g, '')}` : w,
                      });
                    }}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="0.00"
                  />
                  {Number(transfer.usdAmountSent) > 0 &&
                  Number(transfer.usdAmountSent) < remaining ? (
                    <p className="text-[10px] font-medium text-amber-800">
                      Partial send — after this, due will be{' '}
                      {formatCurrency(
                        Math.max(
                          0,
                          Math.round(
                            (remaining -
                              money.pending -
                              Number(transfer.usdAmountSent)) *
                              100
                          ) / 100
                        ),
                        'USD'
                      )}{' '}
                      (once approved)
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label>Transfer date</Label>
                  <Input
                    type="date"
                    value={transfer.transferDate}
                    onChange={(e) => setTransfer({ ...transfer, transferDate: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Actual exchange rate</Label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={transfer.actualExchangeRate}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^\d.]/g, '');
                      const [w, ...r] = cleaned.split('.');
                      setTransfer({
                        ...transfer,
                        actualExchangeRate: r.length ? `${w}.${r.join('').replace(/\./g, '')}` : w,
                      });
                    }}
                    onWheel={(e) => e.currentTarget.blur()}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Forex charges</Label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={transfer.forexCharges}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^\d.]/g, '');
                      const [w, ...r] = cleaned.split('.');
                      setTransfer({
                        ...transfer,
                        forexCharges: r.length ? `${w}.${r.join('').replace(/\./g, '')}` : w,
                      });
                    }}
                    onWheel={(e) => e.currentTarget.blur()}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Bank / transfer details</Label>
                  <Input
                    value={transfer.bankTransferDetails}
                    onChange={(e) => setTransfer({ ...transfer, bankTransferDetails: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Transaction reference</Label>
                  <Input
                    value={transfer.transactionReference}
                    onChange={(e) =>
                      setTransfer({ ...transfer, transactionReference: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Comments</Label>
                  <Input
                    value={transfer.comments}
                    onChange={(e) => setTransfer({ ...transfer, comments: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Dollar payment screenshot</Label>
                  <Input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setDollarShot(e.target.files?.[0] || null)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Bank transfer receipt</Label>
                  <Input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setBankReceipt(e.target.files?.[0] || null)}
                  />
                </div>
              </div>
              <div className="mt-3 border-t border-[var(--border)] pt-3">
                <Button
                  size="sm"
                  disabled={
                    transferMut.isPending ||
                    !transfer.usdAmountSent ||
                    Number(transfer.usdAmountSent) <= 0
                  }
                  onClick={() => transferMut.mutate()}
                >
                  Submit USD transfer
                </Button>
              </div>
            </Panel>
          ) : null}

          <Panel title="Comments" hint="Discussion on this request" icon={MessageSquare}>
            <div className="mb-3 max-h-44 space-y-2 overflow-y-auto">
              {(item.comments || []).length === 0 ? (
                <p className="text-xs text-[var(--fg-muted)]">No comments yet.</p>
              ) : (
                item.comments!.map((c, i) => (
                  <div
                    key={c._id || i}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                  >
                    <div className="font-semibold">
                      {refName(c.user)}
                      <span className="ml-1.5 font-normal text-[var(--fg-muted)]">
                        {formatDate(c.createdAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[var(--fg-secondary)]">{c.body}</div>
                  </div>
                ))
              )}
            </div>
            <div className="flex gap-2">
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add a comment…"
              />
              <Button
                size="sm"
                disabled={!comment.trim() || commentMut.isPending}
                onClick={() => commentMut.mutate()}
              >
                Post
              </Button>
            </div>
          </Panel>

          <Panel title="History" hint="Activity log" icon={History}>
            <ul className="max-h-40 space-y-2 overflow-y-auto text-[11px] text-[var(--fg-secondary)]">
              {(item.history || []).length === 0 ? (
                <li className="text-[var(--fg-muted)]">No history yet.</li>
              ) : (
                (item.history || []).map((h, i) => (
                  <li
                    key={`${h.action}-${i}`}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5"
                  >
                    <span className="font-semibold text-[var(--fg)]">{h.action}</span> by{' '}
                    {refName(h.by)} · {formatDate(h.at)}
                    {h.note ? <div className="mt-0.5 text-[var(--fg-muted)]">{h.note}</div> : null}
                  </li>
                ))
              )}
            </ul>
          </Panel>
        </div>
      )}
    </Modal>
  );
}
