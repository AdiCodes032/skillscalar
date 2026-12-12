import systemPrompt from '../../prompts/system.md?raw';

export const KICKOFF_PROMPT =
  "[Session started. Greet the user warmly in one short sentence in English and Hindi, and ask what they'd like to learn to do today.]";

export const REPEAT_PROMPT =
  '[The user pressed Repeat. Please say the last instruction again gently in different, simpler words.]';

export function getSystemPrompt() {
  return systemPrompt;
}
