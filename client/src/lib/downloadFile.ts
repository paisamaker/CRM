/**
 * Cross-platform file download helper.
 * Web: <a download> click.
 * Capacitor Android/iOS: write to cache + native Share sheet (WebView ignores a.download).
 */
import { Capacitor } from '@capacitor/core';
import { isNativeApp } from './capacitor';

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function sanitizeFilename(name: string, fallbackExt = 'pdf') {
  const cleaned = name.replace(/[^\w.\-() ]+/g, '_').replace(/\s+/g, '_').slice(0, 120);
  if (cleaned.includes('.')) return cleaned;
  return `${cleaned || 'download'}.${fallbackExt}`;
}

/** Browser-style anchor download (works on desktop / Chrome). */
function downloadViaAnchor(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Save a Blob as a file and prompt the user (share/save on native).
 */
export async function downloadBlobFile(
  blob: Blob,
  filename: string,
  options?: { mimeType?: string; title?: string }
): Promise<'shared' | 'downloaded'> {
  const safeName = sanitizeFilename(filename);
  const mimeType = options?.mimeType || blob.type || 'application/octet-stream';

  if (!isNativeApp()) {
    downloadViaAnchor(blob.type ? blob : new Blob([blob], { type: mimeType }), safeName);
    return 'downloaded';
  }

  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);

  const base64 = await blobToBase64(blob);
  const path = `downloads/${safeName}`;

  await Filesystem.writeFile({
    path,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });

  const { uri } = await Filesystem.getUri({
    path,
    directory: Directory.Cache,
  });

  // Share sheet lets the user Save to Files / Drive / WhatsApp / etc.
  await Share.share({
    title: options?.title || safeName,
    text: safeName,
    files: [uri],
    dialogTitle: 'Save or share file',
  });

  return 'shared';
}

/** Fetch an API blob response and download/share it. */
export async function downloadApiBlob(
  blob: Blob,
  filename: string,
  options?: { mimeType?: string; title?: string }
) {
  const typed =
    blob.type && blob.type !== 'application/octet-stream' && blob.type !== 'text/html'
      ? blob
      : new Blob([blob], { type: options?.mimeType || 'application/pdf' });
  return downloadBlobFile(typed, filename, options);
}

export function canUseNativeShare(): boolean {
  return isNativeApp() || (typeof navigator !== 'undefined' && !!navigator.share);
}

export function nativePlatformLabel(): string {
  if (!isNativeApp()) return 'web';
  return Capacitor.getPlatform();
}
