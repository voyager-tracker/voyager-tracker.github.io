const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LIGHT_DAY_AU, dateWhenSunDistanceReachesAU, dateWhenEarthDistanceReachesAU,
  signalDelayGrowthSecPerDay, flightDays
} = require('../js/astronomy.js');

const V1_BASELINE = {
  date: '2026-12-18',
  distanceFromEarthKm: 25951254540,
  distanceFromEarthAU: 173.473,
  distanceFromSunAU: 172.678
};

test('LIGHT_DAY_AU is about 173.145 AU', () => {
  assert.ok(Math.abs(LIGHT_DAY_AU - 173.145) < 0.01);
});

test('Voyager 1 reaches one light-day from the Sun around Feb 2027', () => {
  const date = dateWhenSunDistanceReachesAU(V1_BASELINE, 3.561, LIGHT_DAY_AU);
  assert.ok(date instanceof Date);
  // (173.145 - 172.678) / 3.561 yr ≈ 48 days after 2026-12-18.
  assert.equal(date.toISOString().slice(0, 10), '2027-02-03');
});

test('next integer AU from Earth projects from the baseline', () => {
  const date = dateWhenEarthDistanceReachesAU(V1_BASELINE, 3.561, 174);
  // (174 - 173.473) / 3.561 yr ≈ 54 days after 2026-12-18.
  assert.equal(date.toISOString().slice(0, 10), '2027-02-10');
});

test('milestone date helpers reject missing data instead of guessing', () => {
  assert.equal(dateWhenSunDistanceReachesAU({ date: '2026-12-18' }, 3.561, 175), null);
  assert.equal(dateWhenSunDistanceReachesAU(V1_BASELINE, 0, 175), null);
  assert.equal(dateWhenEarthDistanceReachesAU({}, 3.561, 175), null);
});

test('signal delay growth per day matches escape rate / c', () => {
  // Voyager 1: 3.561 AU/yr -> ~4.9 s/day; Voyager 2: 3.174 -> ~4.3 s/day.
  assert.ok(Math.abs(signalDelayGrowthSecPerDay(3.561) - 4.87) < 0.05);
  assert.ok(Math.abs(signalDelayGrowthSecPerDay(3.174) - 4.34) < 0.05);
});

test('flightDays counts whole days since launch', () => {
  assert.equal(flightDays('1977-09-05', new Date('1977-09-06T00:00:00Z')), 1);
  // Voyager 1 on 2026-12-19: 49 years + ~105 days.
  const days = flightDays('1977-09-05', new Date('2026-12-19T00:00:00Z'));
  assert.ok(days > 17900 && days < 18050, `unexpected flight days ${days}`);
});
