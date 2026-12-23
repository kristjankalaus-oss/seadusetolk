const INCOME_BRACKETS = [
  'Kõik sissetulekud',
  'Madal sissetulek (kuni 1200 €)',
  'Keskmine sissetulek (1200–2500 €)',
  'Kõrge sissetulek (üle 2500 €)',
  'Ettevõtlus- ja kapitalitulu',
];

const FOUR_BRACKETS = INCOME_BRACKETS.slice(1);

const SHORT_BRACKET_LABELS = {
  'Madal sissetulek (kuni 1200 €)': 'Kuni 1200 €',
  'Keskmine sissetulek (1200–2500 €)': '1200–2500 €',
  'Kõrge sissetulek (üle 2500 €)': 'Üle 2500 €',
  'Ettevõtlus- ja kapitalitulu': 'Ettevõtlus / kapital',
};

const ORIGIN_META = {
  siseriiklik: { label: 'Eesti algatus', badgeClass: '' },
  el_direktiiv: { label: 'EL-i direktiiv', badgeClass: 'badge--eu' },
  osaliselt_el: { label: 'EL + Eesti valik', badgeClass: 'badge--mixed' },
};

const SAMPLE_BILL_TEXT = `Hambaravihüvitise ja ennetuse laiendamise seaduse eelnõu (näidistekst, 2026)

Eesmärk: Tõsta täiskasvanute iga-aastast hambaravihüvitist 60 eurolt 100 euroni aastas ning vähendada patsiendi omaosalust 50%-lt 30%-le alates 01.07.2027.

Seletuskiri: Eestis on täiskasvanute hambaravi kättesaadavus madalama sissetulekuga inimeste seas üks Euroopa madalamaid. Hüvitise tõstmine aitab vältida olukorda, kus inimesed lükkavad hambaarsti külastust edasi kuni erakorralise ja kalli ravi vajaduseni.

Rahastamine: Muudatuse kulu riigieelarvele ja Tervisekassale on hinnanguliselt 18 miljonit eurot aastas, mis kaetakse osaliselt suhkrujookide aktsiisist ja terviseennetuse reservist.

Mõju: Madalama ja keskmise sissetulekuga inimestele muutub regulaarne hambaarsti külastus taskukohasemaks. Väikeettevõtjatest hambakliinikud, kes on Tervisekassa lepingupartnerid, saavad juurde patsiente.`;

const CURRENT_YEAR = 2026;

const state = {
  view: 'feed',
  laws: [],
  taxes: { ratesHistory: [], taxCalendar: [] },
  selectedTaxType: 'Kõik',
  selectedFeedYear: 'all',
  selectedBracket: 'Kõik sissetulekud',
  search: '',
  category: 'all',
  origin: 'all',
  selectedYear: CURRENT_YEAR,
  selectedParty: null,
  activeLaw: null,
  activeTab: 'text',
  hasServerGeminiKey: false,
  userGeminiKey: localStorage.getItem('seadusetolk_gemini_key') || '',
};

// DOM elements
const viewFeed = document.getElementById('view-feed');
const viewTaxes = document.getElementById('view-taxes');
const viewAnalytics = document.getElementById('view-analytics');
const lawsSections = document.getElementById('laws-sections');
const resultsCount = document.getElementById('results-count');
const feedYearChips = document.getElementById('feed-year-chips');
const feedYearSelect = document.getElementById('feed-year-select');
const personaChips = document.getElementById('persona-chips');
const searchInput = document.getElementById('search-input');
const categoryFilter = document.getElementById('category-filter');
const originFilter = document.getElementById('origin-filter');
const aiStatusPill = document.getElementById('ai-status-pill');
const toastEl = document.getElementById('toast');

// Modals
const detailDialog = document.getElementById('law-detail-dialog');
const analyzeDialog = document.getElementById('analyze-dialog');
const settingsDialog = document.getElementById('settings-dialog');
const reportDialog = document.getElementById('report-dialog');
const methodologyDialog = document.getElementById('methodology-dialog');

// Helpers
function sentimentLabel(sentiment) {
  if (sentiment === 'winner') return '↑ Võitja';
  if (sentiment === 'loser') return '↓ Kaotaja';
  return '• Neutraalne';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let toastTimer;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3500);
}

function isRealAiActive() {
  return Boolean(state.userGeminiKey || state.hasServerGeminiKey);
}

function updateAiStatusUI() {
  const live = isRealAiActive();
  aiStatusPill.textContent = live ? 'Gemini AI aktiivne' : 'Demorežiim';
  aiStatusPill.className = `status-pill ${live ? 'status-pill--live' : 'status-pill--demo'}`;

  const notice = document.getElementById('analyze-mode-notice');
  if (live) {
    notice.textContent = 'Päris AI (Gemini) on ühendatud — sisestatud tekst analüüsitakse põhjalikult lihtsas eesti keeles.';
  } else {
    notice.textContent = 'Töötab lokaalses demorežiimis. Täpse AI-analüüsi jaoks lisa Seadetes (paremal ülal) tasuta Gemini API võti.';
  }

  document.getElementById('server-key-notice').hidden = !state.hasServerGeminiKey;
}

function switchView(nextView) {
  state.view = nextView;
  viewFeed.hidden = nextView !== 'feed';
  viewTaxes.hidden = nextView !== 'taxes';
  viewAnalytics.hidden = nextView !== 'analytics';
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === nextView);
  });
  if (nextView === 'analytics') {
    renderAnalytics();
  } else if (nextView === 'taxes') {
    renderTaxesView();
  }
}

// Theme
function initTheme() {
  const saved = localStorage.getItem('seadusetolk_theme');
  if (saved) {
    document.documentElement.dataset.theme = saved;
  }
  document.getElementById('theme-toggle-btn').addEventListener('click', () => {
    const current = document.documentElement.dataset.theme;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = current ? current === 'dark' : prefersDark;
    const next = isDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('seadusetolk_theme', next);
  });
}

// Render Front-Page Year Chips + Dropdown (1991–2026)
function renderFeedYearControls() {
  const yearsWithData = [...new Set(state.laws.map((l) => l.year).filter(Boolean))].sort((a, b) => b - a);
  const quickYears = ['all', CURRENT_YEAR, ...yearsWithData.filter((y) => y !== CURRENT_YEAR).slice(0, 6)];

  feedYearChips.replaceChildren();
  for (const yr of quickYears) {
    const isActive = String(state.selectedFeedYear) === String(yr);
    const label =
      yr === 'all' ? 'Kõik aastad' : yr === CURRENT_YEAR ? `${CURRENT_YEAR} (käesolev)` : String(yr);
    const btn = el('button', `chip${isActive ? ' is-active' : ''}`, label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isActive));
    btn.addEventListener('click', () => {
      state.selectedFeedYear = yr;
      renderFeedYearControls();
      renderLaws();
    });
    feedYearChips.appendChild(btn);
  }

  // Full 1991-2026 dropdown
  const countByYear = new Map();
  for (const law of state.laws) {
    if (law.year) countByYear.set(law.year, (countByYear.get(law.year) || 0) + 1);
  }

  feedYearSelect.replaceChildren();
  const allOpt = el('option', '', 'Kõik aastad (1991–2026)');
  allOpt.value = 'all';
  if (state.selectedFeedYear === 'all') allOpt.selected = true;
  feedYearSelect.appendChild(allOpt);

  for (let y = CURRENT_YEAR; y >= 1991; y--) {
    const c = countByYear.get(y) || 0;
    const text =
      y === CURRENT_YEAR
        ? `${y} — käesolev (${c})`
        : c > 0
          ? `${y} (${c} seadust)`
          : `${y} (0)`;
    const opt = el('option', '', text);
    opt.value = String(y);
    if (String(state.selectedFeedYear) === String(y)) opt.selected = true;
    feedYearSelect.appendChild(opt);
  }
}

