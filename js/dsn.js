/**
 * dsn.js — live Deep Space Network contact status from NASA/JPL's public
 * DSN Now feed (https://eyes.nasa.gov/dsn/data/dsn.xml, CORS-enabled).
 *
 * Feed shape (verified against the live feed and published excerpts):
 *   <dsn>
 *     <timestamp>1797620022000</timestamp>
 *     <station name="gdscc" friendlyName="Goldstone" .../>
 *     <dish name="DSS14" azimuthAngle=".." elevationAngle=".." ...>
 *       <downSignal signalType="data" dataRate="160.003662"
 *                   frequency="8420622476.87" power="-154.80"
 *                   spacecraft="VGR1" spacecraftId="31"/>
 *       <upSignal signalType="none" ... spacecraft="" .../>
 *       <target name="VGR1" id="31" uplegRange="-1.0"
 *               downlegRange="-1.0" rtlt="-1.0"/>
 *     </dish>
 *     ...
 *   </dsn>
 * Stations and their dishes are siblings: dishes belong to the most
 * recent <station> element. signalType "none" means no active signal;
 * rtlt / ranges of -1 mean "not reported". Power is dBm received for a
 * downlink and kW transmitted for an uplink (per DSN Now conventions).
 *
 * The parser is pure string processing (no DOMParser) so it can be unit
 * tested in Node with fixture XML.
 */
const DSN_FEED_URL = 'https://eyes.nasa.gov/dsn/data/dsn.xml';
const DSN_SPACECRAFT = { VGR1: 'voyager1', VGR2: 'voyager2' };

function dsnAttrs(tagText) {
  const attrs = {};
  const re = /([\w-]+)="([^"]*)"/g;
  let m;
  while ((m = re.exec(tagText)) !== null) attrs[m[1]] = m[2];
  return attrs;
}

function dsnNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Radio band letter from a frequency in Hz (DSN S / X / Ka bands). */
function dsnBand(frequencyHz) {
  if (!frequencyHz || frequencyHz <= 0) return null;
  const ghz = frequencyHz / 1e9;
  if (ghz >= 1 && ghz < 4) return 'S';
  if (ghz >= 4 && ghz < 12) return 'X';
  if (ghz >= 12 && ghz < 40) return 'Ka';
  return null;
}

function parseDsnSignal(attrs) {
  if (!attrs || !attrs.signalType || attrs.signalType === 'none') return null;
  const frequencyHz = dsnNumber(attrs.frequency);
  return {
    signalType: attrs.signalType,
    dataRateBps: dsnNumber(attrs.dataRate),
    frequencyHz,
    band: dsnBand(frequencyHz),
    power: dsnNumber(attrs.power),
    spacecraft: attrs.spacecraft || ''
  };
}

/**
 * Parse the DSN Now XML into Voyager contacts.
 * @returns {{ timestamp: number|null,
 *             contacts: { voyager1: object[], voyager2: object[] } }}
 * Each contact: { dish, station, stationCode, up, down,
 *                 rtltSeconds, downlegRangeKm, uplegRangeKm }
 * up/down are null when that direction has no active signal.
 */
function parseDsnXml(xml) {
  const result = { timestamp: null, contacts: { voyager1: [], voyager2: [] } };
  if (typeof xml !== 'string' || !xml.includes('<dsn')) return result;

  const tsMatch = xml.match(/<timestamp>(\d+)<\/timestamp>/);
  if (tsMatch) result.timestamp = Number(tsMatch[1]);

  let station = null;
  const tokenRe = /<station\b[^>]*\/>|<dish\b[^>]*>[\s\S]*?<\/dish>/g;
  let token;
  while ((token = tokenRe.exec(xml)) !== null) {
    const text = token[0];
    if (text.startsWith('<station')) {
      const a = dsnAttrs(text);
      station = { code: a.name || '', name: a.friendlyName || a.name || '' };
      continue;
    }
    const dishAttrs = dsnAttrs(text.slice(0, text.indexOf('>') + 1));
    const child = (name) => {
      const m = text.match(new RegExp(`<${name}\\b[^>]*/>`));
      return m ? dsnAttrs(m[0]) : null;
    };
    const up = parseDsnSignal(child('upSignal'));
    const down = parseDsnSignal(child('downSignal'));
    const target = child('target');

    const codes = new Set();
    if (target && DSN_SPACECRAFT[target.name]) codes.add(target.name);
    [up, down].forEach((s) => {
      if (s && DSN_SPACECRAFT[s.spacecraft]) codes.add(s.spacecraft);
    });
    if (!codes.size) continue;

    const rtlt = target ? dsnNumber(target.rtlt) : null;
    const downleg = target ? dsnNumber(target.downlegRange) : null;
    const upleg = target ? dsnNumber(target.uplegRange) : null;
    const contact = {
      dish: dishAttrs.name || '',
      station: station ? station.name : '',
      stationCode: station ? station.code : '',
      up,
      down,
      rtltSeconds: rtlt !== null && rtlt > 0 ? rtlt : null,
      downlegRangeKm: downleg !== null && downleg > 0 ? downleg : null,
      uplegRangeKm: upleg !== null && upleg > 0 ? upleg : null
    };
    codes.forEach((code) => result.contacts[DSN_SPACECRAFT[code]].push(contact));
  }
  return result;
}

