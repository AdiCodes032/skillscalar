import { stripMemoryHeader, withMemoryHeader } from '../../core/memoryPolicy.js';

const CURRENT_KEY = 'skillscalar:memory:v1';
const PREV_KEY = 'skillscalar:memory:prev:v1';

export function createWebMemory() {
  const fallback = new Map();

  function readRaw(key) {
    try {
      return window.localStorage.getItem(key) ?? '';
    } catch {
      return fallback.get(key) ?? '';
    }
  }

  function writeRaw(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      fallback.set(key, value);
    }
  }

  /** @type {import('../../ports/memory.js').MemoryPort} */
  return {
    getMemory() {
      return stripMemoryHeader(readRaw(CURRENT_KEY));
    },
    setMemory(text) {
      const prevRaw = readRaw(CURRENT_KEY);
      if (prevRaw) {
        writeRaw(PREV_KEY, prevRaw);
      }
      writeRaw(CURRENT_KEY, withMemoryHeader(text));
    },
    getPrevMemory() {
      return stripMemoryHeader(readRaw(PREV_KEY));
    },
  };
}
