export function renderActiveHostView({
  doc,
  mountEl,
  isFloatingOpen,
  onStop,
  onMountInline,
}) {
  mountEl.innerHTML = '';

  const shell = doc.createElement('main');
  shell.className = 'page-shell';

  const header = doc.createElement('header');
  header.className = 'brand-header';
  const h1 = doc.createElement('h1');
  h1.className = 'brand-title';
  h1.textContent = 'SkillScalar';
  header.appendChild(h1);
  shell.appendChild(header);

  if (isFloatingOpen) {
    const noticeCard = doc.createElement('section');
    noticeCard.className = 'card pip-host-notice';

    const p = doc.createElement('p');
    p.style.margin = '0';
    p.style.fontSize = '20px';
    p.style.fontWeight = '700';
    p.textContent = 'Your floating SkillScalar guide window is open.';

    const hint = doc.createElement('p');
    hint.style.margin = '0';
    hint.style.fontSize = '17px';
    hint.style.color = 'var(--text-muted)';
    hint.textContent =
      'Switch to the window or tab you shared. The floating guide will stay on top to help you one step at a time.';

    const stopBtn = doc.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'btn btn-stop';
    stopBtn.textContent = 'Stop session';
    stopBtn.addEventListener('click', () => onStop?.());

    noticeCard.append(p, hint, stopBtn);
    shell.appendChild(noticeCard);
    mountEl.appendChild(shell);
  } else {
    const guideMount = doc.createElement('section');
    shell.appendChild(guideMount);
    mountEl.appendChild(shell);
    onMountInline?.(guideMount);
  }
}
