import { createMicOrbElement } from './guideView.js';
import { renderMemoryTab } from './memoryView.js';
import { renderLogsTab } from './logsView.js';

function initHomeReveal(doc, container) {
  const elements = Array.from(container.querySelectorAll('.home-reveal'));
  if (elements.length === 0) return;

  const reveal = (el) => {
    if (!el || el.classList.contains('is-revealed')) return;
    el.classList.add('is-revealed');
  };

  const revealAll = () => elements.forEach(reveal);

  // Safety net: never leave content hidden.
  const safetyTimer = setTimeout(revealAll, 2000);

  const reducedMotion =
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || typeof IntersectionObserver !== 'function') {
    clearTimeout(safetyTimer);
    revealAll();
    return;
  }

  let observer;
  try {
    doc.documentElement.classList.add('js-reveal');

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

    const vh = globalThis.innerHeight || doc.documentElement.clientHeight || 0;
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
      clearTimeout(safetyTimer);
    }
  } catch {
    observer?.disconnect?.();
    clearTimeout(safetyTimer);
    doc.documentElement.classList.remove('js-reveal');
    revealAll();
  }
}

export function renderHomeView({
  doc,
  mountEl,
  state,
  envIssues = [],
  logSink,
  onStart,
  onManualKeyChange,
  onTabChange,
  onSaveMemory,
}) {
  mountEl.innerHTML = '';

  const shell = doc.createElement('main');
  shell.className = 'page-shell page-shell--home';

  const tabBar = doc.createElement('nav');
  tabBar.className = 'home-tabs';
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', 'Home sections');

  const activeTab =
    state.homeTab === 'memory' ? 'memory' : state.homeTab === 'logs' ? 'logs' : 'tutor';
  for (const [id, label] of [
    ['tutor', 'Tutor'],
    ['memory', 'Memory'],
    ['logs', 'Logs'],
  ]) {
    const tabBtn = doc.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = `home-tab${activeTab === id ? ' is-active' : ''}`;
    tabBtn.setAttribute('role', 'tab');
    tabBtn.setAttribute('aria-selected', activeTab === id ? 'true' : 'false');
    tabBtn.textContent = label;
    tabBtn.addEventListener('click', () => {
      if (activeTab !== id) {
        onTabChange?.(id);
      }
    });
    tabBar.appendChild(tabBtn);
  }
  shell.appendChild(tabBar);

  if (activeTab === 'memory') {
    renderMemoryTab({ doc, container: shell, state, onSaveMemory });
    mountEl.appendChild(shell);
    return;
  }

  if (activeTab === 'logs') {
    renderLogsTab({ doc, container: shell, logSink });
    mountEl.appendChild(shell);
    return;
  }

  for (const issue of envIssues) {
    const banner = doc.createElement('div');
    banner.className = 'alert-banner alert-error';
    banner.setAttribute('role', 'alert');
    banner.textContent = issue;
    shell.appendChild(banner);
  }

  if (state.errorBanner) {
    const errBanner = doc.createElement('div');
    errBanner.className = 'alert-banner alert-error';
    errBanner.setAttribute('role', 'alert');
    errBanner.textContent = state.errorBanner;
    shell.appendChild(errBanner);
  }

  const hero = doc.createElement('section');
  hero.className = 'home-hero';
  hero.setAttribute('aria-label', 'Spiti home');

  const brand = doc.createElement('div');
  brand.className = 'home-brand';
  brand.innerHTML = `<span class="home-wordmark">Spiti</span>`;

  const headline = doc.createElement('h4');
  headline.className = 'home-headline';
  headline.textContent = 'Speech-guided Personal Instructor for Technological Independence';

  const subtitle = doc.createElement('p');
  subtitle.className = 'home-subtitle';
  subtitle.textContent =
    'Speak in your own language. Your patient tutor watches your screen and guides you — you stay in control.';

  const langList = doc.createElement('ul');
  langList.className = 'lang-chips home-reveal';
  langList.setAttribute('aria-label', 'Supported languages');
  ['हिन्दी', 'বাংলা', 'मराठी', 'English'].forEach((lang) => {
    const li = doc.createElement('li');
    li.className = 'lang-chip-static';
    li.textContent = lang;
    li.setAttribute('aria-hidden', 'true');
    langList.appendChild(li);
  });
  const langSr = doc.createElement('span');
  langSr.className = 'sr-only';
  langSr.textContent = 'Supported languages: Hindi, Bengali, Marathi, and English.';
  langList.appendChild(langSr);

  const hasKey = state.serverKeyConfigured || state.manualApiKey.trim().length > 0;
  const canStart = envIssues.length === 0 && hasKey;

  const micStage = doc.createElement('div');
  micStage.className = 'home-mic-stage';

  const micWrap = doc.createElement('div');
  micWrap.className = 'mic-orb-wrap';
  const initialMicLabel = canStart ? 'Ready when you are' : 'Add a key to begin';
  const micOrb = createMicOrbElement(doc, 'idle', { label: initialMicLabel });
  micWrap.appendChild(micOrb.element);

  const micStatus = doc.createElement('p');
  micStatus.className = 'mic-status';
  micStatus.setAttribute('aria-live', 'polite');

  const startBtn = doc.createElement('button');
  startBtn.type = 'button';
  startBtn.addEventListener('click', () => {
    onStart?.();
  });

  const setStartState = (ready) => {
    startBtn.disabled = !ready;
    startBtn.className = 'btn btn-primary home-start-btn';
    startBtn.innerHTML = '';
    if (ready) {
      startBtn.textContent = 'Start';
      startBtn.setAttribute('aria-label', 'Start session');
    } else {
      const lock = doc.createElement('span');
      lock.className = 'start-lock';
      lock.setAttribute('aria-hidden', 'true');
      lock.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 1 1 8 0v3"/></svg>`;
      const txt = doc.createElement('span');
      txt.textContent = 'Add a key first';
      startBtn.append(lock, txt);
      startBtn.setAttribute('aria-label', 'Start disabled. Add a key first.');
    }
    const label = ready ? 'Ready when you are' : 'Add a key to begin';
    micStatus.textContent = label;
    micStatus.dataset.ready = ready ? 'true' : 'false';
    micOrb.setState('idle', label);
  };

  setStartState(canStart);
  micStage.append(micWrap, micStatus);

  const actions = doc.createElement('div');
  actions.className = 'home-actions';
  actions.appendChild(startBtn);

  hero.append(brand, headline, subtitle, langList, micStage, actions);

  if (state.serverKeyConfigured) {
    const connected = doc.createElement('div');
    connected.className = 'connected-badge';
    connected.setAttribute('role', 'status');
    connected.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>
      <span>Connected</span>
    `;
    actions.appendChild(connected);
  } else {
    const keyPanel = doc.createElement('section');
    keyPanel.className = 'card key-panel';
    keyPanel.setAttribute('aria-labelledby', 'key-panel-title');

    const keyTitle = doc.createElement('h2');
    keyTitle.id = 'key-panel-title';
    keyTitle.className = 'key-panel-title';
    keyTitle.textContent = 'Connect your Gemini key';

    const keyRow = doc.createElement('div');
    keyRow.className = 'key-row';

    const keyInput = doc.createElement('input');
    keyInput.type = 'password';
    keyInput.className = 'key-input';
    keyInput.placeholder = 'Paste your Gemini API key';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.value = state.manualApiKey;
    keyInput.setAttribute('aria-label', 'Paste your Gemini API key');

    const keyHint = doc.createElement('p');
    keyHint.className = 'key-hint';
    keyHint.append('Kept in memory for this tab only. Get a key at ');
    const keyLink = doc.createElement('a');
    keyLink.href = 'https://aistudio.google.com/u/0/api-keys';
    keyLink.target = '_blank';
    keyLink.rel = 'noopener noreferrer';
    keyLink.textContent = 'Google AI Studio';
    keyHint.append(keyLink, '.');

    const details = doc.createElement('details');
    details.className = 'key-details';
    const summary = doc.createElement('summary');
    summary.textContent = 'How do I get a key?';
    const stepsList = doc.createElement('ol');
    stepsList.className = 'key-steps';
    [
      ['Visit ', 'https://aistudio.google.com/u/0/api-keys', 'aistudio.google.com/u/0/api-keys'],
      ['Log in or create an account', null, null],
      ['Copy the default API key (or create a new one)', null, null],
      ['Paste it here', null, null],
    ].forEach(([text, href, linkText]) => {
      const li = doc.createElement('li');
      if (href) {
        li.append(text);
        const a = doc.createElement('a');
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
      onManualKeyChange?.(keyInput.value);
      const readyNow = keyInput.value.trim().length > 0;
      setStartState(envIssues.length === 0 && readyNow);
    });

    keyRow.appendChild(keyInput);
    keyPanel.append(keyTitle, keyRow, keyHint, details);
    hero.appendChild(keyPanel);
  }

  const how = doc.createElement('section');
  how.className = 'home-how';
  how.setAttribute('aria-labelledby', 'how-title');
  const howTitle = doc.createElement('h2');
  howTitle.id = 'how-title';
  howTitle.className = 'home-section-title';
  howTitle.textContent = 'How it works';
  const howGrid = doc.createElement('div');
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
    const card = doc.createElement('div');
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

  const examples = doc.createElement('section');
  examples.className = 'home-examples';
  examples.setAttribute('aria-labelledby', 'examples-title');
  const exTitle = doc.createElement('h2');
  exTitle.id = 'examples-title';
  exTitle.className = 'home-section-title';
  exTitle.textContent = 'Try asking for help with';
  const exList = doc.createElement('ul');
  exList.className = 'example-chips home-reveal';
  ['Send an email', 'Send a photo on WhatsApp', 'Book a train ticket'].forEach((text) => {
    const li = doc.createElement('li');
    li.className = 'example-chip';
    li.textContent = text;
    exList.appendChild(li);
  });
  examples.append(exTitle, exList);

  const trust = doc.createElement('footer');
  trust.className = 'trust-footer home-reveal';
  trust.innerHTML = `
    <div class="trust-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 4.5 5v6c0 5.25 3.2 8.74 7.5 11 4.3-2.26 7.5-5.75 7.5-11V5L12 2Z"/><path d="m9 12 2 2 4-4"/></svg>
    </div>
    <p class="trust-text"><strong>Your privacy matters.</strong> We only watch the window you share, only while a session is active. Nothing is stored.</p>
  `;

  hero.append(how, examples, trust);
  shell.appendChild(hero);
  mountEl.appendChild(shell);
  initHomeReveal(doc, hero);
}
