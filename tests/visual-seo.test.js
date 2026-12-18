const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MAIN = ['index.html', 'zh/index.html', 'es/index.html', 'ja/index.html'];
const KID = ['kid/index.html', 'kid/zh/index.html', 'kid/es/index.html', 'kid/ja/index.html'];
const LANGS = ['en', 'zh', 'es', 'ja'];

test('all eight index.html files use one consistent cache-busting version', () => {
  const versions = new Set();
  for (const file of [...MAIN, ...KID]) {
    const html = read(file);
    const found = [...html.matchAll(/\?v=([0-9a-z]+)/g)].map((m) => m[1]);
    assert.ok(found.length >= 10, `${file} should version its css/js links`);
    found.forEach((v) => versions.add(v));
  }
  assert.equal(versions.size, 1, `expected one version, got ${[...versions]}`);
  assert.notEqual([...versions][0], '20261219b', 'version must be bumped from the previous batch');
});

test('main pages self-host fonts, uPlot and own OG images (no NASA hotlink, no Google Fonts)', () => {
  MAIN.forEach((file, i) => {
    const html = read(file);
    assert.match(html, new RegExp(`og:image" content="https://voyager-tracker\\.github\\.io/images/og/og-${LANGS[i]}\\.png"`), file);
    assert.match(html, /og:image:width" content="1200"/, file);
    assert.match(html, /og:image:height" content="630"/, file);
    assert.match(html, /twitter:card" content="summary_large_image"/, file);
    assert.match(html, /twitter:image:alt"/, file);
    assert.ok(!html.includes('images-assets.nasa.gov/image/PIA26353'), `${file} still hotlinks NASA OG image`);
    assert.ok(!html.includes('fonts.googleapis.com'), `${file} loads Google Fonts`);
    assert.match(html, /space-grotesk-latin-700-normal\.woff2" as="font"/, file);
    assert.match(html, /vendor\/uPlot\.iife\.min\.js/, file);
    assert.match(html, /js\/chart\.js/, file);
    assert.match(html, /id="distance-chart"/, file);
    assert.match(html, /adsbygoogle/, `${file} main edition must keep AdSense`);
    assert.ok(fs.existsSync(path.join(ROOT, 'images/og', `og-${LANGS[i]}.png`)), `og-${LANGS[i]}.png exists`);
  });
});

test('kid pages: no ads, no share buttons, no external links, own OG images', () => {
  KID.forEach((file, i) => {
    const html = read(file);
    assert.ok(!html.includes('adsbygoogle'), `${file} must not contain AdSense`);
    assert.ok(!html.includes('share-btn') && !html.includes('share-row'), `${file} must not contain share buttons`);
    assert.ok(!html.includes('fonts.googleapis.com'), `${file} loads Google Fonts`);
    assert.ok(!html.includes('eyes.nasa.gov'), `${file} links to NASA Eyes`);
    assert.match(html, new RegExp(`og:image" content="https://voyager-tracker\\.github\\.io/kid/images/og/og-${LANGS[i]}\\.png"`), file);
    assert.match(html, /baloo-2-latin-700-normal\.woff2" as="font"/, file);
    assert.match(html, /mascot-btn/, file);
    assert.match(html, /kid-distance-ladder/, file);
    assert.ok(fs.existsSync(path.join(ROOT, 'kid/images/og', `og-${LANGS[i]}.png`)), `kid og-${LANGS[i]}.png exists`);
    const external = [...html.matchAll(/<a [^>]*href="(https?:\/\/[^"]+)"/g)]
      .map((m) => m[1])
      .filter((u) => !u.startsWith('https://voyager-tracker.github.io'));
    assert.deepEqual(external, [], `${file} has external links: ${external}`);
  });
});

test('kid JS renders no external links', () => {
  for (const file of ['kid/js/content.js', 'kid/js/tracker.js', 'kid/js/gallery.js']) {
    const js = read(file);
    assert.ok(!js.includes("target = '_blank'") && !js.includes('target="_blank"'),
      `${file} opens external links`);
  }
});

test('chart series builder projects baseline + escape rate', () => {
  const { distanceSeriesAU, buildChartData } = require('../js/chart.js');
  const s = distanceSeriesAU(173.473, '2026-12-18', 3.561, 1980, 2035);
  assert.equal(s.years[0], 1980);
  assert.equal(s.years[s.years.length - 1], 2035);
  assert.ok(s.values.every((v) => v >= 0));
  for (let i = 1; i < s.values.length; i++) assert.ok(s.values[i] > s.values[i - 1]);
  const at2027 = s.values[s.years.indexOf(2027)];
  assert.ok(at2027 > 173 && at2027 < 178, `2027 estimate ${at2027}`);
  const data = buildChartData(
    { baseline: { distanceFromEarthAU: 173.473, date: '2026-12-18' }, escapeRateAUyr: 3.561 },
    { baseline: { distanceFromEarthAU: 145.462, date: '2026-12-18' }, escapeRateAUyr: 3.174 }
  );
  assert.equal(data.length, 3);
  assert.equal(data[0].length, data[1].length);
  assert.ok(data[1][data[1].length - 1] > data[2][data[2].length - 1], 'V1 stays ahead of V2');
});

test('third-party licenses are documented and bundled', () => {
  const doc = read('THIRD-PARTY.md');
  for (const name of ['Space Grotesk', 'IBM Plex Mono', 'Baloo 2', 'uPlot', 'Lucide', 'Open Props']) {
    assert.ok(doc.includes(name), `THIRD-PARTY.md mentions ${name}`);
  }
  for (const f of ['fonts/LICENSE-SpaceGrotesk.txt', 'fonts/LICENSE-IBMPlexMono.txt',
                   'kid/fonts/LICENSE-Baloo2.txt', 'vendor/LICENSE-uPlot.txt',
                   'vendor/uPlot.iife.min.js', 'vendor/uPlot.min.css']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} exists`);
  }
});
