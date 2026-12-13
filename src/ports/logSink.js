/**
 * Port for persistent session event logging.
 * @typedef {Object} LogEvent
 * @property {string} id
 * @property {string} sessionId
 * @property {string} ts
 * @property {string} type
 *
 * @typedef {Object} LogSessionSummary
 * @property {string} sessionId
 * @property {string} [startedAt]
 * @property {string} [updatedAt]
 * @property {number} [eventCount]
 *
 * @typedef {Object} LogSink
 * @property {(event: LogEvent) => Promise<void> | void} emit
 * @property {() => Promise<LogSessionSummary[]>} listSessions
 * @property {(id: string) => Promise<LogEvent[]>} getSession
 * @property {(id: string) => Promise<void>} deleteSession
 * @property {() => Promise<void>} deleteAll
 */

export {};