/* ---------- Browser rendering (no-op in Node / kid edition) ---------- */

let dsnLastResult = null;
let dsnLastError = false;
let dsnTimerStarted = false;

function formatDsnRate(bps) {
  if (bps === null || bps === undefined) return '—';
  if (bps >= 1e6) return (bps / 1e6).toFixed(2) + ' Mbps';
  if (bps >= 1e3) return (bps / 1e3).toFixed(2) + ' kbps';
  return bps.toFixed(bps < 10 ? 1 : 0) + ' bps';
}

function formatDsnDuration(totalSeconds, lang) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.round((totalSeconds % 3600) / 60);
  if (lang === 'zh') return `${h} 小時 ${m} 分`;
  if (lang === 'es') return `${h} h ${m} min`;
  if (lang === 'ja') return `${h} 時間 ${m} 分`;
  return `${h}h ${m}m`;
}

function renderDsnLive() {
  const container = document.getElementById('dsn-live');
  if (!container) return;
  const lang = getLang();

  if (dsnLastError && !dsnLastResult) {
    container.innerHTML = `<p class="dsn-live__status">${t('dsn.liveUnavailable')}</p>`;
    return;
  }
  if (!dsnLastResult) {
    container.innerHTML = `<p class="dsn-live__status">${t('dsn.liveLoading')}</p>`;
    return;
  }

  const cards = ['voyager1', 'voyager2'].map((id) => {
    const v = VOYAGER_DATA[id];
    const name = v ? pickLang(v.name, lang) : id;
    const contacts = dsnLastResult.contacts[id] || [];
    let body;
    if (!contacts.length) {
      body = `<p class="dsn-live__none">${t('dsn.noContact')}</p>`;
    } else {
      body = contacts.map((c) => {
        const rows = [];
        const dishLabel = c.dish.replace(/^DSS/, 'DSS-');
        rows.push(`<div class="stat"><dt>${t('dsn.antenna')}</dt><dd>${dishLabel} · ${c.station}</dd></div>`);
        if (c.down) {
          const band = c.down.band ? ` · ${c.down.band}-${t('dsn.band')}` : '';
          rows.push(`<div class="stat"><dt>${t('dsn.downlink')}</dt><dd>${formatDsnRate(c.down.dataRateBps)}${band}</dd></div>`);
          if (c.down.power !== null) {
            rows.push(`<div class="stat"><dt>${t('dsn.powerReceived')}</dt><dd>${c.down.power.toFixed(1)} dBm</dd></div>`);
          }
        }
        if (c.up) {
          const band = c.up.band ? ` · ${c.up.band}-${t('dsn.band')}` : '';
          rows.push(`<div class="stat"><dt>${t('dsn.uplink')}</dt><dd>${formatDsnRate(c.up.dataRateBps)}${band}</dd></div>`);
          if (c.up.power !== null && c.up.power > 0) {
            rows.push(`<div class="stat"><dt>${t('dsn.powerTransmitted')}</dt><dd>${c.up.power} kW</dd></div>`);
          }
        }
        if (!c.down && !c.up) {
          rows.push(`<div class="stat"><dt>${t('dsn.signal')}</dt><dd>${t('dsn.noSignal')}</dd></div>`);
        }
        if (c.rtltSeconds !== null) {
          rows.push(`<div class="stat"><dt>${t('dsn.rtlt')}</dt><dd>${formatDsnDuration(c.rtltSeconds, lang)}</dd></div>`);
        }
        return `<dl class="tracker-card__stats dsn-live__stats">${rows.join('')}</dl>`;
      }).join('');
    }
    const accent = v && v.color ? ` style="--accent:${v.color}"` : '';
    return `<article class="dsn-live-card"${accent}><h3>${name}</h3>${body}</article>`;
  }).join('');

  let updated = '';
  if (dsnLastResult.timestamp) {
    const time = new Date(dsnLastResult.timestamp).toLocaleTimeString(localeCode(lang));
    updated = `<p class="dsn-live__updated">${t('dsn.liveUpdated')}: ${time}</p>`;
  }
  container.innerHTML = `<div class="dsn-live-grid">${cards}</div>${updated}`;
}

async function refreshDsnLive() {
  try {
    const res = await fetch(DSN_FEED_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    dsnLastResult = parseDsnXml(await res.text());
    dsnLastError = false;
  } catch (err) {
    // Keep showing the last good data; only flag an error state when we
    // have never received any.
    console.warn('DSN live feed unavailable:', err);
    dsnLastError = true;
  }
  renderDsnLive();
}

function initDsnLive() {
  if (!document.getElementById('dsn-live')) return;
  renderDsnLive();
  refreshDsnLive();
  if (!dsnTimerStarted) {
    dsnTimerStarted = true;
    setInterval(() => { if (!document.hidden) refreshDsnLive(); }, 60000);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('langchange', renderDsnLive);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseDsnXml, dsnBand, formatDsnRate, DSN_FEED_URL };
}

/**
 * Self-init safety net (same rationale as hero.js): if bootstrap never
 * called initDsnLive() — stale cached app.js, or an earlier render threw —
 * start anyway when the container is still empty.
 */
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
      const container = document.getElementById('dsn-live');
      if (container && !container.innerHTML.trim()) initDsnLive();
    }, 3000);
  });
}
