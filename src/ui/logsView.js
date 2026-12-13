import { formatUsd } from '../core/costCalculator.js';
import { buildSessionsCsv, buildTimelineEntries, summarizeSession } from '../core/logSummary.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_RETAINED_SESSIONS = 30;

function triggerDownload(doc, filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createBarChartCard(doc, { title, subtitle, series, items, formatValue }) {
  const chartCard = doc.createElement('div');
  chartCard.className = 'logs-chart-card';

  const head = doc.createElement('div');
  head.className = 'logs-chart-head';

  const h3 = doc.createElement('h3');
  h3.className = 'logs-chart-title';
  h3.textContent = title;

  const sub = doc.createElement('span');
  sub.className = 'logs-chart-sub';
  sub.textContent = subtitle;

  head.append(h3, sub);
  chartCard.appendChild(head);

  if (series.length > 1) {
    const legend = doc.createElement('div');
    legend.className = 'logs-chart-legend';
    for (const s of series) {
      const item = doc.createElement('span');
      item.className = 'logs-legend-item';
      const swatch = doc.createElement('span');
      swatch.className = 'logs-legend-swatch';
      swatch.style.backgroundColor = s.color;
      const lbl = doc.createElement('span');
      lbl.textContent = s.label;
      item.append(swatch, lbl);
      legend.appendChild(item);
    }
    chartCard.appendChild(legend);
  }

  const width = 340;
  const height = 136;
  const padLeft = 54;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'logs-chart-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);

  const yAxis = doc.createElementNS(SVG_NS, 'line');
  yAxis.setAttribute('x1', String(padLeft));
  yAxis.setAttribute('x2', String(padLeft));
  yAxis.setAttribute('y1', String(padTop));
  yAxis.setAttribute('y2', String(padTop + plotH));
  yAxis.setAttribute('stroke', '#dccfbc');
  yAxis.setAttribute('stroke-width', '1');
  svg.appendChild(yAxis);

  const baseline = doc.createElementNS(SVG_NS, 'line');
  baseline.setAttribute('x1', String(padLeft));
  baseline.setAttribute('x2', String(width - padRight));
  baseline.setAttribute('y1', String(padTop + plotH));
  baseline.setAttribute('y2', String(padTop + plotH));
  baseline.setAttribute('stroke', '#dccfbc');
  baseline.setAttribute('stroke-width', '1');
  svg.appendChild(baseline);

  let maxVal = 0;
  for (const it of items) {
    for (const s of series) {
      const v = Number(it[s.key] ?? 0);
      if (Number.isFinite(v) && v > maxVal) {
        maxVal = v;
      }
    }
  }
  if (maxVal <= 0) {
    maxVal = 1;
  }

  const addAxisText = (x, y, text, anchor = 'start') => {
    const t = doc.createElementNS(SVG_NS, 'text');
    t.setAttribute('x', String(x));
    t.setAttribute('y', String(y));
    t.setAttribute('text-anchor', anchor);
    t.setAttribute('fill', '#6d655a');
    t.setAttribute('font-size', '9.5');
    t.textContent = text;
    svg.appendChild(t);
  };

  // Y-axis max and zero labels
  addAxisText(padLeft - 5, padTop + 8, formatValue(maxVal), 'end');
  addAxisText(padLeft - 5, padTop + plotH, formatValue(0), 'end');

  const count = Math.max(1, items.length);
  const groupW = plotW / count;
  const barGap = 2;
  const innerGroupW = Math.max(4, groupW - 4);
  const barW = Math.max(2, Math.min(18, (innerGroupW - barGap * (series.length - 1)) / series.length));

  items.forEach((it, idx) => {
    const groupCenterX = padLeft + idx * groupW + groupW / 2;
    const totalBarsW = series.length * barW + (series.length - 1) * barGap;
    const startX = groupCenterX - totalBarsW / 2;

    series.forEach((s, sIdx) => {
      const raw = Number(it[s.key] ?? 0);
      const val = Number.isFinite(raw) && raw > 0 ? raw : 0;
      const barH = val > 0 ? Math.max(2, (val / maxVal) * plotH) : 0;
      const x = startX + sIdx * (barW + barGap);
      const y = padTop + plotH - barH;

      const rect = doc.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', x.toFixed(1));
      rect.setAttribute('y', y.toFixed(1));
      rect.setAttribute('width', barW.toFixed(1));
      rect.setAttribute('height', barH.toFixed(1));
      rect.setAttribute('rx', '2');
      rect.setAttribute('fill', s.color);

      const tip = doc.createElementNS(SVG_NS, 'title');
      tip.textContent = `${it.dateTimeLabel}: ${s.label} ${formatValue(val)}`;
      rect.appendChild(tip);
      svg.appendChild(rect);
    });
  });

  // X-axis labels (first, last, and axis title)
  if (items.length === 1) {
    addAxisText(padLeft + plotW / 2, height - 6, '#1', 'middle');
  } else if (items.length > 1) {
    addAxisText(padLeft + groupW / 2, height - 6, '#1', 'middle');
    addAxisText(padLeft + plotW / 2, height - 6, 'Sessions', 'middle');
    addAxisText(padLeft + (items.length - 0.5) * groupW, height - 6, `#${items.length}`, 'middle');
  }

  chartCard.appendChild(svg);
  return chartCard;
}

export function renderLogsTab({ doc, container, logSink }) {
  const card = doc.createElement('section');
  card.className = 'card logs-panel';
  card.setAttribute('aria-labelledby', 'logs-panel-title');

  const headerRow = doc.createElement('div');
  headerRow.className = 'logs-header';

  const titleWrap = doc.createElement('div');
  const title = doc.createElement('h1');
  title.id = 'logs-panel-title';
  title.className = 'logs-title';
  title.textContent = 'Logs';

  const subtitle = doc.createElement('p');
  subtitle.className = 'logs-subtitle';
  subtitle.textContent = 'Recorded tutor sessions, derived costs, and session analytics.';
  titleWrap.append(title, subtitle);

  const actionsWrap = doc.createElement('div');
  actionsWrap.className = 'logs-global-actions';

  headerRow.append(titleWrap, actionsWrap);

  const analyticsWrap = doc.createElement('section');
  analyticsWrap.className = 'logs-analytics';
  analyticsWrap.setAttribute('aria-label', 'Session analytics');

  const listWrap = doc.createElement('div');
  listWrap.className = 'logs-list';

  card.append(headerRow, analyticsWrap, listWrap);
  container.appendChild(card);

  let expandedSessionId = null;
  let confirmingDeleteAll = false;
  let confirmingSessionId = null;
  let sessionRecords = []; // { summary, events }

  function renderGlobalActions() {
    actionsWrap.textContent = '';

    if (sessionRecords.length === 0) {
      return;
    }

    const exportJsonBtn = doc.createElement('button');
    exportJsonBtn.type = 'button';
    exportJsonBtn.className = 'btn btn-secondary btn-sm';
    exportJsonBtn.textContent = 'Export JSON';
    exportJsonBtn.addEventListener('click', () => {
      const payload = JSON.stringify(
        { exportedAt: new Date().toISOString(), sessions: sessionRecords },
        null,
        2
      );
      triggerDownload(doc, 'skillscalar-logs.json', payload, 'application/json');
    });

    const exportCsvBtn = doc.createElement('button');
    exportCsvBtn.type = 'button';
    exportCsvBtn.className = 'btn btn-secondary btn-sm';
    exportCsvBtn.textContent = 'Export CSV';
    exportCsvBtn.addEventListener('click', () => {
      const csv = buildSessionsCsv(sessionRecords);
      triggerDownload(doc, 'skillscalar-logs.csv', csv, 'text/csv;charset=utf-8');
    });

    actionsWrap.append(exportJsonBtn, exportCsvBtn);

    if (confirmingDeleteAll) {
      const prompt = doc.createElement('span');
      prompt.className = 'logs-confirm-text';
      prompt.textContent = 'Delete all sessions?';

      const confirmBtn = doc.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-danger btn-sm';
      confirmBtn.textContent = 'Confirm delete all';
      confirmBtn.addEventListener('click', async () => {
        confirmingDeleteAll = false;
        confirmingSessionId = null;
        expandedSessionId = null;
        await logSink?.deleteAll?.();
        await loadSessions();
      });

      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        confirmingDeleteAll = false;
        renderGlobalActions();
      });

      actionsWrap.append(prompt, confirmBtn, cancelBtn);
    } else {
      const deleteAllBtn = doc.createElement('button');
      deleteAllBtn.type = 'button';
      deleteAllBtn.className = 'btn btn-secondary btn-sm';
      deleteAllBtn.textContent = 'Delete all';
      deleteAllBtn.addEventListener('click', () => {
        confirmingDeleteAll = true;
        confirmingSessionId = null;
        renderGlobalActions();
        renderList();
      });
      actionsWrap.appendChild(deleteAllBtn);
    }
  }

  function renderAnalytics() {
    analyticsWrap.textContent = '';
    if (sessionRecords.length === 0) {
      return;
    }

    const chronological = [...sessionRecords].reverse().map((r) => r.summary);
    const totalCost = chronological.reduce((acc, s) => acc + (s.totalCostUsd || 0), 0);
    const avgCostPerMin =
      chronological.reduce((acc, s) => acc + (s.costPerMinuteUsd || 0), 0) / chronological.length;
    const allLatencies = chronological.flatMap((s) => s.latencies || []);
    const overallMedian = (() => {
      if (!allLatencies.length) return null;
      const sorted = [...allLatencies].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : sorted[mid];
    })();
    const overallSlowest = allLatencies.length ? Math.max(...allLatencies) : null;
    const totalReconnects = chronological.reduce((acc, s) => acc + (s.reconnectCount || 0), 0);
    const totalErrors = chronological.reduce((acc, s) => acc + (s.errorCount || 0), 0);

    const grid = doc.createElement('div');
    grid.className = 'logs-analytics-grid';

    grid.appendChild(
      createBarChartCard(doc, {
        title: 'Cost per session',
        subtitle: `Total ${formatUsd(totalCost)}`,
        series: [{ key: 'totalCostUsd', label: 'Cost', color: '#0f766e' }],
        items: chronological,
        formatValue: (v) => formatUsd(v),
      })
    );

    grid.appendChild(
      createBarChartCard(doc, {
        title: 'Cost per minute',
        subtitle: `Avg ${formatUsd(avgCostPerMin)}/min`,
        series: [{ key: 'costPerMinuteUsd', label: 'Cost/min', color: '#1d4ed8' }],
        items: chronological,
        formatValue: (v) => `${formatUsd(v)}/min`,
      })
    );

    grid.appendChild(
      createBarChartCard(doc, {
        title: 'Response delay (ms)',
        subtitle:
          overallMedian !== null
            ? `Median ${overallMedian}ms · Slowest ${overallSlowest}ms`
            : 'No latency data',
        series: [
          { key: 'medianLatencyMs', label: 'Median', color: '#0f766e' },
          { key: 'maxLatencyMs', label: 'Slowest', color: '#c2410c' },
        ],
        items: chronological,
        formatValue: (v) => `${Math.round(v)} ms`,
      })
    );

    grid.appendChild(
      createBarChartCard(doc, {
        title: 'Reconnects & errors',
        subtitle: `${totalReconnects} reconnects · ${totalErrors} errors`,
        series: [
          { key: 'reconnectCount', label: 'Reconnects', color: '#b45309' },
          { key: 'errorCount', label: 'Errors', color: '#be123c' },
        ],
        items: chronological,
        formatValue: (v) => `${Math.round(v)}`,
      })
    );

    analyticsWrap.appendChild(grid);
  }

  function makeMetaChip(label, value, extraClass = '') {
    const chip = doc.createElement('span');
    chip.className = `logs-chip${extraClass ? ` ${extraClass}` : ''}`;
    chip.textContent = label ? `${label}: ${value}` : String(value);
    return chip;
  }

  function renderTimeline(events, summary) {
    const timeline = doc.createElement('div');
    timeline.className = 'logs-timeline';

    if (summary.droppedTurnCount > 0) {
      const note = doc.createElement('p');
      note.className = 'logs-timeline-note';
      note.textContent = `${summary.droppedTurnCount} dropped turn(s) had no usage count and are marked estimated (excluded from totals).`;
      timeline.appendChild(note);
    }

    const entries = buildTimelineEntries(events);
    if (entries.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'logs-empty-timeline';
      empty.textContent = 'No timeline entries in this session.';
      timeline.appendChild(empty);
      return timeline;
    }

    for (const entry of entries) {
      const row = doc.createElement('div');
      row.className = `log-entry log-entry--${entry.kind}`;

      const meta = doc.createElement('div');
      meta.className = 'log-entry-meta';

      const badge = doc.createElement('span');
      badge.className = `log-entry-badge log-entry-badge--${entry.kind}`;
      badge.textContent = entry.badge;

      const rightMeta = doc.createElement('span');
      rightMeta.className = 'log-entry-right';

      if (entry.costMeta) {
        const costSpan = doc.createElement('span');
        costSpan.className = `log-entry-cost${entry.costMeta.estimated ? ' log-entry-cost--estimated' : ''}`;
        if (entry.costMeta.estimated) {
          costSpan.textContent = `${entry.costMeta.turnId}: estimated (excluded from total)`;
        } else {
          const flag = entry.costMeta.hasUnclassified ? ' [unclassified]' : '';
          costSpan.textContent = `${entry.costMeta.turnId}: ${formatUsd(entry.costMeta.costUsd)}${flag} · Total: ${formatUsd(entry.costMeta.runningTotalUsd)}`;
        }
        rightMeta.appendChild(costSpan);
      }

      const ts = doc.createElement('span');
      ts.className = 'log-entry-time';
      ts.textContent = entry.timeLabel;
      rightMeta.appendChild(ts);

      meta.append(badge, rightMeta);

      const body = doc.createElement('div');
      body.className = 'log-entry-body';
      body.textContent = entry.body;

      row.append(meta, body);
      timeline.appendChild(row);
    }

    return timeline;
  }

  function renderList() {
    listWrap.textContent = '';

    if (sessionRecords.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'logs-empty';
      empty.textContent = 'No logged sessions yet.';
      listWrap.appendChild(empty);
      return;
    }

    for (const { summary, events } of sessionRecords) {
      const item = doc.createElement('article');
      item.className = 'logs-item';

      const itemTop = doc.createElement('div');
      itemTop.className = 'logs-item-top';

      const toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'logs-item-toggle';
      toggleBtn.setAttribute('aria-expanded', expandedSessionId === summary.sessionId ? 'true' : 'false');

      const primaryRow = doc.createElement('div');
      primaryRow.className = 'logs-item-primary';

      const dateEl = doc.createElement('span');
      dateEl.className = 'logs-item-date';
      dateEl.textContent = summary.dateTimeLabel;

      const goalEl = doc.createElement('span');
      goalEl.className = 'logs-item-goal';
      goalEl.textContent = summary.goal;

      primaryRow.append(dateEl, goalEl);

      const chipsRow = doc.createElement('div');
      chipsRow.className = 'logs-item-chips';
      chipsRow.append(
        makeMetaChip('', summary.outcome, `logs-outcome--${summary.outcome}`),
        makeMetaChip('Duration', summary.durationLabel),
        makeMetaChip('Cost', `${formatUsd(summary.totalCostUsd)}${summary.hasUnclassified ? '*' : ''}`),
        makeMetaChip('Rate', `${formatUsd(summary.costPerMinuteUsd)}/min`),
        makeMetaChip('Language', summary.language),
        makeMetaChip('Reconnects', summary.reconnectCount),
        makeMetaChip('Errors', summary.errorCount, summary.errorCount > 0 ? 'logs-chip--error' : '')
      );
      if (summary.droppedTurnCount > 0) {
        chipsRow.appendChild(
          makeMetaChip('Estimated', `${summary.droppedTurnCount} dropped`, 'logs-chip--warn')
        );
      }

      toggleBtn.append(primaryRow, chipsRow);
      toggleBtn.addEventListener('click', () => {
        expandedSessionId = expandedSessionId === summary.sessionId ? null : summary.sessionId;
        renderList();
      });

      const rowActions = doc.createElement('div');
      rowActions.className = 'logs-item-actions';

      if (confirmingSessionId === summary.sessionId) {
        const confirmBtn = doc.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-danger btn-sm';
        confirmBtn.textContent = 'Confirm';
        confirmBtn.addEventListener('click', async () => {
          confirmingSessionId = null;
          if (expandedSessionId === summary.sessionId) {
            expandedSessionId = null;
          }
          await logSink?.deleteSession?.(summary.sessionId);
          await loadSessions();
        });

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-secondary btn-sm';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          confirmingSessionId = null;
          renderList();
        });

        rowActions.append(confirmBtn, cancelBtn);
      } else {
        const deleteBtn = doc.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-secondary btn-sm';
        deleteBtn.textContent = 'Delete';
        deleteBtn.setAttribute('aria-label', `Delete session from ${summary.dateTimeLabel}`);
        deleteBtn.addEventListener('click', () => {
          confirmingSessionId = summary.sessionId;
          confirmingDeleteAll = false;
          renderGlobalActions();
          renderList();
        });
        rowActions.appendChild(deleteBtn);
      }

      itemTop.append(toggleBtn, rowActions);
      item.appendChild(itemTop);

      if (expandedSessionId === summary.sessionId) {
        item.appendChild(renderTimeline(events, summary));
      }

      listWrap.appendChild(item);
    }
  }

  async function loadSessions() {
    listWrap.textContent = '';
    const loading = doc.createElement('p');
    loading.className = 'logs-empty';
    loading.textContent = 'Loading sessions...';
    listWrap.appendChild(loading);

    try {
      const summaries = (await logSink?.listSessions?.()) || [];
      let loaded = await Promise.all(
        summaries.map(async (s) => {
          const events = (await logSink?.getSession?.(s.sessionId)) || [];
          return {
            summary: summarizeSession(s.sessionId, events),
            events,
          };
        })
      );

      loaded.sort((a, b) =>
        String(b.summary.startedAt || '').localeCompare(String(a.summary.startedAt || ''))
      );

      if (loaded.length > MAX_RETAINED_SESSIONS) {
        const toDelete = loaded.slice(MAX_RETAINED_SESSIONS);
        loaded = loaded.slice(0, MAX_RETAINED_SESSIONS);
        for (const oldRec of toDelete) {
          await logSink?.deleteSession?.(oldRec.summary.sessionId);
        }
      }

      if (!card.isConnected) {
        return;
      }
      sessionRecords = loaded;
      renderGlobalActions();
      renderAnalytics();
      renderList();
    } catch (err) {
      console.error('[LogsView] Failed to load sessions:', err);
      if (!card.isConnected) {
        return;
      }
      listWrap.textContent = '';
      const errEl = doc.createElement('p');
      errEl.className = 'logs-empty';
      errEl.textContent = 'Could not load sessions.';
      listWrap.appendChild(errEl);
    }
  }

  void loadSessions();
}
