/**
 * @typedef {Object} AudioOutCallbacks
 * @property {(playing: boolean) => void} [onPlaybackChange]
 */

/**
 * Port for queuing and playing 24kHz PCM16 audio output.
 * @typedef {Object} AudioOut
 * @property {() => Promise<void>} [init]
 * @property {(callbacks: AudioOutCallbacks) => void} [setCallbacks]
 * @property {(base64Pcm24k: string) => void} enqueue
 * @property {() => void} flush
 * @property {() => void} [playThinkingChime]
 * @property {() => boolean} isPlaying
 * @property {() => Promise<void>} stop
 */

export {};