// Render Income Bracket Chips
function renderPersonaChips() {
  personaChips.replaceChildren();
  for (const bracket of INCOME_BRACKETS) {
    const label = SHORT_BRACKET_LABELS[bracket] || bracket;
    const isActive = state.selectedBracket === bracket;
    const btn = el('button', `chip${isActive ? ' is-active' : ''}`, label);
    btn.type = 'button';
    btn.title = bracket;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.addEventListener('click', () => {
      state.selectedBracket = bracket;
      renderPersonaChips();
      renderLaws();
    });
    personaChips.appendChild(btn);
  }
}

// Filtering
function getFilteredLaws() {
  const q = state.search.trim().toLowerCase();
  return state.laws.filter((law) => {
    if (state.selectedFeedYear !== 'all' && Number(law.year) !== Number(state.selectedFeedYear)) return false;
    if (state.category !== 'all' && law.category !== state.category) return false;
    if (state.origin !== 'all' && (law.origin || 'siseriiklik') !== state.origin) return false;

    const impacts = law.walletImpacts || [];

    if (q) {
      const haystack = [
        law.title,
        law.code,
        law.year,
        law.government,
        ...(law.parties || []),
        law.category,
        law.originNote,
        law.oneLineSummary,
        law.whyPassed,
        ...impacts.map((i) => `${i.bracket} ${i.estimatedEffect || ''} ${i.explanation}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

function buildLawCard(law) {
  const card = el('article', 'law-card');
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Vaata seaduse "${law.title}" selgitust`);

  const badges = el('div', 'card-badges');
  if (law.year) {
    badges.appendChild(el('span', 'badge badge--date', String(law.year)));
  }
  const statusClass =
    law.status === 'Jõustunud'
      ? 'badge--joustunud'
      : law.status === 'Menetluses'
        ? 'badge--menetluses'
        : '';
  badges.appendChild(el('span', `badge ${statusClass}`, law.status));
  badges.appendChild(el('span', 'badge', law.category));
  const orig = ORIGIN_META[law.origin || 'siseriiklik'] || ORIGIN_META.siseriiklik;
  badges.appendChild(el('span', `badge ${orig.badgeClass}`, orig.label));
  card.appendChild(badges);

  card.appendChild(el('h3', '', law.title));
  card.appendChild(el('p', 'law-summary', law.oneLineSummary));

  const impacts = law.walletImpacts || [];

  if (state.selectedBracket !== 'Kõik sissetulekud') {
    const match = impacts.find((i) => i.bracket === state.selectedBracket);
    if (match) {
      const hl = el('div', `persona-highlight persona-highlight--${match.sentiment}`);
      const head = el('div', 'persona-highlight-head');
      head.appendChild(
        el('strong', '', `${SHORT_BRACKET_LABELS[match.bracket] || match.bracket} · ${sentimentLabel(match.sentiment)}`)
      );
      if (match.estimatedEffect) {
        head.appendChild(el('span', 'effect-amount', match.estimatedEffect));
      }
      hl.appendChild(head);
      hl.appendChild(el('span', '', match.explanation));
      card.appendChild(hl);
    }
  }

  const pills = el('div', 'impact-pills');
  for (const imp of impacts) {
    const prefix = imp.sentiment === 'winner' ? '↑ ' : imp.sentiment === 'loser' ? '↓ ' : '• ';
    const shortName = SHORT_BRACKET_LABELS[imp.bracket] || imp.bracket;
    pills.appendChild(el('span', `impact-pill impact-pill--${imp.sentiment}`, `${prefix}${shortName}`));
  }
  card.appendChild(pills);

  const footer = el('div', 'card-footer');
  footer.appendChild(el('span', '', law.government || law.code || 'Avalik otsus'));
  footer.appendChild(el('span', 'card-cta', 'Loe selgitust →'));
  card.appendChild(footer);

  const open = () => openLawDetail(law);
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  });

  return card;
}

function buildFeedGroup(title, lawsList) {
  const section = el('section', 'feed-group');
  const head = el('div', 'feed-group-head');
  const h2 = el('h2', 'feed-group-title', title);
  h2.appendChild(el('span', 'feed-group-count', String(lawsList.length)));
  head.appendChild(h2);
  section.appendChild(head);

  const grid = el('div', 'laws-grid');
  for (const law of lawsList) {
    grid.appendChild(buildLawCard(law));
  }
  section.appendChild(grid);
  return section;
}

// Render Laws Grouped by Year & Status
function renderLaws() {
  const filtered = getFilteredLaws();
  lawsSections.replaceChildren();

  const total = state.laws.length;
  if (state.selectedFeedYear === 'all') {
    resultsCount.textContent =
      filtered.length === total
        ? `Kuvatakse ${total} seadust ja eelnõu (1994–${CURRENT_YEAR})`
        : `Leitud ${filtered.length} / ${total} seadust`;
  } else {
    resultsCount.textContent = `Aasta ${state.selectedFeedYear}: leitud ${filtered.length} seadust`;
  }

  if (filtered.length === 0) {
    const empty = el('div', 'empty-state');
    empty.appendChild(
      el(
        'p',
        '',
        state.selectedFeedYear !== 'all'
          ? `Aasta ${state.selectedFeedYear} kohta ei ole veel seadusi lisatud (või filtrid peitsid need).`
          : 'Ühtegi filtritele vastavat seadust ei leitud.'
      )
    );
    const actions = el('div', 'chips');
    actions.style.justifyContent = 'center';
    const resetBtn = el('button', 'btn btn--ghost', 'Näita kõiki aastaid');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', () => {
      state.search = '';
      state.category = 'all';
      state.origin = 'all';
      state.selectedFeedYear = 'all';
      state.selectedBracket = 'Kõik sissetulekud';
      searchInput.value = '';
      categoryFilter.value = 'all';
      originFilter.value = 'all';
      renderFeedYearControls();
      renderPersonaChips();
      renderLaws();
    });
    const addBtn = el('button', 'btn btn--primary', '+ Analüüsi ja lisa seadus');
    addBtn.type = 'button';
    addBtn.addEventListener('click', () => {
      document.getElementById('analyze-error').hidden = true;
      updateAiStatusUI();
      analyzeDialog.showModal();
    });
    actions.appendChild(resetBtn);
    actions.appendChild(addBtn);
    empty.appendChild(actions);
    lawsSections.appendChild(empty);
    return;
  }

  const isPassed = (l) => l.status !== 'Menetluses';
  const isPending = (l) => l.status === 'Menetluses';

  if (state.selectedFeedYear === 'all') {
    const currentPassed = filtered.filter((l) => l.year === CURRENT_YEAR && isPassed(l));
    const currentPending = filtered.filter((l) => l.year === CURRENT_YEAR && isPending(l));
    const earlierPassed = filtered.filter((l) => l.year !== CURRENT_YEAR && isPassed(l));
    const earlierPending = filtered.filter((l) => l.year !== CURRENT_YEAR && isPending(l));

    if (currentPassed.length) {
      lawsSections.appendChild(buildFeedGroup(`${CURRENT_YEAR} — Käesoleva aasta vastu võetud seadused`, currentPassed));
    }
    if (currentPending.length) {
      lawsSections.appendChild(buildFeedGroup(`${CURRENT_YEAR} — Menetluses olevad eelnõud`, currentPending));
    }
    if (earlierPassed.length) {
      lawsSections.appendChild(buildFeedGroup(`Varasemate aastate vastu võetud seadused (1991–${CURRENT_YEAR - 1})`, earlierPassed));
    }
    if (earlierPending.length) {
      lawsSections.appendChild(buildFeedGroup('Muud menetluses olevad eelnõud', earlierPending));
    }
  } else {
    const yr = Number(state.selectedFeedYear);
    const passed = filtered.filter(isPassed);
    const pending = filtered.filter(isPending);

    if (passed.length) {
      lawsSections.appendChild(
        buildFeedGroup(
          yr === CURRENT_YEAR
            ? `${yr} — Käesoleva aasta vastu võetud seadused`
            : `${yr} — Vastu võetud ja jõustunud seadused`,
          passed
        )
      );
    }
    if (pending.length) {
      lawsSections.appendChild(buildFeedGroup(`${yr} — Menetluses olevad eelnõud`, pending));
    }
  }
}

