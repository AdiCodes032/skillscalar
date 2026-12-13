import { logSessionEvent } from './sessionState.js';
import { prepareCompressedMemory, prepareSavedLine } from './memoryPolicy.js';

const MIN_BOX_EXTENT = 10; // ~1% of 0-1000 normalised frame
const MAX_HIGHLIGHT_CORRECTIONS = 2;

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
  { onSyncGuide, onBeginTaskCompletion, onHighlightDrawn, overlay, memory, eventLogger }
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
    eventLogger?.emit('memory_saved', {
      action: 'save',
      line: args?.line || '',
      size: check.size,
      turnId: eventLogger.getCurrentTurnId(),
    });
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
    eventLogger?.emit('memory_saved', {
      action: 'compress',
      size: check.size,
      turnId: eventLogger.getCurrentTurnId(),
    });
    console.debug('[memory] compressed memory, size:', check.size);
    return { ok: true, size: check.size };
  }

  if (name === 'highlight') {
    const box = normalizeHighlightBox(args?.box);
    if (!box) {
      console.debug('[highlight] ignored invalid or tiny box:', args?.box);
      return;
    }

    const stepKey = state.currentStepKey ?? null;
    if (!state.highlightTarget || state.highlightTarget.stepKey !== stepKey) {
      state.highlightTarget = { stepKey, corrections: 0 };
      console.debug('[highlight] box:', box);
    } else if (state.highlightTarget.corrections >= MAX_HIGHLIGHT_CORRECTIONS) {
      console.debug(
        `[highlight] max corrections (${MAX_HIGHLIGHT_CORRECTIONS}) reached for current target, ignoring:`,
        box
      );
      return;
    } else {
      state.highlightTarget.corrections += 1;
      console.debug(
        `[highlight] correction ${state.highlightTarget.corrections}/${MAX_HIGHLIGHT_CORRECTIONS}:`,
        box
      );
    }

    overlay?.flash(box);
    eventLogger?.emit('highlight', {
      box,
      corrected: state.highlightTarget.corrections > 0,
      turnId: eventLogger.getCurrentTurnId(),
    });
    onHighlightDrawn?.();
    return;
  }

  if (name === 'report_step') {
    const stepKey = `${args?.goal || ''}#${args?.step_index ?? ''}`;
    state.currentStepKey = stepKey;
    if (
      args?.status === 'completed' ||
      (state.highlightTarget && state.highlightTarget.stepKey !== stepKey)
    ) {
      state.highlightTarget = null;
    }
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
    state.highlightTarget = null;
    state.recap = {
      goal: args.goal || 'Your task',
      total_steps: Number.isFinite(args.total_steps) ? args.total_steps : 0,
      hints_used: Number.isFinite(args.hints_used) ? args.hints_used : 0,
    };
    onBeginTaskCompletion?.();
  }
}
