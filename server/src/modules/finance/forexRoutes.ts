import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import fs from 'fs';
import { authenticate, authorize, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, ForbiddenError, NotFoundError } from '../../utils/AppError.js';
import { writeAudit } from '../../utils/audit.js';
import { paginate } from '../../utils/pagination.js';
import { notifyUsers } from '../../utils/notify.js';
import { upload, finalizeUploadedFile } from '../../middleware/upload.js';
import { User } from '../../models/User.js';
import { DocumentFile } from '../../models/Document.js';
import {
  ForexRequest,
  nextForexTransactionId,
  recomputeForexTotals,
  type IForexFile,
  type IForexRequest,
} from '../../models/ForexRequest.js';
import { isForexDesignation } from '../../utils/forex.js';
import { roundMoney } from '../../utils/money.js';
import {
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  subMonths,
} from 'date-fns';

const router = Router();
router.use(authenticate);

function forexPeriodRange(period?: string, from?: string, to?: string) {
  const now = new Date();
  if (from || to) {
    const end = to ? endOfDay(new Date(to)) : endOfDay(now);
    const start = from ? startOfDay(new Date(from)) : startOfDay(subMonths(end, 1));
    return { start, end };
  }
  switch (period) {
    case 'today':
      return { start: startOfDay(now), end: endOfDay(now) };
    case 'this_week':
      return { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) };
    case 'this_month':
      return { start: startOfMonth(now), end: endOfMonth(now) };
    case 'this_year':
      return { start: startOfYear(now), end: endOfYear(now) };
    case 'all':
      return { start: new Date(0), end: endOfDay(now) };
    default:
      return { start: startOfMonth(now), end: endOfMonth(now) };
  }
}

function paramId(id: string | string[] | undefined): string {
  if (Array.isArray(id)) return id[0] || '';
  return id || '';
}

function asOid(id: string) {
  return id as unknown as import('mongoose').Types.ObjectId;
}

function pushHistory(doc: IForexRequest, action: string, by: string, note?: string) {
  doc.history.push({
    action,
    by: asOid(by),
    at: new Date(),
    note,
  });
}

function isPrivileged(role: string) {
  return role === 'ceo' || role === 'manager';
}

async function loadUserDesignation(userId: string) {
  const user = await User.findById(userId).select('designation role status').lean();
  return user;
}

async function assertCanAccess(doc: IForexRequest, userId: string, role: string) {
  if (isPrivileged(role)) return;
  if (String(doc.assignedTo) !== String(userId)) {
    throw new ForbiddenError('You can only access Forex requests assigned to you');
  }
  const me = await loadUserDesignation(userId);
  if (!isForexDesignation(me?.designation)) {
    throw new ForbiddenError('Only FOREX designation staff can access assigned requests');
  }
}

async function assertAssignedForexEmployee(doc: IForexRequest, userId: string) {
  if (!doc.assignedTo || String(doc.assignedTo) !== String(userId)) {
    throw new ForbiddenError('Only the assigned Forex employee can perform this action');
  }
  const me = await loadUserDesignation(userId);
  if (!isForexDesignation(me?.designation)) {
    throw new ForbiddenError('FOREX designation required');
  }
}

async function fileFromUpload(
  file: Express.Multer.File | undefined,
  userId: string
): Promise<IForexFile | undefined> {
  if (!file) return undefined;
  const finalized = await finalizeUploadedFile(file);
  let hash: string | undefined;
  try {
    if (file.path && fs.existsSync(file.path)) {
      hash = crypto.createHash('sha256').update(fs.readFileSync(file.path)).digest('hex');
    }
  } catch {
    /* optional */
  }
  const attachment: IForexFile = {
    name: finalized.name,
    url: finalized.url,
    mime: finalized.mime,
    size: finalized.size,
    hash,
    uploadedBy: asOid(userId),
    createdAt: new Date(),
  };
  // Ensure non-CEO roles can download via /files when storage is local
  if (finalized.url && !/^https?:\/\//i.test(finalized.url)) {
    await DocumentFile.create({
      name: attachment.name,
      url: attachment.url,
      mime: attachment.mime || 'application/octet-stream',
      size: attachment.size || 0,
      uploadedBy: asOid(userId),
      owner: asOid(userId),
      folder: 'forex',
      visibility: 'company',
      kind: 'file',
    }).catch(() => null);
  }
  return attachment;
}

const POPULATE_PATHS = [
  'assignedTo',
  'createdBy',
  'forexDecision.by',
  'comments.user',
  'history.by',
  'transfers.submittedBy',
  'transfers.reviewedBy',
];

async function populateForex(doc: InstanceType<typeof ForexRequest> | null) {
  if (!doc) return null;
  return doc.populate([
    { path: 'assignedTo', select: 'name email designation role avatar' },
    { path: 'createdBy', select: 'name email role avatar' },
    { path: 'forexDecision.by', select: 'name email' },
    { path: 'comments.user', select: 'name email avatar' },
    { path: 'history.by', select: 'name email' },
    { path: 'transfers.submittedBy', select: 'name email' },
    { path: 'transfers.reviewedBy', select: 'name email' },
  ]);
}

