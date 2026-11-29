import './styles.css';
import { AudioEngine } from './audio/audioEngine.js';
import { ScreenCapture } from './screen/screenCapture.js';
import { LiveTutorSession } from './live/liveSession.js';
import { PipManager } from './ui/pipManager.js';
import { createMicOrbElement, renderGuideView } from './ui/guideView.js';

const appEl = document.getElementById('app');

const runtime = {
  phase: 'home', // 'home' | 'active' | 'recap'
  serverKeyConfigured: false,
  model: 'gemini-3.8-live',
  manualApiKey: '', // Held in memory only; never persisted.
  errorBanner: '',

  micState: 'idle', // 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking'
  caption: '',
  language: '',
  watchingScreen: false,
  helpReason: null,
  familyNotified: false,
  recap: null,
  sessionLog: [],
};

const pipManager = new PipManager();
let audioEngine = null;
let screenCapture = null;
let liveSession = null;
let guideController = null;
let completionTimer = null;
let isCompleting = false;

function checkEnvironment() {
  const issues = [];

  if (!window.isSecureContext) {
    issues.push(
      'This page needs a secure connection (https:// or http://localhost) before Chrome can use your microphone and screen.'
    );
  }

  const ua = navigator.userAgent || '';
  const isMobile =
    Boolean(navigator.userAgentData?.mobile) || /Android|iPhone|iPad|iPod/i.test(ua);
  const brands = navigator.userAgentData?.brands || [];
  const hasChromiumBrand = brands.some((b) => /Chrom(e|ium)|Microsoft Edge/i.test(b.brand));
  const hasChromiumWindow = typeof window.chrome !== 'undefined' || /Chrome|Chromium|Edg/i.test(ua);

  if (isMobile) {
    issues.push('SkillScalar is designed for desktop Chrome only (not mobile phones or tablets).');
  } else if (!hasChromiumBrand && !hasChromiumWindow) {
    issues.push('Please open SkillScalar in Google Chrome on a desktop computer.');
  }

  if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.getDisplayMedia) {
    issues.push('Your browser does not support microphone or window sharing.');
  }

  return issues;
}

function logEvent(type, detail) {
  runtime.sessionLog.push({
    at: new Date().toISOString(),
    type,
    detail,
  });
}

function mapMediaError(err, kind) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (kind === 'mic') {
      return 'Microphone permission was denied. Please click the camera/mic icon in Chrome’s address bar to allow your microphone, then try again.';
    }
    return 'Screen sharing was cancelled or denied. Please click Start and choose the window you want help with.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return kind === 'mic'
      ? 'No microphone was found. Please check that your microphone is plugged in.'
      : 'No screen or window was available to share.';
  }
  if (name === 'NotReadableError') {
    return kind === 'mic'
      ? 'Your microphone is busy in another app. Please close the other app and try again.'
      : 'Could not read the selected window. Please try sharing a different window.';
  }
  return err?.message || `Could not start ${kind}. Please try again.`;
}

function render() {
  if (runtime.phase === 'home') {
    renderHome();
  } else if (runtime.phase === 'active') {
    renderActiveHost();
  } else if (runtime.phase === 'recap') {
    renderRecap();
  }
}