// ========================
// TAXES VIEW (1991-2026)
// ========================

function calc2024MonthlyIncomeTax(gross) {
  // 2024 rules: 20% income tax, 654 € tax-free up to 1200 €, linear fade to 0 at 2100 €
  // Simplified: deduct 3.6% (1.6% unemployment + 2% II pillar) before tax
  const taxableBase = gross * (1 - 0.036);
  let taxFree = 654;
  if (gross > 1200) {
    taxFree = Math.max(0, 654 - (654 / 900) * (gross - 1200));
  }
  return Math.max(0, taxableBase - taxFree) * 0.2;
}

function calc2026MonthlyIncomeTax(gross) {
  // 2026 rules: 22% income tax, flat 700 € tax-free for everyone
  const taxableBase = gross * (1 - 0.036);
  return Math.max(0, taxableBase - 700) * 0.22;
}

function renderTaxCalculator() {
  const salary = Number(document.getElementById('calc-salary').value);
  const spend = Number(document.getElementById('calc-spend').value);
  const carTax = Number(document.getElementById('calc-car').value);

  document.getElementById('calc-salary-val').textContent = `${salary} €`;
  document.getElementById('calc-spend-val').textContent = `${spend} €`;
  document.getElementById('calc-car-val').textContent = `${carTax} € / aastas`;

  const tax2024 = calc2024MonthlyIncomeTax(salary);
  const tax2026 = calc2026MonthlyIncomeTax(salary);
  const incomeTaxDiffYear = Math.round((tax2024 - tax2026) * 12); // positive = user wins

  // VAT increase 22% -> 24% increases final prices by (1.24 / 1.22 - 1) = 1.639%
  const vatCostYear = -Math.round(spend * 12 * (1.24 / 1.22 - 1));
  const carCostYear = -carTax;

  const totalYear = incomeTaxDiffYear + vatCostYear + carCostYear;
  const totalMonth = Math.round(totalYear / 12);

  const fmt = (n) => `${n > 0 ? '+' : ''}${n} €`;

  const out = document.getElementById('calc-results');
  out.replaceChildren();

  const totalBox = el(
    'div',
    `calc-total ${totalYear >= 0 ? 'calc-total--winner' : 'calc-total--loser'}`
  );
  totalBox.appendChild(el('strong', '', `${fmt(totalYear)} / aastas (${fmt(totalMonth)} / kuus)`));
  totalBox.appendChild(
    el(
      'span',
      '',
      totalYear >= 0
        ? 'Hinnanguline rahaline võit võrreldes 2024. aastaga (maksuküüru kaotamine kaalub muud tõusud üles).'
        : 'Hinnanguline lisakulu võrreldes 2024. aastaga (käibemaksu, tulumaksu ja/või automaksu koosmõju).'
    )
  );
  out.appendChild(totalBox);

  const breakdown = el('div', 'calc-breakdown');
  const rows = [
    { label: 'Tulumaks (maksuküüru kaotamine vs 22% määr)', val: incomeTaxDiffYear },
    { label: 'Käibemaksu tõus (22% → 24%)', val: vatCostYear },
    { label: 'Mootorsõidukimaks (aastamaks)', val: carCostYear },
  ];
  for (const r of rows) {
    const line = el('div', 'calc-line');
    line.appendChild(el('span', '', r.label));
    line.appendChild(
      el('span', r.val >= 0 ? 'calc-val--pos' : 'calc-val--neg', `${fmt(r.val)} / a`)
    );
    breakdown.appendChild(line);
  }
  out.appendChild(breakdown);
  out.appendChild(
    el(
      'p',
      'field-hint',
      'Lihtsustatud hinnang palgatöötajale (eeldab 2% II sammast ja 1,6% töötuskindlustust; ei sisalda aktsiisitõuse ega auto registreerimistasu).'
    )
  );
}

