import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Plus,
  Landmark,
  RefreshCw,
  Undo2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime, cn } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { ENTRY_TYPE_LABELS, type CreditEntryItem, type CreditPartyItem } from './creditTypes';
import { CreditPartyEntryModal } from './CreditPartyEntryModal';
import {
  downloadPartyTransactionCsv,
  downloadPartyTransactionSlip,
} from './creditPartySlip';

type Props = {
  open: boolean;
  onClose: () => void;
  partyId: string | null;
};

export function CreditPartyDetailModal({ open, onClose, partyId }: Props) {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [entryOpen, setEntryOpen] = useState(false);
  const [entryType, setEntryType] = useState<'disbursement' | 'repayment'>('disbursement');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['credit-party', partyId, page, typeFilter, search],
    enabled: open && !!partyId,
    queryFn: async () => {
      const params: Record<string, string | number> = { page, limit: 30 };
      if (typeFilter !== 'all') params.type = typeFilter;
      if (search.trim()) params.search = search.trim();
      return (await api.get(`/finance/credit/parties/${partyId}`, { params })).data.data as {
        party: CreditPartyItem;
        entries: CreditEntryItem[];
        pagination: { page: number; limit: number; total: number; pages: number };
      };
    },
  });

  const party = data?.party;
  const entries = data?.entries || [];
  const pagination = data?.pagination;

  const reverseEntry = useMutation({
    mutationFn: async (entry: CreditEntryItem) => {
      const facilityId = entry.facility;
      return (await api.post(`/finance/credit/facilities/${facilityId}/entries/${entry._id}/reverse`))
        .data;
    },
    onSuccess: () => {
      toast.success('Reversal recorded — original entry kept');
      void qc.invalidateQueries({ queryKey: ['credit-party', partyId] });
      void qc.invalidateQueries({ queryKey: ['credit-parties'] });
      void qc.invalidateQueries({ queryKey: ['credit-facilities'] });
      void qc.invalidateQueries({ queryKey: ['credit-summary'] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const confirmReverse = async (entry: CreditEntryItem) => {
    const ok = await confirmDialog({
      title: 'Reverse this transaction?',
      description:
        'The original entry stays in history. A reversal adjustment is posted so the balance stays correct.',
      detail: (
        <span>
          #{entry.entryNumber} · {ENTRY_TYPE_LABELS[entry.type]} · {formatCurrency(entry.amount)}
        </span>
      ),
      confirmLabel: 'Post reversal',
      tone: 'danger',
    });
    if (ok) reverseEntry.mutate(entry);
  };

  const handleDownloadSlip = async () => {
    if (!partyId) return;
    setDownloading(true);
    try {
      toast.info('Preparing transaction slip…');
      await downloadPartyTransactionSlip(partyId);
      toast.success('Slip ready — save or share the file from the sheet');
    } catch (e) {
      toast.error(getErrorMessage(e) || 'Could not download slip');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadCsv = async () => {
    if (!partyId) return;
    setDownloading(true);
    try {
      toast.info('Preparing CSV…');
      await downloadPartyTransactionCsv(partyId);
      toast.success('CSV downloaded');
    } catch (e) {
      toast.error(getErrorMessage(e) || 'Could not download CSV');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={party?.name || 'Credit account'}
        description="Full payment history for this person — every credit and repayment with details."
        size="xl"
      >
        <div className="space-y-4 p-4 sm:p-6">
          {isLoading || !party ? (
            <div className="py-16 text-center text-sm text-[var(--fg-muted)]">Loading account…</div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-teal-800">
                    Outstanding
                  </div>
                  <div className="mt-1 text-xl font-bold text-[var(--fg)]">
                    {formatCurrency(party.outstandingBalance || 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                    Credit added
                  </div>
                  <div className="mt-1 text-xl font-bold text-teal-800">
                    {formatCurrency(party.totalCreditAdded || 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                    Repaid
                  </div>
                  <div className="mt-1 text-xl font-bold text-slate-800">
                    {formatCurrency(party.totalRepaid || 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                    Transactions
                  </div>
                  <div className="mt-1 text-xl font-bold text-[var(--fg)]">
                    {party.totalTransactions || 0}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-[var(--fg-secondary)]">
                  Status{' '}
                  <Badge tone={statusTone(party.accountStatus || party.status)}>
                    {party.accountStatus || party.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    onClick={() => void refetch()}
                    disabled={isFetching}
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} /> Refresh
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    disabled={downloading}
                    onClick={() => void handleDownloadSlip()}
                    title="Download printable statement slip"
                  >
                    <Download className="h-3.5 w-3.5" /> Slip
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    disabled={downloading}
                    onClick={() => void handleDownloadCsv()}
                    title="Download all transactions as CSV"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    onClick={() => {
                      setEntryType('repayment');
                      setEntryOpen(true);
                    }}
                  >
                    <Landmark className="h-3.5 w-3.5" /> Repayment
                  </Button>
                  <Button
                    size="sm"
                    className="gap-1"
                    onClick={() => {
                      setEntryType('disbursement');
                      setEntryOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add credit
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                  className="h-9 text-xs sm:w-44"
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">All types</option>
                  <option value="disbursement">Credit added</option>
                  <option value="repayment">Repayment</option>
                  <option value="adjustment">Adjustment</option>
                  <option value="reversal">Reversal</option>
                  <option value="interest">Interest</option>
                  <option value="fee">Fee</option>
                </Select>
                <Input
                  className="h-9 text-xs"
                  placeholder="Search note, ref, method…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] uppercase tracking-wide text-[var(--fg-muted)]">
                      <th className="w-8 px-2 py-2.5" />
                      <th className="px-3 py-2.5">Txn</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Payment method</th>
                      <th className="px-3 py-2.5 text-right">Credit</th>
                      <th className="px-3 py-2.5 text-right">Repayment</th>
                      <th className="px-3 py-2.5 text-right">Balance after</th>
                      <th className="px-3 py-2.5">Created by</th>
                      <th className="px-3 py-2.5 text-right"> </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {entries.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-3 py-10 text-center text-sm text-[var(--fg-muted)]">
                          No transactions yet — use Add credit to post the first entry.
                        </td>
                      </tr>
                    ) : (
                      entries.map((e) => {
                        const isCredit =
                          e.type === 'disbursement' ||
                          e.type === 'interest' ||
                          e.type === 'fee' ||
                          (e.type === 'adjustment' && e.adjustmentDirection === 'increase') ||
                          (e.type === 'reversal' && e.adjustmentDirection === 'increase');
                        const isRepay =
                          e.type === 'repayment' ||
                          (e.type === 'adjustment' && e.adjustmentDirection === 'decrease') ||
                          (e.type === 'reversal' && e.adjustmentDirection !== 'increase');
                        const createdBy =
                          typeof e.createdBy === 'object' ? e.createdBy?.name : undefined;
                        const expanded = expandedId === e._id;
                        return (
                          <Fragment key={e._id}>
                            <tr className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="px-2 py-2.5">
                                <button
                                  type="button"
                                  className="rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)]"
                                  aria-label="Show payment details"
                                  onClick={() => setExpandedId(expanded ? null : e._id)}
                                >
                                  {expanded ? (
                                    <ChevronDown className="h-4 w-4" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4" />
                                  )}
                                </button>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--fg-muted)]">
                                #{e.entryNumber}
                              </td>
                              <td className="px-3 py-2.5 text-xs">{formatDate(e.date)}</td>
                              <td className="px-3 py-2.5">
                                <Badge
                                  tone={
                                    e.type === 'reversal' ? 'warning' : isCredit ? 'brand' : 'default'
                                  }
                                >
                                  {ENTRY_TYPE_LABELS[e.type] || e.type}
                                </Badge>
                              </td>
                              <td className="px-3 py-2.5 text-xs font-medium text-[var(--fg-secondary)]">
                                {e.paymentMethod || '—'}
                              </td>
                              <td className="px-3 py-2.5 text-right text-xs font-semibold text-teal-800">
                                {isCredit ? formatCurrency(e.amount) : '—'}
                              </td>
                              <td className="px-3 py-2.5 text-right text-xs font-semibold text-slate-700">
                                {isRepay ? formatCurrency(e.amount) : '—'}
                              </td>
                              <td className="px-3 py-2.5 text-right text-xs font-bold">
                                {formatCurrency(e.balanceAfter)}
                              </td>
                              <td className="px-3 py-2.5 text-[11px] text-[var(--fg-muted)]">
                                <div>{createdBy || '—'}</div>
                                {e.createdAt ? (
                                  <div className="opacity-70">{formatDateTime(e.createdAt)}</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                {e.type !== 'reversal' ? (
                                  <button
                                    type="button"
                                    className="rounded p-1.5 text-[var(--fg-secondary)] hover:bg-amber-50 hover:text-amber-800"
                                    title="Reverse"
                                    onClick={() => void confirmReverse(e)}
                                  >
                                    <Undo2 className="h-3.5 w-3.5" />
                                  </button>
                                ) : null}
                              </td>
                            </tr>
                            {expanded ? (
                              <tr className="bg-[var(--bg-subtle)]/40">
                                <td colSpan={10} className="px-4 py-3">
                                  <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Person
                                      </div>
                                      <div className="mt-0.5 font-medium text-[var(--fg)]">
                                        {party.name}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Transaction ID
                                      </div>
                                      <div className="mt-0.5 break-all font-mono text-[var(--fg)]">
                                        {e._id}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Payment method
                                      </div>
                                      <div className="mt-0.5 font-medium text-[var(--fg)]">
                                        {e.paymentMethod || '—'}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Reference / UTR
                                      </div>
                                      <div className="mt-0.5 font-medium text-[var(--fg)]">
                                        {e.reference || '—'}
                                      </div>
                                    </div>
                                    <div className="sm:col-span-2">
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Description / payment details
                                      </div>
                                      <div className="mt-0.5 whitespace-pre-wrap text-[var(--fg)]">
                                        {e.note || '—'}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Amount
                                      </div>
                                      <div className="mt-0.5 font-bold text-[var(--fg)]">
                                        {formatCurrency(e.amount)} (
                                        {isCredit ? 'Credit' : isRepay ? 'Repayment' : e.type})
                                      </div>
                                    </div>
                                    <div>
                                      <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                        Remaining balance
                                      </div>
                                      <div className="mt-0.5 font-bold text-teal-800">
                                        {formatCurrency(e.balanceAfter)}
                                      </div>
                                    </div>
                                    {e.reversesEntry ? (
                                      <div className="sm:col-span-2">
                                        <div className="font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                                          Reverses entry
                                        </div>
                                        <div className="mt-0.5 break-all font-mono text-[var(--fg)]">
                                          {e.reversesEntry}
                                        </div>
                                      </div>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {pagination && pagination.pages > 1 ? (
                <div className="flex items-center justify-between text-xs text-[var(--fg-secondary)]">
                  <span>
                    Page {pagination.page} of {pagination.pages} · {pagination.total} transactions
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
            </>
          )}
        </div>
      </Modal>

      <CreditPartyEntryModal
        open={entryOpen}
        onClose={() => setEntryOpen(false)}
        party={party || null}
        defaultType={entryType}
        onSaved={() => {
          setPage(1);
          void refetch();
        }}
      />
    </>
  );
}
