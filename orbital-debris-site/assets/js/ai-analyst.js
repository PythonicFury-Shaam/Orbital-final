import { askOrbitalAnalyst } from './orbital-core.js';

function appendFormattedText(container, text) {
  container.replaceChildren();
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let currentList = null;

  const appendInline = (parent, line) => {
    // Safe inline bold parser using DOM text nodes only (never innerHTML)
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        parent.append(strong);
      } else if (part) {
        parent.append(document.createTextNode(part));
      }
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      currentList = null;
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      currentList = null;
      const heading = document.createElement('h4');
      heading.className = 'ai-subheading';
      heading.textContent = line.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '');
      container.append(heading);
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      if (!currentList) {
        currentList = document.createElement('ul');
        currentList.className = 'ai-list';
        container.append(currentList);
      }
      const li = document.createElement('li');
      appendInline(li, line.replace(/^[-*•]\s+/, ''));
      currentList.append(li);
      continue;
    }
    currentList = null;
    const p = document.createElement('p');
    p.className = 'ai-paragraph';
    appendInline(p, line);
    container.append(p);
  }
}

export function mountAiAnalyst(container, {
  title = 'AI Orbital Analyst',
  subtitle = 'GEMINI · GROUNDED IN CURRENT DATA',
  mode = 'general',
  presets = [],
  getContext = () => null
} = {}) {
  if (!container) return null;
  container.classList.add('ai-analyst-card');
  container.replaceChildren();

  const header = document.createElement('div');
  header.className = 'card-heading';
  const h2 = document.createElement('h2');
  h2.textContent = title;
  const tag = document.createElement('span');
  tag.className = 'small-status';
  tag.textContent = subtitle;
  header.append(h2, tag);

  const disclaimer = document.createElement('p');
  disclaimer.className = 'field-note ai-disclaimer';
  disclaimer.textContent = 'Interprets only the catalogue records and simulation metrics shown here. Never computes or replaces SGP4 ephemerides, covariance, or collision probabilities.';

  const presetRow = document.createElement('div');
  presetRow.className = 'ai-presets';

  const form = document.createElement('form');
  form.className = 'ai-form';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'select-control ai-input';
  input.maxLength = 500;
  input.placeholder = 'Ask about the selected object, congestion, or assumptions…';
  input.setAttribute('aria-label', 'Ask the AI Orbital Analyst');

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'primary-button ai-submit';
  submitBtn.textContent = 'ANALYSE';

  form.append(input, submitBtn);

  const statusLine = document.createElement('p');
  statusLine.className = 'field-note ai-status';
  statusLine.setAttribute('role', 'status');

  const output = document.createElement('div');
  output.className = 'ai-output';
  output.hidden = true;

  let busy = false;

  async function runQuestion(questionText, overrideMode = mode) {
    const q = String(questionText || '').trim();
    if (!q || busy) return;
    busy = true;
    submitBtn.disabled = true;
    presetRow.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    statusLine.classList.remove('error');
    statusLine.textContent = 'Analysing current view context…';
    try {
      const context = typeof getContext === 'function' ? getContext() : null;
      const result = await askOrbitalAnalyst({ mode: overrideMode, question: q, context });
      output.hidden = false;
      appendFormattedText(output, result.answer);
      const stamp = result.generatedAt ? result.generatedAt.slice(11, 16) + ' UTC' : '';
      statusLine.textContent = `Grounded in ${result.source || 'platform'} data${stamp ? ` · ${stamp}` : ''}.`;
    } catch (error) {
      output.hidden = true;
      statusLine.classList.add('error');
      statusLine.textContent = error instanceof Error ? error.message : 'Unable to reach AI analyst.';
    } finally {
      busy = false;
      submitBtn.disabled = false;
      presetRow.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  }

  presets.forEach((preset) => {
    const item = typeof preset === 'string' ? { label: preset, question: preset, mode } : preset;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ai-preset-btn';
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      input.value = item.question;
      runQuestion(item.question, item.mode || mode);
    });
    presetRow.append(btn);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    runQuestion(input.value, mode);
  });

  container.append(header, disclaimer);
  if (presets.length) container.append(presetRow);
  container.append(form, statusLine, output);

  return { runQuestion };
}
