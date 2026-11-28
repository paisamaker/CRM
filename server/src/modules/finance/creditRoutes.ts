import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, NotFoundError } from '../../utils/AppError.js';
import { writeAudit } from '../../utils/audit.js';
import { parsePagination } from '../../utils/pagination.js';
import { roundMoney, addMoney } from '../../utils/money.js';
import {
  CreditFacility,
  nextCreditFacilityNumber,
  CREDIT_KINDS,
  CREDIT_DIRECTIONS,
  CREDIT_FACILITY_STATUSES,
} from '../../models/CreditFacility.js';
import {
  CreditEntry,
  nextCreditEntryNumber,
  creditBalanceDelta,
  CREDIT_ENTRY_TYPES,
} from '../../models/CreditEntry.js';
import { CreditParty, CREDIT_PARTY_STATUSES } from '../../models/CreditParty.js';
import {
  BEANS_CREDIT_METHOD,
  computePartyTotals,
  ensurePartyLentFacility,
  postPartyLedgerEntry,
} from './creditPartyService.js';
import { pipeCreditStatementPdf } from './creditStatementPdf.js';

/**
 * Credit / Loan ledger — completely separate from operating Transaction P&L.
 * These routes never create or update finance Transaction / Bill / BankAccount rows.
 */
const router = Router();
router.use(authenticate);
/** Credit & Loans: CEO (admin) and Manager only */
router.use(requireRoles('ceo', 'manager'));

function paramId(id: string | string[] | undefined): string {
  if (Array.isArray(id)) return id[0] || '';
  return id || '';
}

function parseDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'string') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

const facilityCreateSchema = z.object({
  title: z.string().min(1).max(200),
  kind: z.enum(CREDIT_KINDS),
  direction: z.enum(CREDIT_DIRECTIONS),
  hasInterest: z.boolean(),
  partyName: z.string().min(1).max(200),
  partyId: z.string().optional().nullable(),
  principalAmount: z.coerce.number().min(0),
  interestRate: z.coerce.number().min(0).max(100).optional().nullable(),
  tenureMonths: z.coerce.number().min(0).optional().nullable(),
  emiAmount: z.coerce.number().min(0).optional().nullable(),
  processingFee: z.coerce.number().min(0).optional().nullable(),
  loanPurpose: z.string().max(500).optional().nullable(),
  collateral: z.string().max(500).optional().nullable(),
  lenderType: z.string().max(100).optional().nullable(),
  startDate: z.string().min(1),
  dueDate: z.string().optional().nullable(),
  paymentMethod: z.string().max(100).optional().nullable(),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  /** When true (default), records an initial disbursement for principalAmount > 0 */
  recordInitialDisbursement: z.boolean().optional().default(true),
});

const facilityUpdateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  partyName: z.string().min(1).max(200).optional(),
  partyId: z.string().optional().nullable(),
  hasInterest: z.boolean().optional(),
  interestRate: z.coerce.number().min(0).max(100).optional().nullable(),
  tenureMonths: z.coerce.number().min(0).optional().nullable(),
  emiAmount: z.coerce.number().min(0).optional().nullable(),
  processingFee: z.coerce.number().min(0).optional().nullable(),
  loanPurpose: z.string().max(500).optional().nullable(),
  collateral: z.string().max(500).optional().nullable(),
  lenderType: z.string().max(100).optional().nullable(),
  dueDate: z.string().optional().nullable(),
  paymentMethod: z.string().max(100).optional().nullable(),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  status: z.enum(CREDIT_FACILITY_STATUSES).optional(),
});

const entryCreateSchema = z.object({
  type: z.enum(CREDIT_ENTRY_TYPES),
  amount: z.coerce.number().positive(),
  adjustmentDirection: z.enum(['increase', 'decrease']).optional(),
  date: z.string().min(1),
  paymentMethod: z.string().max(100).optional().nullable(),
  note: z.string().max(2000).optional().nullable(),
  reference: z.string().max(120).optional().nullable(),
  idempotencyKey: z.string().max(120).optional().nullable(),
  reversesEntryId: z.string().optional().nullable(),
});

const partyCreateSchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().max(120).optional().nullable().or(z.literal('')),
  notes: z.string().max(2000).optional().nullable(),
  clientId: z.string().optional().nullable(),
});

const partyUpdateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().max(120).optional().nullable().or(z.literal('')),
  notes: z.string().max(2000).optional().nullable(),
  status: z.enum(CREDIT_PARTY_STATUSES).optional(),
  clientId: z.string().optional().nullable(),
});

