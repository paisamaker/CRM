/**
 * Screen share helpers.
 * Desktop / Chrome: navigator.mediaDevices.getDisplayMedia
 * Android Capacitor WebView: native MediaProjection → JPEG frames → canvas.captureStream
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isAndroidApp } from './capacitor';

type ScreenSharePlugin = {
  isAvailable(): Promise<{ available: boolean; platform: string }>;
  start(): Promise<void>;
  stop(): Promise<void>;
  ensureAvPermissions(): Promise<{ camera: boolean; microphone: boolean }>;
  setKeepAwake(options: { enabled: boolean }): Promise<void>;
  addListener(
    eventName: 'frame',
    listenerFunc: (event: { dataUrl: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'stopped',
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
};

const ScreenShare = registerPlugin<ScreenSharePlugin>('ScreenShare');

export function supportsWebDisplayMedia(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

/** Prefer native capture inside the Android WebView (getDisplayMedia is unsupported). */
export function shouldUseNativeScreenShare(): boolean {
  return isAndroidApp();
}

export async function ensureMeetingAvPermissions(): Promise<void> {
  if (!isAndroidApp()) return;
  try {
    await ScreenShare.ensureAvPermissions();
  } catch {
    // WebView getUserMedia will still prompt via BridgeWebChromeClient
  }
}

export async function setMeetingKeepAwake(enabled: boolean): Promise<void> {
  if (!isAndroidApp()) return;
  try {
    await ScreenShare.setKeepAwake({ enabled });
  } catch {
    /* ignore */
  }
}

export type NativeScreenShareSession = {
  stream: MediaStream;
  stop: () => Promise<void>;
};

/**
 * Starts native Android screen capture and returns a MediaStream suitable for WebRTC.
 */
export async function startNativeScreenShare(
  onEnded?: () => void
): Promise<NativeScreenShareSession> {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create screen-share canvas');
  }

  // Seed a frame so the track is live before the first native JPEG arrives.
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const stream = canvas.captureStream(8);
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) {
    throw new Error('Screen-share track unavailable');
  }

  let stopped = false;
  let frameHandle: PluginListenerHandle | undefined;
  let stoppedHandle: PluginListenerHandle | undefined;
  let decodeQueue: Promise<void> = Promise.resolve();

  const paintFrame = (dataUrl: string) => {
    decodeQueue = decodeQueue.then(async () => {
      if (stopped) return;
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (stopped) {
            resolve();
            return;
          }
          if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
          }
          ctx.drawImage(img, 0, 0);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = dataUrl;
      });
    });
  };

  const cleanup = async () => {
    if (stopped) return;
    stopped = true;
    try {
      await frameHandle?.remove();
    } catch {
      /* ignore */
    }
    try {
      await stoppedHandle?.remove();
    } catch {
      /* ignore */
    }
    try {
      await ScreenShare.stop();
    } catch {
      /* ignore */
    }
    try {
      videoTrack.stop();
    } catch {
      /* ignore */
    }
  };

  frameHandle = await ScreenShare.addListener('frame', (ev) => {
    if (ev?.dataUrl) paintFrame(ev.dataUrl);
  });
  stoppedHandle = await ScreenShare.addListener('stopped', () => {
    void cleanup().then(() => onEnded?.());
  });

  try {
    await ScreenShare.start();
  } catch (err) {
    await cleanup();
    throw err;
  }

  videoTrack.addEventListener('ended', () => {
    void cleanup();
  });

  return {
    stream,
    stop: cleanup,
  };
}

export async function startWebDisplayMedia(): Promise<MediaStream> {
  if (!supportsWebDisplayMedia()) {
    throw new Error('Screen sharing is not supported in this browser');
  }
  return navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
}