function renderHome() {
  pipManager.close();
  guideController = null;
  appEl.innerHTML = '';

  const shell = document.createElement('main');
  shell.className = 'page-shell';

  const header = document.createElement('header');
  header.className = 'brand-header';
  const titleWrap = document.createElement('div');
  const h1 = document.createElement('h1');
  h1.className = 'brand-title';
  h1.textContent = 'SkillScalar';
  const sub = document.createElement('p');
  sub.className = 'brand-subtitle';
  sub.textContent = 'Your patient voice tutor — one clear step at a time';
  titleWrap.append(h1, sub);
  header.appendChild(titleWrap);
  shell.appendChild(header);

  const envIssues = checkEnvironment();
  for (const issue of envIssues) {
    const banner = document.createElement('div');
    banner.className = 'alert-banner alert-error';
    banner.setAttribute('role', 'alert');
    banner.textContent = issue;
    shell.appendChild(banner);
  }

  if (runtime.errorBanner) {
    const errBanner = document.createElement('div');
    errBanner.className = 'alert-banner alert-error';
    errBanner.setAttribute('role', 'alert');
    errBanner.textContent = runtime.errorBanner;
    shell.appendChild(errBanner);
  }

  const card = document.createElement('section');
  card.className = 'card home-center';

  const micOrb = createMicOrbElement(document, 'idle');
  card.appendChild(micOrb.element);

  const consent = document.createElement('div');
  consent.className = 'consent-box';
  consent.textContent =
    'We only watch the window you share, only while a session is active, and nothing is stored.';
  card.appendChild(consent);

  const hasKey = runtime.serverKeyConfigured || runtime.manualApiKey.trim().length > 0;
  const canStart = envIssues.length === 0 && hasKey;

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.className = 'btn btn-primary';
  startBtn.textContent = 'Start';
  startBtn.disabled = !canStart;
  startBtn.addEventListener('click', () => {
    void startSession();
  });

  if (!runtime.serverKeyConfigured) {
    const keyPanel = document.createElement('div');
    keyPanel.className = 'key-panel';

    const keyMsg = document.createElement('p');
    keyMsg.className = 'key-panel-title';
    keyMsg.textContent = hasKey
      ? 'Ready to start with your pasted Gemini API key'
      : 'Add a Gemini API key to start';

    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.className = 'key-input';
    keyInput.placeholder = 'Paste your Gemini API key';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.value = runtime.manualApiKey;
    keyInput.setAttribute('aria-label', 'Paste your Gemini API key');

    const keyHint = document.createElement('p');
    keyHint.className = 'key-hint';
    keyHint.textContent =
      'Kept in memory for this tab only — never saved to disk or browser storage.';

    keyInput.addEventListener('input', () => {
      runtime.manualApiKey = keyInput.value;
      const readyNow = runtime.manualApiKey.trim().length > 0;
      startBtn.disabled = envIssues.length > 0 || !readyNow;
      keyMsg.textContent = readyNow
        ? 'Ready to start with your pasted Gemini API key'
        : 'Add a Gemini API key to start';
    });

    keyPanel.append(keyMsg, keyInput, keyHint);
    card.appendChild(keyPanel);
  }

  card.appendChild(startBtn);
  shell.appendChild(card);
  appEl.appendChild(shell);
}

function renderActiveHost() {
  appEl.innerHTML = '';

  const shell = document.createElement('main');
  shell.className = 'page-shell';

  const header = document.createElement('header');
  header.className = 'brand-header';
  const h1 = document.createElement('h1');
  h1.className = 'brand-title';
  h1.textContent = 'SkillScalar';
  header.appendChild(h1);
  shell.appendChild(header);

  if (pipManager.isOpen()) {
    const noticeCard = document.createElement('section');
    noticeCard.className = 'card pip-host-notice';

    const p = document.createElement('p');
    p.style.margin = '0';
    p.style.fontSize = '20px';
    p.style.fontWeight = '700';
    p.textContent = 'Your floating SkillScalar guide window is open.';

    const hint = document.createElement('p');
    hint.style.margin = '0';
    hint.style.fontSize = '17px';
    hint.style.color = 'var(--text-muted)';
    hint.textContent =
      'Switch to the window or tab you shared. The floating guide will stay on top to help you one step at a time.';

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'btn btn-stop';
    stopBtn.textContent = 'Stop session';
    stopBtn.addEventListener('click', () => {
      void stopSession({ nextPhase: 'home' });
    });

    noticeCard.append(p, hint, stopBtn);
    shell.appendChild(noticeCard);
    appEl.appendChild(shell);

    guideController = renderGuideView({
      targetDoc: pipManager.pipWindow.document,
      mountEl: pipManager.pipWindow.document.body,
      inMainPage: false,
      state: runtime,
      onRepeat: handleRepeat,
      onStop: () => void stopSession({ nextPhase: 'home' }),
      onAskFamily: handleAskFamily,
    });
  } else {
    const guideMount = document.createElement('section');
    shell.appendChild(guideMount);
    appEl.appendChild(shell);

    guideController = renderGuideView({
      targetDoc: document,
      mountEl: guideMount,
      inMainPage: true,
      state: runtime,
      onRepeat: handleRepeat,
      onStop: () => void stopSession({ nextPhase: 'home' }),
      onAskFamily: handleAskFamily,
    });
  }
}

