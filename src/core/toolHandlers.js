import { logSessionEvent } from './sessionState.js';

export function handleTutorToolCall(state, name, args, { onSyncGuide, onBeginTaskCompletion }) {
  logSessionEvent(state, `tool:${name}`, args);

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
