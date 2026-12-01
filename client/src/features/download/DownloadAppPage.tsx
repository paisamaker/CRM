import { Download, Smartphone, ShieldCheck, Bell, Zap } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { APK_FILE_NAME, APK_VERSION_LABEL, startApkDownload } from '@/lib/apk';

export function DownloadAppPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <header className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-sm)]">
        <div className="bg-[linear-gradient(120deg,var(--brand-soft)_0%,transparent_55%)] px-5 py-6 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-xl border border-[var(--border)] bg-white/90 p-3 text-[var(--brand)] shadow-sm">
                <Smartphone className="h-6 w-6" />
              </div>
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--fg-secondary)]">
                  Android app
                </div>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--fg)]">
                  Download Star Media CRM
                </h1>
                <p className="mt-1 max-w-md text-sm text-[var(--fg-secondary)]">
                  Install the official APK ({APK_VERSION_LABEL}) on your phone for the full mobile
                  experience.
                </p>
              </div>
            </div>
            <Button size="lg" className="shrink-0 gap-2" onClick={() => startApkDownload()}>
              <Download className="h-4 w-4" />
              Download APK
            </Button>
          </div>
        </div>
      </header>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--fg)]">{APK_FILE_NAME}</div>
            <div className="mt-0.5 text-xs text-[var(--fg-secondary)]">
              Version {APK_VERSION_LABEL} · Android · Direct install
            </div>
          </div>
          <Button variant="outline" className="gap-2" onClick={() => startApkDownload()}>
            <Download className="h-4 w-4" />
            Download
          </Button>
        </div>
        <ol className="mt-4 list-decimal space-y-2 pl-4 text-sm text-[var(--fg-secondary)]">
          <li>Tap Download APK and wait for the file to finish.</li>
          <li>Open the downloaded file from your notifications or Downloads folder.</li>
          <li>If Android asks, allow installs from this browser / unknown sources.</li>
          <li>Open Star Media CRM and sign in with your work account.</li>
        </ol>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          {
            icon: Zap,
            title: 'Faster on phone',
            body: 'App shell tuned for mobile instead of a cramped browser tab.',
          },
          {
            icon: Bell,
            title: 'Stay in sync',
            body: 'Keep CRM workflows handy while you are away from the desk.',
          },
          {
            icon: ShieldCheck,
            title: 'Same secure login',
            body: 'Uses your existing Star Media CRM account and permissions.',
          },
        ].map((f) => (
          <div
            key={f.title}
            className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 shadow-[var(--shadow-sm)]"
          >
            <div className="mb-2 inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-[var(--brand)]">
              <f.icon className="h-4 w-4" />
            </div>
            <div className="text-sm font-semibold text-[var(--fg)]">{f.title}</div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--fg-secondary)]">{f.body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
