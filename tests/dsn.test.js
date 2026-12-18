const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDsnXml, dsnBand, formatDsnRate } = require('../js/dsn.js');

// Fixture modelled on the real DSN Now feed structure (station/dish
// siblings, upSignal/downSignal/target children, -1 = not reported).
const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<dsn>
<timestamp>1797620022000</timestamp>
<station name="gdscc" friendlyName="Goldstone" timeUTC="1797620022000" timeZoneOffset="-28800000"/>
<dish name="DSS14" azimuthAngle="126.62" elevationAngle="56.17" windSpeed="27.16" isMSPA="false" isArray="false" isDDOR="false" created="2026-12-19T02:00:00.000Z" updated="2026-12-19T02:00:05.000Z">
<downSignal signalType="data" signalTypeDebug="IN LOCK" dataRate="160.003662" frequency="8420622476.875628" power="-154.800247" spacecraft="VGR1" spacecraftId="31"/>
<upSignal signalType="none" signalTypeDebug="none" power="0" frequency="none" dataRate="0" spacecraft="" spacecraftId=""/>
<target name="VGR1" id="31" uplegRange="-1.0" downlegRange="25951254540.0" rtlt="173160.0"/>
</dish>
<dish name="DSS25" azimuthAngle="10" elevationAngle="20" windSpeed="5" isMSPA="false" isArray="false" isDDOR="false">
<downSignal signalType="data" dataRate="2000000" frequency="32000000000" power="-120.5" spacecraft="MRO" spacecraftId="74"/>
<upSignal signalType="none" power="0" frequency="none" dataRate="0" spacecraft="" spacecraftId=""/>
<target name="MRO" id="74" uplegRange="-1.0" downlegRange="-1.0" rtlt="-1.0"/>
</dish>
<station name="cdscc" friendlyName="Canberra" timeUTC="1797620022000" timeZoneOffset="39600000"/>
<dish name="DSS43" azimuthAngle="200" elevationAngle="40" windSpeed="8" isMSPA="false" isArray="false" isDDOR="false">
<downSignal signalType="carrier" dataRate="40" frequency="8415000000" power="-160.1" spacecraft="VGR2" spacecraftId="32"/>
<upSignal signalType="data" dataRate="1000" frequency="7185000000" power="20" spacecraft="VGR2" spacecraftId="32"/>
<target name="VGR2" id="32" uplegRange="-1.0" downlegRange="-1.0" rtlt="-1.0"/>
</dish>
<station name="mdscc" friendlyName="Madrid" timeUTC="1797620022000" timeZoneOffset="3600000"/>
<dish name="DSS63" azimuthAngle="90" elevationAngle="30" windSpeed="3" isMSPA="false" isArray="false" isDDOR="false">
<downSignal signalType="none" power="0" frequency="none" dataRate="0" spacecraft="" spacecraftId=""/>
<upSignal signalType="none" power="0" frequency="none" dataRate="0" spacecraft="" spacecraftId=""/>
<target name="none" id="0" uplegRange="-1.0" downlegRange="-1.0" rtlt="-1.0"/>
</dish>
</dsn>`;

test('parseDsnXml extracts Voyager contacts with dish, station and signals', () => {
  const { timestamp, contacts } = parseDsnXml(FIXTURE);
  assert.equal(timestamp, 1797620022000);

  assert.equal(contacts.voyager1.length, 1);
  const v1 = contacts.voyager1[0];
  assert.equal(v1.dish, 'DSS14');
  assert.equal(v1.station, 'Goldstone');
  assert.equal(v1.down.signalType, 'data');
  assert.ok(Math.abs(v1.down.dataRateBps - 160.003662) < 1e-6);
  assert.equal(v1.down.band, 'X');
  assert.ok(Math.abs(v1.down.power - -154.800247) < 1e-6);
  assert.equal(v1.up, null); // signalType "none"
  assert.equal(v1.rtltSeconds, 173160);
  assert.equal(v1.downlegRangeKm, 25951254540);
  assert.equal(v1.uplegRangeKm, null); // -1 means not reported

  assert.equal(contacts.voyager2.length, 1);
  const v2 = contacts.voyager2[0];
  assert.equal(v2.dish, 'DSS43');
  assert.equal(v2.station, 'Canberra');
  assert.equal(v2.down.signalType, 'carrier');
  assert.equal(v2.up.dataRateBps, 1000);
  assert.equal(v2.up.power, 20);
  assert.equal(v2.rtltSeconds, null);
});

test('parseDsnXml: no Voyager contact yields empty lists, garbage is safe', () => {
  const idle = parseDsnXml('<dsn><timestamp>1</timestamp><station name="gdscc" friendlyName="Goldstone"/></dsn>');
  assert.deepEqual(idle.contacts, { voyager1: [], voyager2: [] });
  assert.deepEqual(parseDsnXml('not xml').contacts, { voyager1: [], voyager2: [] });
  assert.deepEqual(parseDsnXml('').contacts, { voyager1: [], voyager2: [] });
  assert.deepEqual(parseDsnXml(null).contacts, { voyager1: [], voyager2: [] });
});

test('dsnBand classifies S/X/Ka by frequency', () => {
  assert.equal(dsnBand(2.3e9), 'S');
  assert.equal(dsnBand(8.42e9), 'X');
  assert.equal(dsnBand(32e9), 'Ka');
  assert.equal(dsnBand(0), null);
  assert.equal(dsnBand(null), null);
});

test('formatDsnRate picks bps/kbps/Mbps', () => {
  assert.equal(formatDsnRate(160), '160 bps');
  assert.equal(formatDsnRate(40), '40 bps');
  assert.equal(formatDsnRate(2000), '2.00 kbps');
  assert.equal(formatDsnRate(2e6), '2.00 Mbps');
  assert.equal(formatDsnRate(null), '—');
});
