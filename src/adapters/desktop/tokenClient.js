/**
 * @returns {import('../../ports/tokenClient.js').TokenClient}
 */
export function createDesktopTokenClient() {
  const api = window.skillscalarDesktop;
  return {
    async getConfig() {
      return api.getConfig();
    },
    async mintToken() {
      return api.mintToken();
    },
  };
}
