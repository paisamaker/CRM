import { api } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';
import { ENTRY_TYPE_LABELS, type CreditEntryItem, type CreditFacilityItem } from './creditTypes';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function entryKind(e: CreditEntryItem): 'credit' | 'repayment' | 'other' {
  if (
    e.type === 'disbursement' ||
    e.type === 'interest' ||
    e.type === 'fee' ||
    (e.type === 'adjustment' && e.adjustmentDirection === 'increase') ||
    (e.type === 'reversal' && e.adjustmentDirection === 'increase')
  ) {
    return 'credit';
  }
  if (
    e.type === 'repayment' ||
    (e.type === 'adjustment' && e.adjustmentDirection === 'decrease') ||
    (e.type === 'reversal' && e.adjustmentDirection !== 'increase')
  ) {
    return 'repayment';
  }
  return 'other';
}

export async function fetchFacilityStatement(facilityId: string) {
  const res = await api.get(`/finance/credit/facilities/${facilityId}`);
  return res.data.data as {
    facility: CreditFacilityItem;
    entries: CreditEntryItem[];
  };
}

function safeFileName(name: string) {
  return (
    name
      .trim()
      .replace(/[^\w\-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60) || 'facility'
  );
}

function statementBaseName(facility: CreditFacilityItem) {
  const date = new Date().toISOString().slice(0, 10);
  const label = facility.title || facility.partyName || `CR-${facility.facilityNumber}`;
  return `Facility_Statement_${safeFileName(label)}_${date}`;
}

function buildSlipHtml(
  facility: CreditFacilityItem,
  entries: CreditEntryItem[],
  documentTitle: string
): string {
  const generatedAt = formatDateTime(new Date().toISOString());
  const kindLabel = facility.kind === 'loan' ? 'Loan' : 'Credit';
  const directionLabel = facility.direction === 'lent' ? 'Lent' : 'Borrowed';
  const rows = [...entries]
    .sort((a, b) => {
      const da = new Date(a.date).getTime();
      const db = new Date(b.date).getTime();
      if (da !== db) return da - db;
      return (a.entryNumber || 0) - (b.entryNumber || 0);
    })
    .map((e) => {
      const kind = entryKind(e);
      const createdBy = typeof e.createdBy === 'object' ? e.createdBy?.name || '' : '';
      return `
        <tr>
          <td>${esc(e.entryNumber)}</td>
          <td>${esc(formatDate(e.date))}</td>
          <td>${esc(ENTRY_TYPE_LABELS[e.type] || e.type)}</td>
          <td>${esc(e.paymentMethod || '—')}</td>
          <td>${esc(e.reference || '—')}</td>
          <td>${esc(e.note || '—')}</td>
          <td class="num">${kind === 'credit' ? esc(formatCurrency(e.amount)) : '—'}</td>
          <td class="num">${kind === 'repayment' ? esc(formatCurrency(e.amount)) : '—'}</td>
          <td class="num"><strong>${esc(formatCurrency(e.balanceAfter))}</strong></td>
          <td>${esc(createdBy || '—')}<div class="muted">${esc(e.createdAt ? formatDateTime(e.createdAt) : '')}</div></td>
          <td class="mono">${esc(e._id)}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(documentTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111827; margin: 0; padding: 24px; background: #fff; }
    .header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #0f766e; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-size: 20px; font-weight: 800; color: #0f766e; letter-spacing: -0.02em; }
    .sub { font-size: 12px; color: #6b7280; margin-top: 4px; }
    .title { font-size: 16px; font-weight: 700; text-align: right; }
    .meta { font-size: 11px; color: #6b7280; text-align: right; margin-top: 4px; }
    .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .card { border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px; background: #f8fafc; }
    .card .label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.04em; }
    .card .value { font-size: 18px; font-weight: 800; margin-top: 4px; color: #0f172a; }
    h2 { font-size: 13px; margin: 0 0 10px; color: #334155; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th { text-align: left; background: #f1f5f9; color: #64748b; font-size: 10px; text-transform: uppercase; letter-spacing: 0.03em; padding: 8px 6px; border-bottom: 1px solid #e2e8f0; }
    td { padding: 8px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    td.mono { font-family: ui-monospace, Consolas, monospace; font-size: 9px; color: #64748b; word-break: break-all; max-width: 120px; }
    .muted { color: #94a3b8; font-size: 10px; margin-top: 2px; }
    .footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; gap: 12px; }
    .note { margin-top: 14px; font-size: 11px; color: #64748b; }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
      .card { break-inside: avoid; }
      tr { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">STAR MEDIA</div>
      <div class="sub">Credit &amp; Loans · Facility statement</div>
    </div>
    <div>
      <div class="title">Transaction slip</div>
      <div class="meta">Generated ${esc(generatedAt)}</div>
    </div>
  </div>

  <div class="cards">
    <div class="card">
      <div class="label">Facility</div>
      <div class="value" style="font-size:15px">${esc(facility.title)}</div>
      <div class="muted">CR-${esc(facility.facilityNumber)} · ${esc(kindLabel)} · ${esc(directionLabel)}</div>
    </div>
    <div class="card">
      <div class="label">Party</div>
      <div class="value" style="font-size:16px">${esc(facility.partyName)}</div>
    </div>
    <div class="card">
      <div class="label">Outstanding</div>
      <div class="value">${esc(formatCurrency(facility.outstandingBalance || 0))}</div>
    </div>
    <div class="card">
      <div class="label">Principal</div>
      <div class="value">${esc(formatCurrency(facility.principalAmount || 0))}</div>
    </div>
  </div>

  <h2>All transactions (${entries.length})</h2>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Date</th>
        <th>Type</th>
        <th>Payment method</th>
        <th>Reference / UTR</th>
        <th>Description</th>
        <th style="text-align:right">Credit</th>
        <th style="text-align:right">Repayment</th>
        <th style="text-align:right">Balance after</th>
        <th>Created by</th>
        <th>Transaction ID</th>
      </tr>
    </thead>
    <tbody>
      ${rows || `<tr><td colspan="11">No transactions</td></tr>`}
    </tbody>
  </table>

  <p class="note">
    This statement lists every credit and repayment for facility
    <strong>${esc(facility.title)}</strong> (party: <strong>${esc(facility.partyName)}</strong>) only.
    Status: ${esc(facility.status)}. Total transactions: ${entries.length}.
  </p>

  <div class="footer">
    <span>STAR MEDIA CRM · Credit ledger (excluded from operating P&amp;L)</span>
    <span class="no-print">Use Print → Save as PDF to keep a PDF copy</span>
  </div>

  <script>
    document.title = ${JSON.stringify(documentTitle)};
    window.addEventListener('load', function () {
      document.title = ${JSON.stringify(documentTitle)};
      setTimeout(function () {
        window.focus();
        window.print();
      }, 300);
    });
  </script>
</body>
</html>`;
}

function downloadBlob(filename: string, blob: Blob) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

/** Downloads a real PDF facility statement (Share/Save on Android). */
export async function downloadFacilityTransactionSlip(facilityId: string) {
  const { facility, entries } = await fetchFacilityStatement(facilityId);
  const baseName = statementBaseName(facility);
  const { downloadApiBlob } = await import('@/lib/downloadFile');
  const { buildCreditSlipPdfBlob } = await import('./creditSlipPdf');
  const { formatCurrency } = await import('@/lib/utils');

  let blob: Blob | null = null;
  try {
    const res = await api.get(`/finance/credit/facilities/${facilityId}/pdf`, {
      responseType: 'blob',
    });
    if (res.data instanceof Blob && res.data.type.includes('pdf')) {
      blob = res.data;
    } else if (res.data instanceof Blob && res.data.size > 4) {
      const head = await res.data.slice(0, 4).text();
      if (head.startsWith('%PDF')) blob = res.data;
    }
  } catch {
    /* server /pdf may not be deployed yet */
  }

  if (!blob) {
    const kindLabel = facility.kind === 'loan' ? 'Loan' : 'Credit';
    const dirLabel = facility.direction === 'lent' ? 'Lent' : 'Borrowed';
    blob = buildCreditSlipPdfBlob({
      filename: `${baseName}.pdf`,
      heading: 'Facility transaction slip',
      subheading: `CR-${facility.facilityNumber} · ${kindLabel} · ${dirLabel}`,
      partyName: facility.partyName,
      status: facility.status,
      cards: [
        { label: 'Facility', value: facility.title },
        { label: 'Party', value: facility.partyName },
        { label: 'Outstanding', value: formatCurrency(facility.outstandingBalance || 0) },
        { label: 'Principal', value: formatCurrency(facility.principalAmount || 0) },
      ],
      entries,
    });
  }

  await downloadApiBlob(blob, `${baseName}.pdf`, {
    mimeType: 'application/pdf',
    title: baseName,
  });
  return { facility, entries };
}

/** CSV export for a single facility. */
export async function downloadFacilityTransactionCsv(facilityId: string) {
  const { facility, entries } = await fetchFacilityStatement(facilityId);
  const sorted = [...entries].sort((a, b) => {
    const da = new Date(a.date).getTime();
    const db = new Date(b.date).getTime();
    if (da !== db) return da - db;
    return (a.entryNumber || 0) - (b.entryNumber || 0);
  });

  const header = [
    'Transaction ID',
    'Entry #',
    'Facility',
    'Party',
    'Date',
    'Type',
    'Payment Method',
    'Reference',
    'Description',
    'Credit Amount',
    'Repayment Amount',
    'Balance After',
    'Created By',
    'Created At',
  ];

  const lines = sorted.map((e) => {
    const kind = entryKind(e);
    const createdBy = typeof e.createdBy === 'object' ? e.createdBy?.name || '' : '';
    const cells = [
      e._id,
      e.entryNumber,
      facility.title,
      facility.partyName,
      formatDate(e.date),
      ENTRY_TYPE_LABELS[e.type] || e.type,
      e.paymentMethod || '',
      e.reference || '',
      e.note || '',
      kind === 'credit' ? e.amount : '',
      kind === 'repayment' ? e.amount : '',
      e.balanceAfter,
      createdBy,
      e.createdAt ? formatDateTime(e.createdAt) : '',
    ];
    return cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');
  });

  const csv = `\uFEFF${header.join(',')}\n${lines.join('\n')}`;
  downloadBlob(
    `${statementBaseName(facility)}.csv`,
    new Blob([csv], { type: 'text/csv;charset=utf-8' })
  );
  return { facility, entries };
}
