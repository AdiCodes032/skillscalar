import './styles.css';
import { TutorController } from './core/tutorController.js';
import { createSessionState } from './core/sessionState.js';
import { renderGuideView } from './ui/guideView.js';
import { renderHomeView } from './ui/homeView.js';
import { renderActiveHostView } from './ui/activeHostView.js';
import { renderRecapView } from './ui/recapView.js';
import { createOverlayRenderer } from './ui/overlayView.js';

import { createWebAudioAdapters } from './adapters/web/audioAdapter.js';
import { createWebScreenSource } from './adapters/web/screenAdapter.js';
import { createWebGuideUI } from './adapters/web/guideAdapter.js';
import { createWebOverlay } from './adapters/web/overlayAdapter.js';
import { createWebMemory } from './adapters/web/memoryAdapter.js';
import { createWebTokenClient } from './adapters/web/tokenClient.js';
import { createWebStorage } from './adapters/web/storageAdapter.js';
import { createWebLogSink } from './adapters/web/logSinkAdapter.js';
import { checkWebEnvironment, mapWebMediaError } from './adapters/web/envCheck.js';

import { createDesktopAudioAdapters } from './adapters/desktop/audioAdapter.js';
import { createDesktopScreenSource } from './adapters/desktop/screenAdapter.js';
import { createDesktopGuideUI } from './adapters/desktop/guideAdapter.js';
import { createDesktopOverlay } from './adapters/desktop/overlayAdapter.js';
import { createDesktopMemory } from './adapters/desktop/memoryAdapter.js';
import { createDesktopTokenClient } from './adapters/desktop/tokenClient.js';
import { createDesktopStorage } from './adapters/desktop/storageAdapter.js';
import { createDesktopLogSink } from './adapters/desktop/logSinkAdapter.js';
import { checkDesktopEnvironment, mapDesktopMediaError } from './adapters/desktop/envCheck.js';

const appEl = document.getElementById('app');
const isDesktop = Boolean(window.skillscalarDesktop?.isElectron);
const searchParams = new URLSearchParams(window.location.search);
const isGuideWindow = isDesktop && searchParams.get('guide') === '1';
const isOverlayWindow = isDesktop && searchParams.get('overlay') === '1';

if (isOverlayWindow) {
  document.documentElement.classList.add('overlay-mode');
  const api = window.skillscalarDesktop;
  const renderer = createOverlayRenderer(appEl);
  api.onOverlayFlash((box) => {
    renderer.flash(box);
  });
  api.notifyOverlayReady();
} else if (isGuideWindow) {
  const api = window.skillscalarDesktop;
  const initialState = createSessionState();
  initialState.micState = 'connecting';
  initialState.caption = 'Connecting to your tutor...';

  const guide = renderGuideView({
    targetDoc: document,
    mountEl: appEl,
    inMainPage: false,
    state: initialState,
    onRepeat: () => api.sendGuideAction('repeat'),
    onStop: () => api.sendGuideAction('stop'),
    onAskFamily: () => api.sendGuideAction('askFamily'),
  });

  api.onGuideState((nextState) => {
    guide.sync(nextState);
  });
  api.notifyGuideReady();
} else {
  const { audioIn, audioOut } = isDesktop
    ? createDesktopAudioAdapters()
    : createWebAudioAdapters();
  const screenSource = isDesktop ? createDesktopScreenSource() : createWebScreenSource();
  const guideUI = isDesktop ? createDesktopGuideUI() : createWebGuideUI();
  const overlay = isDesktop ? createDesktopOverlay() : createWebOverlay();
  const memory = isDesktop ? createDesktopMemory() : createWebMemory();
  const tokenClient = isDesktop ? createDesktopTokenClient() : createWebTokenClient();
  const storage = isDesktop ? createDesktopStorage() : createWebStorage();
  const logSink = isDesktop ? createDesktopLogSink() : createWebLogSink();
  const checkEnv = isDesktop ? checkDesktopEnvironment : checkWebEnvironment;
  const mapError = isDesktop ? mapDesktopMediaError : mapWebMediaError;

  const controller = new TutorController({
    audioIn,
    audioOut,
    screenSource,
    guideUI,
    overlay,
    memory,
    tokenClient,
    storage,
    logSink,
    mapError,
    onRender: render,
  });

  function render() {
    const state = controller.state;
    if (state.phase === 'home') {
      renderHomeView({
        doc: document,
        mountEl: appEl,
        state,
        envIssues: checkEnv(),
        logSink,
        onStart: () => void controller.startSession(),
        onManualKeyChange: (val) => {
          state.manualApiKey = val;
        },
        onTabChange: (tab) => {
          state.homeTab = tab;
          render();
        },
        onSaveMemory: (text) => controller.saveMemory(text),
      });
    } else if (state.phase === 'active') {
      renderActiveHostView({
        doc: document,
        mountEl: appEl,
        isFloatingOpen: guideUI.isOpen(),
        onStop: () => void controller.stopSession({ nextPhase: 'home' }),
        onMountInline: (mountEl) => {
          guideUI.mountInline(mountEl, state, {
            onRepeat: () => controller.handleRepeat(),
            onStop: () => void controller.stopSession({ nextPhase: 'home' }),
            onAskFamily: () => controller.handleAskFamily(),
          });
        },
      });
    } else if (state.phase === 'recap') {
      renderRecapView({
        doc: document,
        mountEl: appEl,
        state,
        onRetry: () => void controller.startSession(),
        onHome: () => {
          state.phase = 'home';
          render();
        },
      });
    }
  }

  void controller.init();
}