/** Active Forex employees for assignment picker */
router.get(
  '/employees',
  authorize('forex_requests', 'read'),
  asyncHandler(async (req, res) => {
    if (!isPrivileged(req.user!.role)) {
      throw new ForbiddenError('Only CEO/Manager can list Forex employees');
    }
    const users = await User.find({
      status: 'active',
      designation: { $regex: /^\s*forex\s*$/i },
    })
      .select('name email designation role department avatar employeeId')
      .sort({ name: 1 })
      .lean();
    res.json({ success: true, data: users });
  })
);

/**
 * Live USD → INR rate from public online feeds (no API key).
 * Fetches several mid-market sources in parallel and returns the median.
 */
router.get(
  '/exchange-rate',
  authorize('forex_requests', 'read'),
  asyncHandler(async (_req, res) => {
    const sources: { name: string; url: string; parse: (json: any) => number | null }[] = [
      {
        // Frequently updated CDN feed — usually close to XE / Google mid-market
        name: 'currency-api',
        url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
        parse: (json) => {
          const rate = Number(json?.usd?.inr ?? json?.USD?.INR);
          return rate > 0 ? rate : null;
        },
      },
      {
        name: 'currency-api-fallback',
        url: 'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
        parse: (json) => {
          const rate = Number(json?.usd?.inr ?? json?.USD?.INR);
          return rate > 0 ? rate : null;
        },
      },
      {
        name: 'open-er-api',
        url: 'https://open.er-api.com/v6/latest/USD',
        parse: (json) => {
          const rate = Number(json?.rates?.INR);
          return rate > 0 ? rate : null;
        },
      },
      {
        name: 'exchangerate-api',
        url: 'https://api.exchangerate-api.com/v4/latest/USD',
        parse: (json) => {
          const rate = Number(json?.rates?.INR);
          return rate > 0 ? rate : null;
        },
      },
      {
        name: 'frankfurter',
        url: 'https://api.frankfurter.app/latest?from=USD&to=INR',
        parse: (json) => {
          const rate = Number(json?.rates?.INR);
          return rate > 0 ? rate : null;
        },
      },
    ];

    async function fetchOne(source: (typeof sources)[number]) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(source.url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) return null;
        const json = await resp.json();
        const rate = source.parse(json);
        if (!rate) return null;
        return { name: source.name, rate };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }

    const results = (await Promise.all(sources.map(fetchOne))).filter(
      (r): r is { name: string; rate: number } => !!r && r.rate > 0
    );

    if (!results.length) {
      throw new AppError(
        'Could not fetch live USD→INR rate from online sources. Check server internet and try again.',
        502,
        'EXCHANGE_RATE_UNAVAILABLE'
      );
    }

    const sorted = [...results].sort((a, b) => a.rate - b.rate);
    const mid = sorted[Math.floor(sorted.length / 2)];
    const rate = Math.round(mid.rate * 10000) / 10000;

    res.json({
      success: true,
      data: {
        base: 'USD',
        quote: 'INR',
        rate,
        fetchedAt: new Date().toISOString(),
        source: mid.name,
        samples: results.map((r) => ({
          source: r.name,
          rate: Math.round(r.rate * 10000) / 10000,
        })),
      },
    });
  })
);

