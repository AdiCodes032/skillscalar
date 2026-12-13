export function createDesktopLogSink() {
  const api = window.skillscalarDesktop;

  /** @type {import('../../ports/logSink.js').LogSink} */
  return {
    emit(event) {
      try {
        api?.logEmit?.(event);
      } catch (err) {
        console.error('[LogSink] Failed to emit desktop log event:', err);
      }
    },

    async listSessions() {
      try {
        const result = await api?.logListSessions?.();
        return Array.isArray(result) ? result : [];
      } catch (err) {
        console.error('[LogSink] Failed to list desktop log sessions:', err);
        return [];
      }
    },

    async getSession(id) {
      try {
        const result = await api?.logGetSession?.(id);
        return Array.isArray(result) ? result : [];
      } catch (err) {
        console.error('[LogSink] Failed to get desktop log session:', err);
        return [];
      }
    },

    async deleteSession(id) {
      try {
        await api?.logDeleteSession?.(id);
      } catch (err) {
        console.error('[LogSink] Failed to delete desktop log session:', err);
      }
    },

    async deleteAll() {
      try {
        await api?.logDeleteAll?.();
      } catch (err) {
        console.error('[LogSink] Failed to delete all desktop log sessions:', err);
      }
    },
  };
}
