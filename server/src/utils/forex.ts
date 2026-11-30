/** Users with designation FOREX record finance transactions in USD only. */

export function isForexDesignation(designation?: string | null): boolean {
  return String(designation || '').trim().toUpperCase() === 'FOREX';
}

/** Canonicalize known special designations so matching stays consistent for new users. */
export function normalizeDesignation(designation?: string | null): string | undefined {
  const raw = String(designation || '').trim();
  if (!raw) return undefined;
  if (raw.toUpperCase() === 'FOREX') return 'FOREX';
  return raw;
}
