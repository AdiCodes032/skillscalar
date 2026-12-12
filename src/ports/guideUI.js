/**
 * @typedef {Object} GuideUIHandlers
 * @property {() => void} [onRepeat]
 * @property {() => void} [onStop]
 * @property {() => void} [onAskFamily]
 * @property {() => void} [onDockToMain]
 */

/**
 * Port for the floating/docked tutor guide UI.
 * @typedef {Object} GuideUI
 * @property {(state: Object, handlers: GuideUIHandlers) => Promise<void>} show
 * @property {() => Promise<void> | void} hide
 * @property {(state: Object) => void} setState
 * @property {() => boolean} isOpen
 */

export {};