/** Admin analytics — all Forex requests company-wide (period-filtered like Finance Overview) */
router.get(
  '/analytics',
  requireRoles('ceo', 'manager'),
  authorize('forex_requests', 'read'),
  asyncHandler(async (req, res) => {
    const period = String(req.query.period || 'this_month');
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    const { start, end } = forexPeriodRange(
      period,
      period === 'custom' ? from : undefined,
      period === 'custom' ? to : undefined
    );

    const rows = await ForexRequest.find({
      createdAt: { $gte: start, $lte: end },
    })
      .select(
        'transactionId status requestedUsdAmount totalUsdSent remainingUsd inrAmountSent exchangeRate assignedTo createdBy dueDate createdAt forexProvider paymentPurpose transfers'
      )
      .populate('assignedTo', 'name email designation')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    const now = new Date();
    let totalRequestedUsd = 0;
    let totalSentUsd = 0;
    let totalDueUsd = 0;
    let totalInrSent = 0;
    let overdueCount = 0;
    let pendingTransferUsd = 0;
    const byStatus: Record<string, number> = {};
    const byAssigneeMap = new Map<
      string,
      { name: string; count: number; requestedUsd: number; sentUsd: number; dueUsd: number }
    >();

    for (const r of rows) {
      const requested = Number(r.requestedUsdAmount) || 0;
      const sent = Number(r.totalUsdSent) || 0;
      const due = Number(r.remainingUsd) || Math.max(0, requested - sent);
      totalRequestedUsd += requested;
      totalSentUsd += sent;
      totalDueUsd += due;
      totalInrSent += Number(r.inrAmountSent) || 0;
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;

      const pending = (r.transfers || [])
        .filter((t: { status?: string }) => t.status === 'pending_approval')
        .reduce((s: number, t: { usdAmountSent?: number }) => s + (Number(t.usdAmountSent) || 0), 0);
      pendingTransferUsd += pending;

      if (
        r.dueDate &&
        new Date(r.dueDate) < now &&
        !['COMPLETED', 'FOREX_REJECTED', 'CANCELLED'].includes(r.status) &&
        due > 0
      ) {
        overdueCount += 1;
      }

      const assignee = r.assignedTo as { _id?: unknown; name?: string } | string | null | undefined;
      const assigneeId =
        assignee && typeof assignee === 'object' && assignee._id
          ? String(assignee._id)
          : assignee
            ? String(assignee)
            : 'unassigned';
      const assigneeName =
        assignee && typeof assignee === 'object' && assignee.name
          ? assignee.name
          : assigneeId === 'unassigned'
            ? 'Unassigned'
            : 'Unknown';
      const cur = byAssigneeMap.get(assigneeId) || {
        name: assigneeName,
        count: 0,
        requestedUsd: 0,
        sentUsd: 0,
        dueUsd: 0,
      };
      cur.count += 1;
      cur.requestedUsd += requested;
      cur.sentUsd += sent;
      cur.dueUsd += due;
      byAssigneeMap.set(assigneeId, cur);
    }

    const byAssignee = [...byAssigneeMap.entries()]
      .map(([id, v]) => ({
        assigneeId: id,
        name: v.name,
        count: v.count,
        requestedUsd: Math.round(v.requestedUsd * 100) / 100,
        sentUsd: Math.round(v.sentUsd * 100) / 100,
        dueUsd: Math.round(v.dueUsd * 100) / 100,
      }))
      .sort((a, b) => b.requestedUsd - a.requestedUsd);

    const statusBreakdown = Object.entries(byStatus).map(([status, count]) => ({
      status,
      label: status.replace(/_/g, ' '),
      count,
    }));

    // Monthly trend (last 6 months) by createdAt requested USD
    const monthlyMap = new Map<string, { requestedUsd: number; sentUsd: number; count: number }>();
    for (const r of rows) {
      const d = r.createdAt ? new Date(r.createdAt) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const cur = monthlyMap.get(key) || { requestedUsd: 0, sentUsd: 0, count: 0 };
      cur.requestedUsd += Number(r.requestedUsdAmount) || 0;
      cur.sentUsd += Number(r.totalUsdSent) || 0;
      cur.count += 1;
      monthlyMap.set(key, cur);
    }
    const monthly = [...monthlyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([month, v]) => ({
        month,
        requestedUsd: Math.round(v.requestedUsd * 100) / 100,
        sentUsd: Math.round(v.sentUsd * 100) / 100,
        count: v.count,
      }));

    const completedCount = byStatus.COMPLETED || 0;
    const partialCount = (byStatus.PARTIALLY_PAID || 0) + (byStatus.AWAITING_CEO_APPROVAL || 0);

    res.json({
      success: true,
      data: {
        period,
        range: { start, end },
        totals: {
          requests: rows.length,
          totalRequestedUsd: Math.round(totalRequestedUsd * 100) / 100,
          totalSentUsd: Math.round(totalSentUsd * 100) / 100,
          totalDueUsd: Math.round(totalDueUsd * 100) / 100,
          totalInrSent: Math.round(totalInrSent * 100) / 100,
          pendingTransferUsd: Math.round(pendingTransferUsd * 100) / 100,
          overdueCount,
          completedCount,
          partialCount,
          coveragePct:
            totalRequestedUsd > 0
              ? Math.round((totalSentUsd / totalRequestedUsd) * 100)
              : 0,
        },
        statusBreakdown,
        byAssignee,
        monthly,
        recent: rows.slice(0, 25).map((r) => ({
          _id: r._id,
          transactionId: r.transactionId,
          status: r.status,
          requestedUsdAmount: r.requestedUsdAmount,
          totalUsdSent: r.totalUsdSent,
          remainingUsd: r.remainingUsd,
          assignedTo: r.assignedTo,
          createdBy: r.createdBy,
          dueDate: r.dueDate,
          createdAt: r.createdAt,
          paymentPurpose: r.paymentPurpose,
          forexProvider: r.forexProvider,
        })),
      },
    });
  })
);

