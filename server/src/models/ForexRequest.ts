import mongoose, { Schema, type Document, type Types } from 'mongoose';

export const FOREX_REQUEST_STATUSES = [
  'PENDING_FOREX_APPROVAL',
  'INFO_REQUESTED',
  'FOREX_REJECTED',
  'FOREX_APPROVED',
  'PARTIALLY_PAID',
  'AWAITING_CEO_APPROVAL',
  'COMPLETED',
  'CANCELLED',
] as const;

export type ForexRequestStatus = (typeof FOREX_REQUEST_STATUSES)[number];

export const FOREX_TRANSFER_STATUSES = ['pending_approval', 'approved', 'rejected'] as const;
export type ForexTransferStatus = (typeof FOREX_TRANSFER_STATUSES)[number];

export interface IForexFile {
  name: string;
  url: string;
  mime?: string;
  size?: number;
  hash?: string;
  uploadedBy?: Types.ObjectId;
  createdAt?: Date;
}

export interface IForexComment {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  body: string;
  createdAt: Date;
}

export interface IForexHistory {
  action: string;
  by: Types.ObjectId;
  at: Date;
  note?: string;
}

export interface IForexTransfer {
  _id?: Types.ObjectId;
  usdAmountSent: number;
  transferDate: Date;
  actualExchangeRate?: number;
  forexCharges?: number;
  bankTransferDetails?: string;
  transactionReference?: string;
  dollarPaymentScreenshot?: IForexFile;
  bankTransferReceipt?: IForexFile;
  comments?: string;
  status: ForexTransferStatus;
  submittedBy: Types.ObjectId;
  submittedAt: Date;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  reviewNote?: string;
}

export interface IForexRequest extends Document {
  transactionId: string;
  requestDate: Date;
  requestedUsdAmount: number;
  inrAmountSent: number;
  exchangeRate: number;
  forexProvider: string;
  paymentMethod: string;
  inrPaymentReference?: string;
  inrPaymentScreenshot?: IForexFile;
  paymentPurpose: string;
  dueDate?: Date;
  attachments: IForexFile[];
  description?: string;
  assignedTo?: Types.ObjectId;
  createdBy: Types.ObjectId;
  status: ForexRequestStatus;
  forexDecision?: {
    by?: Types.ObjectId;
    at?: Date;
    note?: string;
    reason?: string;
  };
  infoRequestNote?: string;
  transfers: IForexTransfer[];
  totalUsdSent: number;
  remainingUsd: number;
  comments: IForexComment[];
  history: IForexHistory[];
  createdAt: Date;
  updatedAt: Date;
}

const fileSchema = new Schema<IForexFile>(
  {
    name: { type: String, required: true },
    url: { type: String, required: true },
    mime: String,
    size: Number,
    hash: String,
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const transferSchema = new Schema<IForexTransfer>(
  {
    usdAmountSent: { type: Number, required: true, min: 0.01 },
    transferDate: { type: Date, required: true },
    actualExchangeRate: Number,
    forexCharges: { type: Number, min: 0 },
    bankTransferDetails: { type: String, trim: true },
    transactionReference: { type: String, trim: true },
    dollarPaymentScreenshot: fileSchema,
    bankTransferReceipt: fileSchema,
    comments: { type: String, trim: true },
    status: {
      type: String,
      enum: FOREX_TRANSFER_STATUSES,
      default: 'pending_approval',
      index: true,
    },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedAt: { type: Date, default: Date.now },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    reviewNote: String,
  },
  { _id: true }
);

const forexRequestSchema = new Schema<IForexRequest>(
  {
    transactionId: { type: String, required: true, unique: true, index: true, trim: true },
    requestDate: { type: Date, required: true, default: Date.now },
    requestedUsdAmount: { type: Number, default: 0, min: 0 },
    inrAmountSent: { type: Number, default: 0, min: 0 },
    exchangeRate: { type: Number, default: 0, min: 0 },
    forexProvider: { type: String, default: '', trim: true },
    paymentMethod: { type: String, default: '', trim: true },
    inrPaymentReference: { type: String, trim: true },
    inrPaymentScreenshot: fileSchema,
    paymentPurpose: { type: String, default: '', trim: true },
    dueDate: Date,
    attachments: { type: [fileSchema], default: [] },
    description: { type: String, trim: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: FOREX_REQUEST_STATUSES,
      default: 'PENDING_FOREX_APPROVAL',
      index: true,
    },
    forexDecision: {
      by: { type: Schema.Types.ObjectId, ref: 'User' },
      at: Date,
      note: String,
      reason: String,
    },
    infoRequestNote: String,
    transfers: { type: [transferSchema], default: [] },
    totalUsdSent: { type: Number, default: 0, min: 0 },
    remainingUsd: { type: Number, default: 0, min: 0 },
    comments: [
      {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        body: { type: String, required: true, trim: true },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    history: [
      {
        action: { type: String, required: true },
        by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        at: { type: Date, default: Date.now },
        note: String,
      },
    ],
  },
  { timestamps: true }
);

forexRequestSchema.index({ status: 1, createdAt: -1 });
forexRequestSchema.index({ assignedTo: 1, status: 1 });
forexRequestSchema.index({ dueDate: 1, status: 1 });
forexRequestSchema.index({ createdBy: 1, createdAt: -1 });

export const ForexRequest = mongoose.model<IForexRequest>('ForexRequest', forexRequestSchema);

export async function nextForexTransactionId(): Promise<string> {
  const last = await ForexRequest.findOne()
    .sort({ createdAt: -1 })
    .select('transactionId')
    .lean();
  let next = 1;
  if (last?.transactionId) {
    const m = String(last.transactionId).match(/FX-(\d+)/i);
    if (m) next = parseInt(m[1], 10) + 1;
  }
  return `FX-${String(next).padStart(4, '0')}`;
}

/** Recalculate approved USD totals and derive request status from transfers. */
export function recomputeForexTotals(doc: IForexRequest) {
  const requested = Number(doc.requestedUsdAmount) || 0;
  const approved = (doc.transfers || [])
    .filter((t) => t.status === 'approved')
    .reduce((sum, t) => sum + (Number(t.usdAmountSent) || 0), 0);
  const pending = (doc.transfers || [])
    .filter((t) => t.status === 'pending_approval')
    .reduce((sum, t) => sum + (Number(t.usdAmountSent) || 0), 0);

  doc.totalUsdSent = Math.round(approved * 100) / 100;
  // Due = requested − approved (pending does not clear due until CEO approves)
  doc.remainingUsd = Math.max(0, Math.round((requested - doc.totalUsdSent) * 100) / 100);

  const hasPending = pending > 0;
  const terminal = ['FOREX_REJECTED', 'CANCELLED'].includes(doc.status);
  if (terminal) return;

  // Early request-review states stay put unless a USD transfer is already pending CEO approval
  if (['PENDING_FOREX_APPROVAL', 'INFO_REQUESTED'].includes(doc.status) && !hasPending) return;

  if (hasPending) {
    // Any pending transfer (1st, 2nd, …) must surface as awaiting CEO/Manager approval
    doc.status = 'AWAITING_CEO_APPROVAL';
  } else if (doc.remainingUsd <= 0 && approved > 0) {
    doc.status = 'COMPLETED';
  } else if (approved > 0 && doc.remainingUsd > 0) {
    doc.status = 'PARTIALLY_PAID';
  } else if (doc.status !== 'FOREX_APPROVED' && approved <= 0) {
    doc.status = 'FOREX_APPROVED';
  }
}