function renderTaxHistoryChart() {
  const history = state.taxes.ratesHistory || [];
  const wrap = document.getElementById('tax-history-chart');
  const tbody = document.getElementById('tax-history-tbody');
  wrap.replaceChildren();
  tbody.replaceChildren();

  if (!history.length) return;

  // Dual-line SVG chart (1991-2026)
  const svgNS = 'http://www.w3.org/2000/svg';
  const W = 760;
  const H = 250;
  const pad = { top: 22, right: 26, bottom: 34, left: 44 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'quadrant-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Eesti käibemaksu ja tulumaksu määrade ajalugu 1991–2026');

  const mk = (tag, attrs, text) => {
    const n = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = text;
    return n;
  };

  const xOf = (yr) => pad.left + ((yr - 1991) / (2026 - 1991)) * plotW;
  const yOf = (pct) => pad.top + plotH - (pct / 30) * plotH;

  // Horizontal grid lines (0%, 10%, 20%, 30%)
  for (const pct of [0, 10, 20, 30]) {
    const y = yOf(pct);
    svg.appendChild(mk('line', { x1: pad.left, y1: y, x2: pad.left + plotW, y2: y, stroke: 'var(--border)', 'stroke-dasharray': pct === 0 ? '' : '3 3' }));
    svg.appendChild(mk('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: 'var(--text-soft)', 'font-size': '10' }, `${pct}%`));
  }

  // Year ticks
  for (const yr of [1991, 1995, 2000, 2005, 2010, 2015, 2020, 2026]) {
    const x = xOf(yr);
    svg.appendChild(mk('text', { x, y: H - 10, 'text-anchor': 'middle', fill: 'var(--text-soft)', 'font-size': '10' }, String(yr)));
  }

  const buildStepPath = (field) => {
    let d = '';
    history.forEach((pt, idx) => {
      const x = xOf(pt.year);
      const y = yOf(pt[field]);
      if (idx === 0) {
        d += `M ${x} ${y}`;
      } else {
        const prevY = yOf(history[idx - 1][field]);
        d += ` L ${x} ${prevY} L ${x} ${y}`;
      }
    });
    return d;
  };

  svg.appendChild(mk('path', { d: buildStepPath('incomeTax'), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2.5 }));
  svg.appendChild(mk('path', { d: buildStepPath('vat'), fill: 'none', stroke: 'var(--loser)', 'stroke-width': 2.5 }));

  // Dots with tooltips
  for (const pt of history) {
    const x = xOf(pt.year);
    const c1 = mk('circle', { cx: x, cy: yOf(pt.incomeTax), r: 4, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 1.5 });
    c1.appendChild(mk('title', {}, `${pt.year}: Tulumaks ${pt.incomeTaxNote} (${pt.event})`));
    svg.appendChild(c1);

    const c2 = mk('circle', { cx: x, cy: yOf(pt.vat), r: 4, fill: 'var(--loser)', stroke: 'var(--surface)', 'stroke-width': 1.5 });
    c2.appendChild(mk('title', {}, `${pt.year}: Käibemaks ${pt.vat}% (${pt.event})`));
    svg.appendChild(c2);
  }

  wrap.appendChild(svg);

  // Table rows (newest first)
  for (const pt of [...history].reverse()) {
    const tr = el('tr');
    tr.appendChild(el('td', '', String(pt.year)));
    tr.appendChild(el('td', '', `${pt.vat}%`));
    tr.appendChild(el('td', '', pt.incomeTaxNote));
    tr.appendChild(el('td', '', `${pt.taxFreeEur} €`));
    tr.appendChild(el('td', '', pt.event));
    tbody.appendChild(tr);
  }
}

function renderTaxCalendar() {
  const events = state.taxes.taxCalendar || [];
  const types = ['Kõik', ...new Set(events.map((e) => e.type))];

  const chipsEl = document.getElementById('tax-type-chips');
  chipsEl.replaceChildren();
  for (const type of types) {
    const active = state.selectedTaxType === type;
    const btn = el('button', `chip${active ? ' is-active' : ''}`, type);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => {
      state.selectedTaxType = type;
      renderTaxCalendar();
    });
    chipsEl.appendChild(btn);
  }

  const listEl = document.getElementById('tax-calendar-list');
  listEl.replaceChildren();
  const filtered =
    state.selectedTaxType === 'Kõik'
      ? events
      : events.filter((e) => e.type === state.selectedTaxType);

  for (const ev of filtered) {
    const card = el('article', `tax-event-card${ev.direction === 'down' ? ' tax-event-card--down' : ''}`);
    const badges = el('div', 'card-badges');
    badges.appendChild(el('span', 'badge badge--date', ev.date));
    badges.appendChild(el('span', 'badge', ev.type));
    badges.appendChild(el('span', 'badge', ev.origin));
    card.appendChild(badges);

    card.appendChild(el('h3', '', ev.title));
    card.appendChild(el('span', 'tax-change-pill', ev.change));
    card.appendChild(el('p', '', ev.impact));
    listEl.appendChild(card);
  }
}

function renderTaxesView() {
  renderTaxCalculator();
  renderTaxHistoryChart();
  renderTaxCalendar();
}

// ========================
// ANALYTICS & CHARTS
// ========================

function aggregateByBracket(lawsSubset) {
  return FOUR_BRACKETS.map((bracket) => {
    let winner = 0;
    let neutral = 0;
    let loser = 0;
    for (const law of lawsSubset) {
      const match = (law.walletImpacts || []).find((i) => i.bracket === bracket);
      if (!match) continue;
      if (match.sentiment === 'winner') winner++;
      else if (match.sentiment === 'loser') loser++;
      else neutral++;
    }
    return { bracket, winner, neutral, loser, total: winner + neutral + loser };
  });
}

function buildStackedBarChart(rows, useShortLabels = false) {
  const wrap = el('div', 'stacked-chart');
  for (const row of rows) {
    const line = el('div', 'bar-row');
    line.appendChild(
      el('div', 'bar-label', useShortLabels ? SHORT_BRACKET_LABELS[row.bracket] || row.bracket : row.bracket)
    );

    const track = el('div', 'bar-track');
    const total = row.total || 1;
    if (row.winner > 0) {
      const seg = el('div', 'bar-seg bar-seg--winner', String(row.winner));
      seg.style.width = `${(row.winner / total) * 100}%`;
      seg.title = `Võit (+): ${row.winner}`;
      track.appendChild(seg);
    }
    if (row.neutral > 0) {
      const seg = el('div', 'bar-seg bar-seg--neutral', String(row.neutral));
      seg.style.width = `${(row.neutral / total) * 100}%`;
      seg.title = `Neutraalne: ${row.neutral}`;
      track.appendChild(seg);
    }
    if (row.loser > 0) {
      const seg = el('div', 'bar-seg bar-seg--loser', String(row.loser));
      seg.style.width = `${(row.loser / total) * 100}%`;
      seg.title = `Kaotus (−): ${row.loser}`;
      track.appendChild(seg);
    }
    line.appendChild(track);

    line.appendChild(el('div', 'bar-stats', `+${row.winner} / •${row.neutral} / −${row.loser}`));
    wrap.appendChild(line);
  }
  return wrap;
}

function buildMiniLawList(lawsSubset) {
  const list = el('div', 'mini-laws-list');
  for (const law of lawsSubset) {
    const btn = el('button', 'mini-law-btn');
    btn.type = 'button';
    const orig = ORIGIN_META[law.origin || 'siseriiklik'] || ORIGIN_META.siseriiklik;
    btn.appendChild(
      el('span', 'mini-law-meta', `${law.year || ''} · ${orig.label} · ${law.government || ''}`)
    );
    btn.appendChild(el('strong', '', law.title));
    btn.addEventListener('click', () => openLawDetail(law));
    list.appendChild(btn);
  }
  return list;
}

function renderAnalytics() {
  const laws = state.laws;

  // Methodology banner
  const banner = document.getElementById('methodology-banner');
  const yearsCovered = [...new Set(laws.map((l) => l.year).filter(Boolean))].sort();
  banner.textContent = `Andmekate ja erapooletus: graafikud arvutatakse automaatselt ja erapooletult andmebaasis olevate ${laws.length} analüüsitud seaduse põhjal (${yearsCovered[0] || 1991}–${yearsCovered[yearsCovered.length - 1] || 2026}). Siin ei anta subjektiivseid hindeid — iga tulp näitab tegelike analüüsitud seaduste arvu. Lisa uus seadus nupust „+ Analüüsi seadust“ ja kõik graafikud uuenevad reaalajas.`;

  // 1. Overall 1991-2026 chart
  const overallEl = document.getElementById('overall-chart');
  overallEl.replaceChildren(buildStackedBarChart(aggregateByBracket(laws)));

  // 2. Timeline 1991-2026 & Year selector
  const lawsByYear = new Map();
  for (const law of laws) {
    if (!law.year) continue;
    if (!lawsByYear.has(law.year)) lawsByYear.set(law.year, []);
    lawsByYear.get(law.year).push(law);
  }

  if (!lawsByYear.has(state.selectedYear) && yearsCovered.length) {
    state.selectedYear = yearsCovered[yearsCovered.length - 1];
  }

  const yearSelect = document.getElementById('year-select');
  yearSelect.replaceChildren();
  for (let y = 2026; y >= 1991; y--) {
    const count = (lawsByYear.get(y) || []).length;
    const opt = el('option', '', count > 0 ? `${y} (${count} seadust)` : `${y} (andmeid pole veel lisatud)`);
    opt.value = String(y);
    if (y === state.selectedYear) opt.selected = true;
    yearSelect.appendChild(opt);
  }

  const timelineEl = document.getElementById('timeline-strip');
  timelineEl.replaceChildren();
  for (let y = 1991; y <= 2026; y++) {
    const yearLaws = lawsByYear.get(y) || [];
    const cell = el(
      'button',
      `year-cell${yearLaws.length ? ' has-data' : ''}${y === state.selectedYear ? ' is-selected' : ''}`
    );
    cell.type = 'button';
    cell.appendChild(el('span', '', String(y)));

    const dots = el('div', 'year-dots');
    for (const l of yearLaws.slice(0, 4)) {
      const wins = (l.walletImpacts || []).filter((i) => i.sentiment === 'winner').length;
      const losses = (l.walletImpacts || []).filter((i) => i.sentiment === 'loser').length;
      const color = wins > losses ? 'var(--winner)' : losses > wins ? 'var(--loser)' : '#64748b';
      const dot = el('span', 'year-dot');
      dot.style.background = color;
      dots.appendChild(dot);
    }
    cell.appendChild(dots);

    cell.addEventListener('click', () => {
      state.selectedYear = y;
      renderAnalytics();
    });
    timelineEl.appendChild(cell);
  }

  renderSelectedYearPanel(lawsByYear.get(state.selectedYear) || []);

  // 3. Origin: Domestic vs EU Directives
  renderOriginCharts(laws);

  // 4. Parties & Coalitions
  renderPartySection(laws);
}

function renderSelectedYearPanel(yearLaws) {
  const panel = document.getElementById('year-detail-panel');
  panel.replaceChildren();

  panel.appendChild(
    el(
      'h3',
      'year-detail-title',
      yearLaws.length
        ? `Aasta ${state.selectedYear} — ${yearLaws.length} analüüsitud seadust`
        : `Aasta ${state.selectedYear} — analüüsitud seadusi pole veel lisatud`
    )
  );

  if (yearLaws.length === 0) {
    const p = el(
      'p',
      'chart-subtitle',
      'Selle aasta kohta ei ole andmebaasis veel ühtegi seadust. Saad lisada selle aasta olulise seaduse ülevalt nupust „+ Analüüsi seadust“.'
    );
    panel.appendChild(p);
    return;
  }

  panel.appendChild(buildStackedBarChart(aggregateByBracket(yearLaws)));
  panel.appendChild(buildMiniLawList(yearLaws));
}

function renderOriginCharts(laws) {
  const domestic = laws.filter((l) => (l.origin || 'siseriiklik') === 'siseriiklik');
  const mixed = laws.filter((l) => l.origin === 'osaliselt_el');
  const eu = laws.filter((l) => l.origin === 'el_direktiiv');
  const total = laws.length || 1;

  const summary = document.getElementById('origin-summary');
  summary.replaceChildren();

  const track = el('div', 'bar-track');
  if (domestic.length) {
    const s = el('div', 'bar-seg bar-seg--domestic', `Eesti ${Math.round((domestic.length / total) * 100)}%`);
    s.style.width = `${(domestic.length / total) * 100}%`;
    track.appendChild(s);
  }
  if (mixed.length) {
    const s = el('div', 'bar-seg bar-seg--mixed', `Sega ${Math.round((mixed.length / total) * 100)}%`);
    s.style.width = `${(mixed.length / total) * 100}%`;
    track.appendChild(s);
  }
  if (eu.length) {
    const s = el('div', 'bar-seg bar-seg--eu', `EL ${Math.round((eu.length / total) * 100)}%`);
    s.style.width = `${(eu.length / total) * 100}%`;
    track.appendChild(s);
  }
  summary.appendChild(track);

  const kpis = el('div', 'origin-kpi-row');
  const items = [
    { count: domestic.length, label: 'Eesti siseriiklik algatus', pct: Math.round((domestic.length / total) * 100) },
    { count: mixed.length, label: 'Segapäritolu (EL raamistik + Eesti valik)', pct: Math.round((mixed.length / total) * 100) },
    { count: eu.length, label: 'EL-i direktiivi ülevõtmine', pct: Math.round((eu.length / total) * 100) },
  ];
  for (const item of items) {
    const box = el('div', 'origin-kpi');
    box.appendChild(el('strong', '', `${item.count} seadust (${item.pct}%)`));
    box.appendChild(el('span', '', item.label));
    kpis.appendChild(box);
  }
  summary.appendChild(kpis);

  // Side-by-side wallet impact comparison: Domestic vs EU-linked
  const comp = document.getElementById('origin-comparison');
  comp.replaceChildren();

  const domBox = el('div', 'sub-chart-box');
  domBox.appendChild(el('h3', '', `Eesti siseriiklikud seadused (${domestic.length}) — mõju rahakotile`));
  domBox.appendChild(buildStackedBarChart(aggregateByBracket(domestic), true));
  comp.appendChild(domBox);

  const euLinked = [...eu, ...mixed];
  const euBox = el('div', 'sub-chart-box');
  euBox.appendChild(el('h3', '', `EL-i direktiivid ja segapäritolu (${euLinked.length}) — mõju rahakotile`));
  euBox.appendChild(buildStackedBarChart(aggregateByBracket(euLinked), true));
  comp.appendChild(euBox);
}

function computePartyProfile(partyLaws) {
  const broadBrackets = ['Madal sissetulek (kuni 1200 €)', 'Keskmine sissetulek (1200–2500 €)'];
  const capitalBrackets = ['Kõrge sissetulek (üle 2500 €)', 'Ettevõtlus- ja kapitalitulu'];

  const scoreFor = (brackets) => {
    let pos = 0;
    let neg = 0;
    let total = 0;
    for (const law of partyLaws) {
      for (const b of brackets) {
        const imp = (law.walletImpacts || []).find((i) => i.bracket === b);
        if (!imp) continue;
        total++;
        if (imp.sentiment === 'winner') pos++;
        else if (imp.sentiment === 'loser') neg++;
      }
    }
    const posPct = total ? Math.round((pos / total) * 100) : 0;
    const netPct = total ? Math.round(((pos - neg) / total) * 100) : 0;
    return { pos, neg, total, posPct, netPct };
  };

  return {
    broad: scoreFor(broadBrackets),
    capital: scoreFor(capitalBrackets),
  };
}

function renderPartyOverview(parties, laws) {
  const quadWrap = document.getElementById('party-quadrant-wrap');
  const listWrap = document.getElementById('party-compare-table');
  quadWrap.replaceChildren();
  listWrap.replaceChildren();

  if (parties.length === 0) {
    quadWrap.appendChild(el('p', 'chart-subtitle', 'Erakondade andmed puuduvad.'));
    return;
  }

  const profiles = parties.map(([party, partyLaws]) => ({
    party,
    count: partyLaws.length,
    ...computePartyProfile(partyLaws),
  }));

  // 1. Build clean 2D SVG Quadrant Chart
  const svgNS = 'http://www.w3.org/2000/svg';
  const W = 460;
  const H = 340;
  const pad = { top: 28, right: 24, bottom: 48, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'quadrant-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    'Erakondade võrdlus: positiivse mõju osakaal madalama ja keskmise sissetulekuga inimestele vs kõrge sissetuleku ja ettevõtlustulu saajatele'
  );

  const mk = (tag, attrs, text) => {
    const n = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = text;
    return n;
  };

  // Grid & quadrant backgrounds
  const midX = pad.left + plotW / 2;
  const midY = pad.top + plotH / 2;

  svg.appendChild(
    mk('rect', {
      x: pad.left,
      y: pad.top,
      width: plotW,
      height: plotH,
      fill: 'none',
      stroke: 'var(--border-strong)',
      'stroke-width': 1,
    })
  );

  // Midlines (50%)
  svg.appendChild(
    mk('line', {
      x1: midX,
      y1: pad.top,
      x2: midX,
      y2: pad.top + plotH,
      stroke: 'var(--border-strong)',
      'stroke-dasharray': '4 4',
    })
  );
  svg.appendChild(
    mk('line', {
      x1: pad.left,
      y1: midY,
      x2: pad.left + plotW,
      y2: midY,
      stroke: 'var(--border-strong)',
      'stroke-dasharray': '4 4',
    })
  );

  // Diagonal reference (equal support for both)
  svg.appendChild(
    mk('line', {
      x1: pad.left,
      y1: pad.top + plotH,
      x2: pad.left + plotW,
      y2: pad.top,
      stroke: 'var(--border)',
      'stroke-width': 1,
    })
  );

  // Quadrant corner labels (factual, neutral)
  const labelStyle = { fill: 'var(--text-soft)', 'font-size': '9.5', 'font-weight': '600' };
  svg.appendChild(mk('text', { ...labelStyle, x: pad.left + 6, y: pad.top + 13 }, 'Rohkem > 2500 € & ettevõtlus'));
  svg.appendChild(
    mk('text', { ...labelStyle, x: pad.left + plotW - 6, y: pad.top + 13, 'text-anchor': 'end' }, 'Positiivne mõlemale')
  );
  svg.appendChild(
    mk('text', { ...labelStyle, x: pad.left + plotW - 6, y: pad.top + plotH - 6, 'text-anchor': 'end' }, 'Rohkem ≤ 2500 € palgatulu')
  );
  svg.appendChild(
    mk('text', { ...labelStyle, x: pad.left + 6, y: pad.top + plotH - 6 }, 'Pigem kulukas / neutraalne')
  );

  // Axis titles
  svg.appendChild(
    mk(
      'text',
      { x: pad.left + plotW / 2, y: H - 10, 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '10.5', 'font-weight': '600' },
      'Positiivse mõju osakaal ≤ 2500 € sissetulekule (%) →'
    )
  );
  svg.appendChild(
    mk(
      'text',
      {
        x: 14,
        y: pad.top + plotH / 2,
        'text-anchor': 'middle',
        fill: 'var(--text-muted)',
        'font-size': '10.5',
        'font-weight': '600',
        transform: `rotate(-90 14 ${pad.top + plotH / 2})`,
      },
      'Positiivse mõju osakaal > 2500 € & ettevõtlusele (%) →'
    )
  );

  // Axis ticks 0%, 50%, 100%
  for (const pct of [0, 50, 100]) {
    const x = pad.left + (pct / 100) * plotW;
    const y = pad.top + plotH - (pct / 100) * plotH;
    svg.appendChild(mk('text', { x, y: pad.top + plotH + 14, 'text-anchor': 'middle', fill: 'var(--text-soft)', 'font-size': '9.5' }, `${pct}%`));
    svg.appendChild(mk('text', { x: pad.left - 8, y: y + 3, 'text-anchor': 'end', fill: 'var(--text-soft)', 'font-size': '9.5' }, `${pct}%`));
  }

  // Plot party dots (with slight deterministic jitter if overlapping)
  const placed = new Map();
  for (const p of profiles) {
    const key = `${p.broad.posPct}-${p.capital.posPct}`;
    const dupIdx = placed.get(key) || 0;
    placed.set(key, dupIdx + 1);

    const cx = pad.left + (p.broad.posPct / 100) * plotW + (dupIdx % 2 === 0 ? 0 : 8);
    const cy = pad.top + plotH - (p.capital.posPct / 100) * plotH + (dupIdx * -8);
    const r = Math.min(13, 6 + p.count);
    const isSelected = state.selectedParty === p.party;

    const g = mk('g', { style: 'cursor:pointer' });
    g.appendChild(
      mk('circle', {
        cx,
        cy,
        r,
        fill: isSelected ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 68%, var(--winner))',
        stroke: isSelected ? 'var(--text)' : 'var(--surface)',
        'stroke-width': isSelected ? 2.5 : 1.5,
      })
    );
    const shortParty = p.party.replace(' (SDE)', '').replace(' (Isamaa)', '');
    g.appendChild(
      mk(
        'text',
        {
          x: cx,
          y: cy - r - 4,
          'text-anchor': cx > pad.left + plotW - 45 ? 'end' : cx < pad.left + 45 ? 'start' : 'middle',
          fill: 'var(--text)',
          'font-size': '10',
          'font-weight': isSelected ? '700' : '600',
        },
        shortParty
      )
    );
    g.appendChild(
      mk(
        'title',
        {},
        `${p.party} (${p.count} seadust): ≤2500 € positiivne ${p.broad.posPct}%, >2500 € & ettevõtlus positiivne ${p.capital.posPct}%`
      )
    );
    g.addEventListener('click', () => {
      state.selectedParty = p.party;
      renderPartySection(laws);
    });
    svg.appendChild(g);
  }

  quadWrap.appendChild(svg);
  quadWrap.appendChild(
    el(
      'p',
      'quadrant-caption',
      'Ringi suurus näitab analüüsitud seaduste arvu. Kliki erakonnal, et näha täpseid seadusi allpool.'
    )
  );

  // 2. Paired horizontal bar list for every party side by side
  for (const p of profiles) {
    const row = el('button', `party-compare-row${state.selectedParty === p.party ? ' is-selected' : ''}`);
    row.type = 'button';

    const head = el('div', 'party-compare-head');
    head.appendChild(el('strong', '', p.party));
    head.appendChild(el('span', 'party-compare-count', `${p.count} seadust`));
    row.appendChild(head);

    const bars = el('div', 'dual-bars');

    const line1 = el('div', 'dual-bar-line');
    line1.appendChild(el('span', '', 'Madal & keskmine (≤2500 €)'));
    const t1 = el('div', 'dual-bar-track');
    const f1 = el('div', 'dual-bar-fill--broad');
    f1.style.width = `${p.broad.posPct}%`;
    t1.appendChild(f1);
    line1.appendChild(t1);
    line1.appendChild(el('span', 'dual-bar-val', `${p.broad.posPct}%`));
    bars.appendChild(line1);

    const line2 = el('div', 'dual-bar-line');
    line2.appendChild(el('span', '', 'Kõrge & ettevõtlustulu'));
    const t2 = el('div', 'dual-bar-track');
    const f2 = el('div', 'dual-bar-fill--capital');
    f2.style.width = `${p.capital.posPct}%`;
    t2.appendChild(f2);
    line2.appendChild(t2);
    line2.appendChild(el('span', 'dual-bar-val', `${p.capital.posPct}%`));
    bars.appendChild(line2);

    row.appendChild(bars);
    row.addEventListener('click', () => {
      state.selectedParty = p.party;
      renderPartySection(laws);
    });
    listWrap.appendChild(row);
  }
}

