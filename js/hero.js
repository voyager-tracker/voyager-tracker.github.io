/**
 * hero.js — hero live summary cards, share buttons, milestones strip,
 * and the "since your last visit" return-visit line.
 * Numbers come from the same currentEstimate() the tracker cards use
 * (tracker.js + astronomy.js) — estimated from the NASA baseline,
 * not raw telemetry.
 */

const LAST_VISIT_KEY = 'voyager-tracker-last-visit-v1';
let returnVisitChecked = false;
let returnVisitDiffKm = null;

function canonicalUrl() {
  const link = document.querySelector('link[rel="canonical"]');
  return (link && link.href) || window.location.href.split('#')[0];
}

function initShareButtons() {
  const url = canonicalUrl();
  const text = t('share.text');
  const x = document.getElementById('share-x');
  const fb = document.getElementById('share-facebook');
  const line = document.getElementById('share-line');
  const copy = document.getElementById('share-copy');
  if (x) x.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  if (fb) fb.href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  if (line) line.href = `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  if (copy && !copy.dataset.bound) {
    copy.dataset.bound = '1';
    copy.addEventListener('click', async () => {
      const feedback = document.getElementById('share-feedback');
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(canonicalUrl());
        } else {
          const ta = document.createElement('textarea');
          ta.value = canonicalUrl();
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        if (feedback) {
          feedback.textContent = t('share.copied');
          setTimeout(() => { feedback.textContent = ''; }, 2500);
        }
      } catch (err) {
        console.warn('Copy link failed:', err);
      }
    });
  }
}

function renderHeroSummary() {
  const lang = getLang();
  document.querySelectorAll('.hero-live-card').forEach((card) => {
    const v = VOYAGER_DATA[card.dataset.voyager];
    if (!v) return;
    const est = currentEstimate(v);
    const nameEl = card.querySelector('.js-hero-name');
    const auEl = card.querySelector('.js-hero-au');
    const sigEl = card.querySelector('.js-hero-signal');
    if (nameEl) nameEl.textContent = pickLang(v.name, lang);
    if (auEl) auEl.textContent = formatAU(est.au);
    if (sigEl) sigEl.textContent = formatHours(est.delayOneWay, lang);
  });
}

function tickHeroSummary() {
  renderHeroSummary();
}

function formatMilestoneDate(date, lang) {
  return date.toLocaleDateString(localeCode(lang), {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'
  });
}

function daysUntilUTC(target) {
  const now = new Date();
  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target.getTime() - todayUTC) / MS_PER_DAY);
}

function fillTemplate(template, values) {
  return Object.entries(values).reduce(
    (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), template);
}

function renderMilestones() {
  const container = document.getElementById('milestones');
  if (!container || !VOYAGER_DATA.voyager1 || !VOYAGER_DATA.voyager2) return;
  const lang = getLang();
  const v1 = VOYAGER_DATA.voyager1;
  const v2 = VOYAGER_DATA.voyager2;

  // Achieved: Voyager 1 reached one light-day from Earth on 2026-11-18.
  const lightDayEl = document.getElementById('milestone-lightday');
  if (lightDayEl) {
    lightDayEl.textContent = fillTemplate(t('milestones.lightDay'), {
      date: formatMilestoneDate(new Date(Date.UTC(2026, 10, 18)), lang)
    });
  }

  [['milestone-v2-50', v2, new Date(Date.UTC(2027, 7, 20))],
   ['milestone-v1-50', v1, new Date(Date.UTC(2027, 8, 5))]].forEach(([id, v, date]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const days = daysUntilUTC(date);
    const values = {
      name: pickLang(v.name, lang),
      date: formatMilestoneDate(date, lang),
      days: days.toLocaleString(localeCode(lang))
    };
    el.textContent = fillTemplate(
      t(days > 0 ? 'milestones.fifty' : 'milestones.fiftyPassed'), values);
  });

  // Estimated date Voyager 1 reaches 175 AU from Earth.
  const targetEl = document.getElementById('milestone-v1-175');
  if (targetEl) {
    const est = currentEstimate(v1);
    const remainingAU = 175 - est.au;
    const days = Math.round((remainingAU / v1.escapeRateAUyr) * DAYS_PER_YEAR);
    const date = new Date(Date.now() + days * MS_PER_DAY);
    targetEl.textContent = fillTemplate(
      t(remainingAU > 0 ? 'milestones.v1Target' : 'milestones.v1TargetPassed'), {
        date: formatMilestoneDate(date, lang),
        days: days.toLocaleString(localeCode(lang))
      });
  }

  // "Since your last visit" — computed once per page load, then the
  // stored snapshot is refreshed for the next visit.
  if (!returnVisitChecked) {
    returnVisitChecked = true;
    try {
      const est = currentEstimate(v1);
      const raw = localStorage.getItem(LAST_VISIT_KEY);
      if (raw) {
        const prev = JSON.parse(raw);
        if (prev && typeof prev.km === 'number' && est.km > prev.km) {
          returnVisitDiffKm = est.km - prev.km;
        }
      }
      localStorage.setItem(LAST_VISIT_KEY,
        JSON.stringify({ ts: Date.now(), km: est.km }));
    } catch (err) {
      // localStorage unavailable (private mode etc.) — hide the line.
      returnVisitDiffKm = null;
    }
  }
  const returnEl = document.getElementById('return-visit');
  if (returnEl) {
    if (returnVisitDiffKm !== null && returnVisitDiffKm > 0) {
      returnEl.textContent = fillTemplate(t('milestones.returnVisit'), {
        km: Math.round(returnVisitDiffKm).toLocaleString(localeCode(lang))
      });
      returnEl.hidden = false;
    } else {
      returnEl.hidden = true;
    }
  }

  container.hidden = false;
}

function renderHeroAll() {
  initShareButtons();
  renderHeroSummary();
  renderMilestones();
}

document.addEventListener('langchange', renderHeroAll);
