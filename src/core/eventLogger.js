const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const LONG_DIGIT_RUN_REGEX = /\d{6,}/g;
const STATS_INTERVAL_MS = 60_000;
const MIC_CHUNK_SECONDS = 512 / 16000; // 32ms per 16kHz PCM16 chunk

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0';

export function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function redactText(text) {
  if (typeof text !== 'string') {
    return text;
  }
  return text
    .replace(EMAIL_REGEX, '[redacted]')
    .replace(LONG_DIGIT_RUN_REGEX, '[redacted]');
}

export function redactValue(value, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactText(value);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) {
      out[k] = redactValue(v, seen);
    }
  }
  return out;
}

export class EventLogger {
  /**
   * @param {Object} opts
   * @param {import('../ports/logSink.js').LogSink} [opts.logSink]
   * @param {string} [opts.sessionId]
   */
  constructor({ logSink, sessionId } = {}) {
    this.logSink = logSink || null;
    this.sessionId = sessionId || createId();

    this.turnSeq = 1;
    this.turnDirty = false;
    this.pendingUserText = '';
    this.pendingModelText = '';

    this.framesSent = 0;
    this.micChunksSent = 0;
    this.statsTimer = null;
  }

  getCurrentTurnId() {
    return `turn-${this.turnSeq}`;
  }

  emit(type, payload = {}) {
    if (!this.logSink) {
      return;
    }
    try {
      const redactedPayload = payload && typeof payload === 'object' ? redactValue(payload) : {};
      const event = {
        id: createId(),
        sessionId: this.sessionId,
        ts: new Date().toISOString(),
        type,
        ...redactedPayload,
      };
      this.logSink.emit(event);
    } catch (err) {
      console.error('[EventLogger] Failed to emit event:', type, err);
    }
  }

  bufferUserText(chunk) {
    if (typeof chunk === 'string' && chunk.length > 0) {
      this.pendingUserText += chunk;
      this.turnDirty = true;
    }
  }

  bufferModelText(chunk) {
    if (typeof chunk === 'string' && chunk.length > 0) {
      this.pendingModelText += chunk;
      this.turnDirty = true;
    }
  }

  markTurnActivity() {
    this.turnDirty = true;
  }

  flushTurn() {
    const turnId = this.getCurrentTurnId();
    const userText = this.pendingUserText.trim();
    const modelText = this.pendingModelText.trim();
    const hadActivity = Boolean(userText || modelText || this.turnDirty);

    this.pendingUserText = '';
    this.pendingModelText = '';
    this.turnDirty = false;

    if (userText) {
      this.emit('user_text', { text: userText, turnId });
    }
    if (modelText) {
      this.emit('model_text', { text: modelText, turnId });
    }

    if (hadActivity) {
      this.turnSeq += 1;
    }
  }

  recordFrameSent() {
    this.framesSent += 1;
  }

  recordAudioChunk() {
    this.micChunksSent += 1;
  }

  getStatsSnapshot() {
    return {
      framesSent: this.framesSent,
      micSeconds: Math.round(this.micChunksSent * MIC_CHUNK_SECONDS * 100) / 100,
    };
  }

  emitStats() {
    this.emit('stats', this.getStatsSnapshot());
  }

  startStatsTimer() {
    this.stopStatsTimer();
    this.statsTimer = setInterval(() => {
      this.emitStats();
    }, STATS_INTERVAL_MS);
  }

  stopStatsTimer() {
    if (this.statsTimer !== null) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
  }
}