function renderRecap() {
  pipManager.close();
  guideController = null;
  appEl.innerHTML = '';

  const shell = document.createElement('main');
  shell.className = 'page-shell';

  const header = document.createElement('header');
  header.className = 'brand-header';
  const h1 = document.createElement('h1');
  h1.className = 'brand-title';
  h1.textContent = 'SkillScalar';
  header.appendChild(h1);
  shell.appendChild(header);

  const card = document.createElement('section');
  card.className = 'card recap-card';

  const title = document.createElement('h2');
  title.style.margin = '0';
  title.style.fontSize = '30px';
  title.textContent = 'Well done! You finished the task.';

  const goalEl = document.createElement('p');
  goalEl.style.margin = '0';
  goalEl.style.fontSize = '21px';
  goalEl.textContent = runtime.recap?.goal || 'Task completed';

  const stats = document.createElement('div');
  stats.className = 'recap-stats';

  const stepsBox = document.createElement('div');
  stepsBox.className = 'recap-stat';
  const stepsNum = document.createElement('strong');
  stepsNum.textContent = String(runtime.recap?.total_steps ?? 0);
  const stepsLabel = document.createElement('span');
  stepsLabel.textContent = 'Steps completed';
  stepsBox.append(stepsNum, stepsLabel);

  const hintsBox = document.createElement('div');
  hintsBox.className = 'recap-stat';
  const hintsNum = document.createElement('strong');
  hintsNum.textContent = String(runtime.recap?.hints_used ?? 0);
  const hintsLabel = document.createElement('span');
  hintsLabel.textContent = 'Hints used';
  hintsBox.append(hintsNum, hintsLabel);

  stats.append(stepsBox, hintsBox);

  const btnRow = document.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '12px';
  btnRow.style.flexWrap = 'wrap';
  btnRow.style.justifyContent = 'center';

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'btn btn-primary';
  retryBtn.textContent = 'Try it again by yourself';
  retryBtn.addEventListener('click', () => {
    void startSession();
  });

  const homeBtn = document.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'btn btn-secondary';
  homeBtn.textContent = 'Back to home';
  homeBtn.addEventListener('click', () => {
    runtime.phase = 'home';
    render();
  });

  btnRow.append(retryBtn, homeBtn);
  card.append(title, goalEl, stats, btnRow);
  shell.appendChild(card);
  appEl.appendChild(shell);
}

function syncGuide() {
  guideController?.sync(runtime);
}

function handleRepeat() {
  if (!liveSession || runtime.phase !== 'active') {
    return;
  }
  audioEngine?.flushPlayback();
  runtime.micState = 'thinking';
  syncGuide();
  liveSession.sendRepeatRequest();
}

function handleAskFamily() {
  runtime.familyNotified = true;
  logEvent('family_help_demo', { reason: runtime.helpReason });
  syncGuide();
}

function handleToolCall(name, args) {
  logEvent(`tool:${name}`, args);

  if (name === 'report_step') {
    if (args.language) {
      runtime.language = args.language;
    }
    if (
      args.status === 'completed' &&
      (runtime.helpReason === 'stuck' || runtime.helpReason === 'unreadable_screen')
    ) {
      runtime.helpReason = null;
      runtime.familyNotified = false;
    }
    syncGuide();
    return;
  }

  if (name === 'request_help') {
    runtime.helpReason = args.reason || 'stuck';
    runtime.familyNotified = false;
    syncGuide();
    return;
  }

  if (name === 'complete_task') {
    runtime.recap = {
      goal: args.goal || 'Your task',
      total_steps: Number.isFinite(args.total_steps) ? args.total_steps : 0,
      hints_used: Number.isFinite(args.hints_used) ? args.hints_used : 0,
    };
    beginTaskCompletion();
  }
}

function beginTaskCompletion() {
  if (isCompleting) {
    return;
  }
  isCompleting = true;

  // Stop capturing mic and screen immediately so the session winds down cleanly.
  screenCapture?.stop();
  runtime.watchingScreen = false;
  syncGuide();

  const finalize = () => {
    if (completionTimer !== null) {
      window.clearTimeout(completionTimer);
      completionTimer = null;
    }
    void stopSession({ nextPhase: 'recap' });
  };

  // Let any final spoken praise finish playing (up to 4.5s) before closing socket and PiP.
  completionTimer = window.setTimeout(finalize, 4500);
  if (!audioEngine?.isPlaying) {
    window.setTimeout(() => {
      if (isCompleting && !audioEngine?.isPlaying) {
        finalize();
      }
    }, 1200);
  }
}

