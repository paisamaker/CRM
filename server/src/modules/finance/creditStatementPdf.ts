import PDFDocument from 'pdfkit';
import { format } from 'date-fns';
import type { Response } from 'express';

type EntryRow = {
  entryNumber?: number;
  date: Date | string;
  type: string;
  paymentMethod?: string | null;
  reference?: string | null;
  note?: string | null;
  amount: number;
  balanceAfter: number;
  adjustmentDirection?: string | null;
  createdBy?: { name?: string } | string | null;
};

const TYPE_LABELS: Record<string, string> = {
  disbursement: 'Credit Added',
  repayment: 'Repayment',
  interest: 'Interest',
  fee: 'Fee',
  adjustment: 'Adjustment',
  reversal: 'Reversal',
};

function inr(n: number) {
  // Use "Rs" — Helvetica/standard PDF fonts often lack the ₹ glyph
  return `Rs ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function entryKind(e: EntryRow): 'credit' | 'repayment' | 'other' {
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

function createdByName(e: EntryRow) {
  if (e.createdBy && typeof e.createdBy === 'object') return e.createdBy.name || '—';
  return '—';
}

function safeFilePart(name: string) {
  return (
    String(name || 'statement')
      .trim()
      .replace(/[^\w\-]+/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 50) || 'statement'
  );
}

export function pipeCreditStatementPdf(
  res: Response,
  opts: {
    title: string;
    subtitle: string;
    partyName: string;
    outstanding: number;
    totalCredit?: number;
    totalRepaid?: number;
    principal?: number;
    status?: string;
    filenameBase: string;
    entries: EntryRow[];
  }
) {
  const sorted = [...opts.entries].sort((a, b) => {
    const da = new Date(a.date).getTime();
    const db = new Date(b.date).getTime();
    if (da !== db) return da - db;
    return (a.entryNumber || 0) - (b.entryNumber || 0);
  });

  const filename = `${safeFilePart(opts.filenameBase)}_${format(new Date(), 'yyyy-MM-dd')}.pdf`;
  const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  doc.pipe(res);

  // Header
  doc.fillColor('#0f766e').font('Helvetica-Bold').fontSize(18).text('STAR MEDIA', 40, 36);
  doc.fillColor('#64748b').font('Helvetica').fontSize(9).text('Credit & Loans · Statement', 40, 58);
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text(opts.title, 400, 36, {
    width: 400,
    align: 'right',
  });
  doc.fillColor('#64748b').font('Helvetica').fontSize(9).text(`Generated ${format(new Date(), 'dd MMM yyyy, hh:mm a')}`, 400, 54, {
    width: 400,
    align: 'right',
  });

  doc.moveTo(40, 78).lineTo(802, 78).strokeColor('#0f766e').lineWidth(2).stroke();

  // Summary cards
  const cardY = 92;
  const cards = [
    { label: 'PARTY / FACILITY', value: opts.subtitle || opts.partyName },
    { label: 'OUTSTANDING', value: inr(opts.outstanding) },
    {
      label: opts.principal != null ? 'PRINCIPAL' : 'TOTAL CREDIT',
      value: inr(opts.principal != null ? opts.principal : opts.totalCredit || 0),
    },
    {
      label: opts.totalRepaid != null ? 'TOTAL REPAID' : 'STATUS',
      value: opts.totalRepaid != null ? inr(opts.totalRepaid) : String(opts.status || '—'),
    },
  ];

  cards.forEach((c, i) => {
    const x = 40 + i * 190;
    doc.roundedRect(x, cardY, 180, 52, 6).fillAndStroke('#f8fafc', '#e2e8f0');
    doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7).text(c.label, x + 10, cardY + 10, {
      width: 160,
    });
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text(c.value, x + 10, cardY + 26, {
      width: 160,
      ellipsis: true,
    });
  });

  // Table header
  let y = 160;
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#64748b');
  const cols = [
    { x: 40, w: 28, label: '#' },
    { x: 68, w: 70, label: 'DATE' },
    { x: 138, w: 80, label: 'TYPE' },
    { x: 218, w: 70, label: 'METHOD' },
    { x: 288, w: 70, label: 'REF' },
    { x: 358, w: 120, label: 'NOTE' },
    { x: 478, w: 70, label: 'CREDIT', align: 'right' as const },
    { x: 548, w: 70, label: 'REPAY', align: 'right' as const },
    { x: 618, w: 80, label: 'BALANCE', align: 'right' as const },
    { x: 698, w: 100, label: 'BY' },
  ];
  doc.rect(40, y - 4, 762, 18).fill('#f1f5f9');
  cols.forEach((c) => {
    doc.fillColor('#64748b').text(c.label, c.x, y, { width: c.w, align: c.align || 'left' });
  });
  y += 20;

  doc.font('Helvetica').fontSize(8).fillColor('#0f172a');
  for (const e of sorted) {
    if (y > 520) {
      doc.addPage();
      y = 50;
    }
    const kind = entryKind(e);
    const credit = kind === 'credit' ? inr(e.amount) : '—';
    const repay = kind === 'repayment' ? inr(e.amount) : '—';
    const row = [
      String(e.entryNumber ?? ''),
      format(new Date(e.date), 'dd MMM yyyy'),
      TYPE_LABELS[e.type] || e.type,
      e.paymentMethod || '—',
      e.reference || '—',
      e.note || '—',
      credit,
      repay,
      inr(e.balanceAfter),
      createdByName(e),
    ];
    cols.forEach((c, i) => {
      doc.fillColor('#0f172a').text(row[i], c.x, y, {
        width: c.w,
        align: c.align || 'left',
        ellipsis: true,
        lineBreak: false,
      });
    });
    y += 16;
    doc
      .moveTo(40, y - 2)
      .lineTo(802, y - 2)
      .strokeColor('#f1f5f9')
      .lineWidth(0.5)
      .stroke();
  }

  y += 16;
  doc.fillColor('#64748b').font('Helvetica').fontSize(8);
  doc.text(
    `This statement lists every credit and repayment for ${opts.partyName} only. Status: ${opts.status || '—'}. Total transactions: ${sorted.length}.`,
    40,
    y,
    { width: 762 }
  );
  doc.text('STAR MEDIA CRM · Credit ledger (excluded from operating P&L)', 40, y + 16, { width: 762 });

  doc.end();
}
