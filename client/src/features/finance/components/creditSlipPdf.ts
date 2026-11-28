import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatCurrency, formatDate } from '@/lib/utils';
import { ENTRY_TYPE_LABELS, type CreditEntryItem } from './creditTypes';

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

function sortedEntries(entries: CreditEntryItem[]) {
  return [...entries].sort((a, b) => {
    const da = new Date(a.date).getTime();
    const db = new Date(b.date).getTime();
    if (da !== db) return da - db;
    return (a.entryNumber || 0) - (b.entryNumber || 0);
  });
}

export type SlipPdfInput = {
  filename: string;
  heading: string;
  subheading: string;
  partyName: string;
  cards: { label: string; value: string }[];
  status?: string;
  entries: CreditEntryItem[];
};

/** Build a credit statement PDF in the browser (works even if server /pdf is not deployed). */
export function buildCreditSlipPdfBlob(input: SlipPdfInput): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text('STAR MEDIA', 40, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Credit & Loans · Statement', 40, 52);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(input.heading, pageW - 40, 36, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(input.subheading, pageW - 40, 52, { align: 'right' });

  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(1.5);
  doc.line(40, 64, pageW - 40, 64);

  const cardW = (pageW - 80 - 24) / 4;
  input.cards.slice(0, 4).forEach((card, i) => {
    const x = 40 + i * (cardW + 8);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 78, cardW, 48, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label.toUpperCase(), x + 10, 94);
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 10, 112, { maxWidth: cardW - 20 });
  });

  const rows = sortedEntries(input.entries).map((e) => {
    const kind = entryKind(e);
    const createdBy = typeof e.createdBy === 'object' ? e.createdBy?.name || '—' : '—';
    return [
      String(e.entryNumber ?? ''),
      formatDate(e.date),
      ENTRY_TYPE_LABELS[e.type] || e.type,
      e.paymentMethod || '—',
      e.reference || '—',
      e.note || '—',
      kind === 'credit' ? formatCurrency(e.amount) : '—',
      kind === 'repayment' ? formatCurrency(e.amount) : '—',
      formatCurrency(e.balanceAfter),
      createdBy,
    ];
  });

  autoTable(doc, {
    startY: 140,
    head: [['#', 'Date', 'Type', 'Method', 'Ref', 'Note', 'Credit', 'Repay', 'Balance', 'By']],
    body: rows.length ? rows : [['—', '—', 'No transactions', '—', '—', '—', '—', '—', '—', '—']],
    styles: { fontSize: 7, cellPadding: 3, overflow: 'ellipsize' },
    headStyles: { fillColor: [241, 245, 249], textColor: [100, 116, 139], fontStyle: 'bold' },
    columnStyles: {
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
    margin: { left: 40, right: 40 },
  });

  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 160;
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `This statement lists every credit and repayment for ${input.partyName} only. Status: ${input.status || '—'}. Total: ${input.entries.length}.`,
    40,
    finalY + 18,
    { maxWidth: pageW - 80 }
  );
  doc.text('STAR MEDIA CRM · Credit ledger (excluded from operating P&L)', 40, finalY + 32);

  return doc.output('blob');
}
