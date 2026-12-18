/**
 * timeline.js — dual-track mission timeline (Voyager 1 / Voyager 2).
 * Uses keyboard-accessible buttons and sequential h3 headings.
 */
const TIMELINE_START_YEAR = 1977;
const TIMELINE_END_YEAR = 2027;

function timelinePercent(year) {
  return ((year - TIMELINE_START_YEAR) / (TIMELINE_END_YEAR - TIMELINE_START_YEAR)) * 100;
}

function renderTimelineTrack(containerId, v) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const lang = getLang();
  const events = [...(v.trajectory || [])];

  const heading = document.createElement('h3');
  heading.style.setProperty('--accent', v.color);
  heading.textContent = v.name[lang] || v.name.en;

  const track = document.createElement('div');
  track.className = 'timeline-track';
  track.style.setProperty('--accent', v.color);

  const line = document.createElement('div');
  line.className = 'timeline-line';
  line.setAttribute('aria-hidden', 'true');
  track.appendChild(line);

  events.forEach((e, idx) => {
    const label = e['label_' + lang] || e.label_en || '';
    const item = document.createElement('div');
    item.className = 'timeline-event';
    item.style.left = `${timelinePercent(e.year)}%`;

    const dotBtn = document.createElement('button');
    dotBtn.type = 'button';
    dotBtn.className = 'timeline-dot';
    dotBtn.setAttribute('aria-label', `${e.year}: ${label}`);
    dotBtn.setAttribute('aria-expanded', 'false');
    dotBtn.addEventListener('click', () => {
      const open = item.classList.toggle('open');
      dotBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // Year label is always visible (alternating above/below the line so
    // the clustered early flybys stay readable); the full event label
    // remains in the tooltip on hover/focus/click.
    const year = document.createElement('span');
    year.className = 'timeline-year ' +
      (idx % 2 === 0 ? 'timeline-year--above' : 'timeline-year--below');
    year.textContent = e.year;
    year.setAttribute('aria-hidden', 'true');

    const tip = document.createElement('div');
    tip.className = 'timeline-tooltip';
    const strong = document.createElement('strong');
    strong.textContent = `${e.year} `;
    const span = document.createElement('span');
    span.textContent = label;
    tip.append(strong, span);

    item.append(dotBtn, year, tip);
    track.appendChild(item);
  });

  // "Today" marker at the current end of the track.
  const now = new Date();
  const yearStart = Date.UTC(now.getUTCFullYear(), 0, 1);
  const yearFrac = now.getUTCFullYear() +
    (now.getTime() - yearStart) / (DAYS_PER_YEAR * MS_PER_DAY);
  const todayItem = document.createElement('div');
  todayItem.className = 'timeline-event timeline-event--today';
  todayItem.style.left = `${Math.min(100, timelinePercent(yearFrac))}%`;
  const todayDot = document.createElement('span');
  todayDot.className = 'timeline-dot';
  todayDot.setAttribute('aria-hidden', 'true');
  const todayYear = document.createElement('span');
  todayYear.className = 'timeline-year timeline-year--below';
  todayYear.textContent = t('timeline.today');
  todayItem.append(todayDot, todayYear);
  track.appendChild(todayItem);

  container.replaceChildren(heading, track);
}

function renderTimeline() {
  if (!VOYAGER_DATA.voyager1) return;
  renderTimelineTrack('timeline-v1', VOYAGER_DATA.voyager1);
  renderTimelineTrack('timeline-v2', VOYAGER_DATA.voyager2);
}

document.addEventListener('langchange', renderTimeline);
