/**
 * @typedef {Object} AudioInCallbacks
 * @property {(base64Pcm16: string) => void} [onAudioChunk]
 * @property {() => void} [onLocalSpeechStart]
 * @property {() => void} [onLocalSpeechEnd]
 */

/**
 * Port for capturing microphone input as 16kHz PCM16 base64 chunks.
 * @typedef {Object} AudioIn
 * @property {() => Promise<void>} [init]
 * @property {(callbacks: AudioInCallbacks) => Promise<void>} start
 * @property {() => Promise<void>} stop
 */

export {};
