export function createDesktopOverlay() {
  const api = window.skillscalarDesktop;

  /** @type {import('../../ports/overlay.js').Overlay} */
  return {
    flash(box) {
      api?.flashOverlay?.(box);
    },
  };
}