router.get(
  '/',
  authorize('forex_requests', 'read'),
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim();
    const due = String(req.query.due || '').trim();

    if (!isPrivileged(req.user!.role)) {
      const me = await loadUserDesignation(req.user!.id);
      if (!isForexDesignation(me?.designation)) {
        res.json({
          success: true,
          data: { items: [], total: 0, page: 1, pages: 0, statusCounts: {} },
        });
        return;
      }
      filter.assignedTo = req.user!.id;
    }

    if (status && status !== 'all') filter.status = status;
    if (search) {
      filter.$or = [
        { transactionId: { $regex: search, $options: 'i' } },
        { forexProvider: { $regex: search, $options: 'i' } },
        { paymentPurpose: { $regex: search, $options: 'i' } },
        { inrPaymentReference: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
      ];
    }
    if (due === 'overdue') {
      filter.dueDate = { $lt: new Date() };
      filter.status = {
        $nin: ['COMPLETED', 'FOREX_REJECTED', 'CANCELLED'],
      };
    } else if (due === 'upcoming') {
      const in7 = new Date();
      in7.setDate(in7.getDate() + 7);
      filter.dueDate = { $gte: new Date(), $lte: in7 };
      filter.status = { $nin: ['COMPLETED', 'FOREX_REJECTED', 'CANCELLED'] };
    }

    const data = await paginate(ForexRequest, filter, req, POPULATE_PATHS);

    const countMatch: Record<string, unknown> = {};
    if (!isPrivileged(req.user!.role)) countMatch.assignedTo = req.user!.id;
    const counts = await ForexRequest.aggregate([
      { $match: countMatch },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    const statusCounts: Record<string, number> = {};
    for (const c of counts) statusCounts[c._id] = c.count;

    res.json({
      success: true,
      data: {
        ...data,
        statusCounts,
      },
    });
  })
);

router.get(
  '/:id',
  authorize('forex_requests', 'read'),
  asyncHandler(async (req, res) => {
    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    await assertCanAccess(doc, req.user!.id, req.user!.role);

    // Heal stuck PARTIALLY_PAID (etc.) when a transfer is still pending CEO approval
    const prevStatus = doc.status;
    const prevSent = doc.totalUsdSent;
    const prevDue = doc.remainingUsd;
    recomputeForexTotals(doc);
    if (
      doc.status !== prevStatus ||
      doc.totalUsdSent !== prevSent ||
      doc.remainingUsd !== prevDue
    ) {
      doc.markModified('transfers');
      await doc.save();
    }

    res.json({ success: true, data: await populateForex(doc) });
  })
);

/** CEO/Manager: edit Forex request fields */
router.patch(
  '/:id',
  requireRoles('ceo', 'manager'),
  authorize('forex_requests', 'update'),
  upload.fields([
    { name: 'inrPaymentScreenshot', maxCount: 1 },
    { name: 'attachments', maxCount: 8 },
  ]),
  asyncHandler(async (req, res) => {
    const emptyToUndef = (v: unknown) =>
      v === undefined || v === null || String(v).trim() === '' ? undefined : v;

    const body = z
      .object({
        requestDate: z.preprocess(emptyToUndef, z.coerce.date().optional()),
        requestedUsdAmount: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),
        inrAmountSent: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),
        exchangeRate: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),
        forexProvider: z.string().trim().max(200).optional().or(z.literal('')),
        paymentMethod: z.string().trim().max(120).optional().or(z.literal('')),
        inrPaymentReference: z.string().trim().max(200).optional().or(z.literal('')),
        paymentPurpose: z.string().trim().max(500).optional().or(z.literal('')),
        dueDate: z.preprocess(emptyToUndef, z.coerce.date().optional().nullable()),
        description: z.string().trim().max(4000).optional().or(z.literal('')),
        assignedTo: z.string().optional().or(z.literal('')),
        clearAssignee: z.preprocess(
          (v) => v === true || v === 'true' || v === '1',
          z.boolean().optional()
        ),
      })
      .parse(req.body);

    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    if (doc.status === 'CANCELLED') {
      throw new AppError('Cancelled Forex requests cannot be edited', 400, 'CANCELLED');
    }

    const before = {
      requestedUsdAmount: doc.requestedUsdAmount,
      assignedTo: doc.assignedTo ? String(doc.assignedTo) : null,
      status: doc.status,
    };

    if (body.requestDate) doc.requestDate = body.requestDate;
    if (body.inrAmountSent !== undefined) doc.inrAmountSent = roundMoney(body.inrAmountSent || 0);
    if (body.exchangeRate !== undefined) doc.exchangeRate = body.exchangeRate || 0;
    if (body.forexProvider !== undefined) doc.forexProvider = body.forexProvider || '';
    if (body.paymentMethod !== undefined) doc.paymentMethod = body.paymentMethod || '';
    if (body.inrPaymentReference !== undefined) {
      doc.inrPaymentReference = body.inrPaymentReference || undefined;
    }
    if (body.paymentPurpose !== undefined) doc.paymentPurpose = body.paymentPurpose || '';
    if (body.dueDate !== undefined) doc.dueDate = body.dueDate || undefined;
    if (body.description !== undefined) doc.description = body.description || undefined;

    if (body.requestedUsdAmount !== undefined) {
      const nextRequested = roundMoney(body.requestedUsdAmount || 0);
      const sent = Number(doc.totalUsdSent) || 0;
      if (nextRequested < sent) {
        throw new AppError(
          `Requested USD ($${nextRequested}) cannot be less than already sent ($${sent})`,
          400,
          'AMOUNT_BELOW_SENT'
        );
      }
      doc.requestedUsdAmount = nextRequested;
      recomputeForexTotals(doc);
    }

    let assigneeChanged = false;
    let assigneeName = 'unassigned';
    if (body.clearAssignee) {
      doc.assignedTo = undefined;
      assigneeChanged = true;
    } else if (body.assignedTo !== undefined) {
      if (!body.assignedTo.trim()) {
        doc.assignedTo = undefined;
        assigneeChanged = true;
      } else {
        const assignee = await User.findById(body.assignedTo)
          .select('name email designation status')
          .lean();
        if (!assignee || assignee.status !== 'active') {
          throw new AppError('Assigned Forex employee not found or inactive', 400, 'INVALID_ASSIGNEE');
        }
        if (!isForexDesignation(assignee.designation)) {
          throw new AppError('Assignee must have FOREX designation', 400, 'NOT_FOREX_EMPLOYEE');
        }
        const prev = doc.assignedTo ? String(doc.assignedTo) : '';
        if (prev !== String(assignee._id)) {
          doc.assignedTo = asOid(String(assignee._id));
          assigneeChanged = true;
          assigneeName = assignee.name;
        }
      }
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const inrShot = await fileFromUpload(files?.inrPaymentScreenshot?.[0], req.user!.id);
    if (inrShot) doc.inrPaymentScreenshot = inrShot;
    for (const f of files?.attachments || []) {
      const att = await fileFromUpload(f, req.user!.id);
      if (att) doc.attachments.push(att);
    }

    pushHistory(
      doc,
      'edited',
      req.user!.id,
      assigneeChanged
        ? `Details updated · assignee → ${assigneeName}`
        : 'Details updated'
    );
    await doc.save();

    await writeAudit({
      actor: req.user!.id,
      action: 'update',
      entity: 'ForexRequest',
      entityId: String(doc._id),
      before,
      after: {
        requestedUsdAmount: doc.requestedUsdAmount,
        assignedTo: doc.assignedTo ? String(doc.assignedTo) : null,
        status: doc.status,
      },
      req,
    });

    if (assigneeChanged && doc.assignedTo) {
      await notifyUsers([String(doc.assignedTo)], {
        type: 'forex_request',
        title: 'Forex request assigned to you',
        message: `${doc.transactionId}: $${Number(doc.requestedUsdAmount).toLocaleString('en-US')}`,
        link: `/finance/forex?id=${doc._id}`,
        meta: { forexRequestId: String(doc._id), transactionId: doc.transactionId },
        email: true,
      });
    }

    res.json({ success: true, data: await populateForex(doc) });
  })
);

