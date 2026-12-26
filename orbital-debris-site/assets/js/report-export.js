// ORBITAL — Exportable Scientific Analysis Report
// Zero external dependencies, zero window.open/window.alert.
// Uses accessible <dialog> preview + safe DOM construction + @media print PDF + Blob HTML download.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatUtcAndLocal(iso) {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return { utc: String(iso || 'Unavailable'), local: 'Unavailable' };
  return {
    utc: date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    local: date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
  };
}

function environmentLabel(env) {
  if (env === 'exploratory') return 'EXPLORATORY MODELLING ENVIRONMENT';
  if (env === 'mixed') return 'MIXED — OBSERVED & EXPLORATORY';
  return 'OBSERVED ORBITAL ENVIRONMENT';
}

function tagClass(tag) {
  const norm = String(tag || '').toLowerCase();
  if (norm.includes('provider')) return 'tag-provider';
  if (norm.includes('local')) return 'tag-local';
  if (norm.includes('synthetic')) return 'tag-synthetic';
  return 'tag-neutral';
}

function safeList(arr) {
  return Array.isArray(arr) ? arr.filter((v) => v !== null && v !== undefined && String(v).trim() !== '') : [];
}

function normalizeReport(raw = {}) {
  const generatedIso = raw.generatedAt || new Date().toISOString();
  const times = formatUtcAndLocal(generatedIso);
  return {
    title: String(raw.title || 'ORBITAL Scientific Analysis Report'),
    analysisType: String(raw.analysisType || 'General Analysis'),
    environment: raw.environment === 'exploratory' || raw.environment === 'mixed' ? raw.environment : 'observed',
    generatedAt: generatedIso,
    generatedUtc: times.utc,
    generatedLocal: times.local,
    referenceFrame: String(raw.referenceFrame || 'TEME / GMST / UTC'),
    objects: Array.isArray(raw.objects) ? raw.objects : [],
    provenance: Array.isArray(raw.provenance) ? raw.provenance : [],
    warnings: safeList(raw.warnings),
    results: Array.isArray(raw.results) ? raw.results : [],
    comparisons: raw.comparisons && Array.isArray(raw.comparisons.rows) ? raw.comparisons : null,
    parameters: Array.isArray(raw.parameters) ? raw.parameters : [],
    aiAnalysis: raw.aiAnalysis && raw.aiAnalysis.answer ? raw.aiAnalysis : null,
    assumptions: safeList(raw.assumptions).length ? safeList(raw.assumptions) : [
      'SGP4/SDP4 uses mean orbital elements (TLE/OMM), not osculating state vectors or force-model numerical integration.',
      'Geometric closest-approach distance does not incorporate state-vector covariance matrices.'
    ],
    limitations: safeList(raw.limitations).length ? safeList(raw.limitations) : [
      'ORBITAL is an educational and exploratory scientific platform, not an operational flight-dynamics or collision-avoidance system.',
      'No covariance-backed operational collision probability (Pc) is computed or certified by this application.'
    ]
  };
}

