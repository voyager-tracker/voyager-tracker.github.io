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

/**
 * Defensive helpers: hero.js must still fill the cards even if a stale
 * cached copy of another script (app.js / tracker.js / astronomy.js) is
 * served alongside new HTML — that exact mix once left the hero on "—"
 * because the old app.js never called renderHeroAll().
 */
const HERO_AU_KM = 149597870.7;
const HERO_C_KM_S = 299792.458;

function heroEstimate(v) {
  if (typeof currentEstimate === 'function') {
    try { return currentEstimate(v); } catch (err) { /* fall through */ }
  }
  const elapsedYears = Math.max(0,
    (Date.now() - new Date(v.baseline.date + 'T00:00:00Z').getTime()) / 86400000) / 365.25;
  const km = v.baseline.distanceFromEarthKm + v.escapeRateAUyr * HERO_AU_KM * elapsedYears;
  return { km, au: km / HERO_AU_KM, delayOneWay: km / HERO_C_KM_S / 3600, now: new Date() };
}

function heroFormatAU(au) {
  return typeof formatAU === 'function' ? formatAU(au) : au.toFixed(1) + ' AU';
}

function heroFormatHours(hours, lang) {
  if (typeof formatHours === 'function') return formatHours(hours, lang);
  const h = Math.floor(hours), m = Math.round((hours - h) * 60);
  return `${h}h ${m}m`;
}

function heroName(v, lang) {
  if (typeof pickLang === 'function') return pickLang(v.name, lang);
  return (v.name && (v.name[lang] || v.name.en)) || '';
}

