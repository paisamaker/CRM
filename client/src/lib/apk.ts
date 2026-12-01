/** Public URL for the Star Media CRM Android APK (served from /public/apk). */
export const APK_DOWNLOAD_URL = '/apk/starmedia.apk';
export const APK_FILE_NAME = 'Starmedia.apk';
export const APK_VERSION_LABEL = 'v2';

const DISMISS_KEY = 'starmedia_apk_prompt_dismissed_at';
/** Don’t re-prompt for 14 days after dismiss / download */
const DISMISS_DAYS = 14;

export function isAndroidMobileBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  // Already running inside the installed Capacitor app — no prompt
  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return false;

  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isMobile = /Mobile|Android/i.test(ua) || (navigator as Navigator & { maxTouchPoints?: number }).maxTouchPoints! > 1;
  // Prefer phones/tablets on Android web; skip desktop Chrome with Android UA rare cases via coarse width
  const narrow = typeof window.matchMedia === 'function'
    ? window.matchMedia('(max-width: 900px)').matches
    : window.innerWidth <= 900;
  return isAndroid && isMobile && narrow;
}

export function shouldShowApkInstallPrompt(): boolean {
  if (!isAndroidMobileBrowser()) return false;
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return true;
    const at = Number(raw);
    if (!Number.isFinite(at)) return true;
    const ageMs = Date.now() - at;
    return ageMs > DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return true;
  }
}

export function dismissApkInstallPrompt() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

/** Trigger APK download in the browser. */
export function startApkDownload() {
  const a = document.createElement('a');
  a.href = APK_DOWNLOAD_URL;
  a.download = APK_FILE_NAME;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  dismissApkInstallPrompt();
}
