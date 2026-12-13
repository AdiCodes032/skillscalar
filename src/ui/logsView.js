import { buildTimelineEntries, summarizeSession } from '../core/logSummary.js';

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
  subtitle.textContent = 'Recorded tutor sessions stored locally on this device.';
  titleWrap.append(title, subtitle);

  const actionsWrap = doc.createElement('div');
  actionsWrap.className = 'logs-global-actions';

  headerRow.append(titleWrap, actionsWrap);

  const listWrap = doc.createElement('div');
  listWrap.className = 'logs-list';

  card.append(headerRow, listWrap);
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

  function makeMetaChip(label, value, extraClass = '') {
    const chip = doc.createElement('span');
    chip.className = `logs-chip${extraClass ? ` ${extraClass}` : ''}`;
    chip.textContent = label ? `${label}: ${value}` : String(value);
    return chip;
  }

  function renderTimeline(events) {
    const timeline = doc.createElement('div');
    timeline.className = 'logs-timeline';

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

      const ts = doc.createElement('span');
      ts.className = 'log-entry-time';
      ts.textContent = entry.timeLabel;

      meta.append(badge, ts);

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
        makeMetaChip('Language', summary.language),
        makeMetaChip('Reconnects', summary.reconnectCount),
        makeMetaChip('Errors', summary.errorCount, summary.errorCount > 0 ? 'logs-chip--error' : '')
      );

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
        item.appendChild(renderTimeline(events));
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
      const loaded = await Promise.all(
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

      if (!card.isConnected) {
        return;
      }
      sessionRecords = loaded;
      renderGlobalActions();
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
