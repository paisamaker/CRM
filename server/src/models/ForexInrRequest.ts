import mongoose, { Schema, type Document, type Types } from 'mongoose';

/**
 * Forex person → CEO: “I will send/exchange USD; please pay me INR.”
 * Mirrors PaymentRequest status machine (amount approval → pay → proof → paid).
 */
export const FOREX_INR_REQUEST_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'awaiting_final_approval',
  'paid',
  'disputed',
] as const;

export type ForexInrRequestStatus = (typeof FOREX_INR_REQUEST_STATUSES)[number];

export interface IForexInrRequestHistory {
  action: string;
  by: Types.ObjectId;
  at: Date;
  note?: string;
}

export interface IForexInrRequest extends Document {
  requestNumber: number;
  /** USD the forex person will send / exchange */
  usdAmount: number;
  /** Mid-market or agreed rate at submit / approval */
  exchangeRate: number;
  /** Expected INR payout (= usdAmount * exchangeRate unless overridden) */
  inrAmount: number;
  approvedInrAmount?: number;
  approvedExchangeRate?: number;
  payeeName: string;
  paymentDetails: {
    upiId?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankName?: string;
    accountHolderName?: string;
    qrCode?: { name: string; url: string; mime?: string; size?: number };
    notes?: string;
  };
  purpose: string;
  description?: string;
  status: ForexInrRequestStatus;
  screenshot?: { name: string; url: string; mime?: string; size?: number; hash?: string };
  transactionId?: string;
  transaction?: Types.ObjectId;
  amountApproval?: Types.ObjectId;
  proofApproval?: Types.ObjectId;
  approvedBy?: Types.ObjectId;
  approvedAt?: Date;
  rejectedBy?: Types.ObjectId;
  rejectedAt?: Date;
  rejectionReason?: string;
  screenshotUploadedBy?: Types.ObjectId;
  screenshotUploadedAt?: Date;
  finalApprovedBy?: Types.ObjectId;
  finalApprovedAt?: Date;
  disputedBy?: Types.ObjectId;
  disputedAt?: Date;
  disputeReason?: string;
  createdBy: Types.ObjectId;
  history: IForexInrRequestHistory[];
  createdAt: Date;
  updatedAt: Date;
}

const forexInrRequestSchema = new Schema<IForexInrRequest>(
  {
    requestNumber: { type: Number, required: true, unique: true, index: true },
    usdAmount: { type: Number, required: true, min: 0.01 },
    exchangeRate: { type: Number, required: true, min: 0.01 },
    inrAmount: { type: Number, required: true, min: 0.01 },
    approvedInrAmount: Number,
    approvedExchangeRate: Number,
    payeeName: { type: String, required: true, trim: true },
    paymentDetails: {
      upiId: { type: String, trim: true },
      bankAccountNumber: { type: String, trim: true },
      bankIfsc: { type: String, trim: true, uppercase: true },
      bankName: { type: String, trim: true },
      accountHolderName: { type: String, trim: true },
      qrCode: {
        name: String,
        url: String,
        mime: String,
        size: Number,
      },
      notes: String,
    },
    purpose: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    status: {
      type: String,
      enum: FOREX_INR_REQUEST_STATUSES,
      default: 'pending',
      index: true,
    },
    screenshot: {
      name: String,
      url: String,
      mime: String,
      size: Number,
      hash: String,
    },
    transactionId: { type: String, trim: true, index: true, sparse: true },
    transaction: { type: Schema.Types.ObjectId, ref: 'Transaction', index: true },
    amountApproval: { type: Schema.Types.ObjectId, ref: 'Approval' },
    proofApproval: { type: Schema.Types.ObjectId, ref: 'Approval' },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    rejectedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    rejectedAt: Date,
    rejectionReason: String,
    screenshotUploadedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    screenshotUploadedAt: Date,
    finalApprovedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    finalApprovedAt: Date,
    disputedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    disputedAt: Date,
    disputeReason: String,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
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

forexInrRequestSchema.index({ status: 1, createdAt: -1 });
forexInrRequestSchema.index({ createdBy: 1, status: 1 });

export const ForexInrRequest = mongoose.model<IForexInrRequest>(
  'ForexInrRequest',
  forexInrRequestSchema
);

export async function nextForexInrRequestNumber(): Promise<number> {
  const last = await ForexInrRequest.findOne()
    .sort({ requestNumber: -1 })
    .select('requestNumber')
    .lean();
  return (last?.requestNumber || 1000) + 1;
}
