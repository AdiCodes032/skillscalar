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
  shell.className = 'page-shell page-shell--home';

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

  const hero = document.createElement('section');
  hero.className = 'home-hero';
  hero.setAttribute('aria-label', 'SkillScalar home');

  const brand = document.createElement('div');
  brand.className = 'home-brand';
  brand.innerHTML = `
    <svg class="home-logo" viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="22" fill="#E6F4F1" stroke="#0F766E" stroke-width="2"/>
      <path d="M24 12c-4.2 0-7.5 3.3-7.5 7.5v4.2c0 1.2.4 2.3 1.1 3.2l-1.8 4.7c-.3.8.5 1.6 1.3 1.2l4.2-2c.9.3 1.8.4 2.7.4 4.2 0 7.5-3.3 7.5-7.5v-4.2c0-4.2-3.3-7.5-7.5-7.5Z" fill="#0F766E"/>
      <path d="M20.5 20.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm7 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z" fill="#FFFDF9"/>
      <path d="M20 24.5c1.1 1.2 2.5 1.8 4 1.8s2.9-.6 4-1.8" stroke="#FFFDF9" stroke-width="1.8" stroke-linecap="round"/>
    </svg>
    <span class="home-wordmark">SkillScalar</span>
  `;

  const headline = document.createElement('h1');
  headline.className = 'home-headline';
  headline.textContent = 'Learn your computer, one step at a time.';

  const subtitle = document.createElement('p');
  subtitle.className = 'home-subtitle';
  subtitle.textContent =
    'Speak in your own language. Your patient tutor watches your screen and guides you — you stay in control.';

  const langList = document.createElement('ul');
  langList.className = 'lang-chips home-reveal';
  langList.setAttribute('aria-label', 'Supported languages');
  ['हिन्दी', 'বাংলা', 'मराठी', 'English'].forEach((lang) => {
    const li = document.createElement('li');
    li.className = 'lang-chip-static';
    li.textContent = lang;
    li.setAttribute('aria-hidden', 'true');
    langList.appendChild(li);
  });
  const langSr = document.createElement('span');
  langSr.className = 'sr-only';
  langSr.textContent = 'Supported languages: Hindi, Bengali, Marathi, and English.';
  langList.appendChild(langSr);

  const hasKey = runtime.serverKeyConfigured || runtime.manualApiKey.trim().length > 0;
  const canStart = envIssues.length === 0 && hasKey;

  const micStage = document.createElement('div');
  micStage.className = 'home-mic-stage';

  const micWrap = document.createElement('div');
  micWrap.className = 'mic-orb-wrap';
  const initialMicLabel = canStart ? 'Ready when you are' : 'Add a key to begin';
  const micOrb = createMicOrbElement(document, 'idle', { label: initialMicLabel });
  micWrap.appendChild(micOrb.element);

  const micStatus = document.createElement('p');
  micStatus.className = 'mic-status';
  micStatus.setAttribute('aria-live', 'polite');

  const setStartState = (ready) => {
    startBtn.disabled = !ready;
    startBtn.className = 'btn btn-primary home-start-btn';
    startBtn.innerHTML = '';
    if (ready) {
      startBtn.textContent = 'Start';
      startBtn.setAttribute('aria-label', 'Start session');
    } else {
      const lock = document.createElement('span');
      lock.className = 'start-lock';
      lock.setAttribute('aria-hidden', 'true');
      lock.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 1 1 8 0v3"/></svg>`;
      const txt = document.createElement('span');
      txt.textContent = 'Add a key first';
      startBtn.append(lock, txt);
      startBtn.setAttribute('aria-label', 'Start disabled. Add a key first.');
    }
    const label = ready ? 'Ready when you are' : 'Add a key to begin';
    micStatus.textContent = label;
    micStatus.dataset.ready = ready ? 'true' : 'false';
    micOrb.setState('idle', label);
  };

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.addEventListener('click', () => {
    void startSession();
  });

  setStartState(canStart);
  micStage.append(micWrap, micStatus);

  const actions = document.createElement('div');
  actions.className = 'home-actions';
  actions.appendChild(startBtn);

  hero.append(brand, headline, subtitle, langList, micStage, actions);

  if (runtime.serverKeyConfigured) {
    const connected = document.createElement('div');
    connected.className = 'connected-badge';
    connected.setAttribute('role', 'status');
    connected.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>
      <span>Connected</span>
    `;
    actions.appendChild(connected);
  } else {
    const keyPanel = document.createElement('section');
    keyPanel.className = 'card key-panel';
    keyPanel.setAttribute('aria-labelledby', 'key-panel-title');

    const keyTitle = document.createElement('h2');
    keyTitle.id = 'key-panel-title';
    keyTitle.className = 'key-panel-title';
    keyTitle.textContent = 'Connect your Gemini key';

    const keyRow = document.createElement('div');
    keyRow.className = 'key-row';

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
    keyHint.append('Kept in memory for this tab only. Get a key at ');
    const keyLink = document.createElement('a');
    keyLink.href = 'https://aistudio.google.com/u/0/api-keys';
    keyLink.target = '_blank';
    keyLink.rel = 'noopener noreferrer';
    keyLink.textContent = 'Google AI Studio';
    keyHint.append(keyLink, '.');

    const details = document.createElement('details');
    details.className = 'key-details';
    const summary = document.createElement('summary');
    summary.textContent = 'How do I get a key?';
    const stepsList = document.createElement('ol');
    stepsList.className = 'key-steps';
    [
      ['Visit ', 'https://aistudio.google.com/u/0/api-keys', 'aistudio.google.com/u/0/api-keys'],
      ['Log in or create an account', null, null],
      ['Copy the default API key (or create a new one)', null, null],
      ['Paste it here', null, null],
    ].forEach(([text, href, linkText]) => {
      const li = document.createElement('li');
      if (href) {
        li.append(text);
        const a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = linkText;
        li.appendChild(a);
      } else {
        li.textContent = text;
      }
      stepsList.appendChild(li);
    });
    details.append(summary, stepsList);

    keyInput.addEventListener('input', () => {
      runtime.manualApiKey = keyInput.value;
      const readyNow = runtime.manualApiKey.trim().length > 0;
      setStartState(envIssues.length === 0 && readyNow);
    });

    keyRow.appendChild(keyInput);
    keyPanel.append(keyTitle, keyRow, keyHint, details);
    hero.appendChild(keyPanel);
  }

  const how = document.createElement('section');
  how.className = 'home-how';
  how.setAttribute('aria-labelledby', 'how-title');
  const howTitle = document.createElement('h2');
  howTitle.id = 'how-title';
  howTitle.className = 'home-section-title';
  howTitle.textContent = 'How it works';
  const howGrid = document.createElement('div');
  howGrid.className = 'how-grid';
  const howItems = [
    {
      title: 'Tell me your goal',
      text: 'Say what you want to do, in your own words.',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4M8.5 21h7"/></svg>`,
    },
    {
      title: 'Share one window',
      text: 'Choose the window you want help with.',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m9 10 2 2 4-4"/></svg>`,
    },
    {
      title: 'Follow one step at a time',
      text: 'I guide you patiently until it is done.',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 22l2-5 2-2 1 3 3 4M10 15l-1-4 3-2 2 1 3 1"/><path d="M6 13l2-2"/></svg>`,
    },
  ];
  howItems.forEach((item, i) => {
    const card = document.createElement('div');
    card.className = 'how-card home-reveal';
    card.style.setProperty('--reveal-delay', `${Math.min(i, 2) * 80}ms`);
    card.innerHTML = `
      <div class="how-icon">${item.icon}</div>
      <h3 class="how-card-title">${item.title}</h3>
      <p class="how-card-text">${item.text}</p>
    `;
    howGrid.appendChild(card);
  });
  how.append(howTitle, howGrid);

  const examples = document.createElement('section');
  examples.className = 'home-examples';
  examples.setAttribute('aria-labelledby', 'examples-title');
  const exTitle = document.createElement('h2');
  exTitle.id = 'examples-title';
  exTitle.className = 'home-section-title';
  exTitle.textContent = 'Try asking for help with';
  const exList = document.createElement('ul');
  exList.className = 'example-chips home-reveal';
  ['Send an email', 'Send a photo on WhatsApp', 'Book a train ticket'].forEach((text) => {
    const li = document.createElement('li');
    li.className = 'example-chip';
    li.textContent = text;
    exList.appendChild(li);
  });
  examples.append(exTitle, exList);

  const trust = document.createElement('footer');
  trust.className = 'trust-footer home-reveal';
  trust.innerHTML = `
    <div class="trust-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 4.5 5v6c0 5.25 3.2 8.74 7.5 11 4.3-2.26 7.5-5.75 7.5-11V5L12 2Z"/><path d="m9 12 2 2 4-4"/></svg>
    </div>
    <p class="trust-text"><strong>Your privacy matters.</strong> We only watch the window you share, only while a session is active. Nothing is stored.</p>
  `;

  hero.append(how, examples, trust);
  shell.appendChild(hero);
  appEl.appendChild(shell);
  initHomeReveal(hero);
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
  card.append(title, goalEl, btnRow);
  shell.appendChild(card);
  appEl.appendChild(shell);
}

