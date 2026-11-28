import mongoose, { Schema, type Document, type Types } from 'mongoose';

export const CREDIT_ENTRY_TYPES = [
  'disbursement',
  'repayment',
  'interest',
  'fee',
  'adjustment',
  'reversal',
] as const;
export type CreditEntryType = (typeof CREDIT_ENTRY_TYPES)[number];

export interface ICreditEntry extends Document {
  facility: Types.ObjectId;
  /** Denormalized person FK for person-wise history queries (optional on legacy rows). */
  party?: Types.ObjectId;
  entryNumber: number;
  type: CreditEntryType;
  amount: number;
  /** Only for adjustment: whether outstanding goes up or down */
  adjustmentDirection?: 'increase' | 'decrease';
  date: Date;
  paymentMethod?: string;
  note?: string;
  reference?: string;
  balanceAfter: number;
  /** When type=reversal, points at the original entry that remains in the ledger. */
  reversesEntry?: Types.ObjectId;
  /** Client-supplied key to prevent duplicate submissions. */
  idempotencyKey?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const creditEntrySchema = new Schema<ICreditEntry>(
  {
    facility: {
      type: Schema.Types.ObjectId,
      ref: 'CreditFacility',
      required: true,
      index: true,
    },
    party: { type: Schema.Types.ObjectId, ref: 'CreditParty', index: true },
    entryNumber: { type: Number, required: true },
    type: { type: String, enum: CREDIT_ENTRY_TYPES, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    adjustmentDirection: {
      type: String,
      enum: ['increase', 'decrease'],
    },
    date: { type: Date, required: true },
    paymentMethod: { type: String, trim: true },
    note: { type: String, trim: true },
    reference: { type: String, trim: true },
    balanceAfter: { type: Number, required: true, min: 0 },
    reversesEntry: { type: Schema.Types.ObjectId, ref: 'CreditEntry' },
    idempotencyKey: { type: String, trim: true, maxlength: 120 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

creditEntrySchema.index({ facility: 1, entryNumber: 1 }, { unique: true });
creditEntrySchema.index({ facility: 1, date: -1 });
creditEntrySchema.index({ party: 1, date: -1 });
creditEntrySchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const CreditEntry = mongoose.model<ICreditEntry>('CreditEntry', creditEntrySchema);

export async function nextCreditEntryNumber(facilityId: string): Promise<number> {
  const last = await CreditEntry.findOne({ facility: facilityId })
    .sort({ entryNumber: -1 })
    .select('entryNumber')
    .lean();
  return (last?.entryNumber || 0) + 1;
}

/** Signed delta applied to outstanding balance (never touches main Transaction ledger). */
export function creditBalanceDelta(
  type: CreditEntryType,
  amount: number,
  adjustmentDirection?: 'increase' | 'decrease'
): number {
  const amt = Math.abs(Number(amount) || 0);
  if (type === 'disbursement' || type === 'interest' || type === 'fee') return amt;
  if (type === 'repayment') return -amt;
  if (type === 'reversal') {
    // Reversal of a credit-increasing entry decreases outstanding (and vice versa)
    // Direction is encoded via adjustmentDirection when posting a reversal.
    if (adjustmentDirection === 'increase') return amt;
    return -amt;
  }
  if (type === 'adjustment') {
    if (adjustmentDirection === 'decrease') return -amt;
    return amt;
  }
  return 0;
}