/** CEO/Manager: permanently delete a Forex request */
router.delete(
  '/:id',
  requireRoles('ceo', 'manager'),
  authorize('forex_requests', 'delete'),
  asyncHandler(async (req, res) => {
    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');

    const snapshot = {
      transactionId: doc.transactionId,
      status: doc.status,
      requestedUsdAmount: doc.requestedUsdAmount,
      totalUsdSent: doc.totalUsdSent,
      assignedTo: doc.assignedTo ? String(doc.assignedTo) : null,
    };

    await ForexRequest.deleteOne({ _id: doc._id });

    await writeAudit({
      actor: req.user!.id,
      action: 'delete',
      entity: 'ForexRequest',
      entityId: String(doc._id),
      before: snapshot,
      req,
    });

    res.json({ success: true, data: { deleted: true, transactionId: snapshot.transactionId } });
  })
);

router.post(
  '/',
  requireRoles('ceo', 'manager'),
  authorize('forex_requests', 'create'),
  upload.fields([
    { name: 'inrPaymentScreenshot', maxCount: 1 },
    { name: 'attachments', maxCount: 8 },
  ]),
  asyncHandler(async (req, res) => {
    const emptyToUndef = (v: unknown) =>
      v === undefined || v === null || String(v).trim() === '' ? undefined : v;

    const body = z
      .object({
        requestDate: z.preprocess(emptyToUndef, z.coerce.date().optional()),
        requestedUsdAmount: z.preprocess(
          emptyToUndef,
          z.coerce.number().min(0).optional()
        ),
        inrAmountSent: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),
        exchangeRate: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),
        forexProvider: z.string().trim().max(200).optional().or(z.literal('')),
        paymentMethod: z.string().trim().max(120).optional().or(z.literal('')),
        inrPaymentReference: z.string().trim().max(200).optional().or(z.literal('')),
        paymentPurpose: z.string().trim().max(500).optional().or(z.literal('')),
        dueDate: z.preprocess(emptyToUndef, z.coerce.date().optional().nullable()),
        description: z.string().trim().max(4000).optional().or(z.literal('')),
        assignedTo: z.string().optional().or(z.literal('')),
      })
      .parse(req.body);

    let assigneeName = 'unassigned';
    if (body.assignedTo?.trim()) {
      const assignee = await User.findById(body.assignedTo)
        .select('name email designation status')
        .lean();
      if (!assignee || assignee.status !== 'active') {
        throw new AppError('Assigned Forex employee not found or inactive', 400, 'INVALID_ASSIGNEE');
      }
      if (!isForexDesignation(assignee.designation)) {
        throw new AppError('Assignee must have FOREX designation', 400, 'NOT_FOREX_EMPLOYEE');
      }
      assigneeName = assignee.name;
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const inrShot = await fileFromUpload(files?.inrPaymentScreenshot?.[0], req.user!.id);
    const extra: IForexFile[] = [];
    for (const f of files?.attachments || []) {
      const att = await fileFromUpload(f, req.user!.id);
      if (att) extra.push(att);
    }

    const transactionId = await nextForexTransactionId();
    const requestedUsdAmount = roundMoney(body.requestedUsdAmount || 0);

    const doc = await ForexRequest.create({
      transactionId,
      requestDate: body.requestDate || new Date(),
      requestedUsdAmount,
      inrAmountSent: roundMoney(body.inrAmountSent || 0),
      exchangeRate: body.exchangeRate || 0,
      forexProvider: body.forexProvider || '',
      paymentMethod: body.paymentMethod || '',
      inrPaymentReference: body.inrPaymentReference || undefined,
      inrPaymentScreenshot: inrShot,
      paymentPurpose: body.paymentPurpose || '',
      dueDate: body.dueDate || undefined,
      description: body.description || undefined,
      attachments: extra,
      assignedTo: body.assignedTo?.trim() ? asOid(body.assignedTo) : undefined,
      createdBy: asOid(req.user!.id),
      status: 'PENDING_FOREX_APPROVAL',
      totalUsdSent: 0,
      remainingUsd: requestedUsdAmount,
      history: [
        {
          action: 'created',
          by: asOid(req.user!.id),
          at: new Date(),
          note: body.assignedTo?.trim() ? `Assigned to ${assigneeName}` : 'Created (unassigned)',
        },
      ],
    });

    await writeAudit({
      actor: req.user!.id,
      action: 'create',
      entity: 'ForexRequest',
      entityId: String(doc._id),
      after: {
        transactionId,
        assignedTo: body.assignedTo || null,
        requestedUsdAmount,
      },
      req,
    });

    if (body.assignedTo?.trim()) {
      await notifyUsers([body.assignedTo], {
        type: 'forex_request',
        title: 'New Forex request assigned',
        message: `${transactionId}: $${requestedUsdAmount.toLocaleString('en-US')}${
          body.paymentPurpose ? ` — ${body.paymentPurpose}` : ''
        }`,
        link: `/finance/forex?id=${doc._id}`,
        meta: { forexRequestId: String(doc._id), transactionId },
        email: true,
      });
    }

    res.status(201).json({
      success: true,
      data: await populateForex(await ForexRequest.findById(doc._id)),
    });
  })
);

