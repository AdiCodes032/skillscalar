export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) {
    return '0s';
  }
  const totalSec = Math.round(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${mins}m ${secs}s`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

export function formatDateTime(ts) {
  if (!ts) {
    return 'Unknown time';
  }
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) {
    return String(ts);
  }
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(ts) {
  if (!ts) {
    return '';
  }
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) {
    return String(ts);
  }
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * Compute a session header strictly from logged events.
 * @param {string} sessionId
 * @param {Array<Object>} events
 */
export function summarizeSession(sessionId, events = []) {
  const list = Array.isArray(events) ? events : [];
  const startEvent = list.find((e) => e?.type === 'session_start') || list[0] || null;
  const endEvent = [...list].reverse().find((e) => e?.type === 'session_end') || list[list.length - 1] || null;

  const startedAt = startEvent?.ts || '';
  const endedAt = endEvent?.ts || startedAt;
  const startMs = startedAt ? Date.parse(startedAt) : NaN;
  const endMs = endedAt ? Date.parse(endedAt) : NaN;
  const durationMs = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 0;

  let goal = 'no task completed';
  let hasCompletedTask = false;
  let language = typeof startEvent?.language === 'string' ? startEvent.language : '';
  let reconnectCount = 0;
  let errorCount = 0;

  for (const ev of list) {
    if (!ev) continue;
    if (ev.type === 'tool_call' && ev.name === 'complete_task') {
      hasCompletedTask = true;
      if (typeof ev.args?.goal === 'string' && ev.args.goal.trim()) {
        goal = ev.args.goal.trim();
      }
    }
    if (ev.type === 'tool_call' && ev.name === 'report_step' && typeof ev.args?.language === 'string' && ev.args.language.trim()) {
      language = ev.args.language.trim();
    }
    if (ev.type === 'reconnect') {
      reconnectCount += 1;
    }
    if (ev.type === 'error') {
      errorCount += 1;
    }
  }

  let outcome = 'stopped';
  if (hasCompletedTask) {
    outcome = 'completed';
  } else if (endEvent?.type === 'session_end' && endEvent.reason === 'idle') {
    outcome = 'idle';
  }

  return {
    sessionId,
    startedAt,
    dateTimeLabel: formatDateTime(startedAt),
    durationLabel: formatDuration(durationMs),
    goal,
    outcome,
    language: language || '—',
    reconnectCount,
    errorCount,
    eventCount: list.length,
  };
}

const TIMELINE_TYPES = new Set([
  'user_text',
  'model_text',
  'tool_call',
  'highlight',
  'memory_saved',
  'error',
  'reconnect',
]);

export function buildTimelineEntries(events = []) {
  const entries = [];
  for (const ev of events) {
    if (!ev || !TIMELINE_TYPES.has(ev.type)) {
      continue;
    }
    const timeLabel = formatTimeOnly(ev.ts);
    if (ev.type === 'user_text') {
      entries.push({ kind: 'user', badge: 'User', timeLabel, body: ev.text || '' });
    } else if (ev.type === 'model_text') {
      entries.push({ kind: 'model', badge: 'Tutor', timeLabel, body: ev.text || '' });
    } else if (ev.type === 'tool_call') {
      let argsStr = '';
      try {
        argsStr = JSON.stringify(ev.args || {});
      } catch {
        argsStr = String(ev.args || '');
      }
      entries.push({
        kind: 'tool',
        badge: `Tool: ${ev.name || 'unknown'}`,
        timeLabel,
        body: argsStr,
      });
    } else if (ev.type === 'highlight') {
      const boxStr = Array.isArray(ev.box) ? `[${ev.box.join(', ')}]` : '[]';
      entries.push({
        kind: 'highlight',
        badge: ev.corrected ? 'Highlight (corrected)' : 'Highlight',
        timeLabel,
        body: `box: ${boxStr}`,
      });
    } else if (ev.type === 'memory_saved') {
      const detail = ev.line
        ? `${ev.action || 'save'}: ${ev.line}`
        : `${ev.action || 'compress'} (${ev.size ?? 0} chars)`;
      entries.push({
        kind: 'memory',
        badge: 'Memory saved',
        timeLabel,
        body: detail,
      });
    } else if (ev.type === 'error') {
      const msg = ev.message || ev.reason || 'Unknown error';
      const detail = ev.code !== undefined && ev.code !== null ? `[code ${ev.code}] ${msg}` : msg;
      entries.push({
        kind: 'error',
        badge: 'Error',
        timeLabel,
        body: detail,
      });
    } else if (ev.type === 'reconnect') {
      const detail = `Attempt ${ev.attempt ?? 1}${ev.preferResume ? ' (resuming)' : ''}`;
      entries.push({
        kind: 'reconnect',
        badge: 'Reconnect',
        timeLabel,
        body: detail,
      });
    }
  }
  return entries;
}
