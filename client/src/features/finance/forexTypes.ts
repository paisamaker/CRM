export type ForexStatus =
  | 'PENDING_FOREX_APPROVAL'
  | 'INFO_REQUESTED'
  | 'FOREX_REJECTED'
  | 'FOREX_APPROVED'
  | 'PARTIALLY_PAID'
  | 'AWAITING_CEO_APPROVAL'
  | 'COMPLETED'
  | 'CANCELLED';

export interface ForexUserRef {
  _id: string;
  name?: string;
  email?: string;
  designation?: string;
  role?: string;
  avatar?: string;
}

export interface ForexFile {
  name: string;
  url: string;
  mime?: string;
  size?: number;
}

export interface ForexTransfer {
  _id: string;
  usdAmountSent: number;
  transferDate: string;
  actualExchangeRate?: number;
  forexCharges?: number;
  bankTransferDetails?: string;
  transactionReference?: string;
  dollarPaymentScreenshot?: ForexFile;
  bankTransferReceipt?: ForexFile;
  comments?: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  submittedBy?: ForexUserRef | string;
  submittedAt?: string;
  reviewedBy?: ForexUserRef | string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface ForexRequestItem {
  _id: string;
  transactionId: string;
  requestDate: string;
  requestedUsdAmount: number;
  inrAmountSent: number;
  exchangeRate: number;
  forexProvider: string;
  paymentMethod: string;
  inrPaymentReference?: string;
  inrPaymentScreenshot?: ForexFile;
  paymentPurpose: string;
  dueDate?: string;
  attachments?: ForexFile[];
  description?: string;
  assignedTo: ForexUserRef | string;
  createdBy: ForexUserRef | string;
  status: ForexStatus;
  forexDecision?: {
    by?: ForexUserRef | string;
    at?: string;
    note?: string;
    reason?: string;
  };
  infoRequestNote?: string;
  transfers?: ForexTransfer[];
  totalUsdSent?: number;
  /** Due USD = requested − approved sent */
  remainingUsd?: number;
  comments?: { _id?: string; user?: ForexUserRef | string; body: string; createdAt: string }[];
  history?: { action: string; by?: ForexUserRef | string; at: string; note?: string }[];
  createdAt?: string;
}

export function refName(ref?: ForexUserRef | string | null) {
  if (!ref) return '—';
  if (typeof ref === 'string') return ref;
  return ref.name || ref.email || '—';
}

export function refId(ref?: ForexUserRef | string | null) {
  if (!ref) return '';
  if (typeof ref === 'string') return ref;
  return ref._id || '';
}

export function forexStatusLabel(status: string) {
  switch (status) {
    case 'PENDING_FOREX_APPROVAL':
      return 'Pending Forex';
    case 'INFO_REQUESTED':
      return 'Info requested';
    case 'FOREX_REJECTED':
      return 'Rejected';
    case 'FOREX_APPROVED':
      return 'Forex approved';
    case 'PARTIALLY_PAID':
      return 'Partially paid';
    case 'AWAITING_CEO_APPROVAL':
      return 'Awaiting approval';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status;
  }
}

export function forexStatusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'default' {
  switch (status) {
    case 'COMPLETED':
    case 'FOREX_APPROVED':
      return 'success';
    case 'PENDING_FOREX_APPROVAL':
    case 'INFO_REQUESTED':
    case 'AWAITING_CEO_APPROVAL':
    case 'PARTIALLY_PAID':
      return 'warning';
    case 'FOREX_REJECTED':
    case 'CANCELLED':
      return 'danger';
    default:
      return 'default';
  }
}