const partyEntrySchema = z.object({
  type: z.enum(['disbursement', 'repayment', 'adjustment', 'reversal']),
  amount: z.coerce.number().positive(),
  adjustmentDirection: z.enum(['increase', 'decrease']).optional(),
  date: z.string().min(1),
  paymentMethod: z.string().max(100).optional().nullable(),
  note: z.string().max(2000).optional().nullable(),
  reference: z.string().max(120).optional().nullable(),
  idempotencyKey: z.string().max(120).optional().nullable(),
  reversesEntryId: z.string().optional().nullable(),
});

/** Summary cards — credit ledger only */
router.get(
  '/summary',
  authorize('transactions', 'read'),
  asyncHandler(async (_req, res) => {
    const [agg] = await CreditFacility.aggregate([
      {
        $group: {
          _id: null,
          totalFacilities: { $sum: 1 },
          activeFacilities: {
            $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] },
          },
          creditOutstanding: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: [{ $ifNull: ['$kind', 'credit'] }, 'loan'] },
                    { $ne: ['$status', 'closed'] },
                  ],
                },
                '$outstandingBalance',
                0,
              ],
            },
          },
          creditLentOutstanding: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: [{ $ifNull: ['$kind', 'credit'] }, 'loan'] },
                    { $eq: ['$direction', 'lent'] },
                    { $ne: ['$status', 'closed'] },
                  ],
                },
                '$outstandingBalance',
                0,
              ],
            },
          },
          creditBorrowedOutstanding: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: [{ $ifNull: ['$kind', 'credit'] }, 'loan'] },
                    { $eq: ['$direction', 'borrowed'] },
                    { $ne: ['$status', 'closed'] },
                  ],
                },
                '$outstandingBalance',
                0,
              ],
            },
          },
          loanOutstanding: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: [{ $ifNull: ['$kind', 'credit'] }, 'loan'] },
                    { $ne: ['$status', 'closed'] },
                  ],
                },
                '$outstandingBalance',
                0,
              ],
            },
          },
          borrowedOutstanding: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$direction', 'borrowed'] },
                    { $ne: ['$status', 'closed'] },
                  ],
                },
                '$outstandingBalance',
                0,
              ],
            },
          },
          lentOutstanding: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$direction', 'lent'] },
                    { $ne: ['$status', 'closed'] },
                  ],
                },
                '$outstandingBalance',
                0,
              ],
            },
          },
          borrowedPrincipal: {
            $sum: {
              $cond: [{ $eq: ['$direction', 'borrowed'] }, '$principalAmount', 0],
            },
          },
          lentPrincipal: {
            $sum: {
              $cond: [{ $eq: ['$direction', 'lent'] }, '$principalAmount', 0],
            },
          },
        },
      },
    ]);

    res.json({
      success: true,
      data: {
        totalFacilities: agg?.totalFacilities || 0,
        activeFacilities: agg?.activeFacilities || 0,
        creditOutstanding: roundMoney(agg?.creditOutstanding || 0),
        creditLentOutstanding: roundMoney(agg?.creditLentOutstanding || 0),
        creditBorrowedOutstanding: roundMoney(agg?.creditBorrowedOutstanding || 0),
        loanOutstanding: roundMoney(agg?.loanOutstanding || 0),
        borrowedOutstanding: roundMoney(agg?.borrowedOutstanding || 0),
        lentOutstanding: roundMoney(agg?.lentOutstanding || 0),
        borrowedPrincipal: roundMoney(agg?.borrowedPrincipal || 0),
        lentPrincipal: roundMoney(agg?.lentPrincipal || 0),
        /** Explicit: this ledger is excluded from operating P&L */
        excludedFromMainFinance: true,
        beansCreditMethod: BEANS_CREDIT_METHOD,
      },
    });
  })
);

/** —— Person-wise credit accounts —— */

