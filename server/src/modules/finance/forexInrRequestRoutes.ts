import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize, authorizeAny, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, ForbiddenError, NotFoundError } from '../../utils/AppError.js';
import { writeAudit } from '../../utils/audit.js';
import { paginate } from '../../utils/pagination.js';
import { notifyCeos, notifyUsers } from '../../utils/notify.js';
import { upload, finalizeUploadedFile } from '../../middleware/upload.js';
import { Approval } from '../../models/Approval.js';
import { Transaction } from '../../models/Transaction.js';
import { User } from '../../models/User.js';
import {
  ForexInrRequest,
  nextForexInrRequestNumber,
} from '../../models/ForexInrRequest.js';
import { getSettings } from '../../models/Settings.js';
import { memoryCache } from '../../utils/cache.js';
import { isForexDesignation } from '../../utils/forex.js';
import { roundMoney } from '../../utils/money.js';

const router = Router();
router.use(authenticate);

function hasPaymentDetail(details: {
  upiId?: string;
  bankAccountNumber?: string;
  qrCode?: { url?: string };
}): boolean {
  return !!(
    (details.upiId && details.upiId.trim()) ||
    (details.bankAccountNumber && details.bankAccountNumber.trim()) ||
    details.qrCode?.url
  );
}

function pushHistory(
  doc: InstanceType<typeof ForexInrRequest>,
  action: string,
  by: string,
  note?: string
) {
  doc.history.push({
    action,
    by: by as unknown as import('mongoose').Types.ObjectId,
    at: new Date(),
    note,
  });
}

async function assertForexCreator(userId: string) {
  const me = await User.findById(userId).select('designation role').lean();
  if (!me) throw new ForbiddenError('User not found');
  // CEO/Manager, FOREX designation, or any finance/employee already allowed on Forex module
  if (me.role === 'ceo' || me.role === 'manager') return me;
  if (me.role === 'finance' || me.role === 'employee') return me;
  if (isForexDesignation(me.designation)) return me;
  throw new ForbiddenError('Not allowed to create USD→INR requests');
}

async function createAmountApproval(
  doc: InstanceType<typeof ForexInrRequest>,
  userId: string,
  email: string
) {
  const settings = await getSettings();
  const approval = await Approval.create({
    type: 'forex_inr_request',
    refModel: 'ForexInrRequest',
    refId: doc._id,
    amount: doc.inrAmount,
    currency: 'INR',
    title: `Forex INR #${doc.requestNumber}: $${doc.usdAmount} → ₹${doc.inrAmount}`,
    description: `${doc.purpose} — ${doc.payeeName}`,
    priority:
      doc.inrAmount >= settings.alertThresholds.approvalCriticalAmount ? 'critical' : 'medium',
    requestedBy: userId,
    status: 'pending',
    history: [{ action: 'submitted', by: userId, at: new Date() }],
  });
  doc.amountApproval = approval._id;
  await notifyCeos({
    type: 'forex_request',
    title: 'Forex USD→INR request pending',
    message: `${email} requested ₹${doc.inrAmount} for $${doc.usdAmount} (FXI #${doc.requestNumber})`,
    link: '/finance/forex?tab=inr',
  });
  return approval;
}

async function createProofApproval(
  doc: InstanceType<typeof ForexInrRequest>,
  userId: string,
  email: string
) {
  const settings = await getSettings();
  const amount = doc.approvedInrAmount ?? doc.inrAmount;
  const approval = await Approval.create({
    type: 'forex_inr_request_proof',
    refModel: 'ForexInrRequest',
    refId: doc._id,
    amount,
    currency: 'INR',
    title: `Forex INR proof #${doc.requestNumber}`,
    description: `Payment proof for $${doc.usdAmount} → ₹${amount}`,
    priority: amount >= settings.alertThresholds.approvalCriticalAmount ? 'critical' : 'medium',
    requestedBy: userId,
    status: 'pending',
    history: [{ action: 'submitted', by: userId, at: new Date() }],
  });
  doc.proofApproval = approval._id;
  await notifyCeos({
    type: 'forex_request',
    title: 'Forex INR proof awaiting final approval',
    message: `${email} uploaded INR payment proof for FXI #${doc.requestNumber}`,
    link: '/finance/forex?tab=inr',
  });
  return approval;
}

