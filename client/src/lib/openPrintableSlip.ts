/**
 * Open a printable credit slip without trapping the Capacitor WebView.
 * Android window.open('', '_blank') often replaces the current app page —
 * then print/Chrome redirect fails and Back is broken.
 */
import { isNativeApp } from './capacitor';
import { downloadBlobFile } from './downloadFile';

function isSameWindow(win: Window | null): boolean {
  if (!win) return true;
  try {
    return win === window;
  } catch {
    return true;
  }
}

/** Inject a fixed Close control so users can leave if the slip opens in-app. */
export function withSlipChrome(html: string, documentTitle: string): string {
  const closeBar = `
  <div class="no-print" style="position:sticky;top:0;z-index:50;display:flex;gap:8px;align-items:center;justify-content:space-between;padding:10px 12px;margin:-24px -24px 16px;background:#0f766e;color:#fff;font-family:Segoe UI,Arial,sans-serif;">
    <strong style="font-size:13px;">${documentTitle.replace(/</g, '')}</strong>
    <div style="display:flex;gap:8px;">
      <button type="button" id="sm-slip-print" style="border:0;border-radius:8px;background:#fff;color:#0f766e;font-weight:700;font-size:12px;padding:8px 12px;">Print / PDF</button>
      <button type="button" id="sm-slip-close" style="border:0;border-radius:8px;background:#115e59;color:#fff;font-weight:700;font-size:12px;padding:8px 12px;">Close</button>
    </div>
  </div>`;

  const script = `
  <script>
    (function () {
      function goBackToApp() {
        try {
          if (window.opener && !window.opener.closed) {
            window.close();
            return;
          }
        } catch (e) {}
        var origin = ${JSON.stringify(typeof window !== 'undefined' ? window.location.origin : '')};
        if (origin) {
          window.location.replace(origin + '/finance/credit');
          return;
        }
        if (history.length > 1) history.back();
        else window.location.href = '/finance/credit';
      }
      var closeBtn = document.getElementById('sm-slip-close');
      var printBtn = document.getElementById('sm-slip-print');
      if (closeBtn) closeBtn.addEventListener('click', goBackToApp);
      if (printBtn) printBtn.addEventListener('click', function () { window.print(); });
      document.title = ${JSON.stringify(documentTitle)};
    })();
  </script>`;

  let out = html;
  if (out.includes('<body>')) {
    out = out.replace('<body>', `<body>${closeBar}`);
  }
  // Remove auto-print on load for native/safe mode — user taps Print
  out = out.replace(/window\.print\(\);/g, '/* print via toolbar */');
  if (out.includes('</body>')) {
    out = out.replace('</body>', `${script}</body>`);
  }
  return out;
}

/**
 * Deliver a printable slip:
 * - Native app: share HTML file (never navigate away)
 * - Desktop: open new tab for Print → Save as PDF
 * - Fallback: download HTML file
 */
export async function openPrintableSlip(html: string, baseName: string): Promise<'shared' | 'printed' | 'downloaded'> {
  const titled = withSlipChrome(html, baseName);
  const blob = new Blob([titled], { type: 'text/html;charset=utf-8' });

  if (isNativeApp()) {
    await downloadBlobFile(blob, `${baseName}.html`, {
      mimeType: 'text/html',
      title: baseName,
    });
    return 'shared';
  }

  const win = window.open('', '_blank');
  if (isSameWindow(win)) {
    // Do NOT document.write over the CRM SPA
    await downloadBlobFile(blob, `${baseName}.html`, {
      mimeType: 'text/html',
      title: baseName,
    });
    return 'downloaded';
  }

  win!.document.open();
  win!.document.write(titled);
  win!.document.close();
  win!.document.title = baseName;
  try {
    win!.focus();
  } catch {
    /* ignore */
  }
  // Delay print so Close bar is visible first
  win!.setTimeout(() => {
    try {
      win!.print();
    } catch {
      /* ignore */
    }
  }, 400);

  return 'printed';
}
