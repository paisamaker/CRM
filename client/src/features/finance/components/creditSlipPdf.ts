import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDate } from '@/lib/utils';
import { ENTRY_TYPE_LABELS, type CreditEntryItem } from './creditTypes';

/** Helvetica has no ₹ glyph — use ASCII-safe money for PDF. */
function pdfMoney(value: number) {
  const n = Number(value || 0);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(n);
  return `Rs ${formatted}`;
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
  const marginX = 28;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text('STAR MEDIA', marginX, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Credit & Loans - Statement', marginX, 50);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(input.heading, pageW - marginX, 34, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(input.subheading, pageW - marginX, 50, { align: 'right' });

  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(1.5);
  doc.line(marginX, 60, pageW - marginX, 60);

  // Summary cards — full width, no clipping
  const cards = input.cards.slice(0, 4);
  const gap = 10;
  const cardW = (pageW - marginX * 2 - gap * (cards.length - 1)) / Math.max(cards.length, 1);
  cards.forEach((card, i) => {
    const x = marginX + i * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 72, cardW, 52, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label.toUpperCase(), x + 12, 88);
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    // Avoid maxWidth clipping — shrink font if needed
    const value = card.value;
    let size = 12;
    while (size > 8 && doc.getTextWidth(value) > cardW - 24) {
      size -= 0.5;
      doc.setFontSize(size);
    }
    doc.text(value, x + 12, 110);
  });

  const rows = sortedEntries(input.entries).map((e) => {
    const kind = entryKind(e);
    const createdBy = typeof e.createdBy === 'object' ? e.createdBy?.name || '-' : '-';
    return [
      String(e.entryNumber ?? ''),
      formatDate(e.date),
      ENTRY_TYPE_LABELS[e.type] || e.type,
      e.paymentMethod || '-',
      e.reference || '-',
      (e.note || '-').slice(0, 40),
      kind === 'credit' ? pdfMoney(e.amount) : '-',
      kind === 'repayment' ? pdfMoney(e.amount) : '-',
      pdfMoney(e.balanceAfter),
      createdBy,
    ];
  });

  autoTable(doc, {
    startY: 138,
    head: [['#', 'Date', 'Type', 'Method', 'Ref', 'Note', 'Credit', 'Repay', 'Balance', 'By']],
    body: rows.length
      ? rows
      : [['-', '-', 'No transactions', '-', '-', '-', '-', '-', '-', '-']],
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: { top: 4, right: 4, bottom: 4, left: 4 },
      overflow: 'linebreak',
      valign: 'middle',
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [71, 85, 105],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    // Fixed widths so money columns never clip
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 72 },
      2: { cellWidth: 78 },
      3: { cellWidth: 70 },
      4: { cellWidth: 55 },
      5: { cellWidth: 95 },
      6: { cellWidth: 78, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 78, halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: 88, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 70 },
    },
    margin: { left: marginX, right: marginX },
    tableWidth: pageW - marginX * 2,
  });

  const finalY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 160;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `This statement lists every credit and repayment for ${input.partyName} only. Status: ${input.status || '-'}. Total transactions: ${input.entries.length}.`,
    marginX,
    finalY + 20,
    { maxWidth: pageW - marginX * 2 }
  );
  doc.text('STAR MEDIA CRM - Credit ledger (excluded from operating P&L)', marginX, finalY + 34);

  return doc.output('blob');
}

/** Format amounts for slip summary cards (PDF-safe). */
export function slipPdfMoney(value: number) {
  return pdfMoney(value);
}
