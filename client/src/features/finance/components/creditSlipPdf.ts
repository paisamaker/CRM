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
  const marginX = 24;
  const tableW = pageW - marginX * 2;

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

  const cards = input.cards.slice(0, 4);
  const gap = 10;
  const cardW = (tableW - gap * (cards.length - 1)) / Math.max(cards.length, 1);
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
      (e.note || '-').slice(0, 28),
      kind === 'credit' ? pdfMoney(e.amount) : '-',
      kind === 'repayment' ? pdfMoney(e.amount) : '-',
      pdfMoney(e.balanceAfter),
      createdBy.slice(0, 16),
    ];
  });

  // Widths must sum exactly to tableW so columns stay locked & straight
  //                    #   Date Type Meth Ref  Note Cred Repy Bal  By
  const colWidths = [26, 68, 72, 68, 48, 90, 82, 82, 90, 70];
  const widthSum = colWidths.reduce((a, b) => a + b, 0);
  const scale = tableW / widthSum;
  const widths = colWidths.map((w) => Math.floor(w * scale * 100) / 100);
  // Absorb rounding remainder into Note column
  const used = widths.reduce((a, b) => a + b, 0);
  widths[5] = Math.round((widths[5] + (tableW - used)) * 100) / 100;

  const moneyCols = new Set([6, 7, 8]);
  const centerCols = new Set([0]);

  autoTable(doc, {
    startY: 138,
    head: [['#', 'Date', 'Type', 'Method', 'Ref', 'Note', 'Credit', 'Repay', 'Balance', 'By']],
    body: rows.length
      ? rows
      : [['-', '-', 'No transactions', '-', '-', '-', '-', '-', '-', '-']],
    tableWidth: tableW,
    margin: { left: marginX, right: marginX },
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: { top: 5, right: 3, bottom: 5, left: 3 },
      overflow: 'ellipsize',
      valign: 'middle',
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.3,
      minCellHeight: 16,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [71, 85, 105],
      fontStyle: 'bold',
      fontSize: 7,
      cellPadding: { top: 5, right: 3, bottom: 5, left: 3 },
    },
    alternateRowStyles: { fillColor: [252, 252, 253] },
    columnStyles: {
      0: { cellWidth: widths[0] },
      1: { cellWidth: widths[1] },
      2: { cellWidth: widths[2] },
      3: { cellWidth: widths[3] },
      4: { cellWidth: widths[4] },
      5: { cellWidth: widths[5] },
      6: { cellWidth: widths[6], fontStyle: 'bold' },
      7: { cellWidth: widths[7], fontStyle: 'bold' },
      8: { cellWidth: widths[8], fontStyle: 'bold' },
      9: { cellWidth: widths[9] },
    },
    // Force header + body to share the same horizontal alignment per column
    didParseCell: (data) => {
      const i = data.column.index;
      if (moneyCols.has(i)) {
        data.cell.styles.halign = 'right';
      } else if (centerCols.has(i)) {
        data.cell.styles.halign = 'center';
      } else {
        data.cell.styles.halign = 'left';
      }
    },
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
    { maxWidth: tableW }
  );
  doc.text('STAR MEDIA CRM - Credit ledger', marginX, finalY + 34);

  return doc.output('blob');
}

/** Format amounts for slip summary cards (PDF-safe). */
export function slipPdfMoney(value: number) {
  return pdfMoney(value);
}
