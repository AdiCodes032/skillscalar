import { renderGuideView } from '../../ui/guideView.js';
import { PipManager } from './pipManager.js';

export function createWebGuideUI() {
  const pipManager = new PipManager();
  let guideController = null;
  let currentHandlers = null;
  let currentState = null;

  /** @type {import('../../ports/guideUI.js').GuideUI & { mountInline: (mountEl: HTMLElement, state: Object, handlers: Object) => void }} */
  return {
    async show(state, handlers) {
      currentState = state;
      currentHandlers = handlers;
      const pipWin = await pipManager.open({
        width: 360,
        height: 440,
        onPageHide: () => {
          handlers?.onDockToMain?.();
        },
      });
      if (pipWin) {
        guideController = renderGuideView({
          targetDoc: pipWin.document,
          mountEl: pipWin.document.body,
          inMainPage: false,
          state,
          onRepeat: handlers?.onRepeat,
          onStop: handlers?.onStop,
          onAskFamily: handlers?.onAskFamily,
        });
      }
    },
    mountInline(mountEl, state, handlers) {
      currentState = state;
      currentHandlers = handlers;
      guideController = renderGuideView({
        targetDoc: document,
        mountEl,
        inMainPage: true,
        state,
        onRepeat: handlers?.onRepeat,
        onStop: handlers?.onStop,
        onAskFamily: handlers?.onAskFamily,
      });
    },
    setState(state) {
      currentState = state;
      guideController?.sync(state);
    },
    hide() {
      pipManager.close();
      guideController = null;
      currentHandlers = null;
      currentState = null;
    },
    isOpen() {
      return pipManager.isOpen();
    },
  };
}