async function markPaidAndCreateFinanceEntry(
  doc: InstanceType<typeof ForexInrRequest>,
  userId: string
) {
  if (doc.transaction) {
    doc.status = 'paid';
    return;
  }

  const inr = doc.approvedInrAmount ?? doc.inrAmount;
  const tx = await Transaction.create({
    type: 'expense',
    category: 'Forex INR Settlement',
    amount: inr,
    title: `Forex INR #${doc.requestNumber} — ${doc.payeeName}`,
    description: [
      doc.purpose,
      `USD exchanged: $${doc.usdAmount}`,
      `Rate: ${doc.approvedExchangeRate ?? doc.exchangeRate}`,
      doc.description || '',
    ]
      .filter(Boolean)
      .join(' · '),
    currency: 'INR',
    date: new Date(),
    receipt: doc.screenshot
      ? { name: doc.screenshot.name, url: doc.screenshot.url }
      : undefined,
    attachment: doc.screenshot
      ? {
          name: doc.screenshot.name,
          url: doc.screenshot.url,
          mime: doc.screenshot.mime,
          size: doc.screenshot.size,
        }
      : undefined,
    paymentMethod: doc.paymentDetails?.upiId ? 'UPI' : 'Bank Transfer',
    status: 'paid',
    invoiceNumber: doc.transactionId || undefined,
    notes: [
      `Forex INR Request #${doc.requestNumber}`,
      `USD: ${doc.usdAmount}`,
      doc.transactionId ? `Txn/UTR: ${doc.transactionId}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    createdBy: userId,
  });

  doc.transaction = tx._id;
  doc.status = 'paid';
  memoryCache.delPrefix('finance');
}

export async function applyForexInrAmountDecision(
  id: string,
  approved: boolean,
  actorId: string,
  reason?: string
) {
  const doc = await ForexInrRequest.findById(id);
  if (!doc) return null;
  if (doc.status !== 'pending') return doc;

  if (approved) {
    doc.status = 'approved';
    doc.approvedInrAmount = doc.inrAmount;
    doc.approvedExchangeRate = doc.exchangeRate;
    doc.approvedBy = actorId as unknown as import('mongoose').Types.ObjectId;
    doc.approvedAt = new Date();
    pushHistory(doc, 'amount_approved', actorId, 'CEO approved USD→INR amount — pay INR');
  } else {
    doc.status = 'rejected';
    doc.rejectedBy = actorId as unknown as import('mongoose').Types.ObjectId;
    doc.rejectedAt = new Date();
    doc.rejectionReason = reason;
    pushHistory(doc, 'rejected', actorId, reason || 'Rejected by CEO');
  }
  await doc.save();

  await notifyUsers([String(doc.createdBy)], {
    type: 'forex_request',
    title: approved ? 'Forex INR request approved' : 'Forex INR request rejected',
    message: `FXI #${doc.requestNumber} was ${approved ? 'approved — CEO may pay INR' : 'rejected'}${
      reason ? `: ${reason}` : ''
    }`,
    link: '/finance/forex?tab=inr',
  });

  return doc;
}

export async function applyForexInrProofDecision(
  id: string,
  approved: boolean,
  actorId: string,
  reason?: string
) {
  const doc = await ForexInrRequest.findById(id);
  if (!doc) return null;
  if (doc.status !== 'awaiting_final_approval') return doc;

  if (approved) {
    await markPaidAndCreateFinanceEntry(doc, actorId);
    doc.finalApprovedBy = actorId as unknown as import('mongoose').Types.ObjectId;
    doc.finalApprovedAt = new Date();
    pushHistory(doc, 'proof_approved', actorId, 'CEO confirmed INR payment — marked Paid');
  } else {
    doc.status = 'approved';
    pushHistory(
      doc,
      'proof_rejected',
      actorId,
      reason || 'CEO rejected proof — return for correction'
    );
    doc.screenshot = undefined;
    doc.screenshotUploadedAt = undefined;
    doc.screenshotUploadedBy = undefined;
  }
  await doc.save();

  await notifyUsers(
    [String(doc.createdBy), String(doc.screenshotUploadedBy || doc.createdBy)].filter(Boolean),
    {
      type: 'forex_request',
      title: approved ? 'Forex INR settlement paid' : 'Forex INR proof needs correction',
      message: `FXI #${doc.requestNumber}: ${
        approved ? 'marked Paid and added to Finance' : reason || 'screenshot rejected'
      }`,
      link: '/finance/forex?tab=inr',
    }
  );

  return doc;
}

// GET /
router.get(
  '/',
  authorize('forex_requests', 'read'),
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { payeeName: { $regex: q, $options: 'i' } },
        { purpose: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
        { transactionId: { $regex: q, $options: 'i' } },
      ];
      const asNum = Number(q.replace(/\D/g, ''));
      if (!Number.isNaN(asNum) && asNum > 0) {
        (filter.$or as unknown[]).push({ requestNumber: asNum });
      }
    }

    const role = req.user!.role;
    if (role !== 'ceo' && role !== 'manager' && role !== 'finance') {
      filter.createdBy = req.user!.id;
    }

    const data = await paginate(ForexInrRequest, filter, req, [
      'createdBy',
      'approvedBy',
      'rejectedBy',
      'screenshotUploadedBy',
      'finalApprovedBy',
      'history.by',
    ]);

    const countFilter =
      role !== 'ceo' && role !== 'manager' && role !== 'finance'
        ? { createdBy: req.user!.id }
        : {};
    const counts = await ForexInrRequest.aggregate([
      { $match: countFilter },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);

    res.json({
      success: true,
      data: {
        ...data,
        statusCounts: counts.reduce(
          (acc, row) => {
            acc[row._id] = row.count;
            return acc;
          },
          {} as Record<string, number>
        ),
      },
    });
  })
);

// GET /:id
router.get(
  '/:id',
  authorize('forex_requests', 'read'),
  asyncHandler(async (req, res) => {
    const doc = await ForexInrRequest.findById(req.params.id)
      .populate('createdBy', 'name email role designation')
      .populate('approvedBy', 'name email')
      .populate('rejectedBy', 'name email')
      .populate('screenshotUploadedBy', 'name email')
      .populate('finalApprovedBy', 'name email')
      .populate('history.by', 'name email')
      .populate('transaction');
    if (!doc) throw new NotFoundError('Forex INR request not found');

    const role = req.user!.role;
    if (
      role !== 'ceo' &&
      role !== 'manager' &&
      role !== 'finance' &&
      String(doc.createdBy?._id || doc.createdBy) !== req.user!.id
    ) {
      throw new ForbiddenError('Not allowed to view this request');
    }

    res.json({ success: true, data: doc });
  })
);

// POST /
router.post(
  '/',
  authorizeAny('forex_requests', 'submit', 'create'),
  upload.single('qrCode'),
  asyncHandler(async (req, res) => {
    await assertForexCreator(req.user!.id);

    const body = z
      .object({
        payeeName: z.string().min(2).max(120),
        usdAmount: z.coerce.number().positive(),
        exchangeRate: z.coerce.number().positive(),
        inrAmount: z.coerce.number().positive().optional(),
        purpose: z.string().min(2).max(200),
        description: z.string().max(2000).optional().or(z.literal('')),
        upiId: z.string().max(120).optional().or(z.literal('')),
        bankAccountNumber: z.string().max(40).optional().or(z.literal('')),
        bankIfsc: z.string().max(20).optional().or(z.literal('')),
        bankName: z.string().max(120).optional().or(z.literal('')),
        accountHolderName: z.string().max(120).optional().or(z.literal('')),
        paymentNotes: z.string().max(500).optional().or(z.literal('')),
      })
      .parse(req.body);

    let qrCode: { name: string; url: string; mime?: string; size?: number } | undefined;
    if (req.file) {
      const file = await finalizeUploadedFile(req.file);
      qrCode = { name: file.name, url: file.url, mime: file.mime, size: file.size };
    }

    const paymentDetails = {
      upiId: body.upiId?.trim() || undefined,
      bankAccountNumber: body.bankAccountNumber?.trim() || undefined,
      bankIfsc: body.bankIfsc?.trim()?.toUpperCase() || undefined,
      bankName: body.bankName?.trim() || undefined,
      accountHolderName: body.accountHolderName?.trim() || undefined,
      qrCode,
      notes: body.paymentNotes?.trim() || undefined,
    };

    if (!hasPaymentDetail(paymentDetails)) {
      throw new AppError('Provide at least one of QR code, UPI ID, or bank account for INR payout', 400);
    }

    const inrAmount =
      body.inrAmount && body.inrAmount > 0
        ? roundMoney(body.inrAmount)
        : roundMoney(body.usdAmount * body.exchangeRate);

    const requestNumber = await nextForexInrRequestNumber();
    const doc = await ForexInrRequest.create({
      requestNumber,
      usdAmount: body.usdAmount,
      exchangeRate: body.exchangeRate,
      inrAmount,
      payeeName: body.payeeName.trim(),
      paymentDetails,
      purpose: body.purpose.trim(),
      description: body.description?.trim() || undefined,
      status: 'pending',
      createdBy: req.user!.id,
      history: [
        {
          action: 'created',
          by: req.user!.id,
          at: new Date(),
          note: `Requested ₹${inrAmount} for $${body.usdAmount} @ ${body.exchangeRate}`,
        },
      ],
    });

    await createAmountApproval(doc, req.user!.id, req.user!.email);
    await doc.save();

    await writeAudit({
      actor: req.user!.id,
      action: 'create',
      entity: 'ForexInrRequest',
      entityId: doc._id.toString(),
      after: doc,
      req,
    });

    const populated = await ForexInrRequest.findById(doc._id).populate(
      'createdBy',
      'name email role designation'
    );
    res.status(201).json({ success: true, data: populated });
  })
);

// POST /:id/approve-amount
router.post(
  '/:id/approve-amount',
  requireRoles('ceo'),
  authorize('approvals', 'approve'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await ForexInrRequest.findById(id);
    if (!existing) throw new NotFoundError('Forex INR request not found');
    if (existing.status !== 'pending') {
      throw new AppError('Request is not pending amount approval', 400);
    }

    const body = z
      .object({
        approvedInrAmount: z.coerce.number().positive().optional(),
        approvedExchangeRate: z.coerce.number().positive().optional(),
      })
      .parse(req.body || {});

    if (body.approvedInrAmount) existing.inrAmount = roundMoney(body.approvedInrAmount);
    if (body.approvedExchangeRate) existing.exchangeRate = body.approvedExchangeRate;
    if (body.approvedInrAmount || body.approvedExchangeRate) {
      if (body.approvedExchangeRate && !body.approvedInrAmount) {
        existing.inrAmount = roundMoney(existing.usdAmount * body.approvedExchangeRate);
      }
      await existing.save();
    }

    const doc = await applyForexInrAmountDecision(id, true, req.user!.id);
    if (doc?.amountApproval) {
      await Approval.findByIdAndUpdate(doc.amountApproval, {
        status: 'approved',
        decidedBy: req.user!.id,
        decidedAt: new Date(),
        amount: doc.approvedInrAmount ?? doc.inrAmount,
      }).catch(() => null);
    }

    await writeAudit({
      actor: req.user!.id,
      action: 'approve',
      entity: 'ForexInrRequest',
      entityId: id,
      after: doc,
      req,
    });

    res.json({ success: true, data: doc });
  })
);

// POST /:id/reject
router.post(
  '/:id/reject',
  requireRoles('ceo'),
  authorize('approvals', 'approve'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await ForexInrRequest.findById(id);
    if (!existing) throw new NotFoundError('Forex INR request not found');

    const body = z.object({ reason: z.string().max(500).optional() }).parse(req.body || {});

    if (existing.status === 'pending') {
      const doc = await applyForexInrAmountDecision(id, false, req.user!.id, body.reason);
      if (doc?.amountApproval) {
        await Approval.findByIdAndUpdate(doc.amountApproval, {
          status: 'rejected',
          decidedBy: req.user!.id,
          decidedAt: new Date(),
          reason: body.reason,
        }).catch(() => null);
      }
      res.json({ success: true, data: doc });
      return;
    }

    if (existing.status === 'awaiting_final_approval') {
      const doc = await applyForexInrProofDecision(id, false, req.user!.id, body.reason);
      if (doc?.proofApproval) {
        await Approval.findByIdAndUpdate(doc.proofApproval, {
          status: 'rejected',
          decidedBy: req.user!.id,
          decidedAt: new Date(),
          reason: body.reason,
        }).catch(() => null);
      }
      res.json({ success: true, data: doc });
      return;
    }

    throw new AppError('Request cannot be rejected in its current status', 400);
  })
);

// POST /:id/upload-screenshot — after CEO approved, proof of INR payment
router.post(
  '/:id/upload-screenshot',
  authorizeAny('forex_requests', 'submit', 'create', 'update'),
  upload.single('screenshot'),
  asyncHandler(async (req, res) => {
    const doc = await ForexInrRequest.findById(req.params.id);
    if (!doc) throw new NotFoundError('Forex INR request not found');
    if (doc.status !== 'approved') {
      throw new AppError('Upload proof only after CEO amount approval', 400);
    }

    const role = req.user!.role;
    const isCreator = String(doc.createdBy) === req.user!.id;
    if (!isCreator && role !== 'ceo' && role !== 'manager' && role !== 'finance') {
      throw new ForbiddenError('Not allowed to upload proof for this request');
    }

    if (!req.file) throw new AppError('Screenshot is required', 400);
    const file = await finalizeUploadedFile(req.file);
    const body = z
      .object({ transactionId: z.string().max(120).optional().or(z.literal('')) })
      .parse(req.body || {});

    doc.screenshot = {
      name: file.name,
      url: file.url,
      mime: file.mime,
      size: file.size,
    };
    if (body.transactionId?.trim()) doc.transactionId = body.transactionId.trim();
    doc.screenshotUploadedBy = req.user!.id as unknown as import('mongoose').Types.ObjectId;
    doc.screenshotUploadedAt = new Date();
    doc.status = 'awaiting_final_approval';
    pushHistory(doc, 'proof_uploaded', req.user!.id, 'INR payment screenshot uploaded');

    if (doc.proofApproval) {
      await Approval.findByIdAndUpdate(doc.proofApproval, {
        status: 'rejected',
        reason: 'Superseded by new proof upload',
        decidedAt: new Date(),
      }).catch(() => null);
    }
    await createProofApproval(doc, req.user!.id, req.user!.email);
    await doc.save();

    await writeAudit({
      actor: req.user!.id,
      action: 'upload',
      entity: 'ForexInrRequest',
      entityId: doc._id.toString(),
      after: doc,
      req,
    });

    res.json({ success: true, data: doc, meta: { message: 'Proof uploaded — awaiting CEO final approval' } });
  })
);

// POST /:id/approve-proof
router.post(
  '/:id/approve-proof',
  requireRoles('ceo'),
  authorize('approvals', 'approve'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await ForexInrRequest.findById(id);
    if (!existing) throw new NotFoundError('Forex INR request not found');

    if (existing.status === 'approved' && existing.screenshot?.url) {
      existing.status = 'awaiting_final_approval';
      await existing.save();
    }
    if (existing.status !== 'awaiting_final_approval') {
      throw new AppError('No payment proof awaiting approval', 400);
    }

    const doc = await applyForexInrProofDecision(id, true, req.user!.id);
    if (doc?.proofApproval) {
      await Approval.findByIdAndUpdate(doc.proofApproval, {
        status: 'approved',
        decidedBy: req.user!.id,
        decidedAt: new Date(),
      }).catch(() => null);
    }

    await writeAudit({
      actor: req.user!.id,
      action: 'approve_proof',
      entity: 'ForexInrRequest',
      entityId: id,
      after: doc,
      req,
    });

    res.json({ success: true, data: doc });
  })
);

// POST /:id/dispute
router.post(
  '/:id/dispute',
  requireRoles('ceo'),
  authorize('approvals', 'approve'),
  asyncHandler(async (req, res) => {
    const doc = await ForexInrRequest.findById(req.params.id);
    if (!doc) throw new NotFoundError('Forex INR request not found');
    if (doc.status !== 'paid') throw new AppError('Only paid requests can be disputed', 400);

    const body = z.object({ reason: z.string().min(2).max(500) }).parse(req.body);
    doc.status = 'disputed';
    doc.disputedBy = req.user!.id as unknown as import('mongoose').Types.ObjectId;
    doc.disputedAt = new Date();
    doc.disputeReason = body.reason;
    pushHistory(doc, 'disputed', req.user!.id, body.reason);
    await doc.save();

    await notifyUsers([String(doc.createdBy)], {
      type: 'forex_request',
      title: 'Forex INR settlement disputed',
      message: `FXI #${doc.requestNumber}: ${body.reason}`,
      link: '/finance/forex?tab=inr',
    });

    res.json({ success: true, data: doc });
  })
);

