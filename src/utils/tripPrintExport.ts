import { formatCurrencyAmount, getApproxRate } from '../data/currencies';
import { JOURNAL_CONTENT } from '../data/journal';
import { getCategoryLabel, getDayLabel } from '../i18n/translations';
import type { ExpenseCategory, Language, TripDay, TripState } from '../types/trip';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function nl2br(raw: string): string {
  return escapeHtml(raw).replace(/\n/g, '<br />');
}

export function buildPrintableTripBookHtml(opts: {
  state: TripState;
  days: TripDay[];
  lang: Language;
  canViewBudget: boolean;
}): string {
  const { state, days, lang, canViewBudget } = opts;
  const isFr = lang === 'fr';
  const locale = isFr ? 'fr-FR' : 'en-GB';
  const { tripCurrency, homeCurrency } = state.currencies;
  const sameCurrency = tripCurrency === homeCurrency;
  const homePerTrip = sameCurrency
    ? 1
    : state.rates.madPerGbp > 0
      ? state.rates.madPerGbp
      : getApproxRate(tripCurrency, homeCurrency);

  const nonTransportSteps = state.steps.filter((s) => s.kind !== 'transport');
  const doneSteps = nonTransportSteps.filter((s) => s.done);
  const visitedSteps = doneSteps.length > 0 ? doneSteps : nonTransportSteps;
  const uniquePlaces = new Set(
    visitedSteps.map((s) => (s.location || s.title).trim().toLowerCase()).filter(Boolean)
  );

  const totalSpent = state.expenses.reduce(
    (sum, e) => sum + (Number.isFinite(e.amountGbp) ? e.amountGbp : 0),
    0
  );
  const totalTripStr = formatCurrencyAmount(totalSpent, tripCurrency, locale);
  const totalHomeStr = !sameCurrency
    ? formatCurrencyAmount(totalSpent * homePerTrip, homeCurrency, locale)
    : '';

  const categoryTotals: Array<{ category: ExpenseCategory; total: number }> = [];
  if (canViewBudget && state.expenses.length > 0) {
    const map = new Map<ExpenseCategory, number>();
    for (const exp of state.expenses) {
      map.set(exp.category, (map.get(exp.category) ?? 0) + (Number.isFinite(exp.amountGbp) ? exp.amountGbp : 0));
    }
    for (const [category, total] of map.entries()) {
      if (total > 0) categoryTotals.push({ category, total });
    }
    categoryTotals.sort((a, b) => b.total - a.total);
  }

  const nextTripTodos = (state.todos ?? []).filter((td) => td.status === 'next_trip');
  const recap = state.tripRecap;

  const daysHtml = days
    .map((d) => {
      const dl = getDayLabel(d, lang);
      const aiEntry = state.aiJournals?.[d.id];
      const defaultEntry = state.meta.isLondonDefault ? JOURNAL_CONTENT[d.id] : undefined;
      const entry = aiEntry ?? defaultEntry;
      const memoryNote = state.memories[d.id]?.note?.trim() ?? '';
      const dSteps = state.steps
        .filter((s) => s.dayId === d.id && s.kind !== 'transport')
        .sort((a, b) => a.order - b.order);
      const dDone = dSteps.filter((s) => s.done);
      const displaySteps = dDone.length > 0 ? dDone : dSteps;

      return `
        <section class="day-section">
          <div class="day-header">
            <span class="day-pill">${isFr ? `Jour ${d.dayNumber}` : `Day ${d.dayNumber}`}</span>
            <span class="day-date">${escapeHtml(dl.dateLong)}</span>
          </div>
          <h3 class="day-title">${escapeHtml(d.title || entry?.subtitle || dl.dateLong)}</h3>
          ${
            entry?.marginQuote
              ? `<blockquote class="quote">« ${escapeHtml(entry.marginQuote)} »</blockquote>`
              : ''
          }
          ${
            entry
              ? `<div class="narrative">
                  ${entry.morning ? `<p>${nl2br(entry.morning)}</p>` : ''}
                  ${entry.lunch ? `<p><strong>${escapeHtml(entry.lunchTitle || (isFr ? 'Pause déjeuner' : 'Lunch'))} — </strong>${nl2br(entry.lunch)}</p>` : ''}
                  ${entry.afternoon ? `<p>${nl2br(entry.afternoon)}</p>` : ''}
                </div>`
              : ''
          }
          ${
            memoryNote
              ? `<div class="memory-box">
                  <div class="memory-label">${isFr ? 'Nos petits mots & souvenirs' : 'Our notes & memories'}</div>
                  <p>${nl2br(memoryNote)}</p>
                </div>`
              : ''
          }
          ${
            displaySteps.length > 0
              ? `<ul class="steps-list">
                  ${displaySteps
                    .map(
                      (s) =>
                        `<li><span class="step-time">${escapeHtml(s.timeStart)}</span> <strong>${escapeHtml(s.title)}</strong>${
                          s.location ? ` <span class="step-loc">· ${escapeHtml(s.location)}</span>` : ''
                        }</li>`
                    )
                    .join('')}
                </ul>`
              : ''
          }
        </section>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(state.meta.title)} — Carnet de Voyage</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 16mm 15mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #143B2B;
      background: #FAF8F4;
      font-size: 10.5pt;
      line-height: 1.55;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      max-width: 720px;
      margin: 0 auto;
      padding: 24px 20px 40px;
    }
    .cover {
      text-align: center;
      padding: 26px 20px 24px;
      border: 1px solid #E5DEC9;
      border-radius: 18px;
      background: #FFFFFF;
      margin-bottom: 22px;
    }
    .monogram {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      width: 54px;
      height: 54px;
      border-radius: 14px;
      background: #143B2B;
      border: 1px solid #B39258;
      color: #FAF8F4;
      font-family: 'Cormorant Garamond', Georgia, serif;
      margin-bottom: 12px;
    }
    .monogram-top { font-size: 13px; letter-spacing: 0.16em; line-height: 1; }
    .monogram-rule { width: 22px; height: 1px; background: #B39258; margin: 4px 0; }
    .monogram-bot { font-size: 11px; letter-spacing: 0.1em; color: #D7BD8A; line-height: 1; }
    .eyebrow {
      font-size: 9pt;
      text-transform: uppercase;
      letter-spacing: 0.18em;
      color: #B39258;
      margin: 0 0 4px;
    }
    h1 {
      font-family: 'Cormorant Garamond', Georgia, serif;
      font-size: 28pt;
      font-weight: 500;
      margin: 0;
      line-height: 1.1;
      color: #143B2B;
    }
    .subtitle {
      font-size: 10.5pt;
      color: #5F7067;
      margin: 6px 0 0;
      font-weight: 300;
    }
    .travelers {
      font-size: 9.5pt;
      color: #8F7038;
      margin: 10px 0 0;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(${canViewBudget && totalSpent > 0 ? 4 : 3}, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .stat-card {
      background: #FFFFFF;
      border: 1px solid #ECE7DE;
      border-radius: 12px;
      padding: 10px 12px;
      text-align: center;
    }
    .stat-val {
      font-family: 'Cormorant Garamond', Georgia, serif;
      font-size: 19pt;
      font-weight: 600;
      color: #143B2B;
      line-height: 1.1;
    }
    .stat-lbl {
      font-size: 8pt;
      text-transform: uppercase;
      letter-spacing: 0.12em;
      color: #5F7067;
      margin-top: 3px;
    }
    .recap-box {
      background: #FFFFFF;
      border: 1px solid #E5DEC9;
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 20px;
      break-inside: avoid;
    }
    .recap-box h2 {
      font-family: 'Cormorant Garamond', Georgia, serif;
      font-size: 18pt;
      font-weight: 500;
      margin: 4px 0 8px;
    }
    .recap-highlights {
      margin: 10px 0 0;
      padding-left: 18px;
      color: #143B2B;
    }
    .recap-highlights li { margin-bottom: 4px; }
    .quote {
      font-family: 'Cormorant Garamond', Georgia, serif;
      font-style: italic;
      font-size: 13pt;
      color: #83662F;
      border-left: 2px solid #B39258;
      margin: 10px 0;
      padding: 2px 0 2px 12px;
    }
    .day-section {
      background: #FFFFFF;
      border: 1px solid #ECE7DE;
      border-radius: 14px;
      padding: 14px 16px;
      margin-bottom: 14px;
      break-inside: avoid;
    }
    .day-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .day-pill {
      background: #143B2B;
      color: #FAF8F4;
      border-radius: 999px;
      padding: 2px 9px;
      font-size: 8.5pt;
      font-weight: 500;
    }
    .day-date {
      font-size: 9pt;
      color: #5F7067;
    }
    .day-title {
      font-family: 'Cormorant Garamond', Georgia, serif;
      font-size: 16pt;
      font-weight: 500;
      margin: 2px 0 8px;
      color: #143B2B;
    }
    .narrative p {
      margin: 0 0 8px;
      font-weight: 300;
    }
    .memory-box {
      background: #FAF8F4;
      border: 1px dashed #D8CEBC;
      border-radius: 10px;
      padding: 10px 12px;
      margin: 10px 0;
    }
    .memory-label {
      font-size: 8pt;
      text-transform: uppercase;
      letter-spacing: 0.14em;
      color: #B39258;
      margin-bottom: 4px;
    }
    .memory-box p { margin: 0; font-style: italic; }
    .steps-list {
      margin: 8px 0 0;
      padding: 8px 0 0;
      border-top: 1px solid #F2EDE4;
      list-style: none;
      font-size: 9.5pt;
    }
    .steps-list li { margin-bottom: 3px; }
    .step-time { color: #8F7038; font-weight: 500; margin-right: 4px; }
    .step-loc { color: #5F7067; font-weight: 300; }
    .budget-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 9.5pt;
    }
    .budget-table td {
      padding: 5px 0;
      border-bottom: 1px solid #F2EDE4;
    }
    .budget-table td:last-child {
      text-align: right;
      font-weight: 500;
    }
    .footer-note {
      text-align: center;
      font-size: 8.5pt;
      color: #8A9690;
      margin-top: 22px;
    }
    @media print {
      body { background: #FFFFFF; }
      .page { padding: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="page">
    <header class="cover">
      <div class="monogram">
        <span class="monogram-top">${escapeHtml(state.meta.monogramTop)}</span>
        <span class="monogram-rule"></span>
        <span class="monogram-bot">${escapeHtml(state.meta.monogramBottom)}</span>
      </div>
      <p class="eyebrow">${isFr ? 'Carnet Souvenir de Voyage' : 'Travel Souvenir Journal'}</p>
      <h1>${escapeHtml(state.meta.title)}</h1>
      <p class="subtitle">${escapeHtml(state.meta.destination)} · ${escapeHtml(
        state.meta.subtitle || `${state.meta.startDate} – ${state.meta.endDate}`
      )}</p>
      ${
        state.people.length > 0
          ? `<p class="travelers">${escapeHtml(state.people.join(' · '))}</p>`
          : ''
      }
    </header>

    <div class="stats">
      <div class="stat-card">
        <div class="stat-val">${days.length}</div>
        <div class="stat-lbl">${isFr ? 'Jours' : 'Days'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-val">${visitedSteps.length}</div>
        <div class="stat-lbl">${isFr ? 'Étapes' : 'Steps'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-val">${uniquePlaces.size}</div>
        <div class="stat-lbl">${isFr ? 'Lieux' : 'Places'}</div>
      </div>
      ${
        canViewBudget && totalSpent > 0
          ? `<div class="stat-card">
              <div class="stat-val">${escapeHtml(totalTripStr)}</div>
              <div class="stat-lbl">${totalHomeStr ? escapeHtml(totalHomeStr) : isFr ? 'Budget' : 'Budget'}</div>
            </div>`
          : ''
      }
    </div>

    ${
      recap
        ? `<section class="recap-box">
            <p class="eyebrow">${isFr ? 'Moments forts du voyage' : 'Trip highlights'}</p>
            <h2>${escapeHtml(recap.headline)}</h2>
            ${recap.summary ? `<p>${nl2br(recap.summary)}</p>` : ''}
            ${
              recap.highlights.length > 0
                ? `<ul class="recap-highlights">${recap.highlights
                    .map((h) => `<li>${escapeHtml(h)}</li>`)
                    .join('')}</ul>`
                : ''
            }
            ${
              recap.closingQuote
                ? `<blockquote class="quote">« ${escapeHtml(recap.closingQuote)} »</blockquote>`
                : ''
            }
          </section>`
        : ''
    }

    ${daysHtml}

    ${
      canViewBudget && categoryTotals.length > 0
        ? `<section class="recap-box">
            <p class="eyebrow">${isFr ? 'Bilan Budget' : 'Budget Summary'}</p>
            <h2>${escapeHtml(totalTripStr)}${totalHomeStr ? ` (${escapeHtml(totalHomeStr)})` : ''}</h2>
            <table class="budget-table">
              <tbody>
                ${categoryTotals
                  .map(
                    ({ category, total }) =>
                      `<tr><td>${escapeHtml(getCategoryLabel(category, lang))}</td><td>${escapeHtml(
                        formatCurrencyAmount(total, tripCurrency, locale)
                      )}</td></tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </section>`
        : ''
    }

    ${
      nextTripTodos.length > 0
        ? `<section class="recap-box">
            <p class="eyebrow">${isFr ? 'Pour le prochain voyage' : 'Saved for next trip'}</p>
            <ul class="recap-highlights">
              ${nextTripTodos
                .map(
                  (td) =>
                    `<li><strong>${escapeHtml(td.title)}</strong>${
                      td.location ? ` · ${escapeHtml(td.location)}` : ''
                    }${td.note ? ` — ${escapeHtml(td.note)}` : ''}</li>`
                )
                .join('')}
            </ul>
          </section>`
        : ''
    }

    <p class="footer-note">Carnet de Voyage · ${escapeHtml(state.meta.title)}</p>
  </div>
</body>
</html>`;
}

export function triggerPrintableTripBook(opts: {
  state: TripState;
  days: TripDay[];
  lang: Language;
  canViewBudget: boolean;
}): void {
  const html = buildPrintableTripBookHtml(opts);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const runPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }
  };

  // Give fonts a short moment to settle before opening the print dialog
  window.setTimeout(runPrint, 450);
}
