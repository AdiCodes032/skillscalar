export const MEMORY_HEADER = '# v1';
export const MEMORY_MAX_CHARS = 1500;
export const SAVE_LINE_MAX_CHARS = 150;
export const COMPRESS_MAX_CHARS = 1000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const LONG_DIGIT_RUN_RE = /\d{5,}|(?:\d[\s-]*){6,}/;
const LINK_RE = /https?:\/\/|www\.|[a-z0-9-]+\.(?:com|org|net|in|edu|gov|io|co|uk|info|biz)\b/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const SENSITIVE_WORD_RE = /\b(?:password|passwd|passcode|otp|pin|card|cvv|aadhaar|aadhar|pan)\b/i;
const DATE_PREFIX_RE = /^\[(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\]\s*/;

export function stripMemoryHeader(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.replace(/^# v1(?:\r?\n)?/, '');
}

export function withMemoryHeader(body) {
  const clean = stripMemoryHeader(typeof body === 'string' ? body : '').replace(/\r\n/g, '\n');
  if (!clean.trim()) {
    return '';
  }
  return `${MEMORY_HEADER}\n${clean}`;
}

export function formatMemoryDatePrefix(date = new Date()) {
  return `[${MONTHS[date.getMonth()]} ${date.getFullYear()}]`;
}

export function checkSensitiveContent(text) {
  if (EMAIL_RE.test(text)) {
    return 'Email addresses are not allowed in memory.';
  }
  if (LINK_RE.test(text)) {
    return 'Links are not allowed in memory.';
  }
  if (LONG_DIGIT_RUN_RE.test(text)) {
    return 'Long numbers or digit sequences are not allowed in memory.';
  }
  if (SENSITIVE_WORD_RE.test(text)) {
    return 'Sensitive words (such as password, OTP, PIN, card, Aadhaar, or PAN) are not allowed in memory.';
  }
  return null;
}

export function validateMemoryEditorText(rawText) {
  const text = typeof rawText === 'string' ? rawText.replace(/\r\n/g, '\n') : '';
  if (text.length > MEMORY_MAX_CHARS) {
    return {
      ok: false,
      reason: `Memory cannot exceed ${MEMORY_MAX_CHARS} characters (currently ${text.length}).`,
    };
  }
  const sensitiveError = checkSensitiveContent(text);
  if (sensitiveError) {
    return { ok: false, reason: sensitiveError };
  }
  return { ok: true, text };
}

export function prepareSavedLine(rawLine, currentBody, date = new Date()) {
  const current = stripMemoryHeader(currentBody).replace(/\r\n/g, '\n').trimEnd();
  const cleanLine =
    typeof rawLine === 'string'
      ? rawLine.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim()
      : '';

  if (!cleanLine) {
    return { ok: false, reason: 'empty', size: current.length };
  }
  if (cleanLine.length > SAVE_LINE_MAX_CHARS) {
    return { ok: false, reason: 'too_long', size: current.length };
  }
  if (checkSensitiveContent(cleanLine)) {
    return { ok: false, reason: 'sensitive', size: current.length };
  }

  const entry = DATE_PREFIX_RE.test(cleanLine)
    ? cleanLine
    : `${formatMemoryDatePrefix(date)} ${cleanLine}`;
  const nextBody = current ? `${current}\n${entry}` : entry;

  if (nextBody.length > MEMORY_MAX_CHARS) {
    return { ok: false, reason: 'full', size: current.length };
  }

  return { ok: true, nextBody, size: nextBody.length };
}

export function prepareCompressedMemory(rawText, currentBody) {
  const current = stripMemoryHeader(currentBody).replace(/\r\n/g, '\n').trimEnd();
  const cleanText = stripMemoryHeader(typeof rawText === 'string' ? rawText : '')
    .replace(/\r\n/g, '\n')
    .trim();

  if (!cleanText) {
    return { ok: false, reason: 'empty', size: current.length };
  }
  if (cleanText.length > COMPRESS_MAX_CHARS) {
    return { ok: false, reason: 'too_long', size: current.length };
  }
  if (checkSensitiveContent(cleanText)) {
    return { ok: false, reason: 'sensitive', size: current.length };
  }

  return { ok: true, nextBody: cleanText, size: cleanText.length };
}