/** Forex employee: approve / reject / request more info */
router.post(
  '/:id/forex-decision',
  authorize('forex_requests', 'approve'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        decision: z.enum(['approve', 'reject', 'request_info']),
        note: z.string().trim().max(2000).optional().or(z.literal('')),
        reason: z.string().trim().max(2000).optional().or(z.literal('')),
      })
      .parse(req.body);

    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    await assertAssignedForexEmployee(doc, req.user!.id);

    if (!['PENDING_FOREX_APPROVAL', 'INFO_REQUESTED'].includes(doc.status)) {
      throw new AppError('Request is not awaiting Forex review', 400, 'INVALID_STATUS');
    }

    if (body.decision === 'reject' && !body.reason?.trim()) {
      throw new AppError('Rejection reason is required', 400, 'REASON_REQUIRED');
    }
    if (body.decision === 'request_info' && !body.note?.trim()) {
      throw new AppError('Please describe what information is needed', 400, 'NOTE_REQUIRED');
    }

    const now = new Date();
    if (body.decision === 'approve') {
      doc.status = 'FOREX_APPROVED';
      doc.forexDecision = {
        by: asOid(req.user!.id),
        at: now,
        note: body.note || undefined,
      };
      pushHistory(doc, 'forex_approved', req.user!.id, body.note || undefined);
    } else if (body.decision === 'reject') {
      doc.status = 'FOREX_REJECTED';
      doc.forexDecision = {
        by: asOid(req.user!.id),
        at: now,
        reason: body.reason,
        note: body.note || undefined,
      };
      pushHistory(doc, 'forex_rejected', req.user!.id, body.reason);
    } else {
      doc.status = 'INFO_REQUESTED';
      doc.infoRequestNote = body.note;
      doc.forexDecision = {
        by: asOid(req.user!.id),
        at: now,
        note: body.note,
      };
      pushHistory(doc, 'info_requested', req.user!.id, body.note);
    }

    await doc.save();

    const notifyIds = [String(doc.createdBy)];
    if (body.decision === 'approve') {
      await notifyUsers(notifyIds, {
        type: 'forex_request',
        title: `${doc.transactionId} approved by Forex`,
        message: body.note || 'Forex employee approved the request. USD transfers can begin.',
        link: `/finance/forex?id=${doc._id}`,
        email: true,
      });
    } else if (body.decision === 'reject') {
      await notifyUsers(notifyIds, {
        type: 'forex_request',
        title: `${doc.transactionId} rejected by Forex`,
        message: body.reason || 'Request rejected',
        link: `/finance/forex?id=${doc._id}`,
        email: true,
      });
    } else {
      await notifyUsers(notifyIds, {
        type: 'forex_request',
        title: `${doc.transactionId} needs more information`,
        message: body.note || 'Additional information requested',
        link: `/finance/forex?id=${doc._id}`,
        email: true,
      });
    }

    await writeAudit({
      actor: req.user!.id,
      action: `forex_${body.decision}`,
      entity: 'ForexRequest',
      entityId: String(doc._id),
      after: { status: doc.status },
      req,
    });

    res.json({ success: true, data: await populateForex(doc) });
  })
);