router.get(
  '/parties',
  authorize('transactions', 'read'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req);
    const filter: Record<string, unknown> = {};
    const status = String(req.query.status || '').trim();
    if (status && CREDIT_PARTY_STATUSES.includes(status as never)) {
      filter.status = status;
    }
    const search = String(req.query.search || '').trim();
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }

    const [parties, total] = await Promise.all([
      CreditParty.find(filter)
        .populate('createdBy', 'name email')
        .populate('client', 'name company')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CreditParty.countDocuments(filter),
    ]);

    const items = await Promise.all(
      parties.map(async (p) => {
        const totals = await computePartyTotals(String(p._id));
        return {
          ...p,
          totalCreditAdded: totals.totalCreditAdded,
          totalRepaid: totals.totalRepaid,
          outstandingBalance: totals.outstanding,
          totalTransactions: totals.totalTransactions,
          lastTransactionAt: totals.lastTransactionAt,
          activeFacilities: totals.activeFacilities,
          accountStatus:
            p.status !== 'active' ? 'inactive' : totals.outstanding > 0 ? 'outstanding' : 'settled',
        };
      })
    );

    const allMatching = await CreditParty.find(filter).select('_id status').lean();
    let overview = {
      totalOutstanding: 0,
      totalCreditGiven: 0,
      totalRepaid: 0,
      activeAccounts: 0,
    };
    for (const row of allMatching) {
      const t = await computePartyTotals(String(row._id));
      overview.totalOutstanding = roundMoney(overview.totalOutstanding + t.outstanding);
      overview.totalCreditGiven = roundMoney(overview.totalCreditGiven + t.totalCreditAdded);
      overview.totalRepaid = roundMoney(overview.totalRepaid + t.totalRepaid);
      if (row.status === 'active') overview.activeAccounts += 1;
    }

    res.json({
      success: true,
      data: {
        items,
        overview,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
      },
    });
  })
);

router.post(
  '/parties',
  authorize('transactions', 'create'),
  asyncHandler(async (req, res) => {
    const body = partyCreateSchema.parse(req.body);
    const party = await CreditParty.create({
      name: body.name.trim(),
      phone: body.phone || undefined,
      email: body.email || undefined,
      notes: body.notes || undefined,
      client: body.clientId || undefined,
      status: 'active',
      createdBy: req.user!.id,
    });
    // Create empty lent facility so Beans Credit has a dedicated account immediately.
    await ensurePartyLentFacility(String(party._id), req.user!.id);

    await writeAudit({
      actor: req.user!.id,
      action: 'create',
      entity: 'CreditParty',
      entityId: String(party._id),
      after: party,
      req,
    });

    const totals = await computePartyTotals(String(party._id));
    res.status(201).json({
      success: true,
      data: { ...party.toObject(), ...totals, outstandingBalance: totals.outstanding },
      message: 'Person credit account created',
    });
  })
);

router.get(
  '/parties/:id',
  authorize('transactions', 'read'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const party = await CreditParty.findById(id)
      .populate('createdBy', 'name email')
      .populate('client', 'name company phone email')
      .lean();
    if (!party) throw new NotFoundError('Credit person not found');

    const totals = await computePartyTotals(id);
    const facilities = await CreditFacility.find({ party: id })
      .populate('createdBy', 'name email')
      .sort({ updatedAt: -1 })
      .lean();

    const facilityIds = facilities.map((f) => f._id);
    const { page, limit, skip } = parsePagination(req);
    const typeFilter = String(req.query.type || '').trim();
    const entryFilter: Record<string, unknown> = { facility: { $in: facilityIds } };
    if (typeFilter && CREDIT_ENTRY_TYPES.includes(typeFilter as never)) {
      entryFilter.type = typeFilter;
    }
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    if (from || to) {
      entryFilter.date = {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lte: to } : {}),
      };
    }
    const search = String(req.query.search || '').trim();
    if (search) {
      entryFilter.$or = [
        { note: { $regex: search, $options: 'i' } },
        { reference: { $regex: search, $options: 'i' } },
        { paymentMethod: { $regex: search, $options: 'i' } },
      ];
    }

    const [entries, entryTotal] = facilityIds.length
      ? await Promise.all([
          CreditEntry.find(entryFilter)
            .populate('createdBy', 'name email')
            .sort({ date: -1, entryNumber: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          CreditEntry.countDocuments(entryFilter),
        ])
      : [[], 0];

    res.json({
      success: true,
      data: {
        party: {
          ...party,
          totalCreditAdded: totals.totalCreditAdded,
          totalRepaid: totals.totalRepaid,
          outstandingBalance: totals.outstanding,
          totalTransactions: totals.totalTransactions,
          lastTransactionAt: totals.lastTransactionAt,
          accountStatus:
            party.status !== 'active'
              ? 'inactive'
              : totals.outstanding > 0
                ? 'outstanding'
                : 'settled',
        },
        facilities,
        entries,
        pagination: {
          page,
          limit,
          total: entryTotal,
          pages: Math.ceil(entryTotal / limit) || 1,
        },
      },
    });
  })
);

