const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 512; // 32ms at 16 kHz

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Int16Array(CHUNK_SAMPLES);
    this._writeIndex = 0;
    this._resamplePos = 0;
    this._lastSample = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    const ratio = sampleRate / TARGET_SAMPLE_RATE;

    if (Math.abs(ratio - 1) < 0.001) {
      for (let i = 0; i < channel.length; i += 1) {
        this._pushSample(channel[i]);
      }
    } else {
      // Linear interpolation downsampler from AudioContext sampleRate to 16 kHz.
      let pos = this._resamplePos;
      while (pos < channel.length) {
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const s0 = idx === 0 && pos < 1 ? this._lastSample : channel[idx];
        const s1 = idx + 1 < channel.length ? channel[idx + 1] : channel[channel.length - 1];
        const sample = s0 + (s1 - s0) * frac;
        this._pushSample(sample);
        pos += ratio;
      }
      this._resamplePos = pos - channel.length;
      this._lastSample = channel[channel.length - 1];
    }

    return true;
  }

  _pushSample(floatSample) {
    const clamped = Math.max(-1, Math.min(1, floatSample));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    this._buffer[this._writeIndex] = int16;
    this._writeIndex += 1;

    if (this._writeIndex >= CHUNK_SAMPLES) {
      let sumSq = 0;
      for (let i = 0; i < CHUNK_SAMPLES; i += 1) {
        const norm = this._buffer[i] / 32768;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / CHUNK_SAMPLES);

      const out = this._buffer;
      this._buffer = new Int16Array(CHUNK_SAMPLES);
      this._writeIndex = 0;
      this.port.postMessage({ pcm16: out.buffer, rms }, [out.buffer]);
    }
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