function renderPartySection(laws) {
  const partyMap = new Map();
  for (const law of laws) {
    for (const party of law.parties || []) {
      if (!partyMap.has(party)) partyMap.set(party, []);
      partyMap.get(party).push(law);
    }
  }

  const parties = [...partyMap.entries()].sort((a, b) => b[1].length - a[1].length);
  if (!state.selectedParty || !partyMap.has(state.selectedParty)) {
    state.selectedParty = parties[0]?.[0] || null;
  }

  renderPartyOverview(parties, laws);

  const chipsEl = document.getElementById('party-chips');
  chipsEl.replaceChildren();
  for (const [party, partyLaws] of parties) {
    const active = state.selectedParty === party;
    const btn = el('button', `chip${active ? ' is-active' : ''}`, `${party} (${partyLaws.length})`);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => {
      state.selectedParty = party;
      renderPartySection(laws);
    });
    chipsEl.appendChild(btn);
  }

  const panel = document.getElementById('party-chart-panel');
  panel.replaceChildren();

  if (!state.selectedParty) {
    panel.appendChild(el('p', 'chart-subtitle', 'Erakondade andmed puuduvad.'));
    return;
  }

  const partyLaws = partyMap.get(state.selectedParty) || [];
  panel.appendChild(
    el(
      'h3',
      'year-detail-title',
      `${state.selectedParty} — koalitsioonis vastu võetud analüüsitud seadused (${partyLaws.length})`
    )
  );
  panel.appendChild(buildStackedBarChart(aggregateByBracket(partyLaws)));
  panel.appendChild(buildMiniLawList(partyLaws));
}

