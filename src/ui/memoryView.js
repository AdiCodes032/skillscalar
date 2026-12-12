import { MEMORY_MAX_CHARS, validateMemoryEditorText } from '../core/memoryPolicy.js';

export function renderMemoryTab({ doc, container, state, onSaveMemory }) {
  const card = doc.createElement('section');
  card.className = 'card memory-panel';
  card.setAttribute('aria-labelledby', 'memory-panel-title');

  const title = doc.createElement('h1');
  title.id = 'memory-panel-title';
  title.className = 'memory-title';
  title.textContent = 'Memory';

  const subtitle = doc.createElement('p');
  subtitle.className = 'memory-subtitle';
  subtitle.textContent =
    'Plain-text notes from earlier sessions. Edits save automatically when you leave the box and apply from the next session.';

  const textarea = doc.createElement('textarea');
  textarea.className = 'memory-editor';
  textarea.rows = 12;
  textarea.spellcheck = true;
  textarea.setAttribute('aria-label', 'Memory notes');
  textarea.placeholder = 'No saved notes yet.';
  textarea.value = typeof state.memoryText === 'string' ? state.memoryText : '';

  const metaRow = doc.createElement('div');
  metaRow.className = 'memory-meta';

  const statusEl = doc.createElement('p');
  statusEl.className = 'memory-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');

  const counterEl = doc.createElement('span');
  counterEl.className = 'memory-counter';
  const updateCounter = () => {
    const len = textarea.value.length;
    counterEl.textContent = `${len} / ${MEMORY_MAX_CHARS}`;
    counterEl.classList.toggle('memory-counter--over', len > MEMORY_MAX_CHARS);
  };
  updateCounter();

  let lastSavedValue = textarea.value;

  textarea.addEventListener('input', () => {
    updateCounter();
    if (statusEl.textContent) {
      statusEl.textContent = '';
      statusEl.className = 'memory-status';
    }
  });

  textarea.addEventListener('blur', async () => {
    const raw = textarea.value;
    const validation = validateMemoryEditorText(raw);
    if (!validation.ok) {
      statusEl.className = 'memory-status memory-status--error';
      statusEl.textContent = `Not saved: ${validation.reason}`;
      return;
    }

    if (validation.text === lastSavedValue) {
      return;
    }

    try {
      await onSaveMemory?.(validation.text);
      lastSavedValue = validation.text;
      statusEl.className = 'memory-status memory-status--saved';
      statusEl.textContent = 'Saved. Applies from the next session.';
    } catch (err) {
      statusEl.className = 'memory-status memory-status--error';
      statusEl.textContent = `Could not save: ${err?.message || 'Storage error.'}`;
    }
  });

  metaRow.append(statusEl, counterEl);
  card.append(title, subtitle, textarea, metaRow);
  container.appendChild(card);
}