async function startSession() {
  if (runtime.phase === 'active') {
    return;
  }

  runtime.errorBanner = '';
  runtime.micState = 'connecting';
  runtime.caption = 'Connecting to your tutor...';
  runtime.language = '';
  runtime.watchingScreen = false;
  runtime.helpReason = null;
  runtime.familyNotified = false;
  runtime.recap = null;
  runtime.sessionLog = [];
  isCompleting = false;

  audioEngine = new AudioEngine({
    onAudioChunk: (base64Pcm16) => {
      liveSession?.sendAudioChunk(base64Pcm16);
    },
    onLocalSpeechStart: () => {
      if (runtime.phase === 'active' && !audioEngine?.isPlaying) {
        runtime.micState = 'listening';
        syncGuide();
      }
    },
    onLocalSpeechEnd: () => {
      if (runtime.phase === 'active' && !audioEngine?.isPlaying) {
        runtime.micState = 'thinking';
        syncGuide();
      }
    },
    onPlaybackChange: (playing) => {
      if (runtime.phase !== 'active') {
        return;
      }
      if (playing) {
        runtime.micState = 'speaking';
        syncGuide();
      } else if (isCompleting) {
        void stopSession({ nextPhase: 'recap' });
      } else {
        runtime.micState = 'listening';
        syncGuide();
      }
    },
  });

  screenCapture = new ScreenCapture({
    onFrame: (base64Jpeg) => {
      liveSession?.sendVideoFrame(base64Jpeg);
    },
    onStreamEnded: () => {
      if (runtime.phase === 'active' && !isCompleting) {
        runtime.errorBanner = 'Screen sharing ended. Click Start when you want to continue.';
        void stopSession({ nextPhase: 'home', preserveError: true });
      }
    },
  });

  // 1. Create/resume AudioContext synchronously inside user gesture.
  try {
    await audioEngine.initContext();
  } catch (err) {
    runtime.errorBanner = mapMediaError(err, 'audio');
    await stopSession({ nextPhase: 'home', preserveError: true });
    return;
  }

  // 2. Request microphone access.
  try {
    await audioEngine.startMic();
  } catch (err) {
    runtime.errorBanner = mapMediaError(err, 'mic');
    await stopSession({ nextPhase: 'home', preserveError: true });
    return;
  }

  // 3. Request shared window / screen.
  try {
    await screenCapture.requestShare();
    runtime.watchingScreen = true;
  } catch (err) {
    runtime.errorBanner = mapMediaError(err, 'screen');
    await stopSession({ nextPhase: 'home', preserveError: true });
    return;
  }

  // 4. Open Document Picture-in-Picture (~360x440) if supported, otherwise stay in main page.
  try {
    await pipManager.open({
      width: 360,
      height: 440,
      onPageHide: () => {
        if (runtime.phase === 'active' && !isCompleting) {
          // If the user closes the floating window, dock the guide cleanly back into the main page.
          renderActiveHost();
        }
      },
    });
  } catch {
    // Fall back to main page cleanly if PiP is blocked or unsupported.
  }

  runtime.phase = 'active';
  renderActiveHost();

  // 5. Connect Live API session with system prompt and 3 tools.
  liveSession = new LiveTutorSession({
    model: runtime.model,
    manualApiKey: runtime.manualApiKey,
    onAudioOut: (base64Pcm24k) => {
      audioEngine?.enqueuePcm24k(base64Pcm24k);
    },
    onInterrupted: () => {
      audioEngine?.flushPlayback();
      if (runtime.phase === 'active') {
        runtime.micState = 'listening';
        syncGuide();
      }
    },
    onOutputTranscript: (text) => {
      if (text) {
        runtime.caption = text;
        syncGuide();
      }
    },
    onTurnComplete: () => {
      if (runtime.phase === 'active' && !audioEngine?.isPlaying) {
        runtime.micState = 'listening';
        syncGuide();
      }
    },
    onToolCall: handleToolCall,
    onStatusChange: (status) => {
      if (runtime.phase !== 'active') {
        return;
      }
      if (status === 'connecting' || status === 'reconnecting') {
        runtime.micState = 'connecting';
      } else if (status === 'connected' && !audioEngine?.isPlaying) {
        runtime.micState = 'listening';
      }
      syncGuide();
    },
    onError: (err) => {
      runtime.errorBanner = err?.message || 'The tutor connection closed unexpectedly.';
      void stopSession({ nextPhase: 'home', preserveError: true });
    },
  });

  try {
    await liveSession.start();
    if (runtime.phase === 'active') {
      screenCapture.startStreaming();
      runtime.micState = 'listening';
      if (runtime.caption === 'Connecting to your tutor...') {
        runtime.caption = 'Starting your session...';
      }
      syncGuide();
    }
  } catch (err) {
    runtime.errorBanner = err?.message || 'Failed to connect to Gemini Live.';
    await stopSession({ nextPhase: 'home', preserveError: true });
  }
}

async function stopSession({ nextPhase = 'home', preserveError = false } = {}) {
  if (completionTimer !== null) {
    window.clearTimeout(completionTimer);
    completionTimer = null;
  }
  isCompleting = false;

  if (!preserveError) {
    runtime.errorBanner = '';
  }

  const currentLive = liveSession;
  liveSession = null;
  currentLive?.close();

  const currentScreen = screenCapture;
  screenCapture = null;
  currentScreen?.stop();

  const currentAudio = audioEngine;
  audioEngine = null;
  await currentAudio?.stop();

  pipManager.close();
  guideController = null;

  runtime.watchingScreen = false;
  runtime.micState = 'idle';
  runtime.phase = nextPhase;
  render();
}

async function init() {
  // Always render the home screen immediately so the page never blocks or goes blank.
  render();

  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (res.ok) {
      const cfg = await res.json();
      runtime.serverKeyConfigured = Boolean(cfg.serverKeyConfigured);
      if (cfg.model) {
        runtime.model = cfg.model;
      }
      if (runtime.phase === 'home') {
        render();
      }
    }
  } catch {
    // Keep default no-key state if /api/config is unreachable.
  }
}

void init();