export function buildReportHtmlDocument(rawReport) {
  const r = normalizeReport(rawReport);

  const renderKvTable = (items) => {
    if (!items.length) return '<p class="muted">None recorded.</p>';
    return `<table class="kv-table"><tbody>${items.map((item) => `
      <tr>
        <th>${escapeHtml(item.label)}</th>
        <td>${escapeHtml(item.value)}${item.tag ? ` <span class="badge ${tagClass(item.tag)}">${escapeHtml(item.tag)}</span>` : ''}</td>
      </tr>`).join('')}</tbody></table>`;
  };

  const objectsHtml = r.objects.length
    ? r.objects.map((obj) => `
      <div class="subcard">
        <h3>${escapeHtml(obj.name || obj.id || 'Object')} <span class="mono muted">${obj.id ? `NORAD ${escapeHtml(obj.id)}` : ''}</span></h3>
        ${renderKvTable(Array.isArray(obj.fields) ? obj.fields : [])}
      </div>`).join('')
    : '<p class="muted">No specific catalogued objects selected for this report.</p>';

  const comparisonHtml = r.comparisons
    ? `<section>
        <h2>${escapeHtml(r.comparisons.title || 'Baseline vs Modified Comparison')}</h2>
        <table class="data-table">
          <thead>
            <tr>${(r.comparisons.columns || ['Metric', 'Baseline', 'Modified', 'Delta']).map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${r.comparisons.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </section>`
    : '';

  const aiHtml = r.aiAnalysis
    ? `<section>
        <h2>AI Orbital Analyst Interpretation</h2>
        <p class="muted meta-line">Model: ${escapeHtml(r.aiAnalysis.model || 'analyst')} &middot; Mode: ${escapeHtml(r.aiAnalysis.mode || 'general')} &middot; Source: ${escapeHtml(r.aiAnalysis.source || 'platform')} &middot; Generated: ${escapeHtml(r.aiAnalysis.generatedAt || r.generatedUtc)}</p>
        <div class="ai-box">${escapeHtml(r.aiAnalysis.answer).replace(/\n/g, '<br>')}</div>
      </section>`
    : `<section>
        <h2>AI Orbital Analyst Interpretation</h2>
        <p class="muted">No AI interpretation was generated during this session. Run the AI Orbital Analyst inside the module (with server GEMINI_API_KEY configured) to include a grounded narrative interpretation.</p>
      </section>`;

  const warningsHtml = r.warnings.length
    ? `<section class="warn-box">
        <h2>Data Quality &amp; Freshness Warnings</h2>
        <ul>${r.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
      </section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(r.title)}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
      background: #f8fafc;
      margin: 0;
      padding: 28px 18px;
      line-height: 1.5;
    }
    .sheet {
      max-width: 860px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 36px 40px;
    }
    header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 16px;
      margin-bottom: 22px;
    }
    .brand {
      font-size: 12px;
      letter-spacing: 0.22em;
      font-weight: 700;
      color: #0369a1;
      text-transform: uppercase;
    }
    h1 { margin: 6px 0 8px; font-size: 24px; color: #0f172a; }
    h2 {
      font-size: 14px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: #0f172a;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 5px;
      margin: 22px 0 10px;
    }
    h3 { margin: 0 0 8px; font-size: 14px; color: #0f172a; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 8px 18px;
      font-size: 12px;
      color: #334155;
      margin-top: 10px;
    }
    .env-badge {
      display: inline-block;
      margin-top: 8px;
      padding: 3px 9px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      border: 1px solid #0369a1;
      color: #0369a1;
      background: #f0f9ff;
    }
    .badge {
      display: inline-block;
      padding: 1px 6px;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      border-radius: 2px;
      margin-left: 6px;
      vertical-align: middle;
    }
    .tag-provider { background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; }
    .tag-local { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .tag-synthetic { background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
    .tag-neutral { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 10px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .kv-table th { width: 38%; color: #475569; font-weight: 600; }
    .data-table th { background: #f8fafc; font-weight: 700; color: #0f172a; border-bottom: 2px solid #cbd5e1; }
    .subcard { border: 1px solid #e2e8f0; padding: 12px 14px; margin-bottom: 10px; background: #f8fafc; }
    .warn-box { border: 1px solid #f59e0b; background: #fffbeb; padding: 12px 16px; margin-top: 16px; }
    .warn-box h2 { margin-top: 0; border-bottom-color: #fde68a; color: #92400e; }
    .ai-box { border-left: 3px solid #0284c7; padding: 10px 14px; background: #f8fafc; font-size: 13px; }
    ul { margin: 6px 0; padding-left: 18px; font-size: 12.5px; }
    li { margin-bottom: 4px; }
    .muted { color: #64748b; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
    .meta-line { font-size: 11.5px; margin: 0 0 8px; }
    footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      font-size: 11px;
      color: #64748b;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { border: none; padding: 0; max-width: none; }
      section, .subcard { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <article class="sheet">
    <header>
      <div class="brand">ORBITAL &middot; Scientific Analysis Report</div>
      <h1>${escapeHtml(r.title)}</h1>
      <div class="env-badge">${escapeHtml(environmentLabel(r.environment))}</div>
      <div class="meta-grid">
        <div><strong>Analysis Type:</strong> ${escapeHtml(r.analysisType)}</div>
        <div><strong>Coordinate Frame:</strong> ${escapeHtml(r.referenceFrame)}</div>
        <div><strong>Generated (UTC):</strong> ${escapeHtml(r.generatedUtc)}</div>
        <div><strong>Generated (Local):</strong> ${escapeHtml(r.generatedLocal)}</div>
      </div>
    </header>

    <section>
      <h2>Data Sources, Epochs &amp; Freshness</h2>
      ${renderKvTable(r.provenance)}
    </section>

    ${warningsHtml}

    <section>
      <h2>Selected Objects &amp; Orbital Elements</h2>
      ${objectsHtml}
    </section>

    <section>
      <h2>Analysis Results</h2>
      ${renderKvTable(r.results)}
    </section>

    ${comparisonHtml}

    ${r.parameters.length ? `<section><h2>Simulation Parameters</h2>${renderKvTable(r.parameters)}</section>` : ''}

    ${aiHtml}

    <section>
      <h2>Scientific Assumptions</h2>
      <ul>${r.assumptions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
    </section>

    <section>
      <h2>Limitations &amp; Non-Operational Disclaimer</h2>
      <ul>${r.limitations.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
    </section>

    <footer>
      ORBITAL — Explore. Analyse. Understand. Generated client-side for educational, exploratory, and research-communication purposes.
      Not certified for operational flight control, maneuver execution, or spacecraft safety decisions.
    </footer>
  </article>
</body>
</html>`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function renderKvListDom(items) {
  if (!items.length) return el('p', 'report-muted', 'None recorded.');
  const table = el('table', 'report-kv-table');
  const tbody = document.createElement('tbody');
  for (const item of items) {
    const tr = document.createElement('tr');
    tr.append(el('th', '', item.label));
    const td = document.createElement('td');
    td.append(document.createTextNode(String(item.value ?? '—')));
    if (item.tag) {
      td.append(document.createTextNode(' '));
      td.append(el('span', `report-tag ${tagClass(item.tag)}`, item.tag));
    }
    tr.append(td);
    tbody.append(tr);
  }
  table.append(tbody);
  return table;
}

function ensureDialogElement() {
  let dialog = document.getElementById('orbitalReportDialog');
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.id = 'orbitalReportDialog';
  dialog.className = 'cr-dialog report-dialog';
  dialog.setAttribute('aria-labelledby', 'orbitalReportTitle');
  document.body.append(dialog);
  return dialog;
}

function triggerHtmlDownload(html, filename) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function openReportPreview(rawReport) {
  const r = normalizeReport(rawReport);
  const dialog = ensureDialogElement();
  dialog.replaceChildren();

  const header = el('div', 'report-dialog-header');
  const headingWrap = el('div', 'report-heading-wrap');
  headingWrap.append(el('span', 'report-brand', 'ORBITAL · SCIENTIFIC ANALYSIS REPORT'));
  const titleEl = el('h2', 'report-title', r.title);
  titleEl.id = 'orbitalReportTitle';
  headingWrap.append(titleEl);
  headingWrap.append(el('span', `report-env-badge env-${r.environment}`, environmentLabel(r.environment)));

  const actions = el('div', 'report-actions');
  const printBtn = el('button', 'cr-btn cr-btn-primary', 'Print / Save PDF');
  printBtn.type = 'button';
  const downloadBtn = el('button', 'cr-btn', 'Download HTML');
  downloadBtn.type = 'button';
  const closeBtn = el('button', 'cr-btn', 'Close');
  closeBtn.type = 'button';
  actions.append(printBtn, downloadBtn, closeBtn);
  header.append(headingWrap, actions);

  const body = el('div', 'report-dialog-body');

  const meta = el('div', 'report-meta-grid');
  const addMeta = (k, v) => {
    const cell = el('div', 'report-meta-cell');
    cell.append(el('span', 'report-meta-label', k));
    cell.append(el('span', 'report-meta-value', v));
    meta.append(cell);
  };
  addMeta('Analysis Type', r.analysisType);
  addMeta('Coordinate Frame', r.referenceFrame);
  addMeta('Generated (UTC)', r.generatedUtc);
  addMeta('Generated (Local)', r.generatedLocal);
  body.append(meta);

  const addSection = (heading, contentNode, extraClass = '') => {
    const section = el('section', `report-section ${extraClass}`.trim());
    section.append(el('h3', 'report-section-title', heading));
    section.append(contentNode);
    body.append(section);
  };

  addSection('Data Sources, Epochs & Freshness', renderKvListDom(r.provenance));

  if (r.warnings.length) {
    const ul = el('ul', 'report-list');
    r.warnings.forEach((w) => ul.append(el('li', '', w)));
    addSection('Data Quality & Freshness Warnings', ul, 'report-warn-section');
  }

  const objWrap = document.createElement('div');
  if (r.objects.length) {
    r.objects.forEach((obj) => {
      const card = el('div', 'report-subcard');
      const h = el('h4', 'report-subcard-title', obj.name || obj.id || 'Object');
      if (obj.id) {
        h.append(document.createTextNode(' '));
        h.append(el('span', 'report-muted', `NORAD ${obj.id}`));
      }
      card.append(h);
      card.append(renderKvListDom(Array.isArray(obj.fields) ? obj.fields : []));
      objWrap.append(card);
    });
  } else {
    objWrap.append(el('p', 'report-muted', 'No specific catalogued objects selected for this report.'));
  }
  addSection('Selected Objects & Orbital Elements', objWrap);

  addSection('Analysis Results', renderKvListDom(r.results));

  if (r.comparisons) {
    const table = el('table', 'report-data-table');
    const thead = document.createElement('thead');
    const hrow = document.createElement('tr');
    (r.comparisons.columns || ['Metric', 'Baseline', 'Modified', 'Delta']).forEach((c) => hrow.append(el('th', '', c)));
    thead.append(hrow);
    const tbody = document.createElement('tbody');
    r.comparisons.rows.forEach((row) => {
      const tr = document.createElement('tr');
      row.forEach((cell) => tr.append(el('td', '', String(cell ?? '—'))));
      tbody.append(tr);
    });
    table.append(thead, tbody);
    addSection(r.comparisons.title || 'Baseline vs Modified Comparison', table);
  }

  if (r.parameters.length) {
    addSection('Simulation Parameters', renderKvListDom(r.parameters));
  }

  const aiWrap = document.createElement('div');
  if (r.aiAnalysis) {
    aiWrap.append(el('p', 'report-muted report-ai-meta',
      `Model: ${r.aiAnalysis.model || 'analyst'} · Mode: ${r.aiAnalysis.mode || 'general'} · Source: ${r.aiAnalysis.source || 'platform'} · Generated: ${r.aiAnalysis.generatedAt || r.generatedUtc}`));
    const box = el('div', 'report-ai-box');
    String(r.aiAnalysis.answer).split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      box.append(el('p', '', trimmed));
    });
    aiWrap.append(box);
  } else {
    aiWrap.append(el('p', 'report-muted',
      'No AI interpretation was generated during this session. Run the AI Orbital Analyst inside the module (with server GEMINI_API_KEY configured) to include a grounded interpretation.'));
  }
  addSection('AI Orbital Analyst Interpretation', aiWrap);

  const assUl = el('ul', 'report-list');
  r.assumptions.forEach((a) => assUl.append(el('li', '', a)));
  addSection('Scientific Assumptions', assUl);

  const limUl = el('ul', 'report-list');
  r.limitations.forEach((l) => limUl.append(el('li', '', l)));
  addSection('Limitations & Non-Operational Disclaimer', limUl);

  dialog.append(header, body);

  const slug = r.analysisType.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'analysis';
  const dateStamp = r.generatedAt.slice(0, 10);

  downloadBtn.addEventListener('click', () => {
    const html = buildReportHtmlDocument(r);
    triggerHtmlDownload(html, `orbital-${slug}-report-${dateStamp}.html`);
  });

  printBtn.addEventListener('click', () => {
    document.body.classList.add('orbital-printing-report');
    const cleanup = () => {
      document.body.classList.remove('orbital-printing-report');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 2000);
  });

  closeBtn.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  }, { once: true });

  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  return dialog;
}
