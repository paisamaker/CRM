/** Shared payment-method options used across Credit & Loans UI. */
export const CREDIT_PAYMENT_METHODS = [
  'Bank Transfer',
  'UPI',
  'Cash',
  'Cheque',
  'Credit Card',
  'Beans Credit',
  'Other',
] as const;

export type CreditPaymentMethod = (typeof CREDIT_PAYMENT_METHODS)[number];

export const BEANS_CREDIT_METHOD = 'Beans Credit';

export function isBeansCreditMethod(method?: string | null): boolean {
  return String(method || '').trim().toLowerCase() === BEANS_CREDIT_METHOD.toLowerCase();
}