router.patch(
  '/parties/:id',
  authorize('transactions', 'update'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const body = partyUpdateSchema.parse(req.body);
    const party = await CreditParty.findById(id);
    if (!party) throw new NotFoundError('Credit person not found');

    if (body.name !== undefined) party.name = body.name.trim();
    if (body.phone !== undefined) party.phone = body.phone || undefined;
    if (body.email !== undefined) party.email = body.email || undefined;
    if (body.notes !== undefined) party.notes = body.notes || undefined;
    if (body.status !== undefined) party.status = body.status;
    if (body.clientId !== undefined) {
      party.client = body.clientId
        ? (body.clientId as unknown as typeof party.client)
        : undefined;
    }
    await party.save();

    // Keep facility partyName in sync when renaming (does not rewrite historical entries).
    if (body.name !== undefined) {
      await CreditFacility.updateMany({ party: party._id }, { $set: { partyName: party.name } });
    }

    await writeAudit({
      actor: req.user!.id,
      action: 'update',
      entity: 'CreditParty',
      entityId: id,
      after: party,
      req,
    });

    const totals = await computePartyTotals(id);
    res.json({
      success: true,
      data: { ...party.toObject(), ...totals, outstandingBalance: totals.outstanding },
    });
  })
);

router.post(
  '/parties/:id/entries',
  authorize('transactions', 'create'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const body = partyEntrySchema.parse(req.body);
    const date = parseDate(body.date);
    if (!date) throw new AppError('Invalid entry date', 400);

    const result = await postPartyLedgerEntry({
      partyId: id,
      userId: req.user!.id,
      type: body.type,
      amount: body.amount,
      date,
      paymentMethod: body.paymentMethod || BEANS_CREDIT_METHOD,
      note: body.note,
      reference: body.reference,
      adjustmentDirection: body.adjustmentDirection,
      idempotencyKey: body.idempotencyKey,
      reversesEntryId: body.reversesEntryId,
    });

    await writeAudit({
      actor: req.user!.id,
      action: result.deduped ? 'read' : 'create',
      entity: 'CreditEntry',
      entityId: String((result.entry as { _id: unknown })._id),
      after: { partyId: id, type: body.type, amount: body.amount, deduped: result.deduped },
      req,
    });

    const totals = await computePartyTotals(id);
    res.status(result.deduped ? 200 : 201).json({
      success: true,
      data: { ...result, totals },
      message: result.deduped ? 'Duplicate request ignored' : 'Credit entry recorded',
    });
  })
);

router.get(
  '/facilities',
  authorize('transactions', 'read'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req);
    const filter: Record<string, unknown> = {};
    const and: Record<string, unknown>[] = [];
    if (req.query.kind && CREDIT_KINDS.includes(req.query.kind as never)) {
      if (req.query.kind === 'credit') {
        and.push({ $or: [{ kind: 'credit' }, { kind: { $exists: false } }, { kind: null }] });
      } else {
        filter.kind = req.query.kind;
      }
    }
    if (req.query.direction && CREDIT_DIRECTIONS.includes(req.query.direction as never)) {
      filter.direction = req.query.direction;
    }
    if (req.query.status && CREDIT_FACILITY_STATUSES.includes(req.query.status as never)) {
      filter.status = req.query.status;
    }
    const search = String(req.query.search || '').trim();
    if (search) {
      const searchOr: Record<string, unknown>[] = [
        { title: { $regex: search, $options: 'i' } },
        { partyName: { $regex: search, $options: 'i' } },
        { reference: { $regex: search, $options: 'i' } },
      ];
      if (/^\d+$/.test(search)) {
        searchOr.push({ facilityNumber: Number(search) });
      }
      and.push({ $or: searchOr });
    }
    if (and.length) filter.$and = and;

    const [items, total] = await Promise.all([
      CreditFacility.find(filter)
        .populate('createdBy', 'name email')
        .populate('party', 'name phone status')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CreditFacility.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        items,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
      },
    });
  })
);

router.get(
  '/facilities/:id',
  authorize('transactions', 'read'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const facility = await CreditFacility.findById(id)
      .populate('createdBy', 'name email')
      .lean();
    if (!facility) throw new NotFoundError('Credit facility not found');

    const entries = await CreditEntry.find({ facility: id })
      .populate('createdBy', 'name email')
      .sort({ date: -1, entryNumber: -1 })
      .lean();

    res.json({
      success: true,
      data: { facility, entries, excludedFromMainFinance: true },
    });
  })
);