function heroLang() {
  return typeof getLang === 'function' ? getLang() : (window.SITE_LANG || 'en');
}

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
  const lang = heroLang();
  document.querySelectorAll('.hero-live-card').forEach((card) => {
    const v = typeof VOYAGER_DATA !== 'undefined' ? VOYAGER_DATA[card.dataset.voyager] : null;
    if (!v) return;
    const est = heroEstimate(v);
    const nameEl = card.querySelector('.js-hero-name');
    const auEl = card.querySelector('.js-hero-au');
    const sigEl = card.querySelector('.js-hero-signal');
    if (nameEl) nameEl.textContent = heroName(v, lang);
    if (auEl) {
      // Big number, small grey unit (e.g. "173.5" + "AU").
      const parts = heroFormatAU(est.au).split(/\s+/);
      auEl.textContent = parts[0];
      if (parts[1]) {
        const unit = document.createElement('span');
        unit.className = 'hero-unit';
        unit.textContent = parts.slice(1).join(' ');
        auEl.appendChild(unit);
      }
    }
    if (sigEl) sigEl.textContent = heroFormatHours(est.delayOneWay, lang);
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
  if (!container || typeof VOYAGER_DATA === 'undefined' || !VOYAGER_DATA.voyager1 || !VOYAGER_DATA.voyager2) return;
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
    const est = heroEstimate(v1);
    const remainingAU = 175 - est.au;
    const days = Math.round((remainingAU / v1.escapeRateAUyr) * DAYS_PER_YEAR);
    const date = new Date(Date.now() + days * MS_PER_DAY);
    targetEl.textContent = fillTemplate(
      t(remainingAU > 0 ? 'milestones.v1Target' : 'milestones.v1TargetPassed'), {
        date: formatMilestoneDate(date, lang),
        days: days.toLocaleString(localeCode(lang))
      });
  }

  // Derived milestones, all calculated from the baseline (not hard-coded).
  const sunLightDayEl = document.getElementById('milestone-v1-sun-lightday');
  if (sunLightDayEl) {
    const lightDayAU = typeof LIGHT_DAY_AU !== 'undefined' ? LIGHT_DAY_AU : 173.145;
    const date = typeof dateWhenSunDistanceReachesAU === 'function'
      ? dateWhenSunDistanceReachesAU(v1.baseline, v1.escapeRateAUyr, lightDayAU)
      : new Date(new Date(v1.baseline.date + 'T00:00:00Z').getTime() +
          ((lightDayAU - v1.baseline.distanceFromSunAU) / v1.escapeRateAUyr) * 365.25 * MS_PER_DAY);
    if (date) {
      const days = daysUntilUTC(date);
      sunLightDayEl.textContent = fillTemplate(
        t(days > 0 ? 'milestones.v1SunLightDay' : 'milestones.v1SunLightDayPassed'), {
          date: formatMilestoneDate(date, lang),
          days: days.toLocaleString(localeCode(lang))
        });
    }
  }

  const growthEl = document.getElementById('milestone-signal-growth');
  if (growthEl) {
    const growth = (rate) => typeof signalDelayGrowthSecPerDay === 'function'
      ? signalDelayGrowthSecPerDay(rate)
      : (rate * HERO_AU_KM) / HERO_C_KM_S / 365.25;
    growthEl.textContent = fillTemplate(t('milestones.signalGrowth'), {
      v1: growth(v1.escapeRateAUyr).toFixed(1),
      v2: growth(v2.escapeRateAUyr).toFixed(1)
    });
  }

  const v2LightDayEl = document.getElementById('milestone-v2-lightday');
  if (v2LightDayEl) v2LightDayEl.textContent = t('milestones.v2LightDay');

  const nextAuEl = document.getElementById('milestone-next-au');
  if (nextAuEl) {
    const est = heroEstimate(v1);
    const nextAU = Math.floor(est.au) + 1;
    const date = typeof dateWhenEarthDistanceReachesAU === 'function'
      ? dateWhenEarthDistanceReachesAU(v1.baseline, v1.escapeRateAUyr, nextAU)
      : new Date(Date.now() + ((nextAU - est.au) / v1.escapeRateAUyr) * 365.25 * MS_PER_DAY);
    if (date) {
      nextAuEl.textContent = fillTemplate(t('milestones.nextAU'), {
        au: nextAU,
        date: formatMilestoneDate(date, lang),
        days: daysUntilUTC(date).toLocaleString(localeCode(lang))
      });
    }
  }

  const flightEl = document.getElementById('milestone-flight-days');
  if (flightEl) {
    const now = new Date();
    const flown = (d) => typeof flightDays === 'function'
      ? flightDays(d, now)
      : Math.floor((now.getTime() - new Date(d + 'T00:00:00Z').getTime()) / MS_PER_DAY);
    flightEl.textContent = fillTemplate(t('milestones.flightDays'), {
      v1: flown(v1.launch.date).toLocaleString(localeCode(lang)),
      v2: flown(v2.launch.date).toLocaleString(localeCode(lang))
    });
  }

  // "Since your last visit" — computed once per page load, then the
  // stored snapshot is refreshed for the next visit.
  if (!returnVisitChecked) {
    returnVisitChecked = true;
    try {
      const est = heroEstimate(v1);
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

/**
 * Self-init safety net: if bootstrap (possibly a stale cached app.js)
 * never rendered the hero, fetch the data JSON directly and render.
 * Runs once, a few seconds after load, only when cards are still "—"
 * or the milestones strip is still hidden.
 */
let heroFallbackStarted = false;
async function heroFallbackInit() {
  if (heroFallbackStarted) return;
  const auEls = document.querySelectorAll('.js-hero-au');
  const milestones = document.getElementById('milestones');
  const needsRender = [...auEls].some((el) => !el.textContent.trim() || el.textContent.trim() === '—') ||
    (milestones && milestones.hidden);
  if (!needsRender) return;
  heroFallbackStarted = true;
  try {
    if (typeof VOYAGER_DATA === 'undefined' || !VOYAGER_DATA.voyager1 || !VOYAGER_DATA.voyager2) {
      const root = document.documentElement.getAttribute('data-site-root') || './';
      const [v1, v2] = await Promise.all([
        fetch(root + 'data/voyager1.json', { cache: 'no-cache' }).then((r) => r.json()),
        fetch(root + 'data/voyager2.json', { cache: 'no-cache' }).then((r) => r.json())
      ]);
      if (typeof VOYAGER_DATA !== 'undefined') {
        VOYAGER_DATA.voyager1 = VOYAGER_DATA.voyager1 || v1;
        VOYAGER_DATA.voyager2 = VOYAGER_DATA.voyager2 || v2;
      } else {
        window.VOYAGER_DATA = { voyager1: v1, voyager2: v2 };
      }
    }
    renderHeroAll();
    setInterval(() => { if (!document.hidden) renderHeroSummary(); }, 1000);
  } catch (err) {
    console.warn('Hero fallback render failed:', err);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(heroFallbackInit, 3000);
  });
}
