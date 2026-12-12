export function renderRecapView({ doc, mountEl, state, onRetry, onHome }) {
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

  const card = doc.createElement('section');
  card.className = 'card recap-card';

  const title = doc.createElement('h2');
  title.style.margin = '0';
  title.style.fontSize = '30px';
  title.textContent = 'Well done! You finished the task.';

  const goalEl = doc.createElement('p');
  goalEl.style.margin = '0';
  goalEl.style.fontSize = '21px';
  goalEl.textContent = state.recap?.goal || 'Task completed';

  const btnRow = doc.createElement('div');
  btnRow.style.display = 'flex';
  btnRow.style.gap = '12px';
  btnRow.style.flexWrap = 'wrap';
  btnRow.style.justifyContent = 'center';

  const retryBtn = doc.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'btn btn-primary';
  retryBtn.textContent = 'Try it again by yourself';
  retryBtn.addEventListener('click', () => onRetry?.());

  const homeBtn = doc.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'btn btn-secondary';
  homeBtn.textContent = 'Back to home';
  homeBtn.addEventListener('click', () => onHome?.());

  btnRow.append(retryBtn, homeBtn);
  card.append(title, goalEl, btnRow);
  shell.appendChild(card);
  mountEl.appendChild(shell);
}
