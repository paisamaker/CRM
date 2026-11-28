/**
 * Capacitor native bridge helpers.
 * Safe on web (Vercel / desktop): all calls no-op when not running inside the Android app.
 * Deployed with the CRM so the Remote URL WebView gets back-button + chrome polish.
 */
import { Capacitor } from '@capacitor/core';

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function isAndroidApp(): boolean {
  return Capacitor.getPlatform() === 'android';
}

/** In-app CRM hosts (match capacitor.config.ts allowNavigation). API is XHR-only. */
const TRUSTED_CRM_HOSTS = new Set(['www.smcs.digital', 'smcs.digital']);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isTrustedCrmUrl(url: string): boolean {
  const host = hostOf(url);
  if (!host) return false;
  return TRUSTED_CRM_HOSTS.has(host);
}

function rootLooksBlank(): boolean {
  const root = document.getElementById('root');
  if (!root) return true;
  if (root.childElementCount === 0) return true;
  const rect = root.getBoundingClientRect();
  // WebView resume can leave a 0-height root → pure white screen
  if (rect.height < 48 && document.body.getBoundingClientRect().height < 48) return true;
  return false;
}

function forceLayoutRepaint() {
  try {
    const html = document.documentElement;
    const body = document.body;
    // Nudge WebView to recalculate viewport after resume
    html.style.minHeight = '100%';
    body.style.minHeight = '100%';
    void body.offsetHeight;
    window.dispatchEvent(new Event('resize'));
  } catch {
    /* ignore */
  }
}

/**
 * Initialize native UX when running inside Capacitor.
 * Call once from main.tsx.
 */
export async function initCapacitorApp(): Promise<void> {
  if (!isNativeApp()) return;

  try {
    const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
      import('@capacitor/app'),
      import('@capacitor/status-bar'),
      import('@capacitor/splash-screen'),
    ]);

    await StatusBar.setBackgroundColor({ color: '#FFFFFF' }).catch(() => undefined);
    await StatusBar.setStyle({ style: Style.Light }).catch(() => undefined);

    // Hide splash only after first paint so users never see a blank white frame
    const hideSplash = () => {
      void SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        hideSplash();
        // Fallback if rAF never fires (rare WebView bug)
        setTimeout(hideSplash, 1500);
      });
    });

    // Hardware back: leave orphan slips, then history, then exit
    App.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname || '';
      const href = window.location.href || '';
      const stuckSlip =
        href.startsWith('about:') ||
        /Facility_Statement|Credit_Statement/i.test(href) ||
        /\.pdf($|\?)/i.test(path) ||
        (!document.getElementById('root') &&
          /transaction slip|facility statement|credit ledger/i.test(document.body?.innerText || ''));

      if (stuckSlip) {
        window.location.replace(`${window.location.origin}/finance/credit`);
        return;
      }
      if (canGoBack || window.history.length > 1) {
        window.history.back();
        return;
      }
      void App.exitApp();
    });

    // Cold resume / background return: recover blank WebView (common on Android)
    let lastActiveAt = Date.now();
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        lastActiveAt = Date.now();
        return;
      }

      forceLayoutRepaint();

      const awayMs = Date.now() - lastActiveAt;
      // After a longer background stay, WebView often paints white until reload
      window.setTimeout(() => {
        if (!rootLooksBlank()) return;
        if (awayMs > 30_000) {
          window.location.reload();
          return;
        }
        // Soft retry: one more reflow, then reload if still blank
        forceLayoutRepaint();
        window.setTimeout(() => {
          if (rootLooksBlank()) window.location.reload();
        }, 400);
      }, 250);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      forceLayoutRepaint();
    });

    // Open non-CRM links in the system browser
    document.addEventListener(
      'click',
      (event) => {
        const target = event.target as HTMLElement | null;
        const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (!anchor?.href) return;
        if (anchor.target === '_blank' || !isTrustedCrmUrl(anchor.href)) {
          const href = anchor.href;
          if (!href.startsWith('http://') && !href.startsWith('https://')) return;
          if (isTrustedCrmUrl(href) && anchor.target !== '_blank') return;
          event.preventDefault();
          void import('@capacitor/browser').then(({ Browser }) =>
            Browser.open({ url: href })
          );
        }
      },
      true
    );
  } catch (err) {
    // Never break the CRM if a native plugin fails
    console.warn('[capacitor] init skipped', err);
  }
}