/** CEO/Manager respond to info request — add note/attachments, return to pending */
router.post(
  '/:id/provide-info',
  requireRoles('ceo', 'manager'),
  authorize('forex_requests', 'update'),
  upload.array('attachments', 8),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        note: z.string().trim().min(1).max(4000),
      })
      .parse(req.body);

    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    if (doc.status !== 'INFO_REQUESTED') {
      throw new AppError('Request is not waiting for additional information', 400, 'INVALID_STATUS');
    }

    for (const f of (req.files as Express.Multer.File[]) || []) {
      const att = await fileFromUpload(f, req.user!.id);
      if (att) doc.attachments.push(att);
    }
    doc.comments.push({
      user: asOid(req.user!.id),
      body: body.note,
      createdAt: new Date(),
    });
    doc.status = 'PENDING_FOREX_APPROVAL';
    doc.infoRequestNote = undefined;
    pushHistory(doc, 'info_provided', req.user!.id, body.note);
    await doc.save();

    await notifyUsers([String(doc.assignedTo)], {
      type: 'forex_request',
      title: `${doc.transactionId} updated — please re-review`,
      message: body.note.slice(0, 160),
      link: `/finance/forex?id=${doc._id}`,
      email: true,
    });

    res.json({ success: true, data: await populateForex(doc) });
  })
);

/** Assigned Forex employee submits a (partial) USD transfer */
router.post(
  '/:id/transfers',
  authorize('forex_requests', 'submit'),
  upload.fields([
    { name: 'dollarPaymentScreenshot', maxCount: 1 },
    { name: 'bankTransferReceipt', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        usdAmountSent: z.coerce.number().positive(),
        transferDate: z.coerce.date(),
        actualExchangeRate: z.coerce.number().min(0).optional().nullable(),
        forexCharges: z.coerce.number().min(0).optional().nullable(),
        bankTransferDetails: z.string().trim().max(2000).optional().or(z.literal('')),
        transactionReference: z.string().trim().max(200).optional().or(z.literal('')),
        comments: z.string().trim().max(2000).optional().or(z.literal('')),
      })
      .parse(req.body);

    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    await assertAssignedForexEmployee(doc, req.user!.id);

    if (
      !['FOREX_APPROVED', 'PARTIALLY_PAID', 'AWAITING_CEO_APPROVAL'].includes(doc.status)
    ) {
      throw new AppError('USD transfers are only allowed after Forex approval', 400, 'INVALID_STATUS');
    }

    recomputeForexTotals(doc);
    const amount = roundMoney(body.usdAmountSent);
    const pendingUsd = (doc.transfers || [])
      .filter((t) => t.status === 'pending_approval')
      .reduce((sum, t) => sum + (Number(t.usdAmountSent) || 0), 0);
    const availableUsd = Math.max(
      0,
      Math.round((Number(doc.requestedUsdAmount) - Number(doc.totalUsdSent) - pendingUsd) * 100) / 100
    );
    if (amount > availableUsd + 0.001) {
      throw new AppError(
        `Transfer exceeds remaining USD ($${availableUsd} available after pending transfers)`,
        400,
        'EXCEEDS_REMAINING'
      );
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const dollarShot = await fileFromUpload(files?.dollarPaymentScreenshot?.[0], req.user!.id);
    const bankReceipt = await fileFromUpload(files?.bankTransferReceipt?.[0], req.user!.id);

    doc.transfers.push({
      usdAmountSent: amount,
      transferDate: body.transferDate,
      actualExchangeRate: body.actualExchangeRate ?? undefined,
      forexCharges: body.forexCharges ?? undefined,
      bankTransferDetails: body.bankTransferDetails || undefined,
      transactionReference: body.transactionReference || undefined,
      dollarPaymentScreenshot: dollarShot,
      bankTransferReceipt: bankReceipt,
      comments: body.comments || undefined,
      status: 'pending_approval',
      submittedBy: asOid(req.user!.id),
      submittedAt: new Date(),
    });

    recomputeForexTotals(doc);
    // Force status so 2nd/3rd partial payments always show in CEO approval queue
    doc.status = 'AWAITING_CEO_APPROVAL';
    doc.markModified('transfers');
    pushHistory(doc, 'transfer_submitted', req.user!.id, `$${amount} transfer submitted`);
    await doc.save();

    const creatorsAndManagers = await User.find({
      status: 'active',
      role: { $in: ['ceo', 'manager'] },
    })
      .select('_id')
      .lean();
    await notifyUsers(
      creatorsAndManagers.map((u) => String(u._id)),
      {
        type: 'forex_request',
        title: `${doc.transactionId}: USD transfer awaiting approval`,
        message: `$${amount.toLocaleString('en-US')} submitted for approval`,
        link: `/finance/forex?id=${doc._id}`,
        email: true,
      }
    );

    res.status(201).json({ success: true, data: await populateForex(doc) });
  })
);

