const STATE_META = {
  idle: {
    label: 'Ready',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>`,
  },
  connecting: {
    label: 'Connecting...',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  },
  listening: {
    label: 'Listening',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>`,
  },
  thinking: {
    label: 'Thinking',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/></svg>`,
  },
  speaking: {
    label: 'Speaking',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  },
};

export function createMicOrbElement(doc, initialState = 'idle', options = {}) {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'mic-button';
  btn.disabled = true;

  const iconSlot = doc.createElement('span');
  iconSlot.className = 'mic-icon';

  const labelEl = doc.createElement('span');
  labelEl.className = 'mic-state-label';

  btn.append(iconSlot, labelEl);

  function setState(state, labelOverride) {
    const meta = STATE_META[state] || STATE_META.idle;
    const label = labelOverride || meta.label;
    btn.dataset.state = state;
    btn.setAttribute('aria-label', `Tutor status: ${label}`);
    iconSlot.innerHTML = meta.icon;
    labelEl.textContent = label;
  }

  setState(initialState, options.label);
  return { element: btn, setState, labelEl };
}

export function renderGuideView({
  targetDoc,
  mountEl,
  inMainPage,
  state,
  onRepeat,
  onStop,
  onAskFamily,
}) {
  mountEl.innerHTML = '';

  const shell = targetDoc.createElement('div');
  shell.className = inMainPage ? 'guide-shell in-main' : 'guide-shell';

  // Top bar: persistent watching indicator + language chip
  const topbar = targetDoc.createElement('div');
  topbar.className = 'guide-topbar';

  const watchingPill = targetDoc.createElement('div');
  watchingPill.className = 'watching-pill';
  const dot = targetDoc.createElement('span');
  dot.className = 'watching-dot';
  const watchText = targetDoc.createElement('span');
  watchText.textContent = 'Watching your shared window';
  watchingPill.append(dot, watchText);

  const langChip = targetDoc.createElement('div');
  langChip.className = 'lang-chip';
  langChip.textContent = state.language || 'Auto language';
  langChip.hidden = !state.language;

  topbar.append(watchingPill, langChip);

  // Help / Sensitive info alert area
  const helpBox = targetDoc.createElement('div');
  helpBox.className = 'help-box';
  helpBox.hidden = true;

  const helpMsg = targetDoc.createElement('p');
  const familyBtn = targetDoc.createElement('button');
  familyBtn.type = 'button';
  familyBtn.className = 'btn btn-family';
  familyBtn.textContent = 'Ask my family';
  familyBtn.addEventListener('click', () => onAskFamily?.());

  const familySentNote = targetDoc.createElement('div');
  familySentNote.className = 'family-sent-note';
  familySentNote.textContent = 'Message sent to your family (demo)';
  familySentNote.hidden = true;

  helpBox.append(helpMsg, familyBtn, familySentNote);

  // Main stage: 120px+ Mic Orb + 32px+ instruction caption
  const stage = targetDoc.createElement('div');
  stage.className = 'guide-stage';

  const micOrb = createMicOrbElement(targetDoc, state.micState);

  const captionEl = targetDoc.createElement('p');
  captionEl.className = 'caption-line';
  captionEl.setAttribute('aria-live', 'polite');
  captionEl.textContent = state.caption || 'Connecting to your tutor...';

  stage.append(micOrb.element, captionEl);

  // Only two secondary buttons: Repeat and Stop
  const actions = targetDoc.createElement('div');
  actions.className = 'guide-actions';

  const repeatBtn = targetDoc.createElement('button');
  repeatBtn.type = 'button';
  repeatBtn.className = 'btn btn-secondary';
  repeatBtn.textContent = 'Repeat';
  repeatBtn.addEventListener('click', () => onRepeat?.());

  const stopBtn = targetDoc.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'btn btn-stop';
  stopBtn.textContent = 'Stop';
  stopBtn.addEventListener('click', () => onStop?.());

  actions.append(repeatBtn, stopBtn);

  shell.append(topbar, helpBox, stage, actions);
  mountEl.appendChild(shell);

  function sync(nextState) {
    micOrb.setState(nextState.micState);
    captionEl.textContent = nextState.caption || '';

    if (nextState.language) {
      langChip.textContent = nextState.language;
      langChip.hidden = false;
    } else {
      langChip.hidden = true;
    }

    watchingPill.hidden = !nextState.watchingScreen;
    repeatBtn.disabled = nextState.micState === 'connecting' || nextState.micState === 'idle';

    if (!nextState.helpReason) {
      helpBox.hidden = true;
    } else {
      helpBox.hidden = false;
      const isSensitive = nextState.helpReason === 'sensitive_info_on_screen';
      helpBox.className = isSensitive ? 'help-box sensitive' : 'help-box';

      if (isSensitive) {
        helpMsg.textContent =
          'Private info on screen (password, OTP, or card details). Never share this with anyone. Hide or finish this step privately first.';
        familyBtn.hidden = true;
        familySentNote.hidden = true;
      } else if (nextState.helpReason === 'unsafe_task') {
        helpMsg.textContent =
          'Warning: This task may be unsafe or a scam. Please stop and check with your family before paying or sharing codes.';
        familyBtn.hidden = Boolean(nextState.familyNotified);
        familySentNote.hidden = !nextState.familyNotified;
      } else if (nextState.helpReason === 'unreadable_screen') {
        helpMsg.textContent =
          'The screen text looks too small or blurry. Try making the window larger, or ask your family for help.';
        familyBtn.hidden = Boolean(nextState.familyNotified);
        familySentNote.hidden = !nextState.familyNotified;
      } else {
        helpMsg.textContent = 'Need a hand with this step?';
        familyBtn.hidden = Boolean(nextState.familyNotified);
        familySentNote.hidden = !nextState.familyNotified;
      }
    }
  }

  sync(state);
  return { sync };
}
