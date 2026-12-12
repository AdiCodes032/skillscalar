/**
 * @typedef {Object} AppConfig
 * @property {boolean} serverKeyConfigured
 * @property {string} model
 */

/**
 * @typedef {Object} EphemeralToken
 * @property {string} name
 * @property {string} [expireTime]
 * @property {string} [newSessionExpireTime]
 * @property {string} [model]
 */

/**
 * Port for fetching server config and minting ephemeral Gemini Live tokens.
 * @typedef {Object} TokenClient
 * @property {() => Promise<AppConfig>} getConfig
 * @property {() => Promise<EphemeralToken>} mintToken
 */

export {};
