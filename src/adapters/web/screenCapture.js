export const SCREEN_MAX_DIM = 1280;
const JPEG_QUALITY = 0.7;
const FRAME_INTERVAL_MS = 1000;

function createWorkerTicker(intervalMs, onTick) {
  const workerSource = `
    let timer = null;
    self.onmessage = (e) => {
      if (e.data === 'start') {
        if (timer !== null) clearInterval(timer);
        timer = setInterval(() => self.postMessage('tick'), ${intervalMs});
      } else if (e.data === 'stop') {
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      }
    };
  `;
  const blob = new Blob([workerSource], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  const worker = new Worker(url);
  worker.onmessage = () => onTick();

  return {
    start() {
      worker.postMessage('start');
    },
    stop() {
      worker.postMessage('stop');
      worker.terminate();
      URL.revokeObjectURL(url);
    },
  };
}

export class ScreenCapture {
  constructor({ onFrame, onStreamEnded } = {}) {
    this.onFrame = onFrame;
    this.onStreamEnded = onStreamEnded;

    this.stream = null;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.ticker = null;
    this.active = false;
    this.lastFrameSentAt = 0;
  }

  async requestShare() {
    this.stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 1, max: 2 },
      },
      audio: false,
    });

    const [videoTrack] = this.stream.getVideoTracks();
    if (!videoTrack) {
      this.stop();
      throw new Error('No video track in screen share');
    }

    videoTrack.onended = () => {
      if (this.active) {
        this.onStreamEnded?.();
      }
    };

    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = this.stream;

    await new Promise((resolve, reject) => {
      this.video.onloadedmetadata = () => resolve();
      this.video.onerror = () => reject(new Error('Failed to load shared video stream'));
    });

    await this.video.play();

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
  }

  startStreaming() {
    if (!this.stream || this.active) {
      return;
    }
    this.active = true;
    this.lastFrameSentAt = 0;

    // Send one initial frame immediately so the model sees the starting screen right away.
    this._captureAndSend();

    // Use a Web Worker timer so 1 FPS capture is never throttled when the user switches tabs.
    this.ticker = createWorkerTicker(FRAME_INTERVAL_MS, () => {
      this._captureAndSend();
    });
    this.ticker.start();
  }

  captureNow() {
    this._captureAndSend({ force: true });
  }

  _captureAndSend({ force = false } = {}) {
    if (!this.active || !this.video || !this.canvas || !this.ctx) {
      return;
    }
    if (this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return;
    }

    const now = performance.now();
    // Enforce no more than 1 frame per second unless explicitly forced.
    if (!force && this.lastFrameSentAt > 0 && now - this.lastFrameSentAt < 950) {
      return;
    }

    const srcW = this.video.videoWidth;
    const srcH = this.video.videoHeight;
    if (!srcW || !srcH) {
      return;
    }

    const longest = Math.max(srcW, srcH);
    const scale = longest > SCREEN_MAX_DIM ? SCREEN_MAX_DIM / longest : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    if (this.canvas.width !== dstW || this.canvas.height !== dstH) {
      this.canvas.width = dstW;
      this.canvas.height = dstH;
    }

    this.ctx.drawImage(this.video, 0, 0, dstW, dstH);

    // Encode synchronously via toDataURL or asynchronously via toBlob; toDataURL is fast at 1 FPS
    // and avoids overlapping async frame sends.
    const dataUrl = this.canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      return;
    }
    const base64 = dataUrl.slice(commaIdx + 1);
    this.lastFrameSentAt = now;
    this.onFrame?.(base64);
  }

  stop() {
    this.active = false;
    if (this.ticker) {
      this.ticker.stop();
      this.ticker = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      this.stream = null;
    }
    this.canvas = null;
    this.ctx = null;
  }
}
