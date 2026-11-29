export class PipManager {
  constructor() {
    this.pipWindow = null;
  }

  isSupported() {
    return typeof window !== 'undefined' && 'documentPictureInPicture' in window;
  }

  isOpen() {
    return Boolean(this.pipWindow && !this.pipWindow.closed);
  }

  async open({ width = 360, height = 440, onPageHide } = {}) {
    if (!this.isSupported()) {
      return null;
    }

    if (this.isOpen()) {
      return this.pipWindow;
    }

    const pipWin = await window.documentPictureInPicture.requestWindow({
      width,
      height,
    });

    pipWin.document.title = 'SkillScalar Guide';
    this._copyStyles(pipWin.document);

    pipWin.addEventListener('pagehide', () => {
      if (this.pipWindow === pipWin) {
        this.pipWindow = null;
      }
      onPageHide?.();
    });

    this.pipWindow = pipWin;
    return pipWin;
  }

  _copyStyles(targetDoc) {
    for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
      const clone = node.cloneNode(true);
      if (node.tagName === 'LINK' && node.href) {
        clone.href = node.href;
      }
      targetDoc.head.appendChild(clone);
    }
  }

  close() {
    if (this.pipWindow && !this.pipWindow.closed) {
      this.pipWindow.close();
    }
    this.pipWindow = null;
  }
}
