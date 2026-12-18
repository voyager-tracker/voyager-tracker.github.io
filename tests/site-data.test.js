const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const LANGS = ['en', 'zh', 'es', 'ja'];
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('escaping.json holds five spacecraft with sane Horizons values', () => {
  const data = readJson('data/escaping.json');
  assert.match(data.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(data.spacecraft.length, 5);
  const ids = data.spacecraft.map((c) => c.id).sort();
  assert.deepEqual(ids, ['newhorizons', 'pioneer10', 'pioneer11', 'voyager1', 'voyager2']);
  for (const craft of data.spacecraft) {
    for (const lang of LANGS) assert.ok(craft.name[lang], `${craft.id} name.${lang}`);
    assert.ok(craft.distanceFromSunAU > 30 && craft.distanceFromSunAU < 250, craft.id);
    assert.ok(craft.oneWaySignalHours > 0, craft.id);
    assert.ok(['active', 'lost'].includes(craft.status), craft.id);
    if (craft.status === 'lost') assert.ok(Number.isInteger(craft.lastContactYear), craft.id);
  }
  const byId = Object.fromEntries(data.spacecraft.map((c) => [c.id, c]));
  assert.equal(byId.pioneer10.lastContactYear, 2003);
  assert.equal(byId.pioneer11.lastContactYear, 1995);
  assert.ok(byId.voyager1.distanceFromSunAU > byId.voyager2.distanceFromSunAU);
});

test('voyager skyPosition blocks are complete and constellation is translated', () => {
  const dicts = Object.fromEntries(LANGS.map((l) => [l, readJson(`js/i18n/${l}.json`)]));
  for (const file of ['data/voyager1.json', 'data/voyager2.json']) {
    const sky = readJson(file).skyPosition;
    assert.ok(sky, `${file} skyPosition`);
    assert.ok(sky.raDeg >= 0 && sky.raDeg < 360, file);
    assert.ok(sky.decDeg >= -90 && sky.decDeg <= 90, file);
    assert.ok(sky.eclipticLonDeg >= 0 && sky.eclipticLonDeg < 360, file);
    assert.ok(Math.abs(sky.eclipticLatDeg) <= 90, file);
    for (const field of ['radialVelocityEarthKmS', 'speedEarthKmS', 'speedSunKmS']) {
      assert.equal(typeof sky[field], 'number', `${file} ${field}`);
    }
    if (sky.constellation) {
      for (const lang of LANGS) {
        assert.ok(dicts[lang][`constellation.${sky.constellation}`],
          `${lang} missing constellation.${sky.constellation}`);
      }
    }
  }
});

test('all four index.html share the new sections and cache-busting version', () => {
  const pages = ['index.html', 'zh/index.html', 'es/index.html', 'ja/index.html'];
  const markers = ['id="dsn-live"', 'id="escaping-table-body"', 'id="embed-snippet"',
    'id="recommended"', 'data-i18n="faq.q5"', 'milestone-v1-sun-lightday',
    'js/dsn.js?v=', 'css/style.css?v='];
  const versions = new Set();
  for (const page of pages) {
    const html = readText(page);
    for (const marker of markers) assert.ok(html.includes(marker), `${page} missing ${marker}`);
    for (const m of html.matchAll(/\.(?:css|js)\?v=([\w]+)/g)) versions.add(m[1]);
    // FAQ JSON-LD must match the visible i18n text verbatim.
    const lang = page === 'index.html' ? 'en' : page.split('/')[0];
    const dict = readJson(`js/i18n/${lang}.json`);
    assert.ok(html.includes(JSON.stringify(dict['faq.q5'])), `${page} FAQ JSON-LD q5`);
    assert.ok(html.includes(JSON.stringify(dict['faq.a5'])), `${page} FAQ JSON-LD a5`);
  }
  assert.equal(versions.size, 1, `mixed asset versions: ${[...versions]}`);
});

test('kid edition assets are cache-busted with the same version', () => {
  const main = readText('index.html').match(/css\/style\.css\?v=([\w]+)/)[1];
  for (const page of ['kid/index.html', 'kid/zh/index.html', 'kid/es/index.html', 'kid/ja/index.html']) {
    const html = readText(page);
    assert.ok(html.includes(`css/style.css?v=${main}`), page);
    assert.ok(html.includes(`js/app.js?v=${main}`), page);
  }
});

test('embed.html is noindex and self-contained', () => {
  const html = readText('embed.html');
  assert.ok(html.includes('name="robots" content="noindex'));
  assert.ok(!/<script[^>]+src=/.test(html), 'embed must not load external scripts');
  assert.ok(!/<link[^>]+stylesheet/.test(html), 'embed must not load external CSS');
  assert.ok(html.includes('data/voyager1.json'));
});

test('sources.json credits Horizons, DSN Now and Voyager Stories', () => {
  const urls = readJson('data/sources.json').official.map((s) => s.url);
  assert.ok(urls.some((u) => u.includes('ssd.jpl.nasa.gov/horizons')));
  assert.ok(urls.some((u) => u.includes('dsn-now')));
  assert.ok(urls.some((u) => u.includes('voyager-stories')));
});
