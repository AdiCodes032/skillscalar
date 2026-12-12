/**
 * @typedef {Object} ScreenSourceCallbacks
 * @property {(base64Jpeg: string) => void} [onFrame]
 * @property {() => void} [onStreamEnded]
 */

/**
 * Port for capturing screen/window frames as JPEG base64 strings.
 * @typedef {Object} ScreenSource
 * @property {() => Promise<void>} [requestShare]
 * @property {(callbacks: ScreenSourceCallbacks) => void} start
 * @property {() => void} [captureNow]
 * @property {() => void} stop
 */

export {};
