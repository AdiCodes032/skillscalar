export function createWebOverlay() {
  /** @type {import('../../ports/overlay.js').Overlay} */
  return {
    flash(box) {
      console.log('[overlay:web] flash', box);
    },
  };
}
