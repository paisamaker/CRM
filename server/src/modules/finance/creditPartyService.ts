import mongoose from 'mongoose';
import { AppError, NotFoundError } from '../../utils/AppError.js';
import { roundMoney, addMoney } from '../../utils/money.js';
import { CreditParty } from '../../models/CreditParty.js';
import {
  CreditFacility,
  nextCreditFacilityNumber,
} from '../../models/CreditFacility.js';
import {
  CreditEntry,
  nextCreditEntryNumber,
  creditBalanceDelta,
  type CreditEntryType,
} from '../../models/CreditEntry.js';

export const BEANS_CREDIT_METHOD = 'Beans Credit';

export type PartyLedgerTotals = {
  totalCreditAdded: number;
  totalRepaid: number;
  outstanding: number;
  totalTransactions: number;
  lastTransactionAt: Date | null;
  activeFacilities: number;
};

/** Ensure an active lent credit facility exists for this person (does not alter other parties). */
export async function ensurePartyLentFacility(
  partyId: string,
  userId: string
): Promise<InstanceType<typeof CreditFacility>> {
  const party = await CreditParty.findById(partyId);
  if (!party) throw new NotFoundError('Credit person not found');
  if (party.status !== 'active') {
    throw new AppError('This credit account is inactive', 400);
  }

  let facility = await CreditFacility.findOne({
    party: party._id,
    kind: 'credit',
    direction: 'lent',
    status: 'active',
  });

  if (facility) return facility;

  const facilityNumber = await nextCreditFacilityNumber();
  facility = await CreditFacility.create({
    facilityNumber,
    title: `${party.name} — Credit Account`,
    kind: 'credit',
    direction: 'lent',
    hasInterest: false,
    partyName: party.name,
    party: party._id,
    principalAmount: 0,
    outstandingBalance: 0,
    startDate: new Date(),
    status: 'active',
    paymentMethod: BEANS_CREDIT_METHOD,
    notes: 'Auto-created person credit account (Beans Credit)',
    createdBy: userId,
  });

  return facility;
}

export async function computePartyTotals(partyId: string): Promise<PartyLedgerTotals> {
  const partyObjectId = new mongoose.Types.ObjectId(partyId);
  const facilities = await CreditFacility.find({ party: partyObjectId })
    .select('_id outstandingBalance status')
    .lean();
  const facilityIds = facilities.map((f) => f._id);

  if (!facilityIds.length) {
    return {
      totalCreditAdded: 0,
      totalRepaid: 0,
      outstanding: 0,
      totalTransactions: 0,
      lastTransactionAt: null,
      activeFacilities: 0,
    };
  }

  const [agg] = await CreditEntry.aggregate([
    { $match: { facility: { $in: facilityIds } } },
    {
      $group: {
        _id: null,
        totalTransactions: { $sum: 1 },
        lastTransactionAt: { $max: '$date' },
        totalCreditAdded: {
          $sum: {
            $cond: [
              {
                $or: [
                  { $in: ['$type', ['disbursement', 'interest', 'fee']] },
                  {
                    $and: [
                      { $eq: ['$type', 'adjustment'] },
                      { $eq: ['$adjustmentDirection', 'increase'] },
                    ],
                  },
                  {
                    $and: [
                      { $eq: ['$type', 'reversal'] },
                      { $eq: ['$adjustmentDirection', 'increase'] },
                    ],
                  },
                ],
              },
              '$amount',
              0,
            ],
          },
        },
        totalRepaid: {
          $sum: {
            $cond: [
              {
                $or: [
                  { $eq: ['$type', 'repayment'] },
                  {
                    $and: [
                      { $eq: ['$type', 'adjustment'] },
                      { $eq: ['$adjustmentDirection', 'decrease'] },
                    ],
                  },
                  {
                    $and: [
                      { $eq: ['$type', 'reversal'] },
                      { $ne: ['$adjustmentDirection', 'increase'] },
                    ],
                  },
                ],
              },
              '$amount',
              0,
            ],
          },
        },
      },
    },
  ]);

  const outstanding = facilities
    .filter((f) => f.status !== 'closed')
    .reduce((sum, f) => addMoney(sum, f.outstandingBalance || 0), 0);

  return {
    totalCreditAdded: roundMoney(agg?.totalCreditAdded || 0),
    totalRepaid: roundMoney(agg?.totalRepaid || 0),
    outstanding: roundMoney(outstanding),
    totalTransactions: agg?.totalTransactions || 0,
    lastTransactionAt: agg?.lastTransactionAt || null,
    activeFacilities: facilities.filter((f) => f.status === 'active').length,
  };
}

type PostEntryInput = {
  partyId: string;
  userId: string;
  type: Extract<CreditEntryType, 'disbursement' | 'repayment' | 'adjustment' | 'reversal'>;
  amount: number;
  date: Date;
  paymentMethod?: string | null;
  note?: string | null;
  reference?: string | null;
  adjustmentDirection?: 'increase' | 'decrease';
  idempotencyKey?: string | null;
  reversesEntryId?: string | null;
};