/** Facility statement as PDF (for app Share / Save). */
router.get(
  '/facilities/:id/pdf',
  authorize('transactions', 'read'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const facility = await CreditFacility.findById(id).lean();
    if (!facility) throw new NotFoundError('Credit facility not found');

    const entries = await CreditEntry.find({ facility: id })
      .populate('createdBy', 'name email')
      .sort({ date: 1, entryNumber: 1 })
      .lean();

    const kindLabel = facility.kind === 'loan' ? 'Loan' : 'Credit';
    const dirLabel = facility.direction === 'lent' ? 'Lent' : 'Borrowed';
    pipeCreditStatementPdf(res, {
      title: 'Facility transaction slip',
      subtitle: `${facility.title} · CR-${facility.facilityNumber} · ${kindLabel} · ${dirLabel}`,
      partyName: facility.partyName,
      outstanding: facility.outstandingBalance || 0,
      principal: facility.principalAmount || 0,
      status: facility.status,
      filenameBase: `Facility_Statement_${facility.title || facility.partyName}`,
      entries: entries as never[],
    });
  })
);

/** Person credit statement as PDF (for app Share / Save). */
router.get(
  '/parties/:id/pdf',
  authorize('transactions', 'read'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const party = await CreditParty.findById(id).lean();
    if (!party) throw new NotFoundError('Credit person not found');

    const totals = await computePartyTotals(id);
    const facilities = await CreditFacility.find({ party: id }).select('_id').lean();
    const facilityIds = facilities.map((f) => f._id);
    const entries = facilityIds.length
      ? await CreditEntry.find({ facility: { $in: facilityIds } })
          .populate('createdBy', 'name email')
          .sort({ date: 1, entryNumber: 1 })
          .lean()
      : [];

    pipeCreditStatementPdf(res, {
      title: 'Person credit statement',
      subtitle: party.name,
      partyName: party.name,
      outstanding: totals.outstanding,
      totalCredit: totals.totalCreditAdded,
      totalRepaid: totals.totalRepaid,
      status:
        party.status !== 'active' ? 'inactive' : totals.outstanding > 0 ? 'outstanding' : 'settled',
      filenameBase: `Credit_Statement_${party.name}`,
      entries: entries as never[],
    });
  })
);

router.post(
  '/facilities',
  authorize('transactions', 'create'),
  asyncHandler(async (req, res) => {
    const body = facilityCreateSchema.parse(req.body);
    const startDate = parseDate(body.startDate);
    if (!startDate) throw new AppError('Invalid start date', 400);
    const dueDate = body.dueDate ? parseDate(body.dueDate) : null;

    const principal = roundMoney(body.principalAmount);
    const facilityNumber = await nextCreditFacilityNumber();

    if (body.hasInterest && (body.interestRate == null || Number(body.interestRate) < 0)) {
      throw new AppError('Interest rate is required when interest is enabled', 400);
    }

    let partyId: string | undefined;
    let partyName = body.partyName.trim();
    if (body.partyId) {
      const party = await CreditParty.findById(body.partyId);
      if (!party) throw new NotFoundError('Credit person not found');
      partyId = String(party._id);
      partyName = party.name;
    }

    const facility = await CreditFacility.create({
      facilityNumber,
      title: body.title.trim(),
      kind: body.kind,
      direction: body.direction,
      hasInterest: body.hasInterest,
      partyName,
      party: partyId,
      principalAmount: principal,
      outstandingBalance: 0,
      interestRate: body.hasInterest ? (body.interestRate ?? undefined) : undefined,
      tenureMonths: body.tenureMonths ?? undefined,
      emiAmount: body.emiAmount ?? undefined,
      processingFee: body.processingFee ?? undefined,
      loanPurpose: body.loanPurpose || undefined,
      collateral: body.collateral || undefined,
      lenderType: body.lenderType || undefined,
      startDate,
      dueDate: dueDate || undefined,
      status: 'active',
      paymentMethod: body.paymentMethod || undefined,
      reference: body.reference || undefined,
      notes: body.notes || undefined,
      createdBy: req.user!.id,
    });

    if (body.recordInitialDisbursement && principal > 0) {
      const entryNumber = await nextCreditEntryNumber(String(facility._id));
      const balanceAfter = roundMoney(principal);
      await CreditEntry.create({
        facility: facility._id,
        party: partyId,
        entryNumber,
        type: 'disbursement',
        amount: principal,
        date: startDate,
        paymentMethod: body.paymentMethod || undefined,
        note: 'Initial disbursement',
        balanceAfter,
        createdBy: req.user!.id,
      });
      facility.outstandingBalance = balanceAfter;
      await facility.save();
    }

    await writeAudit({
      actor: req.user!.id,
      action: 'create',
      entity: 'CreditFacility',
      entityId: String(facility._id),
      after: facility,
      req,
    });

    res.status(201).json({
      success: true,
      data: facility,
      message: 'Credit facility created (separate from main finance ledger)',
    });
  })
);

