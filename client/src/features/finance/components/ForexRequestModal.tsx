import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CalendarDays,
  DollarSign,
  FileUp,
  ImagePlus,
  Loader2,
  Paperclip,
  RefreshCw,
  UserRound,
  X,
} from 'lucide-react';
import { api, getErrorMessage } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select, Textarea } from '@/components/ui/Input';
import { syncFinanceQueries } from '../financeSync';
import { refId, type ForexRequestItem } from '../forexTypes';

type Props = {
  open: boolean;
  onClose: () => void;
  /** When set, modal edits this request instead of creating */
  editItem?: ForexRequestItem | null;
};

type ForexEmployee = {
  _id: string;
  name: string;
  email: string;
  designation?: string;
};

/** Plain decimal typing only — no spinner arrows / mouse-wheel amount changes. */
function sanitizeDecimal(raw: string) {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const [whole, ...rest] = cleaned.split('.');
  return rest.length ? `${whole}.${rest.join('').replace(/\./g, '')}` : whole;
}

function usdFromInr(inr: number, rate: number) {
  if (!(inr > 0) || !(rate > 0)) return '';
  return String(Math.round((inr / rate) * 100) / 100);
}

function inrFromUsd(usd: number, rate: number) {
  if (!(usd > 0) || !(rate > 0)) return '';
  return String(Math.round(usd * rate * 100) / 100);
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
      <div className="border-b border-[var(--border)] bg-[linear-gradient(120deg,var(--brand-soft)_0%,transparent_60%)] px-4 py-2.5">
        <div className="text-sm font-semibold text-[var(--fg)]">{title}</div>
        {hint ? <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">{hint}</p> : null}
      </div>
      <div className="space-y-3 p-4">{children}</div>
    </section>
  );
}

function FileDrop({
  label,
  hint,
  file,
  files,
  multiple,
  accept = 'image/*,application/pdf',
  onPick,
  onClear,
  icon: Icon = FileUp,
}: {
  label: string;
  hint?: string;
  file?: File | null;
  files?: FileList | null;
  multiple?: boolean;
  accept?: string;
  onPick: (list: FileList | null) => void;
  onClear: () => void;
  icon?: typeof FileUp;
}) {
  const names = file
    ? [file.name]
    : files
      ? Array.from(files).map((f) => f.name)
      : [];

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {names.length ? (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-emerald-800">
              {names.length} file{names.length > 1 ? 's' : ''} selected
            </div>
            <div className="truncate text-[11px] text-emerald-700/90">{names.join(', ')}</div>
          </div>
          <button
            type="button"
            className="rounded-full border border-emerald-200 bg-white p-1 text-emerald-700 hover:bg-rose-50 hover:text-rose-600"
            onClick={onClear}
            aria-label="Remove file"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] px-3 py-5 text-center transition hover:border-[var(--brand)]/40 hover:bg-[var(--brand-soft)]/40">
          <Icon className="h-5 w-5 text-[var(--brand)]" />
          <span className="text-xs font-medium text-[var(--fg)]">Choose file{multiple ? 's' : ''}</span>
          {hint ? <span className="text-[10px] text-[var(--fg-muted)]">{hint}</span> : null}
          <input
            type="file"
            className="hidden"
            accept={accept}
            multiple={multiple}
            onChange={(e) => onPick(e.target.files)}
          />
        </label>
      )}
    </div>
  );
}

