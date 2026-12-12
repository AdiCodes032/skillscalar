const OUTPUT_SAMPLE_RATE = 24000;
const LOCAL_SPEECH_RMS_THRESHOLD = 0.018;
const LOCAL_SPEECH_HANGOVER_MS = 650;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

export class AudioEngine {
  constructor({ onAudioChunk, onLocalSpeechStart, onLocalSpeechEnd, onPlaybackChange } = {}) {
    this.onAudioChunk = onAudioChunk;
    this.onLocalSpeechStart = onLocalSpeechStart;
    this.onLocalSpeechEnd = onLocalSpeechEnd;
    this.onPlaybackChange = onPlaybackChange;

    this.ctx = null;
    this.micStream = null;
    this.micSource = null;
    this.workletNode = null;
    this.silentGain = null;

    this.activeSources = new Set();
    this.nextPlayTime = 0;
    this.isPlaying = false;

    this.speakingLocally = false;
    this.lastSpeechAt = 0;
    this.hangoverTimer = null;
    this.isPausedForModel = false;
  }

  /**
   * Must be called directly inside a user gesture (Start click) so AudioContext can resume cleanly.
   */
  async initContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  async startMic() {
    await this.initContext();

    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    await this.ctx.audioWorklet.addModule('./pcm-worklet.js');

    this.micSource = this.ctx.createMediaStreamSource(this.micStream);
    this.workletNode = new AudioWorkletNode(this.ctx, 'pcm-capture-processor');

    // Connect to a zero-gain sink so Chrome keeps pulling the AudioWorklet without echoing mic.
    this.silentGain = this.ctx.createGain();
    this.silentGain.gain.value = 0;

    this.workletNode.port.onmessage = (event) => {
      const { pcm16, rms } = event.data;
      if (!pcm16) {
        return;
      }

      // Stream continuously with no client-side gating.
      if (this.onAudioChunk) {
        this.onAudioChunk(arrayBufferToBase64(pcm16));
      }

      this._updateLocalSpeechDetector(rms);
    };

    this.micSource.connect(this.workletNode);
    this.workletNode.connect(this.silentGain);
    this.silentGain.connect(this.ctx.destination);
  }

  _updateLocalSpeechDetector(rms) {
    // Only used for local UI state & soft acknowledgement chime; never gates upstream audio.
    if (this.isPlaying) {
      this.speakingLocally = false;
      this._clearHangoverTimer();
      return;
    }

    const now = performance.now();
    if (rms >= LOCAL_SPEECH_RMS_THRESHOLD) {
      this.lastSpeechAt = now;
      if (!this.speakingLocally) {
        this.speakingLocally = true;
        this.onLocalSpeechStart?.();
      }
      this._scheduleHangoverCheck();
    } else if (this.speakingLocally) {
      this._scheduleHangoverCheck();
    }
  }

  _scheduleHangoverCheck() {
    if (this.hangoverTimer !== null) {
      return;
    }
    this.hangoverTimer = window.setTimeout(() => {
      this.hangoverTimer = null;
      if (!this.speakingLocally || this.isPlaying) {
        return;
      }
      const elapsed = performance.now() - this.lastSpeechAt;
      if (elapsed >= LOCAL_SPEECH_HANGOVER_MS) {
        this.speakingLocally = false;
        this.playThinkingChime();
        this.onLocalSpeechEnd?.();
      } else {
        this._scheduleHangoverCheck();
      }
    }, 150);
  }

  _clearHangoverTimer() {
    if (this.hangoverTimer !== null) {
      window.clearTimeout(this.hangoverTimer);
      this.hangoverTimer = null;
    }
  }

  playThinkingChime() {
    if (!this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25]; // Soft C5 -> E5 interval

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.08;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.045, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  enqueuePcm24k(base64Data) {
    if (!this.ctx || !base64Data) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const int16 = base64ToInt16Array(base64Data);
    if (int16.length === 0) {
      return;
    }

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i += 1) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = this.ctx.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(float32, 0);

    const source = this.ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.ctx.destination);

    const now = this.ctx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextPlayTime);
    this.nextPlayTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    if (!this.isPlaying) {
      this.isPlaying = true;
      this.speakingLocally = false;
      this._clearHangoverTimer();
      this.onPlaybackChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
      if (this.activeSources.size === 0 && this.isPlaying) {
        this.isPlaying = false;
        this.nextPlayTime = 0;
        this.onPlaybackChange?.(false);
      }
    };

    source.start(startAt);
  }

  flushPlayback() {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped AudioBufferSourceNodes.
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    if (this.isPlaying) {
      this.isPlaying = false;
      this.onPlaybackChange?.(false);
    }
  }

  async stop() {
    this._clearHangoverTimer();
    this.speakingLocally = false;
    this.flushPlayback();

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.ctx) {
      try {
        await this.ctx.close();
      } catch {
        // Ignore close errors.
      }
      this.ctx = null;
    }
  }
}
