export function createSessionState() {
  return {
    phase: 'home', // 'home' | 'active' | 'recap'
    serverKeyConfigured: false,
    model: 'gemini-3.8-live',
    manualApiKey: '', // Held in memory only; never persisted.
    homeTab: 'tutor', // 'tutor' | 'memory'
    memoryText: '',
    errorBanner: '',

    micState: 'idle', // 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking'
    caption: '',
    language: '',
    watchingScreen: false,
    helpReason: null,
    familyNotified: false,
    recap: null,
    currentStepKey: null,
    highlightTarget: null,
    sessionLog: [],
  };
}

export function logSessionEvent(state, type, detail) {
  state.sessionLog.push({
    at: new Date().toISOString(),
    type,
    detail,
  });
}
