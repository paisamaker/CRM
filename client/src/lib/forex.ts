/** Users with designation FOREX record finance transactions in USD only. */
export function isForexDesignation(designation?: string | null): boolean {
  return String(designation || '').trim().toUpperCase() === 'FOREX';
}

/** Keep FOREX canonical so every newly added FOREX user matches USD rules. */
export function normalizeDesignation(designation?: string | null): string | undefined {
  const raw = String(designation || '').trim();
  if (!raw) return undefined;
  if (raw.toUpperCase() === 'FOREX') return 'FOREX';
  return raw;
}

export function transactionCurrencyForUser(designation?: string | null): 'USD' | 'INR' {
  return isForexDesignation(designation) ? 'USD' : 'INR';
}

export function currencyLabel(currency: 'USD' | 'INR' | string): string {
  if (String(currency).toUpperCase() === 'USD') return 'USD $';
  return 'INR ₹';
}
