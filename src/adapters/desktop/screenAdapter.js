import { ScreenCapture } from '../web/screenCapture.js';

export function createDesktopScreenSource() {
  const capture = new ScreenCapture();
  const api = window.skillscalarDesktop;

  /** @type {import('../../ports/screenSource.js').ScreenSource} */
  return {
    async requestShare({ onStreamEnded } = {}) {
      if (api?.checkPermissions) {
        const perms = await api.checkPermissions();
        if (
          perms?.platform === 'darwin' &&
          (perms.screenStatus === 'denied' || perms.screenStatus === 'restricted')
        ) {
          const err = new Error(
            'Screen recording permission is denied. Open System Settings -> Privacy & Security -> Screen & System Audio Recording, enable SkillScalar, and restart the app.'
          );
          err.name = 'PermissionDeniedError';
          throw err;
        }
      }
      capture.onStreamEnded = onStreamEnded;
      await capture.requestShare();
      await api?.openOverlayWindow?.();
    },
    start({ onFrame, onStreamEnded } = {}) {
      capture.onFrame = onFrame;
      if (onStreamEnded) {
        capture.onStreamEnded = onStreamEnded;
      }
      capture.startStreaming();
    },
    captureNow() {
      capture.captureNow();
    },
    stop() {
      capture.stop();
      void api?.closeOverlayWindow?.();
    },
  };
}