export async function postPartyLedgerEntry(input: PostEntryInput) {
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new AppError('Amount must be greater than zero', 400);

  if (input.idempotencyKey) {
    const existing = await CreditEntry.findOne({ idempotencyKey: input.idempotencyKey })
      .populate('facility')
      .lean();
    if (existing) {
      return { entry: existing, facility: existing.facility, deduped: true as const };
    }
  }

  const facility = await ensurePartyLentFacility(input.partyId, input.userId);
  if (String(facility.party) !== String(input.partyId)) {
    throw new AppError('Facility does not belong to this person', 400);
  }

  let type = input.type;
  let adjustmentDirection = input.adjustmentDirection;
  let reversesEntryId = input.reversesEntryId || undefined;
  let note = input.note || undefined;

  if (type === 'reversal') {
    if (!reversesEntryId) throw new AppError('reversesEntryId is required for reversals', 400);
    const original = await CreditEntry.findOne({
      _id: reversesEntryId,
      facility: facility._id,
    });
    if (!original) throw new NotFoundError('Original entry not found on this account');
    if (original.type === 'reversal') {
      throw new AppError('Cannot reverse a reversal entry', 400);
    }
    const already = await CreditEntry.findOne({
      facility: facility._id,
      type: 'reversal',
      reversesEntry: original._id,
    }).lean();
    if (already) throw new AppError('This entry has already been reversed', 400);

    const originalDelta = creditBalanceDelta(
      original.type,
      original.amount,
      original.adjustmentDirection
    );
    // Opposite of original delta
    adjustmentDirection = originalDelta >= 0 ? 'decrease' : 'increase';
    note =
      note ||
      `Reversal of entry #${original.entryNumber}${original.note ? ` (${original.note})` : ''}`;
  }

  if (type === 'adjustment' && !adjustmentDirection) {
    throw new AppError('adjustmentDirection is required for adjustments', 400);
  }

  const delta = creditBalanceDelta(type, amount, adjustmentDirection);
  const nextBalance = roundMoney(addMoney(facility.outstandingBalance, delta));
  if (nextBalance < 0) {
    throw new AppError(
      `This entry would make outstanding negative (current ${facility.outstandingBalance}).`,
      400
    );
  }

  // Prefer a Mongo transaction when available (replica set); fall back safely on standalone.
  const run = async (session?: mongoose.ClientSession) => {
    const locked = session
      ? await CreditFacility.findById(facility._id).session(session)
      : await CreditFacility.findById(facility._id);
    if (!locked) throw new NotFoundError('Credit facility not found');
    if (locked.status === 'closed') {
      throw new AppError('Cannot post entries on a closed facility', 400);
    }
    if (locked.party && String(locked.party) !== String(input.partyId)) {
      throw new AppError('Facility does not belong to this person', 400);
    }

    const lockedDelta = creditBalanceDelta(type, amount, adjustmentDirection);
    const lockedNext = roundMoney(addMoney(locked.outstandingBalance, lockedDelta));
    if (lockedNext < 0) {
      throw new AppError(
        `This entry would make outstanding negative (current ${locked.outstandingBalance}).`,
        400
      );
    }

    const entryNumber = await nextCreditEntryNumber(String(locked._id));
    const payload = {
      facility: locked._id,
      party: locked.party || input.partyId,
      entryNumber,
      type,
      amount,
      adjustmentDirection:
        type === 'adjustment' || type === 'reversal' ? adjustmentDirection : undefined,
      date: input.date,
      paymentMethod: input.paymentMethod || BEANS_CREDIT_METHOD,
      note,
      reference: input.reference || undefined,
      balanceAfter: lockedNext,
      reversesEntry: reversesEntryId,
      idempotencyKey: input.idempotencyKey || undefined,
      createdBy: input.userId,
    };

    const entry = session
      ? (await CreditEntry.create([payload], { session }))[0]
      : await CreditEntry.create(payload);

    if (type === 'disbursement') {
      locked.principalAmount = roundMoney(addMoney(locked.principalAmount || 0, amount));
    }
    locked.outstandingBalance = lockedNext;
    if (session) await locked.save({ session });
    else await locked.save();

    return { entry, facility: locked, deduped: false as const };
  };

  try {
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      const result = await run(session);
      await session.commitTransaction();
      return result;
    } catch (err: any) {
      try {
        await session.abortTransaction();
      } catch {
        /* ignore */
      }
      // Standalone MongoDB does not support transactions — retry without a session.
      const msg = String(err?.message || err || '');
      if (/transaction|replica set|IllegalOperation/i.test(msg)) {
        return run();
      }
      throw err;
    } finally {
      session.endSession();
    }
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/transaction|replica set|IllegalOperation/i.test(msg)) {
      return run();
    }
    throw err;
  }
}
