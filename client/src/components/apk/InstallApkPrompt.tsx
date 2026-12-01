import { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  APK_VERSION_LABEL,
  dismissApkInstallPrompt,
  shouldShowApkInstallPrompt,
  startApkDownload,
} from '@/lib/apk';

type Props = {
  /** Delay before showing so login / shell can settle */
  delayMs?: number;
};

export function InstallApkPrompt({ delayMs = 900 }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!shouldShowApkInstallPrompt()) return;
    const t = window.setTimeout(() => setOpen(true), delayMs);
    return () => window.clearTimeout(t);
  }, [delayMs]);

  if (!open) return null;

  function close() {
    dismissApkInstallPrompt();
    setOpen(false);
  }

  function install() {
    startApkDownload();
    setOpen(false);
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-install-title"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow)]">
        <div className="relative bg-[linear-gradient(135deg,var(--brand-soft)_0%,transparent_70%)] px-4 pb-3 pt-4">
          <button
            type="button"
            onClick={close}
            className="absolute right-3 top-3 rounded-full p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg)] hover:text-[var(--fg)]"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-start gap-3 pr-8">
            <div className="rounded-xl border border-[var(--border)] bg-white/90 p-2.5 text-[var(--brand)] shadow-sm">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <h2 id="apk-install-title" className="text-base font-bold text-[var(--fg)]">
                Install Star Media CRM
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--fg-secondary)]">
                You&apos;re on mobile. Install the Android app ({APK_VERSION_LABEL}) for a faster,
                app-like experience with notifications and offline-friendly access.
              </p>
            </div>
          </div>
        </div>
        <div className="space-y-2 px-4 py-3">
          <Button className="w-full gap-2" onClick={install}>
            <Download className="h-4 w-4" />
            Download &amp; install APK
          </Button>
          <button
            type="button"
            onClick={close}
            className="w-full rounded-xl px-3 py-2 text-center text-xs font-semibold text-[var(--fg-secondary)] hover:bg-[var(--bg)] hover:text-[var(--fg)]"
          >
            Not now
          </button>
          <p className="pb-1 text-center text-[10px] text-[var(--fg-muted)]">
            After download, open the file and allow install from this browser if asked.
          </p>
        </div>
      </div>
    </div>
  );
}