// ========================
// DETAIL MODAL
// ========================

function openLawDetail(law) {
  state.activeLaw = law;

  const badges = document.getElementById('detail-badges');
  badges.replaceChildren();
  if (law.year) badges.appendChild(el('span', 'badge badge--date', String(law.year)));
  badges.appendChild(el('span', 'badge', law.category));
  const orig = ORIGIN_META[law.origin || 'siseriiklik'] || ORIGIN_META.siseriiklik;
  badges.appendChild(el('span', `badge ${orig.badgeClass}`, orig.label));
  if (law.effectiveDate) {
    badges.appendChild(el('span', 'badge badge--date', `Jõustumine: ${law.effectiveDate}`));
  }

  document.getElementById('detail-title').textContent = law.title;
  document.getElementById('detail-code').textContent = [
    law.code,
    law.government,
    law.parties?.length ? `Koalitsioon: ${law.parties.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const body = document.getElementById('detail-body');
  body.replaceChildren();

  body.appendChild(el('div', 'summary-callout', law.oneLineSummary));

  if (law.originNote) {
    const sec = el('section', 'detail-section');
    sec.appendChild(el('h3', '', 'Päritolu (Eesti algatus vs Euroopa Liit)'));
    sec.appendChild(el('p', '', law.originNote));
    body.appendChild(sec);
  }

  if (law.whyPassed) {
    const sec = el('section', 'detail-section');
    sec.appendChild(el('h3', '', 'Miks see seadus vastu võeti?'));
    sec.appendChild(el('p', '', law.whyPassed));
    body.appendChild(sec);
  }

  if (law.keyChanges?.length) {
    const sec = el('section', 'detail-section');
    sec.appendChild(el('h3', '', 'Mis reaalselt muutub?'));
    const ul = el('ul', 'changes-list');
    for (const ch of law.keyChanges) {
      const li = el('li');
      li.appendChild(el('strong', '', ch.title));
      li.appendChild(el('span', '', ch.detail));
      ul.appendChild(li);
    }
    sec.appendChild(ul);
    body.appendChild(sec);
  }

  if (law.walletImpacts?.length) {
    const sec = el('section', 'detail-section');
    sec.appendChild(el('h3', '', 'Mõju rahakotile sissetuleku järgi (Võitjad ja kaotajad)'));
    const grid = el('div', 'impacts-grid');
    for (const imp of law.walletImpacts) {
      const card = el('div', `impact-card impact-card--${imp.sentiment}`);
      const head = el('div', 'impact-card-head');
      head.appendChild(el('strong', '', imp.bracket));
      head.appendChild(
        el('span', `impact-pill impact-pill--${imp.sentiment}`, sentimentLabel(imp.sentiment))
      );
      card.appendChild(head);
      if (imp.estimatedEffect) {
        card.appendChild(el('div', `effect-badge effect-badge--${imp.sentiment}`, imp.estimatedEffect));
      }
      card.appendChild(el('p', '', imp.explanation));
      grid.appendChild(card);
    }
    sec.appendChild(grid);
    body.appendChild(sec);
  }

  if (law.everydayExample) {
    const sec = el('section', 'detail-section');
    sec.appendChild(el('h3', '', 'Näide päriselust'));
    sec.appendChild(el('div', 'example-box', law.everydayExample));
    body.appendChild(sec);
  }

  if (law.caveat) {
    const sec = el('section', 'detail-section');
    sec.appendChild(el('h3', '', 'Oluline nüanss'));
    sec.appendChild(el('div', 'caveat-box', law.caveat));
    body.appendChild(sec);
  }

  const footerLeft = document.getElementById('detail-footer-left');
  footerLeft.replaceChildren();
  if (law.sourceUrl) {
    const a = el('a', 'source-link', `Algallikas: ${law.sourceLabel || 'Ava dokument'} ↗`);
    a.href = law.sourceUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    footerLeft.appendChild(a);
  } else {
    footerLeft.appendChild(el('span', 'detail-code', 'Allikas: kasutaja sisestatud tekst'));
  }

  document.getElementById('delete-law-btn').hidden = Boolean(law.isSample);

  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('seadus', law.id);
  window.history.replaceState({}, '', nextUrl);

  detailDialog.showModal();
}

function setupDialogClose(dialog) {
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => dialog.close());
  });
}

async function loadRiigikoguDrafts() {
  const listEl = document.getElementById('riigikogu-list');
  listEl.replaceChildren(el('p', 'field-hint', 'Laadin värskeid eelnõusid Riigikogu API-st...'));
  try {
    const res = await fetch('/api/riigikogu/latest');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Eelnõude laadimine ebaõnnestus.');

    listEl.replaceChildren();
    if (!data.drafts?.length) {
      listEl.appendChild(el('p', 'field-hint', 'Hetkel ei leitud ühtegi eelnõu.'));
      return;
    }

    for (const draft of data.drafts) {
      const btn = el('button', 'rk-item');
      btn.type = 'button';
      btn.appendChild(el('small', '', `${draft.number} · ${draft.status}${draft.submittedAt ? ` · ${draft.submittedAt}` : ''}`));
      btn.appendChild(el('strong', '', draft.title));
      btn.addEventListener('click', () => {
        document.getElementById('law-url-input').value = draft.url;
        setAnalyzeTab('url');
        showToast('Eelnõu link lisatud! Vajuta „Analüüsi ja lisa lehele“.');
      });
      listEl.appendChild(btn);
    }
  } catch (err) {
    listEl.replaceChildren(el('div', 'error-box', err.message));
  }
}

function setAnalyzeTab(tabName) {
  state.activeTab = tabName;
  analyzeDialog.querySelectorAll('.tab').forEach((t) => {
    const active = t.dataset.tab === tabName;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.getElementById('tab-panel-text').hidden = tabName !== 'text';
  document.getElementById('tab-panel-url').hidden = tabName !== 'url';
  document.getElementById('tab-panel-riigikogu').hidden = tabName !== 'riigikogu';
  document.getElementById('analyze-submit-btn').hidden = tabName === 'riigikogu';
  if (tabName === 'riigikogu') {
    loadRiigikoguDrafts();
  }
}

async function loadInitialData() {
  try {
    const [healthRes, lawsRes, taxesRes] = await Promise.all([
      fetch('/api/health'),
      fetch('/api/laws'),
      fetch('/api/taxes'),
    ]);
    const health = await healthRes.json();
    const data = await lawsRes.json();
    const taxes = await taxesRes.json();
    state.hasServerGeminiKey = Boolean(health.hasServerGeminiKey);
    state.laws = data.laws || [];
    state.taxes = taxes || { ratesHistory: [], taxCalendar: [] };
    updateAiStatusUI();
    renderFeedYearControls();
    renderLaws();
    if (state.view === 'analytics') renderAnalytics();
    if (state.view === 'taxes') renderTaxesView();

    const requestedLawId = new URLSearchParams(window.location.search).get('seadus');
    if (requestedLawId) {
      const target = state.laws.find((l) => l.id === requestedLawId);
      if (target) openLawDetail(target);
    }
  } catch {
    resultsCount.textContent = 'Andmete laadimine ebaõnnestus.';
  }
}

function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  ['calc-salary', 'calc-spend', 'calc-car'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderTaxCalculator);
  });

  searchInput.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderLaws();
  });

  categoryFilter.addEventListener('change', (e) => {
    state.category = e.target.value;
    renderLaws();
  });

  originFilter.addEventListener('change', (e) => {
    state.origin = e.target.value;
    renderLaws();
  });

  feedYearSelect.addEventListener('change', (e) => {
    state.selectedFeedYear = e.target.value === 'all' ? 'all' : Number(e.target.value);
    renderFeedYearControls();
    renderLaws();
  });

  document.getElementById('year-select').addEventListener('change', (e) => {
    state.selectedYear = Number(e.target.value);
    renderAnalytics();
  });

  document.getElementById('open-analyze-btn').addEventListener('click', () => {
    document.getElementById('analyze-error').hidden = true;
    updateAiStatusUI();
    analyzeDialog.showModal();
  });

  document.getElementById('open-settings-btn').addEventListener('click', () => {
    document.getElementById('gemini-key-input').value = state.userGeminiKey;
    updateAiStatusUI();
    settingsDialog.showModal();
  });

  document.getElementById('open-methodology-btn').addEventListener('click', () => {
    methodologyDialog.showModal();
  });

  document.getElementById('copy-link-btn').addEventListener('click', async () => {
    if (!state.activeLaw) return;
    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set('seadus', state.activeLaw.id);
    try {
      await navigator.clipboard.writeText(shareUrl.href);
      showToast('Otselink seadusele kopeeritud!');
    } catch {
      showToast(shareUrl.href);
    }
  });

  detailDialog.addEventListener('close', () => {
    const nextUrl = new URL(window.location.href);
    if (nextUrl.searchParams.has('seadus')) {
      nextUrl.searchParams.delete('seadus');
      window.history.replaceState({}, '', nextUrl);
    }
  });

  document.getElementById('report-error-btn').addEventListener('click', () => {
    if (!state.activeLaw) return;
    document.getElementById('report-law-label').textContent = state.activeLaw.title;
    document.getElementById('report-message-input').value = '';
    document.getElementById('report-source-input').value = '';
    document.getElementById('report-error').hidden = true;
    reportDialog.showModal();
  });

  document.getElementById('report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('report-error');
    const submitBtn = document.getElementById('report-submit-btn');
    errBox.hidden = true;
    submitBtn.disabled = true;

    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lawId: state.activeLaw?.id || '',
          lawTitle: state.activeLaw?.title || '',
          message: document.getElementById('report-message-input').value.trim(),
          sourceUrl: document.getElementById('report-source-input').value.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Saatmine ebaõnnestus.');
      reportDialog.close();
      showToast('Aitäh! Parandusettepanek on salvestatud.');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('delete-law-btn').addEventListener('click', async () => {
    if (!state.activeLaw) return;
    const id = state.activeLaw.id;
    const res = await fetch(`/api/laws/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      state.laws = state.laws.filter((l) => l.id !== id);
      detailDialog.close();
      renderFeedYearControls();
      renderLaws();
      if (state.view === 'analytics') renderAnalytics();
      showToast('Analüüs kustutatud.');
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || 'Kustutamine ebaõnnestus.');
    }
  });

  analyzeDialog.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => setAnalyzeTab(tab.dataset.tab));
  });

  document.getElementById('refresh-riigikogu-btn').addEventListener('click', () => {
    loadRiigikoguDrafts();
  });

  document.getElementById('fill-sample-btn').addEventListener('click', () => {
    document.getElementById('law-text-input').value = SAMPLE_BILL_TEXT;
  });

  document.getElementById('analyze-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorBox = document.getElementById('analyze-error');
    const submitBtn = document.getElementById('analyze-submit-btn');
    errorBox.hidden = true;

    const text = state.activeTab === 'text' ? document.getElementById('law-text-input').value.trim() : '';
    const url = state.activeTab === 'url' ? document.getElementById('law-url-input').value.trim() : '';

    if (!text && !url) {
      errorBox.textContent =
        state.activeTab === 'text'
          ? 'Palun kleebi seaduse või seletuskirja tekst.'
          : 'Palun sisesta veebiaadress (URL).';
      errorBox.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Analüüsin...';

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          url,
          apiKey: state.userGeminiKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Analüüs ebaõnnestus.');
      }

      state.laws.unshift(data.law);
      document.getElementById('law-text-input').value = '';
      document.getElementById('law-url-input').value = '';
      analyzeDialog.close();
      renderFeedYearControls();
      renderLaws();
      if (state.view === 'analytics') renderAnalytics();
      openLawDetail(data.law);
      showToast(
        data.mode === 'gemini'
          ? 'Seadus analüüsitud Gemini AI abil!'
          : 'Seadus lisatud demorežiimis.'
      );
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Analüüsi ja lisa lehele';
    }
  });

  document.getElementById('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const key = document.getElementById('gemini-key-input').value.trim();
    state.userGeminiKey = key;
    if (key) {
      localStorage.setItem('seadusetolk_gemini_key', key);
      showToast('Gemini API võti salvestatud.');
    } else {
      localStorage.removeItem('seadusetolk_gemini_key');
      showToast('API võti eemaldatud (demorežiim).');
    }
    updateAiStatusUI();
    settingsDialog.close();
  });

  document.getElementById('clear-key-btn').addEventListener('click', () => {
    state.userGeminiKey = '';
    localStorage.removeItem('seadusetolk_gemini_key');
    document.getElementById('gemini-key-input').value = '';
    updateAiStatusUI();
    settingsDialog.close();
    showToast('API võti eemaldatud.');
  });

  setupDialogClose(detailDialog);
  setupDialogClose(analyzeDialog);
  setupDialogClose(settingsDialog);
  setupDialogClose(reportDialog);
  setupDialogClose(methodologyDialog);
}

initTheme();
renderPersonaChips();
bindEvents();
loadInitialData();
