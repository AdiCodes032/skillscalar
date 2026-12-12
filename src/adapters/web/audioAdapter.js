import { AudioEngine } from './audioEngine.js';

export function createWebAudioAdapters() {
  const engine = new AudioEngine();

  /** @type {import('../../ports/audioIn.js').AudioIn} */
  const audioIn = {
    async init() {
      await engine.initContext();
    },
    async start({ onAudioChunk, onLocalSpeechStart, onLocalSpeechEnd } = {}) {
      engine.onAudioChunk = onAudioChunk;
      engine.onLocalSpeechStart = onLocalSpeechStart;
      engine.onLocalSpeechEnd = onLocalSpeechEnd;
      await engine.startMic();
    },
    async stop() {
      await engine.stop();
    },
  };

  /** @type {import('../../ports/audioOut.js').AudioOut} */
  const audioOut = {
    async init() {
      await engine.initContext();
    },
    setCallbacks({ onPlaybackChange } = {}) {
      engine.onPlaybackChange = onPlaybackChange;
    },
    enqueue(base64Pcm24k) {
      engine.enqueuePcm24k(base64Pcm24k);
    },
    flush() {
      engine.flushPlayback();
    },
    playThinkingChime() {
      // AudioEngine already triggers playThinkingChime() on local speech end.
    },
    isPlaying() {
      return engine.isPlaying;
    },
    async stop() {
      // engine.stop() is called by audioIn.stop() as well; calling flushPlayback() is safe/idempotent.
      engine.flushPlayback();
    },
  };

  return { audioIn, audioOut };
}
