import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDownLeft, ArrowUpRight, Plus, Landmark } from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { cn, formatCurrency } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select, Textarea } from '@/components/ui/Input';
import { BEANS_CREDIT_METHOD, CREDIT_PAYMENT_METHODS } from './paymentMethods';
import type { CreditPartyItem } from './creditTypes';

type EntryKind = 'disbursement' | 'repayment';

type Props = {
  open: boolean;
  onClose: () => void;
  party: CreditPartyItem | null;
  defaultType?: EntryKind;
  /** Called after a successful post with refreshed party totals */
  onSaved?: (partyId: string) => void;
};

function todayInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function CreditPartyEntryModal({
  open,
  onClose,
  party,
  defaultType = 'disbursement',
  onSaved,
}: Props) {
  const qc = useQueryClient();
  const [type, setType] = useState<EntryKind>(defaultType);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayInput());
  const [paymentMethod, setPaymentMethod] = useState(BEANS_CREDIT_METHOD);
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => {
    if (!open) return;
    setType(defaultType);
    setAmount(defaultType === 'repayment' ? String(party?.outstandingBalance || '') : '');
    setDate(todayInput());
    setPaymentMethod(BEANS_CREDIT_METHOD);
    setNote('');
    setReference('');
  }, [open, defaultType, party?._id, party?.outstandingBalance]);

  const currentOutstanding = Number(party?.outstandingBalance || 0);
  const amountNum = Number(amount);
  const validAmount = Number.isFinite(amountNum) && amountNum > 0;
  const previewOutstanding = validAmount
    ? type === 'disbursement'
      ? currentOutstanding + amountNum
      : Math.max(0, currentOutstanding - amountNum)
    : currentOutstanding;

  const setMode = (mode: EntryKind) => {
    setType(mode);
    setAmount(mode === 'repayment' ? String(currentOutstanding || '') : '');
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!party?._id) throw new Error('Person required');
      if (!validAmount) throw new Error('Enter a valid amount');
      if (type === 'repayment' && amountNum > currentOutstanding + 0.001) {
        throw new Error(
          `Repayment cannot exceed outstanding (${formatCurrency(currentOutstanding)})`
        );
      }
      const idempotencyKey = `${party._id}-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      return (
        await api.post(`/finance/credit/parties/${party._id}/entries`, {
          type,
          amount: amountNum,
          date: new Date(`${date}T12:00:00`).toISOString(),
          paymentMethod,
          note: note.trim() || null,
          reference: reference.trim() || null,
          idempotencyKey,
        })
      ).data;
    },
    onSuccess: (res) => {
      const totals = res?.data?.totals as
        | {
            outstanding?: number;
            totalCreditAdded?: number;
            totalRepaid?: number;
            totalTransactions?: number;
          }
        | undefined;
      const newBal = totals?.outstanding;
      toast.success(
        type === 'disbursement'
          ? `Credit added${newBal != null ? ` · New outstanding ${formatCurrency(newBal)}` : ''}`
          : `Repayment recorded${newBal != null ? ` · New outstanding ${formatCurrency(newBal)}` : ''}`
      );
      void qc.invalidateQueries({ queryKey: ['credit-parties'] });
      void qc.invalidateQueries({ queryKey: ['credit-party'] });
      void qc.invalidateQueries({ queryKey: ['credit-facilities'] });
      void qc.invalidateQueries({ queryKey: ['credit-summary'] });
      void qc.invalidateQueries({ queryKey: ['credit-facility'] });
      if (party?._id) onSaved?.(party._id);
      onClose();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const isRepay = type === 'repayment';
  const quickAmounts =
    isRepay && currentOutstanding > 0
      ? [
          { label: 'Full', value: currentOutstanding },
          { label: 'Half', value: Math.round((currentOutstanding / 2) * 100) / 100 },
          { label: '¼', value: Math.round((currentOutstanding / 4) * 100) / 100 },
        ]
      : [
          { label: '1,000', value: 1000 },
          { label: '5,000', value: 5000 },
          { label: '10,000', value: 10000 },
        ];

  return (
    <Modal
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={isRepay ? 'Record repayment' : 'Add more credit'}
      description={party ? `${party.name} · Person credit account` : undefined}
      size="md"
      preventDismiss={save.isPending}
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending || !validAmount}
            onClick={() => save.mutate()}
            className="gap-1.5"
          >
            {isRepay ? <Landmark className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {save.isPending ? 'Saving…' : isRepay ? 'Record repayment' : 'Add credit'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div
          className={cn(
            'rounded-xl border px-3.5 py-3',
            isRepay ? 'border-slate-200 bg-slate-50' : 'border-teal-200 bg-teal-50'
          )}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                Outstanding now
              </div>
              <div className="mt-0.5 text-xl font-bold tabular-nums">
                {formatCurrency(currentOutstanding)}
              </div>
            </div>
            {validAmount ? (
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                  After this entry
                </div>
                <div
                  className={cn(
                    'mt-0.5 text-xl font-bold tabular-nums',
                    isRepay ? 'text-slate-800' : 'text-teal-800'
                  )}
                >
                  {formatCurrency(previewOutstanding)}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-subtle)] p-1">
          <button
            type="button"
            onClick={() => setMode('disbursement')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition',
              !isRepay
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-[var(--fg-secondary)] hover:bg-white/70 hover:text-[var(--fg)]'
            )}
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Add credit
          </button>
          <button
            type="button"
            onClick={() => setMode('repayment')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition',
              isRepay
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-[var(--fg-secondary)] hover:bg-white/70 hover:text-[var(--fg)]'
            )}
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            Repayment
          </button>
        </div>

        <p className="text-[11px] text-[var(--fg-muted)]">
          {isRepay
            ? `Money received from ${party?.name || 'this person'} — reduces outstanding`
            : `Extra credit for ${party?.name || 'this person'} — increases outstanding`}
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label required>Amount (₹)</Label>
            <Input
              className="mt-1"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              autoFocus
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {quickAmounts.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition',
                    Number(amount) === q.value
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-[var(--border)] text-[var(--fg-secondary)] hover:border-teal-300 hover:text-[var(--fg)]'
                  )}
                  onClick={() => setAmount(String(q.value))}
                >
                  {q.label}
                  {isRepay ? ` · ${formatCurrency(q.value)}` : ''}
                </button>
              ))}
            </div>
            {isRepay && validAmount && amountNum > currentOutstanding + 0.001 ? (
              <p className="mt-1.5 text-[11px] text-rose-600">
                Exceeds outstanding ({formatCurrency(currentOutstanding)})
              </p>
            ) : null}
          </div>
          <div>
            <Label required>Payment date</Label>
            <Input
              className="mt-1"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>

        <div>
          <Label required>Payment method</Label>
          <Select
            className="mt-1"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
          >
            {CREDIT_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label>Payment reference / UTR / cheque no.</Label>
          <Input
            className="mt-1"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="e.g. UPI ref, NEFT UTR, cheque number"
          />
        </div>

        <div>
          <Label>Payment details / description</Label>
          <Textarea
            className="mt-1"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              isRepay
                ? 'Optional note about this repayment…'
                : 'What this extra credit is for…'
            }
          />
        </div>

        {validAmount ? (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 text-center text-xs">
            <div>
              <div className="text-[10px] font-semibold uppercase text-[var(--fg-muted)]">Current</div>
              <div className="mt-0.5 font-bold tabular-nums">{formatCurrency(currentOutstanding)}</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase text-[var(--fg-muted)]">
                {isRepay ? 'Repaying' : 'Adding'}
              </div>
              <div
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  isRepay ? 'text-slate-800' : 'text-teal-800'
                )}
              >
                {isRepay ? '−' : '+'}
                {formatCurrency(amountNum)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase text-[var(--fg-muted)]">
                New balance
              </div>
              <div className="mt-0.5 font-bold tabular-nums text-[var(--brand)]">
                {formatCurrency(previewOutstanding)}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