router.patch(
  '/facilities/:id',
  authorize('transactions', 'update'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const body = facilityUpdateSchema.parse(req.body);
    const facility = await CreditFacility.findById(id);
    if (!facility) throw new NotFoundError('Credit facility not found');

    if (body.title !== undefined) facility.title = body.title.trim();
    if (body.partyId !== undefined) {
      if (body.partyId) {
        const party = await CreditParty.findById(body.partyId);
        if (!party) throw new NotFoundError('Credit person not found');
        facility.party = party._id as typeof facility.party;
        facility.partyName = party.name;
      } else {
        facility.party = undefined;
      }
    }
    if (body.partyName !== undefined && body.partyId === undefined) {
      facility.partyName = body.partyName.trim();
    }
    if (body.hasInterest !== undefined) facility.hasInterest = body.hasInterest;
    if (body.interestRate !== undefined) {
      facility.interestRate = body.hasInterest === false ? undefined : body.interestRate ?? undefined;
    }
    if (body.hasInterest === false) facility.interestRate = undefined;
    if (body.tenureMonths !== undefined) facility.tenureMonths = body.tenureMonths ?? undefined;
    if (body.emiAmount !== undefined) facility.emiAmount = body.emiAmount ?? undefined;
    if (body.processingFee !== undefined) facility.processingFee = body.processingFee ?? undefined;
    if (body.loanPurpose !== undefined) facility.loanPurpose = body.loanPurpose || undefined;
    if (body.collateral !== undefined) facility.collateral = body.collateral || undefined;
    if (body.lenderType !== undefined) facility.lenderType = body.lenderType || undefined;
    if (body.dueDate !== undefined) {
      facility.dueDate = body.dueDate ? parseDate(body.dueDate) || undefined : undefined;
    }
    if (body.paymentMethod !== undefined) {
      facility.paymentMethod = body.paymentMethod || undefined;
    }
    if (body.reference !== undefined) facility.reference = body.reference || undefined;
    if (body.notes !== undefined) facility.notes = body.notes || undefined;
    if (body.status !== undefined) {
      facility.status = body.status;
      if (body.status === 'closed') facility.closedAt = new Date();
      if (body.status === 'active') facility.closedAt = undefined;
    }

    await facility.save();
    await writeAudit({
      actor: req.user!.id,
      action: 'update',
      entity: 'CreditFacility',
      entityId: id,
      after: facility,
      req,
    });

    res.json({ success: true, data: facility });
  })
);

router.post(
  '/facilities/:id/close',
  authorize('transactions', 'update'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const facility = await CreditFacility.findById(id);
    if (!facility) throw new NotFoundError('Credit facility not found');
    const force = !!req.body?.force;
    if (!force && roundMoney(facility.outstandingBalance) > 0) {
      throw new AppError(
        'Outstanding balance must be zero to close. Settle repayments first, or pass force=true.',
        400
      );
    }
    facility.status = 'closed';
    facility.closedAt = new Date();
    await facility.save();
    await writeAudit({
      actor: req.user!.id,
      action: 'close',
      entity: 'CreditFacility',
      entityId: id,
      after: { force, balance: facility.outstandingBalance },
      req,
    });
    res.json({ success: true, data: facility });
  })
);

