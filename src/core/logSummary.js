import { computeUsageCost } from './costCalculator.js';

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
  let model = typeof startEvent?.model === 'string' ? startEvent.model : '';
  let reconnectCount = 0;
  let errorCount = 0;
  let totalCostUsd = 0;
  let hasUnclassified = false;
  const latencies = [];
  const turnIdsWithEvents = new Set();
  const turnIdsWithUsage = new Set();

  for (const ev of list) {
    if (!ev) continue;
    if (ev.turnId && TIMELINE_TYPES.has(ev.type) && ev.type !== 'error' && ev.type !== 'reconnect') {
      turnIdsWithEvents.add(ev.turnId);
    }
    if (ev.type === 'usage' && ev.usageMetadata) {
      if (ev.turnId) {
        turnIdsWithUsage.add(ev.turnId);
      }
      const derived = computeUsageCost(ev.usageMetadata, model);
      if (derived) {
        totalCostUsd += derived.costUsd;
        if (derived.hasUnclassified) {
          hasUnclassified = true;
        }
      }
    }
    if (ev.type === 'latency' && Number.isFinite(ev.ms)) {
      latencies.push(ev.ms);
    }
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

  let droppedTurnCount = 0;
  for (const tid of turnIdsWithEvents) {
    if (!turnIdsWithUsage.has(tid)) {
      droppedTurnCount += 1;
    }
  }

  const durationMinutes = durationMs / 60000;
  const costPerMinuteUsd = durationMinutes > 0 ? totalCostUsd / durationMinutes : 0;

  let medianLatencyMs = null;
  let maxLatencyMs = null;
  if (latencies.length > 0) {
    const sorted = [...latencies].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    medianLatencyMs =
      sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
    maxLatencyMs = sorted[sorted.length - 1];
  }

  let outcome = 'stopped';
  if (hasCompletedTask) {
    outcome = 'completed';
  } else if (endEvent?.type === 'session_end' && endEvent.reason === 'idle') {
    outcome = 'idle';
  }

  return {
    sessionId,
    model,
    startedAt,
    dateTimeLabel: formatDateTime(startedAt),
    durationMs,
    durationLabel: formatDuration(durationMs),
    goal,
    outcome,
    language: language || '—',
    reconnectCount,
    errorCount,
    totalCostUsd,
    costPerMinuteUsd,
    hasUnclassified,
    droppedTurnCount,
    latencies,
    medianLatencyMs,
    maxLatencyMs,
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

export function buildTurnCostMap(events = []) {
  const startEvent = events.find((e) => e?.type === 'session_start') || null;
  const modelId = typeof startEvent?.model === 'string' ? startEvent.model : '';
  const map = new Map();

  for (const ev of events) {
    if (!ev || ev.type !== 'usage' || !ev.usageMetadata) continue;
    const tid = ev.turnId || '__session__';
    const derived = computeUsageCost(ev.usageMetadata, modelId);
    if (!derived) continue;
    const prev = map.get(tid) || { costUsd: 0, hasUnclassified: false, unclassifiedTokens: 0 };
    map.set(tid, {
      costUsd: prev.costUsd + derived.costUsd,
      hasUnclassified: prev.hasUnclassified || derived.hasUnclassified,
      unclassifiedTokens: prev.unclassifiedTokens + derived.unclassifiedTokens,
    });
  }

  return map;
}

export function buildTimelineEntries(events = []) {
  const turnCosts = buildTurnCostMap(events);
  const accountedTurns = new Set();
  let runningTotalUsd = 0;

  const entries = [];
  for (const ev of events) {
    if (!ev || !TIMELINE_TYPES.has(ev.type)) {
      continue;
    }

    const turnId = ev.turnId || null;
    let costMeta = null;
    if (turnId && ev.type !== 'error' && ev.type !== 'reconnect') {
      const tc = turnCosts.get(turnId);
      if (tc) {
        if (!accountedTurns.has(turnId)) {
          accountedTurns.add(turnId);
          runningTotalUsd += tc.costUsd;
        }
        costMeta = {
          turnId,
          estimated: false,
          costUsd: tc.costUsd,
          hasUnclassified: tc.hasUnclassified,
          runningTotalUsd,
        };
      } else {
        costMeta = {
          turnId,
          estimated: true,
          costUsd: null,
          hasUnclassified: false,
          runningTotalUsd,
        };
      }
    }

    const timeLabel = formatTimeOnly(ev.ts);
    if (ev.type === 'user_text') {
      entries.push({ kind: 'user', badge: 'User', timeLabel, body: ev.text || '', costMeta });
    } else if (ev.type === 'model_text') {
      entries.push({ kind: 'model', badge: 'Tutor', timeLabel, body: ev.text || '', costMeta });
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
        costMeta,
      });
    } else if (ev.type === 'highlight') {
      const boxStr = Array.isArray(ev.box) ? `[${ev.box.join(', ')}]` : '[]';
      entries.push({
        kind: 'highlight',
        badge: ev.corrected ? 'Highlight (corrected)' : 'Highlight',
        timeLabel,
        body: `box: ${boxStr}`,
        costMeta,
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
        costMeta,
      });
    } else if (ev.type === 'error') {
      const msg = ev.message || ev.reason || 'Unknown error';
      const detail = ev.code !== undefined && ev.code !== null ? `[code ${ev.code}] ${msg}` : msg;
      entries.push({
        kind: 'error',
        badge: 'Error',
        timeLabel,
        body: detail,
        costMeta: null,
      });
    } else if (ev.type === 'reconnect') {
      const detail = `Attempt ${ev.attempt ?? 1}${ev.preferResume ? ' (resuming)' : ''}`;
      entries.push({
        kind: 'reconnect',
        badge: 'Reconnect',
        timeLabel,
        body: detail,
        costMeta: null,
      });
    }
  }
  return entries;
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSessionsCsv(sessionRecords = []) {
  const headers = [
    'sessionId',
    'startedAt',
    'durationSec',
    'goal',
    'outcome',
    'language',
    'reconnectCount',
    'errorCount',
    'totalCostUsd',
    'costPerMinuteUsd',
    'medianLatencyMs',
    'maxLatencyMs',
    'droppedTurnCount',
  ];
  const rows = [headers.join(',')];
  for (const rec of sessionRecords) {
    const s = rec?.summary || rec;
    if (!s) continue;
    rows.push(
      [
        s.sessionId,
        s.startedAt,
        Math.round((s.durationMs || 0) / 1000),
        s.goal,
        s.outcome,
        s.language,
        s.reconnectCount ?? 0,
        s.errorCount ?? 0,
        Number(s.totalCostUsd || 0).toFixed(6),
        Number(s.costPerMinuteUsd || 0).toFixed(6),
        s.medianLatencyMs ?? '',
        s.maxLatencyMs ?? '',
        s.droppedTurnCount ?? 0,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return rows.join('\n');
}
