import { logSessionEvent } from './sessionState.js';
import { prepareCompressedMemory, prepareSavedLine } from './memoryPolicy.js';

const MIN_BOX_EXTENT = 10; // ~1% of 0-1000 normalised frame

function normalizeHighlightBox(rawBox) {
  if (!Array.isArray(rawBox) || rawBox.length !== 4) {
    return null;
  }
  if (!rawBox.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return null;
  }

  const [ymin, xmin, ymax, xmax] = rawBox.map((n) =>
    Math.round(Math.min(1000, Math.max(0, n)))
  );

  if (ymin >= ymax || xmin >= xmax) {
    return null;
  }
  if (ymax - ymin < MIN_BOX_EXTENT || xmax - xmin < MIN_BOX_EXTENT) {
    return null;
  }

  return [ymin, xmin, ymax, xmax];
}

export async function handleTutorToolCall(
  state,
  name,
  args,
  { onSyncGuide, onBeginTaskCompletion, overlay, memory }
) {
  logSessionEvent(state, `tool:${name}`, args);

  if (name === 'save_memory') {
    if (!memory) {
      return { ok: false, reason: 'unavailable', size: 0 };
    }
    const current = (await memory.getMemory()) || '';
    const check = prepareSavedLine(args?.line, current);
    if (!check.ok) {
      console.debug('[memory] save_memory rejected:', check.reason);
      return { ok: false, reason: check.reason, size: check.size };
    }
    await memory.setMemory(check.nextBody);
    state.memoryText = check.nextBody;
    console.debug('[memory] saved line, size:', check.size);
    return { ok: true, size: check.size };
  }

  if (name === 'compress_memory') {
    if (!memory) {
      return { ok: false, reason: 'unavailable', size: 0 };
    }
    const current = (await memory.getMemory()) || '';
    const check = prepareCompressedMemory(args?.text, current);
    if (!check.ok) {
      console.debug('[memory] compress_memory rejected:', check.reason);
      return { ok: false, reason: check.reason, size: check.size };
    }
    await memory.setMemory(check.nextBody);
    state.memoryText = check.nextBody;
    console.debug('[memory] compressed memory, size:', check.size);
    return { ok: true, size: check.size };
  }

  if (name === 'highlight') {
    const box = normalizeHighlightBox(args?.box);
    if (!box) {
      console.debug('[highlight] ignored invalid or tiny box:', args?.box);
      return;
    }
    console.debug('[highlight] box:', box);
    overlay?.flash(box);
    return;
  }

  if (name === 'report_step') {
    if (args.language) {
      state.language = args.language;
    }
    if (
      args.status === 'completed' &&
      (state.helpReason === 'stuck' || state.helpReason === 'unreadable_screen')
    ) {
      state.helpReason = null;
      state.familyNotified = false;
    }
    onSyncGuide?.();
    return;
  }

  if (name === 'request_help') {
    state.helpReason = args.reason || 'stuck';
    state.familyNotified = false;
    onSyncGuide?.();
    return;
  }

  if (name === 'complete_task') {
    state.recap = {
      goal: args.goal || 'Your task',
      total_steps: Number.isFinite(args.total_steps) ? args.total_steps : 0,
      hints_used: Number.isFinite(args.hints_used) ? args.hints_used : 0,
    };
    onBeginTaskCompletion?.();
  }
}