/** CEO/Manager approve or reject a USD transfer */
router.post(
  '/:id/transfers/:transferId/decision',
  requireRoles('ceo', 'manager'),
  authorize('forex_requests', 'approve'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        decision: z.enum(['approve', 'reject']),
        note: z.string().trim().max(2000).optional().or(z.literal('')),
      })
      .parse(req.body);

    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');

    const transferId = paramId(req.params.transferId);
    const transfer = doc.transfers.find((t) => String(t._id) === transferId);
    if (!transfer) throw new NotFoundError('Transfer not found');
    if (transfer.status !== 'pending_approval') {
      throw new AppError('Transfer already reviewed', 400, 'ALREADY_REVIEWED');
    }

    if (body.decision === 'reject' && !body.note?.trim()) {
      throw new AppError('Rejection note is required', 400, 'NOTE_REQUIRED');
    }

    transfer.status = body.decision === 'approve' ? 'approved' : 'rejected';
    transfer.reviewedBy = asOid(req.user!.id);
    transfer.reviewedAt = new Date();
    transfer.reviewNote = body.note || undefined;

    recomputeForexTotals(doc);
    doc.markModified('transfers');
    pushHistory(
      doc,
      body.decision === 'approve' ? 'transfer_approved' : 'transfer_rejected',
      req.user!.id,
      body.note || `$${transfer.usdAmountSent}`
    );
    await doc.save();

    await notifyUsers([String(doc.assignedTo)], {
      type: 'forex_request',
      title:
        body.decision === 'approve'
          ? `${doc.transactionId}: transfer approved`
          : `${doc.transactionId}: transfer rejected`,
      message:
        body.note ||
        (body.decision === 'approve'
          ? `$${transfer.usdAmountSent} approved`
          : `$${transfer.usdAmountSent} rejected`),
      link: `/finance/forex?id=${doc._id}`,
      email: true,
    });

    await writeAudit({
      actor: req.user!.id,
      action: `transfer_${body.decision}`,
      entity: 'ForexRequest',
      entityId: String(doc._id),
      after: { transferId: String(transfer._id), status: transfer.status, requestStatus: doc.status },
      req,
    });

    res.json({ success: true, data: await populateForex(doc) });
  })
);

router.post(
  '/:id/comments',
  authorize('forex_requests', 'update'),
  asyncHandler(async (req, res) => {
    const body = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    await assertCanAccess(doc, req.user!.id, req.user!.role);

    doc.comments.push({
      user: asOid(req.user!.id),
      body: body.body,
      createdAt: new Date(),
    });
    pushHistory(doc, 'comment', req.user!.id, body.body.slice(0, 120));
    await doc.save();

    const notifyTarget =
      String(doc.assignedTo) === req.user!.id
        ? String(doc.createdBy)
        : String(doc.assignedTo);
    if (notifyTarget !== req.user!.id) {
      await notifyUsers([notifyTarget], {
        type: 'forex_request',
        title: `${doc.transactionId}: new comment`,
        message: body.body.slice(0, 140),
        link: `/finance/forex?id=${doc._id}`,
        email: false,
      });
    }

    res.json({ success: true, data: await populateForex(doc) });
  })
);

router.post(
  '/:id/attachments',
  authorize('forex_requests', 'update'),
  upload.array('attachments', 8),
  asyncHandler(async (req, res) => {
    const doc = await ForexRequest.findById(paramId(req.params.id));
    if (!doc) throw new NotFoundError('Forex request not found');
    await assertCanAccess(doc, req.user!.id, req.user!.role);

    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) throw new AppError('No files uploaded', 400);

    for (const f of files) {
      const att = await fileFromUpload(f, req.user!.id);
      if (att) doc.attachments.push(att);
    }
    pushHistory(doc, 'attachments_added', req.user!.id, `${files.length} file(s)`);
    await doc.save();

    res.json({ success: true, data: await populateForex(doc) });
  })
);

export default router;
