import mongoose, { Schema, type Document, type Types } from 'mongoose';

export const CREDIT_PARTY_STATUSES = ['active', 'inactive'] as const;
export type CreditPartyStatus = (typeof CREDIT_PARTY_STATUSES)[number];

/**
 * Person-wise credit account identity.
 * Balances are derived from linked CreditFacility / CreditEntry rows — never stored as sole source of truth.
 */
export interface ICreditParty extends Document {
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  status: CreditPartyStatus;
  /** Optional link to CRM Client (does not alter Client records). */
  client?: Types.ObjectId;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const creditPartySchema = new Schema<ICreditParty>(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 40 },
    email: { type: String, trim: true, maxlength: 120, lowercase: true },
    notes: { type: String, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: CREDIT_PARTY_STATUSES,
      default: 'active',
      index: true,
    },
    client: { type: Schema.Types.ObjectId, ref: 'Client', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

creditPartySchema.index({ name: 1 });
creditPartySchema.index({ status: 1, name: 1 });

export const CreditParty = mongoose.model<ICreditParty>('CreditParty', creditPartySchema);
