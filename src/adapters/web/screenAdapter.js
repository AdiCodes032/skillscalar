import { ScreenCapture } from './screenCapture.js';

export function createWebScreenSource() {
  const capture = new ScreenCapture();

  /** @type {import('../../ports/screenSource.js').ScreenSource} */
  return {
    async requestShare({ onStreamEnded } = {}) {
      capture.onStreamEnded = onStreamEnded;
      await capture.requestShare();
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
    },
  };
}
