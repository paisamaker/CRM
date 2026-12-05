import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  Building2,
  CreditCard,
  ImagePlus,
  QrCode,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label } from '@/components/ui/Input';
import { useAuthStore } from '@/stores/auth';
import { syncFinanceQueries } from '../financeSync';
import { cn, formatCurrency } from '@/lib/utils';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function ForexInrRequestModal({ open, onClose }: Props) {
  const qc = useQueryClient();
  const userName = useAuthStore((s) => s.user?.name) || '';
  const [form, setForm] = useState({
    payeeName: '',
    usdAmount: '',
    exchangeRate: '',
    inrAmount: '',
    purpose: '',
    description: '',
    upiId: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankName: '',
    accountHolderName: '',
    paymentNotes: '',
  });
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [qrPreview, setQrPreview] = useState<string | null>(null);
  const [rateManual, setRateManual] = useState(false);
  const [inrManual, setInrManual] = useState(false);

  const {
    data: rateData,
    isFetching: rateLoading,
    refetch: refetchRate,
  } = useQuery({
    queryKey: ['forex-exchange-rate'],
    queryFn: async () => (await api.get('/finance/forex/exchange-rate')).data.data,
    enabled: open,
    staleTime: 60_000,
  });

  const liveRate = Number(rateData?.rate || 0);

  useEffect(() => {
    if (!open) return;
    setForm({
      payeeName: userName,
      usdAmount: '',
      exchangeRate: '',
      inrAmount: '',
      purpose: '',
      description: '',
      upiId: '',
      bankAccountNumber: '',
      bankIfsc: '',
      bankName: '',
      accountHolderName: userName,
      paymentNotes: '',
    });
    setQrFile(null);
    setQrPreview(null);
    setRateManual(false);
    setInrManual(false);
  }, [open, userName]);

  useEffect(() => {
    if (!open || rateManual || !(liveRate > 0)) return;
    setForm((f) => ({ ...f, exchangeRate: String(liveRate) }));
  }, [open, liveRate, rateManual]);

  // Auto-calc INR when dollars or rate change (unless user typed INR manually)
  useEffect(() => {
    if (!open || inrManual) return;
    const usd = Number(form.usdAmount) || 0;
    const rate = Number(form.exchangeRate) || 0;
    if (usd <= 0 || rate <= 0) return;
    const inr = Math.round(usd * rate * 100) / 100;
    setForm((f) => (f.inrAmount === String(inr) ? f : { ...f, inrAmount: String(inr) }));
  }, [open, inrManual, form.usdAmount, form.exchangeRate]);

  useEffect(() => {
    if (!qrFile) {
      setQrPreview(null);
      return;
    }
    const url = URL.createObjectURL(qrFile);
    setQrPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [qrFile]);

  const usdNum = Number(form.usdAmount) || 0;
  const rateNum = Number(form.exchangeRate) || 0;
  const inrNum = Number(form.inrAmount) || 0;
  const computedInr = useMemo(() => {
    if (usdNum > 0 && rateNum > 0) return Math.round(usdNum * rateNum * 100) / 100;
    return inrNum;
  }, [usdNum, rateNum, inrNum]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('payeeName', form.payeeName.trim());
      fd.append('usdAmount', String(usdNum));
      fd.append('exchangeRate', String(rateNum));
      fd.append('inrAmount', String(inrNum > 0 ? inrNum : computedInr));
      fd.append('purpose', form.purpose.trim());
      if (form.description.trim()) fd.append('description', form.description.trim());
      if (form.upiId.trim()) fd.append('upiId', form.upiId.trim());
      if (form.bankAccountNumber.trim()) fd.append('bankAccountNumber', form.bankAccountNumber.trim());
      if (form.bankIfsc.trim()) fd.append('bankIfsc', form.bankIfsc.trim());
      if (form.bankName.trim()) fd.append('bankName', form.bankName.trim());
      if (form.accountHolderName.trim()) fd.append('accountHolderName', form.accountHolderName.trim());
      if (form.paymentNotes.trim()) fd.append('paymentNotes', form.paymentNotes.trim());
      if (qrFile) fd.append('qrCode', qrFile);
      return (
        await api.post('/finance/forex-inr-requests', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data;
    },
    onSuccess: async () => {
      toast.success('INR request submitted for CEO approval');
      await syncFinanceQueries(qc);
      qc.invalidateQueries({ queryKey: ['forex-inr-requests'] });
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err) || 'Failed to create request');
    },
  });

  const hasBank =
    !!form.bankAccountNumber.trim() ||
    !!form.bankIfsc.trim() ||
    !!form.bankName.trim() ||
    !!form.accountHolderName.trim();
  const hasPaymentDetail =
    !!form.upiId.trim() || !!form.bankAccountNumber.trim() || !!qrFile;

  const canSubmit =
    form.payeeName.trim().length >= 2 &&
    usdNum > 0 &&
    rateNum > 0 &&
    (inrNum > 0 || computedInr > 0) &&
    form.purpose.trim().length >= 2 &&
    hasPaymentDetail;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-[var(--brand-soft)] p-2.5 text-[var(--brand)]">
            <ArrowLeftRight className="h-5 w-5" />
          </div>
          <div>
            <div className="font-semibold text-[var(--fg)]">Request INR from CEO</div>
            <div className="text-xs font-normal text-[var(--fg-secondary)]">
              Send dollars · ask for Indian rupees · CEO approval required
            </div>
          </div>
        </div>
      }
      variant="dialog"
      size="lg"
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-[var(--fg-muted)]">
            {hasPaymentDetail
              ? `Requesting ${formatCurrency(inrNum || computedInr, 'INR')} for ${formatCurrency(usdNum, 'USD')}`
              : 'Add UPI, bank account, or QR code to continue'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={!canSubmit || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Submitting…' : 'Submit for Approval'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 py-1">
        {/* Exchange deal — dollars, rate, INR */}
        <section className="overflow-hidden rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/90 via-white to-white">
          <div className="border-b border-teal-100 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-teal-950">Exchange details</div>
                <p className="mt-0.5 text-[11px] text-teal-800/80">
                  Dollars you will send · live rate · INR you are requesting
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-[11px]"
                disabled={rateLoading}
                onClick={() => {
                  setRateManual(false);
                  setInrManual(false);
                  void refetchRate();
                }}
              >
                <RefreshCw className={cn('h-3 w-3', rateLoading && 'animate-spin')} />
                Live rate
              </Button>
            </div>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Dollars sent (USD $)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.usdAmount}
                onChange={(e) => {
                  setInrManual(false);
                  setForm({ ...form, usdAmount: e.target.value });
                }}
                placeholder="e.g. 500"
              />
              <p className="text-[10px] text-[var(--fg-muted)]">USD you will exchange / send</p>
            </div>
            <div className="space-y-1.5">
              <Label>Exchange rate (1 USD → INR)</Label>
              <Input
                type="number"
                min={0}
                step="0.0001"
                value={form.exchangeRate}
                onChange={(e) => {
                  setRateManual(true);
                  setInrManual(false);
                  setForm({ ...form, exchangeRate: e.target.value });
                }}
                placeholder={liveRate > 0 ? String(liveRate) : 'e.g. 83.50'}
              />
              <p className="text-[10px] text-[var(--fg-muted)]">
                {liveRate > 0
                  ? `Live mid-market ≈ ${liveRate.toFixed(4)}${rateData?.source ? ` (${rateData.source})` : ''}`
                  : 'Enter rate or fetch live'}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Indian rupees requested (₹)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.inrAmount}
                onChange={(e) => {
                  setInrManual(true);
                  setForm({ ...form, inrAmount: e.target.value });
                }}
                placeholder="Auto from USD × rate"
              />
              <p className="text-[10px] text-[var(--fg-muted)]">
                Auto {formatCurrency(computedInr, 'INR')} · edit to override
              </p>
            </div>
          </div>
          {usdNum > 0 && rateNum > 0 ? (
            <div className="border-t border-teal-100 px-4 py-2.5 text-xs font-semibold text-teal-900">
              Deal summary:{' '}
              <span className="tabular-nums">
                {formatCurrency(usdNum, 'USD')} × {rateNum} ={' '}
                {formatCurrency(inrNum || computedInr, 'INR')}
              </span>
            </div>
          ) : null}
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Payee name (INR receiver)</Label>
            <Input
              value={form.payeeName}
              onChange={(e) => setForm({ ...form, payeeName: e.target.value })}
              placeholder="Rahul Sharma"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Purpose</Label>
            <Input
              value={form.purpose}
              onChange={(e) => setForm({ ...form, purpose: e.target.value })}
              placeholder="e.g. USD float settlement / client payout cover"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>
              Description <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
            </Label>
            <Input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Extra context for the CEO"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
          <div className="border-b border-[var(--border)] bg-[linear-gradient(120deg,var(--brand-soft)_0%,transparent_55%)] px-4 py-3">
            <div className="text-sm font-semibold text-[var(--fg)]">Where should CEO send INR?</div>
            <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
              Provide any one: QR code, bank account, or UPI. Same as Payment Requests.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                  qrFile
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                )}
              >
                QR {qrFile ? 'added' : 'optional'}
              </span>
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                  form.bankAccountNumber.trim()
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                )}
              >
                Bank {form.bankAccountNumber.trim() ? 'added' : 'optional'}
              </span>
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                  form.upiId.trim()
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                )}
              >
                UPI optional
              </span>
            </div>
          </div>

          <div className="space-y-4 p-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fg)]">
                <QrCode className="h-3.5 w-3.5 text-[var(--brand)]" />
                QR code
                <span className="font-normal text-[var(--fg-muted)]">· optional</span>
              </div>
              {qrPreview ? (
                <div className="flex flex-wrap items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="relative">
                    <img
                      src={qrPreview}
                      alt="QR preview"
                      className="h-36 w-36 rounded-lg border border-[var(--border)] bg-white object-cover"
                    />
                    <button
                      type="button"
                      className="absolute -right-2 -top-2 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] p-1 shadow-sm hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => setQrFile(null)}
                      title="Remove QR"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1 pt-1">
                    <div className="text-xs font-semibold text-[var(--fg)]">QR attached</div>
                    <div className="truncate text-[11px] text-[var(--fg-muted)]">{qrFile?.name}</div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] font-semibold text-[var(--brand)] hover:underline">
                      <Upload className="h-3 w-3" />
                      Replace image
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => setQrFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <label
                  className={cn(
                    'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition',
                    'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--brand)]/50 hover:bg-[var(--brand-soft)]/40'
                  )}
                >
                  <div className="rounded-full bg-[var(--brand-soft)] p-2.5 text-[var(--brand)]">
                    <ImagePlus className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[var(--fg)]">Upload payee QR code</div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      JPG, PNG or WebP · skip if using bank / UPI only
                    </div>
                  </div>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => setQrFile(e.target.files?.[0] || null)}
                  />
                </label>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fg)]">
                <Building2 className="h-3.5 w-3.5 text-[var(--brand)]" />
                Bank account
                <span className="font-normal text-[var(--fg-muted)]">· optional</span>
                {hasBank && !form.bankAccountNumber.trim() ? (
                  <span className="font-normal text-amber-700">· add account number</span>
                ) : null}
              </div>
              <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Account number</Label>
                  <Input
                    value={form.bankAccountNumber}
                    onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
                    placeholder="e.g. 123456789012"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>IFSC</Label>
                  <Input
                    value={form.bankIfsc}
                    onChange={(e) =>
                      setForm({ ...form, bankIfsc: e.target.value.toUpperCase() })
                    }
                    placeholder="HDFC0001234"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Bank name</Label>
                  <Input
                    value={form.bankName}
                    onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                    placeholder="HDFC Bank"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Account holder</Label>
                  <Input
                    value={form.accountHolderName}
                    onChange={(e) => setForm({ ...form, accountHolderName: e.target.value })}
                    placeholder="Name on the account"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fg)]">
                <CreditCard className="h-3.5 w-3.5 text-[var(--brand)]" />
                UPI ID
                <span className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--fg-muted)]">
                  Optional
                </span>
              </div>
              <Input
                value={form.upiId}
                onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                placeholder="name@upi — leave blank if not needed"
              />
            </div>

            <div className="space-y-1.5">
              <Label>
                Payment notes <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
              </Label>
              <Input
                value={form.paymentNotes}
                onChange={(e) => setForm({ ...form, paymentNotes: e.target.value })}
                placeholder="Any extra instructions for the CEO"
              />
            </div>

            {!hasPaymentDetail ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Add at least one payment method: QR image, bank account number, or UPI ID.
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </Modal>
  );
}
