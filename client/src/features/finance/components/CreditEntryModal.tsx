import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowDownLeft,
  ArrowUpRight,
  HandCoins,
  Landmark,
  Plus,
} from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select, Textarea } from '@/components/ui/Input';
import { cn, formatCurrency } from '@/lib/utils';
import type { CreditEntryType, CreditFacilityItem } from './creditTypes';
import { ENTRY_TYPE_LABELS } from './creditTypes';
import { CREDIT_PAYMENT_METHODS, isBeansCreditMethod } from './paymentMethods';

interface Props {
  open: boolean;
  onClose: () => void;
  facility: CreditFacilityItem | null;
  defaultType?: CreditEntryType;
}

type PrimaryMode = 'disbursement' | 'repayment';

const ADVANCED_TYPES: CreditEntryType[] = ['interest', 'fee', 'adjustment'];

function todayInput() {
  return new Date().toISOString().slice(0, 10);
}

function isPrimaryType(t: CreditEntryType): t is PrimaryMode {
  return t === 'disbursement' || t === 'repayment';
}

export function CreditEntryModal({ open, onClose, facility, defaultType = 'repayment' }: Props) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    type: (isPrimaryType(defaultType) ? defaultType : 'repayment') as CreditEntryType,
    amount: '',
    adjustmentDirection: 'increase' as 'increase' | 'decrease',
    date: todayInput(),
    paymentMethod: 'Bank Transfer',
    note: '',
    reference: '',
  });
  const [showAdvanced, setShowAdvanced] = useState(!isPrimaryType(defaultType));

  useEffect(() => {
    if (!open || !facility) return;
    const type = defaultType;
    const advanced = !isPrimaryType(type);
    setShowAdvanced(advanced);
    setForm({
      type,
      amount: type === 'repayment' ? String(facility.outstandingBalance || '') : '',
      adjustmentDirection: 'increase',
      date: todayInput(),
      paymentMethod: facility.paymentMethod || 'Bank Transfer',
      note: '',
      reference: '',
    });
  }, [open, facility, defaultType]);

  const currentOutstanding = Number(facility?.outstandingBalance || 0);
  const amountNum = Number(form.amount);
  const validAmount = Number.isFinite(amountNum) && amountNum > 0;

  const balanceEffect = useMemo(() => {
    if (!validAmount) return { delta: 0, next: currentOutstanding, label: '' as string };
    const t = form.type;
    if (t === 'repayment' || (t === 'adjustment' && form.adjustmentDirection === 'decrease')) {
      return {
        delta: -amountNum,
        next: Math.max(0, currentOutstanding - amountNum),
        label: 'Repaying',
      };
    }
    if (
      t === 'disbursement' ||
      t === 'interest' ||
      t === 'fee' ||
      (t === 'adjustment' && form.adjustmentDirection === 'increase')
    ) {
      return {
        delta: amountNum,
        next: currentOutstanding + amountNum,
        label: t === 'disbursement' ? 'Adding' : 'Increasing',
      };
    }
    return { delta: 0, next: currentOutstanding, label: '' };
  }, [validAmount, amountNum, form.type, form.adjustmentDirection, currentOutstanding]);

  const setPrimaryMode = (mode: PrimaryMode) => {
    setShowAdvanced(false);
    setForm((f) => ({
      ...f,
      type: mode,
      amount:
        mode === 'repayment' && facility
          ? String(facility.outstandingBalance || '')
          : mode === 'disbursement'
            ? ''
            : f.amount,
    }));
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!facility) throw new Error('Facility required');
      if (!validAmount) throw new Error('Enter a valid amount');
      if (form.type === 'repayment' && amountNum > currentOutstanding + 0.001) {
        throw new Error(
          `Repayment cannot exceed outstanding (${formatCurrency(currentOutstanding)})`
        );
      }
      return (
        await api.post(`/finance/credit/facilities/${facility._id}/entries`, {
          type: form.type,
          amount: amountNum,
          adjustmentDirection: form.type === 'adjustment' ? form.adjustmentDirection : undefined,
          date: form.date,
          paymentMethod: form.paymentMethod || null,
          note: form.note || null,
          reference: form.reference || null,
        })
      ).data;
    },
    onSuccess: () => {
      const msg =
        form.type === 'repayment'
          ? `Repayment recorded · New outstanding ${formatCurrency(balanceEffect.next)}`
          : form.type === 'disbursement'
            ? `Credit added · New outstanding ${formatCurrency(balanceEffect.next)}`
            : 'Credit entry recorded';
      toast.success(msg);
      qc.invalidateQueries({ queryKey: ['credit-facilities'] });
      qc.invalidateQueries({ queryKey: ['credit-summary'] });
      qc.invalidateQueries({ queryKey: ['credit-facility', facility?._id] });
      qc.invalidateQueries({ queryKey: ['credit-parties'] });
      qc.invalidateQueries({ queryKey: ['credit-party'] });
      onClose();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (!facility) return null;

  const isRepay = form.type === 'repayment';
  const isAddCredit = form.type === 'disbursement';
  const title = showAdvanced
    ? 'Add credit transaction'
    : isRepay
      ? 'Record repayment'
      : 'Add more credit';
  const ctaLabel = save.isPending
    ? 'Saving…'
    : showAdvanced
      ? 'Post entry'
      : isRepay
        ? 'Record repayment'
        : 'Add credit';

  const quickAmounts =
    isRepay && currentOutstanding > 0
      ? [
          { label: 'Full', value: currentOutstanding },
          { label: 'Half', value: Math.round((currentOutstanding / 2) * 100) / 100 },
          {
            label: '¼',
            value: Math.round((currentOutstanding / 4) * 100) / 100,
          },
        ]
      : isAddCredit
        ? [
            { label: '1,000', value: 1000 },
            { label: '5,000', value: 5000 },
            { label: '10,000', value: 10000 },
          ]
        : [];

  return (
    <Modal
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={title}
      description={`${facility.title} · ${facility.partyName}`}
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
            {isRepay && !showAdvanced ? (
              <Landmark className="h-3.5 w-3.5" />
            ) : isAddCredit && !showAdvanced ? (
              <Plus className="h-3.5 w-3.5" />
            ) : (
              <HandCoins className="h-3.5 w-3.5" />
            )}
            {ctaLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {/* Balance strip */}
        <div
          className={cn(
            'rounded-xl border px-3.5 py-3',
            isRepay && !showAdvanced
              ? 'border-slate-200 bg-slate-50'
              : 'border-teal-200 bg-teal-50'
          )}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                Outstanding now
              </div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-[var(--fg)]">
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
                    balanceEffect.delta >= 0 ? 'text-teal-800' : 'text-slate-800'
                  )}
                >
                  {formatCurrency(balanceEffect.next)}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Mode switch */}
        {!showAdvanced ? (
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-subtle)] p-1">
            <button
              type="button"
              onClick={() => setPrimaryMode('disbursement')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition',
                isAddCredit
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-[var(--fg-secondary)] hover:bg-white/70 hover:text-[var(--fg)]'
              )}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Add credit
            </button>
            <button
              type="button"
              onClick={() => setPrimaryMode('repayment')}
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
        ) : (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <Label>Entry type</Label>
              <button
                type="button"
                className="text-[11px] font-medium text-teal-800 hover:underline"
                onClick={() => setPrimaryMode('repayment')}
              >
                Back to Add credit / Repayment
              </button>
            </div>
            <Select
              value={form.type}
              onChange={(e) =>
                setForm((f) => ({ ...f, type: e.target.value as CreditEntryType }))
              }
            >
              {(Object.keys(ENTRY_TYPE_LABELS) as CreditEntryType[])
                .filter((t) => t !== 'reversal')
                .map((t) => (
                  <option key={t} value={t}>
                    {ENTRY_TYPE_LABELS[t]}
                  </option>
                ))}
            </Select>
          </div>
        )}

        <p className="text-[11px] text-[var(--fg-muted)]">
          {showAdvanced
            ? form.type === 'adjustment'
              ? 'Manual balance correction for this facility'
              : `${ENTRY_TYPE_LABELS[form.type]} · posts to this facility only`
            : isRepay
              ? 'Money received against this facility — reduces outstanding'
              : 'Extra credit issued on this facility — increases outstanding'}
        </p>

        {form.type === 'adjustment' && showAdvanced ? (
          <div>
            <Label>Adjustment direction</Label>
            <Select
              className="mt-1"
              value={form.adjustmentDirection}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  adjustmentDirection: e.target.value as 'increase' | 'decrease',
                }))
              }
            >
              <option value="increase">Increase outstanding</option>
              <option value="decrease">Decrease outstanding</option>
            </Select>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label required>Amount (₹)</Label>
            <Input
              className="mt-1"
              type="number"
              min={0.01}
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="0.00"
              autoFocus
            />
            {quickAmounts.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {quickAmounts.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    className={cn(
                      'rounded-md border px-2 py-1 text-[11px] font-medium transition',
                      Number(form.amount) === q.value
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-[var(--border)] text-[var(--fg-secondary)] hover:border-teal-300 hover:text-[var(--fg)]'
                    )}
                    onClick={() => setForm((f) => ({ ...f, amount: String(q.value) }))}
                  >
                    {q.label}
                    {isRepay ? ` · ${formatCurrency(q.value)}` : ''}
                  </button>
                ))}
              </div>
            ) : null}
            {isRepay && validAmount && amountNum > currentOutstanding + 0.001 ? (
              <p className="mt-1.5 text-[11px] text-rose-600">
                Exceeds outstanding ({formatCurrency(currentOutstanding)})
              </p>
            ) : null}
          </div>
          <div>
            <Label required>Date</Label>
            <Input
              className="mt-1"
              type="date"
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            />
          </div>
        </div>

        <div>
          <Label>Payment method</Label>
          <Select
            className="mt-1"
            value={form.paymentMethod}
            onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
          >
            {CREDIT_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
          {isBeansCreditMethod(form.paymentMethod) ? (
            <p className="mt-1.5 text-[11px] text-teal-800">
              Beans Credit posts against this facility’s linked person
              {facility.partyName ? ` (${facility.partyName})` : ''}.
            </p>
          ) : null}
        </div>

        <div>
          <Label>Reference / UTR / cheque no.</Label>
          <Input
            className="mt-1"
            value={form.reference}
            onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
            placeholder="e.g. UPI ref, NEFT UTR, cheque number"
          />
        </div>

        <div>
          <Label>Note</Label>
          <Textarea
            className="mt-1 min-h-16"
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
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
                {balanceEffect.label || 'Change'}
              </div>
              <div
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  balanceEffect.delta >= 0 ? 'text-teal-800' : 'text-slate-800'
                )}
              >
                {balanceEffect.delta >= 0 ? '+' : '−'}
                {formatCurrency(Math.abs(balanceEffect.delta))}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase text-[var(--fg-muted)]">
                New balance
              </div>
              <div className="mt-0.5 font-bold tabular-nums text-[var(--brand)]">
                {formatCurrency(balanceEffect.next)}
              </div>
            </div>
          </div>
        ) : null}

        {!showAdvanced ? (
          <button
            type="button"
            className="text-[11px] font-medium text-[var(--fg-muted)] hover:text-teal-800 hover:underline"
            onClick={() => {
              setShowAdvanced(true);
              setForm((f) => ({
                ...f,
                type: ADVANCED_TYPES.includes(f.type) ? f.type : 'interest',
              }));
            }}
          >
            Need interest, fee, or adjustment?
          </button>
        ) : null}
      </div>
    </Modal>
  );
}
