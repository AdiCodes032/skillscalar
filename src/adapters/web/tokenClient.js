/**
 * @returns {import('../../ports/tokenClient.js').TokenClient}
 */
export function createWebTokenClient() {
  return {
    async getConfig() {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Config request failed (${res.status})`);
      }
      return res.json();
    },
    async mintToken() {
      const res = await fetch('/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Token request failed (${res.status})`);
      }
      return data;
    },
  };
}
