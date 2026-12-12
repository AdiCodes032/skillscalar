import { renderGuideView } from '../../ui/guideView.js';

function toGuideSnapshot(state) {
  return {
    micState: state.micState,
    caption: state.caption,
    language: state.language,
    watchingScreen: state.watchingScreen,
    helpReason: state.helpReason,
    familyNotified: state.familyNotified,
  };
}

export function createDesktopGuideUI() {
  const api = window.skillscalarDesktop;
  let open = false;
  let inlineController = null;
  let unsubscribeAction = null;
  let unsubscribeClosed = null;

  function cleanupListeners() {
    unsubscribeAction?.();
    unsubscribeAction = null;
    unsubscribeClosed?.();
    unsubscribeClosed = null;
  }

  /** @type {import('../../ports/guideUI.js').GuideUI & { mountInline: (mountEl: HTMLElement, state: Object, handlers: Object) => void }} */
  return {
    async show(state, handlers) {
      cleanupListeners();

      unsubscribeAction = api.onGuideAction((action) => {
        if (action === 'repeat') handlers?.onRepeat?.();
        else if (action === 'stop') handlers?.onStop?.();
        else if (action === 'askFamily') handlers?.onAskFamily?.();
      });

      unsubscribeClosed = api.onGuideClosed(() => {
        open = false;
        handlers?.onDockToMain?.();
      });

      open = Boolean(await api.openGuideWindow(toGuideSnapshot(state)));
    },
    mountInline(mountEl, state, handlers) {
      inlineController = renderGuideView({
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
      if (open) {
        api.updateGuideState(toGuideSnapshot(state));
      } else {
        inlineController?.sync(state);
      }
    },
    async hide() {
      cleanupListeners();
      open = false;
      inlineController = null;
      await api.closeGuideWindow();
    },
    isOpen() {
      return open;
    },
  };
}
