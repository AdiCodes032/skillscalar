export function createDesktopMemory() {
  const api = window.skillscalarDesktop;

  /** @type {import('../../ports/memory.js').MemoryPort} */
  return {
    async getMemory() {
      const text = await api?.getMemory?.();
      return typeof text === 'string' ? text : '';
    },
    async setMemory(text) {
      await api?.setMemory?.(typeof text === 'string' ? text : '');
    },
    async getPrevMemory() {
      const text = await api?.getPrevMemory?.();
      return typeof text === 'string' ? text : '';
    },
  };
}