function initHomeReveal(container) {
  const elements = Array.from(container.querySelectorAll('.home-reveal'));
  if (elements.length === 0) return;

  const reveal = (el) => {
    if (!el || el.classList.contains('is-revealed')) return;
    el.classList.add('is-revealed');
  };

  const revealAll = () => elements.forEach(reveal);

  // Safety net: never leave content hidden.
  const safetyTimer = window.setTimeout(revealAll, 2000);

  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || typeof IntersectionObserver !== 'function') {
    window.clearTimeout(safetyTimer);
    revealAll();
    return;
  }

  let observer;
  try {
    document.documentElement.classList.add('js-reveal');

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            reveal(entry.target);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -5% 0px' }
    );

    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      const inView = rect.bottom > 0 && rect.top < vh;
      if (inView) {
        reveal(el);
      } else {
        // If user tabs into a hidden element, reveal it.
        el.addEventListener(
          'focusin',
          () => {
            reveal(el);
            observer?.unobserve(el);
          },
          { once: true }
        );
        observer.observe(el);
      }
    }

    // If everything got revealed immediately, clean up.
    if (elements.every((el) => el.classList.contains('is-revealed'))) {
      observer.disconnect();
      window.clearTimeout(safetyTimer);
    }
  } catch {
    observer?.disconnect?.();
    window.clearTimeout(safetyTimer);
    document.documentElement.classList.remove('js-reveal');
    revealAll();
  }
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