export function ForexRequestModal({ open, onClose, editItem = null }: Props) {
  const qc = useQueryClient();
  const isEdit = Boolean(editItem?._id);
  const [form, setForm] = useState({
    requestDate: new Date().toISOString().slice(0, 10),
    requestedUsdAmount: '',
    inrAmountSent: '',
    exchangeRate: '',
    forexProvider: '',
    paymentMethod: 'Bank Transfer',
    inrPaymentReference: '',
    paymentPurpose: '',
    dueDate: '',
    description: '',
    assignedTo: '',
  });
  const [inrShot, setInrShot] = useState<File | null>(null);
  const [attachments, setAttachments] = useState<FileList | null>(null);
  /** When INR drives the form, USD auto-fills from INR ÷ rate */
  const [amountDriver, setAmountDriver] = useState<'inr' | 'usd' | null>(null);
  const [liveRateMeta, setLiveRateMeta] = useState<{
    rate: number;
    fetchedAt: string;
    source: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editItem) {
      setForm({
        requestDate: editItem.requestDate
          ? String(editItem.requestDate).slice(0, 10)
          : new Date().toISOString().slice(0, 10),
        requestedUsdAmount:
          editItem.requestedUsdAmount != null ? String(editItem.requestedUsdAmount) : '',
        inrAmountSent: editItem.inrAmountSent != null ? String(editItem.inrAmountSent) : '',
        exchangeRate: editItem.exchangeRate != null ? String(editItem.exchangeRate) : '',
        forexProvider: editItem.forexProvider || '',
        paymentMethod: editItem.paymentMethod || 'Bank Transfer',
        inrPaymentReference: editItem.inrPaymentReference || '',
        paymentPurpose: editItem.paymentPurpose || '',
        dueDate: editItem.dueDate ? String(editItem.dueDate).slice(0, 10) : '',
        description: editItem.description || '',
        assignedTo: refId(editItem.assignedTo),
      });
    } else {
      setForm({
        requestDate: new Date().toISOString().slice(0, 10),
        requestedUsdAmount: '',
        inrAmountSent: '',
        exchangeRate: '',
        forexProvider: '',
        paymentMethod: 'Bank Transfer',
        inrPaymentReference: '',
        paymentPurpose: '',
        dueDate: '',
        description: '',
        assignedTo: '',
      });
    }
    setInrShot(null);
    setAttachments(null);
    setAmountDriver(null);
    setLiveRateMeta(null);
  }, [open, editItem]);

  const fetchLiveRate = useMutation({
    mutationFn: async () =>
      (await api.get('/finance/forex/exchange-rate')).data.data as {
        rate: number;
        fetchedAt: string;
        source: string;
        base: string;
        quote: string;
      },
    onSuccess: (data) => {
      const rate = Number(data.rate);
      if (!(rate > 0)) {
        toast.error('Invalid rate received');
        return;
      }
      let driver: 'inr' | 'usd' | null = null;
      setForm((f) => {
        const next = { ...f, exchangeRate: String(Math.round(rate * 10000) / 10000) };
        const inrAmt = Number(f.inrAmountSent) || 0;
        const usdAmt = Number(f.requestedUsdAmount) || 0;
        if (inrAmt > 0) {
          next.requestedUsdAmount = usdFromInr(inrAmt, rate);
          driver = 'inr';
        } else if (usdAmt > 0) {
          next.inrAmountSent = inrFromUsd(usdAmt, rate);
          driver = 'usd';
        }
        return next;
      });
      if (driver) setAmountDriver(driver);
      setLiveRateMeta({
        rate,
        fetchedAt: data.fetchedAt,
        source: data.source,
      });
      toast.success(`Online rate: 1 USD = ₹${rate.toFixed(4)}`);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const { data: employees = [], isLoading: loadingEmployees } = useQuery({
    queryKey: ['forex-employees'],
    queryFn: async () =>
      (await api.get('/finance/forex/employees')).data.data as ForexEmployee[],
    enabled: open,
  });

  const usd = Number(form.requestedUsdAmount) || 0;
  const inr = Number(form.inrAmountSent) || 0;
  const rate = Number(form.exchangeRate) || 0;

  function applyInrChange(raw: string) {
    const nextInr = sanitizeDecimal(raw);
    setAmountDriver('inr');
    setForm((f) => {
      const r = Number(f.exchangeRate) || 0;
      const inrAmt = Number(nextInr) || 0;
      return {
        ...f,
        inrAmountSent: nextInr,
        requestedUsdAmount: r > 0 && inrAmt > 0 ? usdFromInr(inrAmt, r) : f.requestedUsdAmount,
      };
    });
  }

  function applyRateChange(raw: string) {
    const nextRate = sanitizeDecimal(raw);
    setForm((f) => {
      const r = Number(nextRate) || 0;
      const inrAmt = Number(f.inrAmountSent) || 0;
      const usdAmt = Number(f.requestedUsdAmount) || 0;
      const next = { ...f, exchangeRate: nextRate };
      if (!(r > 0)) return next;
      if (amountDriver === 'inr' || (inrAmt > 0 && amountDriver !== 'usd')) {
        next.requestedUsdAmount = usdFromInr(inrAmt, r);
      } else if (usdAmt > 0) {
        next.inrAmountSent = inrFromUsd(usdAmt, r);
      }
      return next;
    });
  }

  function applyUsdChange(raw: string) {
    const nextUsd = sanitizeDecimal(raw);
    setAmountDriver('usd');
    setForm((f) => {
      const r = Number(f.exchangeRate) || 0;
      const usdAmt = Number(nextUsd) || 0;
      return {
        ...f,
        requestedUsdAmount: nextUsd,
        inrAmountSent: r > 0 && usdAmt > 0 ? inrFromUsd(usdAmt, r) : f.inrAmountSent,
      };
    });
  }

  const selectedEmployee = employees.find((e) => e._id === form.assignedTo);

  const save = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (k === 'assignedTo') {
          if (isEdit && !String(v || '').trim()) fd.append('clearAssignee', 'true');
          else if (String(v || '').trim()) fd.append(k, String(v));
          return;
        }
        if (v !== undefined && v !== null && String(v).trim() !== '') fd.append(k, String(v));
      });
      if (inrShot) fd.append('inrPaymentScreenshot', inrShot);
      if (attachments) {
        Array.from(attachments).forEach((f) => fd.append('attachments', f));
      }
      if (isEdit && editItem) {
        return (
          await api.patch(`/finance/forex/${editItem._id}`, fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
        ).data.data;
      }
      return (
        await api.post('/finance/forex', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data.data;
    },
    onSuccess: async (data) => {
      toast.success(isEdit ? `Updated ${data.transactionId}` : `Created ${data.transactionId}`);
      await syncFinanceQueries(qc);
      qc.invalidateQueries({ queryKey: ['forex-requests'] });
      if (isEdit && editItem) {
        qc.invalidateQueries({ queryKey: ['forex-request', editItem._id] });
      }
      onClose();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      variant="dialog"
      title={
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-[var(--brand-soft)] p-2.5 text-[var(--brand)]">
            <DollarSign className="h-5 w-5" />
          </div>
          <div>
            <div className="font-semibold text-[var(--fg)]">
              {isEdit ? `Edit ${editItem?.transactionId || 'Forex Request'}` : 'Create Forex Request'}
            </div>
            <div className="text-xs font-normal text-[var(--fg-secondary)]">
              {isEdit
                ? 'Update amounts, provider, purpose, or FOREX assignee'
                : 'USD request · auto ID (FX-0001…) · assign one FOREX employee'}
            </div>
          </div>
        </div>
      }
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-[var(--fg-muted)]">
            All fields optional ·{' '}
            {usd > 0 ? formatCurrency(usd, 'USD') : 'No USD set'}
            {selectedEmployee ? ` → ${selectedEmployee.name}` : ' · unassigned'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending
                ? isEdit
                  ? 'Saving…'
                  : 'Submitting…'
                : isEdit
                  ? 'Save changes'
                  : 'Submit request'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 py-1">
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-teal-200/70 bg-teal-50/50 px-3 py-2.5 sm:grid-cols-4">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wide text-teal-800/70">
              Requested USD
            </div>
            <div className="text-sm font-bold text-teal-950">
              {usd > 0 ? formatCurrency(usd, 'USD') : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wide text-teal-800/70">
              INR sent
            </div>
            <div className="text-sm font-bold text-teal-950">
              {inr > 0 ? formatCurrency(inr, 'INR') : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wide text-teal-800/70">
              Rate
            </div>
            <div className="text-sm font-bold text-teal-950">
              {Number(form.exchangeRate) > 0 ? Number(form.exchangeRate).toFixed(4) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wide text-teal-800/70">
              Assignee
            </div>
            <div className="truncate text-sm font-bold text-teal-950">
              {selectedEmployee?.name || 'Not set'}
            </div>
          </div>
        </div>

        <Section title="Request details" hint="Dates and what this dollar payment is for">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                Request date
              </Label>
              <Input
                type="date"
                value={form.requestDate}
                onChange={(e) => setForm({ ...form, requestDate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Due date</Label>
              <Input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Payment purpose</Label>
              <Input
                value={form.paymentPurpose}
                onChange={(e) => setForm({ ...form, paymentPurpose: e.target.value })}
                placeholder="e.g. Client payout, ad spend, vendor settlement"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Comments / description</Label>
              <Textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Optional context for the Forex employee"
              />
            </div>
          </div>
        </Section>

        <Section
          title="Amounts & rate"
          hint="Enter INR + rate to auto-fill USD (USD = INR ÷ rate). Editing USD updates INR."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>INR amount sent</Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[var(--fg-muted)]">
                  ₹
                </span>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  className="pl-7"
                  value={form.inrAmountSent}
                  onChange={(e) => applyInrChange(e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                  placeholder="415000"
                />
              </div>
              <p className="text-[10px] text-[var(--fg-muted)]">Drives USD when rate is set</p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>Exchange rate</Label>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60"
                  disabled={fetchLiveRate.isPending}
                  onClick={() => fetchLiveRate.mutate()}
                >
                  {fetchLiveRate.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {fetchLiveRate.isPending ? 'Fetching…' : 'Fetch online rate'}
                </button>
              </div>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.exchangeRate}
                onChange={(e) => applyRateChange(e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="e.g. 92.36"
              />
              {liveRateMeta ? (
                <p className="text-[10px] text-teal-800">
                  Online 1 USD = ₹{liveRateMeta.rate.toFixed(4)} · {liveRateMeta.source} ·{' '}
                  {new Date(liveRateMeta.fetchedAt).toLocaleString()}
                </p>
              ) : (
                <p className="text-[10px] text-[var(--fg-muted)]">
                  Pulls current mid-market USD→INR from live online feeds
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Requested USD {amountDriver === 'inr' && rate > 0 ? '(auto)' : ''}</Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[var(--fg-muted)]">
                  $
                </span>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  className="pl-7"
                  value={form.requestedUsdAmount}
                  onChange={(e) => applyUsdChange(e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                  placeholder="5000.00"
                />
              </div>
              {inr > 0 && rate > 0 ? (
                <p className="text-[10px] text-teal-800">
                  ₹{inr.toLocaleString('en-IN')} ÷ {rate} = ${usdFromInr(inr, rate)}
                </p>
              ) : (
                <p className="text-[10px] text-[var(--fg-muted)]">Auto from INR ÷ rate</p>
              )}
            </div>
          </div>
        </Section>

        <Section title="INR payment details" hint="How the rupee side was paid to the Forex partner">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Forex provider</Label>
              <Input
                value={form.forexProvider}
                onChange={(e) => setForm({ ...form, forexProvider: e.target.value })}
                placeholder="Provider / partner name"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Payment method</Label>
              <Select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
              >
                <option>Bank Transfer</option>
                <option>UPI</option>
                <option>Cash</option>
                <option>Cheque</option>
                <option>Other</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>INR payment reference</Label>
              <Input
                value={form.inrPaymentReference}
                onChange={(e) => setForm({ ...form, inrPaymentReference: e.target.value })}
                placeholder="UTR / UPI ref / cheque no."
              />
            </div>
          </div>
        </Section>

        <Section
          title="Assign Forex employee"
          hint="Only active users with designation FOREX appear here"
        >
          <div className="space-y-1.5">
            <Label className="inline-flex items-center gap-1.5">
              <UserRound className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              Assignee
            </Label>
            <Select
              value={form.assignedTo}
              onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
            >
              <option value="">Select FOREX employee…</option>
              {employees.map((e) => (
                <option key={e._id} value={e._id}>
                  {e.name} · {e.email}
                </option>
              ))}
            </Select>
            {selectedEmployee ? (
              <div className="mt-1 inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-900">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                  {selectedEmployee.name.slice(0, 1).toUpperCase()}
                </span>
                {selectedEmployee.name}
                <span className="text-teal-700/70">{selectedEmployee.email}</span>
              </div>
            ) : null}
            {!loadingEmployees && employees.length === 0 ? (
              <p className="text-[11px] text-rose-600">
                No active FOREX designation users. Add one under Team & Roles first.
              </p>
            ) : null}
          </div>
        </Section>

        <Section title="Proofs & attachments" hint="PNG, JPG, or PDF">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FileDrop
              label="INR payment screenshot / receipt"
              hint="Optional but recommended"
              icon={ImagePlus}
              file={inrShot}
              onPick={(list) => setInrShot(list?.[0] || null)}
              onClear={() => setInrShot(null)}
            />
            <FileDrop
              label="Additional attachments"
              hint="Up to 8 files"
              icon={Paperclip}
              multiple
              files={attachments}
              onPick={(list) => setAttachments(list)}
              onClear={() => setAttachments(null)}
            />
          </div>
        </Section>
      </div>
    </Modal>
  );
}