router.post(
  '/facilities/:id/entries',
  authorize('transactions', 'create'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const body = entryCreateSchema.parse(req.body);
    const facility = await CreditFacility.findById(id);
    if (!facility) throw new NotFoundError('Credit facility not found');
    if (facility.status === 'closed') {
      throw new AppError('Cannot post entries on a closed facility', 400);
    }
    if (body.type === 'adjustment' && !body.adjustmentDirection) {
      throw new AppError('adjustmentDirection is required for adjustments', 400);
    }
    if (body.type === 'reversal') {
      throw new AppError('Use POST /facilities/:id/entries/:entryId/reverse to reverse an entry', 400);
    }

    if (body.idempotencyKey) {
      const existing = await CreditEntry.findOne({ idempotencyKey: body.idempotencyKey }).lean();
      if (existing) {
        return res.json({
          success: true,
          data: { entry: existing, facility, deduped: true },
          message: 'Duplicate request ignored',
        });
      }
    }

    const date = parseDate(body.date);
    if (!date) throw new AppError('Invalid entry date', 400);

    const amount = roundMoney(body.amount);
    const delta = creditBalanceDelta(body.type, amount, body.adjustmentDirection);
    const nextBalance = roundMoney(addMoney(facility.outstandingBalance, delta));
    if (nextBalance < 0) {
      throw new AppError(
        `This entry would make outstanding negative (current ${facility.outstandingBalance}).`,
        400
      );
    }

    const entryNumber = await nextCreditEntryNumber(id);
    const entry = await CreditEntry.create({
      facility: facility._id,
      party: facility.party || undefined,
      entryNumber,
      type: body.type,
      amount,
      adjustmentDirection: body.type === 'adjustment' ? body.adjustmentDirection : undefined,
      date,
      paymentMethod: body.paymentMethod || undefined,
      note: body.note || undefined,
      reference: body.reference || undefined,
      balanceAfter: nextBalance,
      idempotencyKey: body.idempotencyKey || undefined,
      createdBy: req.user!.id,
    });

    facility.outstandingBalance = nextBalance;
    await facility.save();

    await writeAudit({
      actor: req.user!.id,
      action: 'create',
      entity: 'CreditEntry',
      entityId: String(entry._id),
      after: { facilityId: id, type: body.type, amount, balanceAfter: nextBalance },
      req,
    });

    res.status(201).json({
      success: true,
      data: { entry, facility },
      message: 'Credit entry recorded (not counted in main finance)',
    });
  })
);

/** Soft-correct: keep original row, post a reversal with audit trail. */
router.post(
  '/facilities/:id/entries/:entryId/reverse',
  authorize('transactions', 'update'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const entryId = paramId(req.params.entryId);
    const facility = await CreditFacility.findById(id);
    if (!facility) throw new NotFoundError('Credit facility not found');
    if (facility.status === 'closed') {
      throw new AppError('Cannot reverse entries on a closed facility', 400);
    }

    const original = await CreditEntry.findOne({ _id: entryId, facility: id });
    if (!original) throw new NotFoundError('Credit entry not found');
    if (original.type === 'reversal') {
      throw new AppError('Cannot reverse a reversal entry', 400);
    }

    const already = await CreditEntry.findOne({
      facility: id,
      type: 'reversal',
      reversesEntry: original._id,
    }).lean();
    if (already) throw new AppError('This entry has already been reversed', 400);

    const originalDelta = creditBalanceDelta(
      original.type,
      original.amount,
      original.adjustmentDirection
    );
    const adjustmentDirection: 'increase' | 'decrease' =
      originalDelta >= 0 ? 'decrease' : 'increase';
    const amount = roundMoney(original.amount);
    const nextBalance = roundMoney(addMoney(facility.outstandingBalance, -originalDelta));
    if (nextBalance < 0) {
      throw new AppError('Reversing this entry would produce a negative balance', 400);
    }

    const entryNumber = await nextCreditEntryNumber(id);
    const note =
      String(req.body?.note || '').trim() ||
      `Reversal of entry #${original.entryNumber}${original.note ? ` (${original.note})` : ''}`;

    const entry = await CreditEntry.create({
      facility: facility._id,
      party: facility.party || undefined,
      entryNumber,
      type: 'reversal',
      amount,
      adjustmentDirection,
      date: new Date(),
      paymentMethod: original.paymentMethod,
      note,
      reference: original.reference,
      balanceAfter: nextBalance,
      reversesEntry: original._id,
      createdBy: req.user!.id,
    });

    facility.outstandingBalance = nextBalance;
    await facility.save();

    await writeAudit({
      actor: req.user!.id,
      action: 'update',
      entity: 'CreditEntry',
      entityId: String(entry._id),
      after: { facilityId: id, reverses: entryId, balanceAfter: nextBalance },
      req,
    });

    res.status(201).json({
      success: true,
      data: { entry, facility, original },
      message: 'Reversal recorded; original entry retained',
    });
  })
);

/**
 * Legacy delete endpoint — no longer removes ledger rows.
 * Posts a reversal instead so financial history is preserved.
 */
