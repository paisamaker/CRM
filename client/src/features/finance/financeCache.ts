/**
 * Lightweight local cache for Finance Overview so the UI can paint instantly
 * from the last successful dashboard-summary response while the network refreshes.
 */

const PREFIX = 'sm_finance_dash_v1:';
const MAX_AGE_MS = 1000 * 60 * 60 * 12; // keep predata up to 12h

type CacheEnvelope<T> = {
  savedAt: number;
  data: T;
};

function keyFor(parts: Record<string, string>) {
  return (
    PREFIX +
    Object.keys(parts)
      .sort()
      .map((k) => `${k}=${parts[k] || ''}`)
      .join('&')
  );
}

export function readFinanceDashCache<T = unknown>(parts: Record<string, string>): T | undefined {
  try {
    const raw = localStorage.getItem(keyFor(parts));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > MAX_AGE_MS) return undefined;
    return parsed.data;
  } catch {
    return undefined;
  }
}

export function writeFinanceDashCache(parts: Record<string, string>, data: unknown) {
  try {
    const envelope: CacheEnvelope<unknown> = { savedAt: Date.now(), data };
    localStorage.setItem(keyFor(parts), JSON.stringify(envelope));
  } catch {
    /* quota / private mode */
  }
}

export function financeDashCacheParts(opts: {
  period: string;
  selectedMonth?: string;
  customFrom?: string;
  customTo?: string;
}) {
  return {
    period: opts.period,
    month: opts.period === 'select_month' ? opts.selectedMonth || '' : '',
    from: opts.period === 'custom' ? opts.customFrom || '' : '',
    to: opts.period === 'custom' ? opts.customTo || '' : '',
  };
}