// DELETE /:id
router.delete(
  '/:id',
  authorizeAny('forex_requests', 'delete', 'submit', 'create'),
  asyncHandler(async (req, res) => {
    const doc = await ForexInrRequest.findById(req.params.id);
    if (!doc) throw new NotFoundError('Forex INR request not found');
    if (doc.status === 'paid' || doc.transaction) {
      throw new AppError('Paid requests cannot be deleted', 400);
    }

    const role = req.user!.role;
    const isCreator = String(doc.createdBy) === req.user!.id;
    if (role === 'ceo' || role === 'manager' || role === 'finance') {
      // ok
    } else if (isCreator && ['pending', 'rejected'].includes(doc.status)) {
      // ok
    } else {
      throw new ForbiddenError('Not allowed to delete this request');
    }

    await ForexInrRequest.findByIdAndDelete(doc._id);
    if (doc.amountApproval) await Approval.findByIdAndDelete(doc.amountApproval).catch(() => null);
    if (doc.proofApproval) await Approval.findByIdAndDelete(doc.proofApproval).catch(() => null);

    await writeAudit({
      actor: req.user!.id,
      action: 'delete',
      entity: 'ForexInrRequest',
      entityId: doc._id.toString(),
      before: doc,
      req,
    });

    res.json({ success: true, data: { id: doc._id } });
  })
);

export default router;