router.delete(
  '/facilities/:id/entries/:entryId',
  authorize('transactions', 'delete'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const entryId = paramId(req.params.entryId);
    // Forward to reversal semantics without deleting historical data.
    req.url = `/facilities/${id}/entries/${entryId}/reverse`;
    const facility = await CreditFacility.findById(id);
    if (!facility) throw new NotFoundError('Credit facility not found');
    if (facility.status === 'closed') {
      throw new AppError('Cannot reverse entries on a closed facility', 400);
    }
    const original = await CreditEntry.findOne({ _id: entryId, facility: id });
    if (!original) throw new NotFoundError('Credit entry not found');
    if (original.type === 'reversal') {
      throw new AppError('Cannot reverse a reversal entry', 400);
    }
    const already = await CreditEntry.findOne({
      facility: id,
      type: 'reversal',
      reversesEntry: original._id,
    }).lean();
    if (already) throw new AppError('This entry has already been reversed', 400);

    const originalDelta = creditBalanceDelta(
      original.type,
      original.amount,
      original.adjustmentDirection
    );
    const adjustmentDirection: 'increase' | 'decrease' =
      originalDelta >= 0 ? 'decrease' : 'increase';
    const amount = roundMoney(original.amount);
    const nextBalance = roundMoney(addMoney(facility.outstandingBalance, -originalDelta));
    if (nextBalance < 0) {
      throw new AppError('Reversing this entry would produce a negative balance', 400);
    }
    const entryNumber = await nextCreditEntryNumber(id);
    const entry = await CreditEntry.create({
      facility: facility._id,
      party: facility.party || undefined,
      entryNumber,
      type: 'reversal',
      amount,
      adjustmentDirection,
      date: new Date(),
      paymentMethod: original.paymentMethod,
      note: `Reversal of entry #${original.entryNumber}`,
      reference: original.reference,
      balanceAfter: nextBalance,
      reversesEntry: original._id,
      createdBy: req.user!.id,
    });
    facility.outstandingBalance = nextBalance;
    await facility.save();

    await writeAudit({
      actor: req.user!.id,
      action: 'update',
      entity: 'CreditEntry',
      entityId: String(entry._id),
      after: { facilityId: id, reverses: entryId, via: 'delete-as-reversal' },
      req,
    });

    res.json({
      success: true,
      data: { facility, entry },
      message: 'Entry reversed (original retained for audit)',
    });
  })
);

router.delete(
  '/facilities/:id',
  authorize('transactions', 'delete'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const facility = await CreditFacility.findById(id);
    if (!facility) throw new NotFoundError('Credit facility not found');

    const entryCount = await CreditEntry.countDocuments({ facility: id });
    const force = String(req.query.force || '') === 'true' || !!req.body?.force;

    if (entryCount > 0 && !force) {
      throw new AppError(
        'Facility has ledger entries. Pass force=true to permanently delete this facility and its entries.',
        400
      );
    }

    if (entryCount > 0) {
      await CreditEntry.deleteMany({ facility: id });
    }
    await facility.deleteOne();

    await writeAudit({
      actor: req.user!.id,
      action: 'delete',
      entity: 'CreditFacility',
      entityId: id,
      after: { entryCount, force },
      req,
    });

    res.json({
      success: true,
      message:
        entryCount > 0
          ? 'Credit facility and its transactions deleted'
          : 'Credit facility deleted',
    });
  })
);

/** Delete a person credit account (and optionally linked facilities/entries with force). */
router.delete(
  '/parties/:id',
  authorize('transactions', 'delete'),
  asyncHandler(async (req, res) => {
    const id = paramId(req.params.id);
    const party = await CreditParty.findById(id);
    if (!party) throw new NotFoundError('Credit person not found');

    const facilities = await CreditFacility.find({ party: id }).select('_id').lean();
    const facilityIds = facilities.map((f) => f._id);
    const entryCount = facilityIds.length
      ? await CreditEntry.countDocuments({ facility: { $in: facilityIds } })
      : 0;
    const force = String(req.query.force || '') === 'true' || !!req.body?.force;

    if ((facilities.length > 0 || entryCount > 0) && !force) {
      throw new AppError(
        'This person has credit facilities or transactions. Pass force=true to delete the account and all linked credit data.',
        400
      );
    }

    if (facilityIds.length) {
      await CreditEntry.deleteMany({ facility: { $in: facilityIds } });
      await CreditFacility.deleteMany({ _id: { $in: facilityIds } });
    }
    await party.deleteOne();

    await writeAudit({
      actor: req.user!.id,
      action: 'delete',
      entity: 'CreditParty',
      entityId: id,
      after: { facilities: facilities.length, entryCount, force },
      req,
    });

    res.json({ success: true, message: 'Person credit account deleted' });
  })
);

export default router;
