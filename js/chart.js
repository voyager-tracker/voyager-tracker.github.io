/**
 * chart.js — distance-over-time chart (uPlot, MIT, self-hosted in vendor/).
 * Series are linear estimates: baseline distance from Earth (AU) plus the
 * heliocentric escape rate projected backward/forward. They are labelled
 * as estimates in the UI; early flyby years are not modelled.
 */
(function () {
  'use strict';

  var CHART_START_YEAR = 1980;
  var CHART_END_YEAR = 2035;

  function distanceSeriesAU(baselineAU, baselineDateISO, escapeRateAUyr, startYear, endYear) {
    var baseYear = new Date(baselineDateISO + 'T00:00:00Z').getUTCFullYear() +
      (new Date(baselineDateISO + 'T00:00:00Z').getUTCMonth()) / 12;
    var years = [];
    var values = [];
    for (var y = startYear; y <= endYear; y += 1) {
      years.push(y);
      values.push(Math.max(0, baselineAU + escapeRateAUyr * (y - baseYear)));
    }
    return { years: years, values: values };
  }

  function buildChartData(v1, v2) {
    var s1 = distanceSeriesAU(v1.baseline.distanceFromEarthAU, v1.baseline.date, v1.escapeRateAUyr, CHART_START_YEAR, CHART_END_YEAR);
    var s2 = distanceSeriesAU(v2.baseline.distanceFromEarthAU, v2.baseline.date, v2.escapeRateAUyr, CHART_START_YEAR, CHART_END_YEAR);
    return [s1.years, s1.values, s2.values];
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { distanceSeriesAU: distanceSeriesAU, buildChartData: buildChartData };
  }
  if (typeof document === 'undefined') return;

  var chart = null;

  function lang() {
    return typeof getLang === 'function' ? getLang() : (window.SITE_LANG || 'en');
  }
  function tr(key, fallback) {
    return typeof t === 'function' ? t(key) : fallback;
  }

  function renderDistanceChart() {
    var el = document.getElementById('distance-chart');
    if (!el || typeof uPlot === 'undefined') return false;
    if (typeof VOYAGER_DATA === 'undefined' || !VOYAGER_DATA.voyager1 || !VOYAGER_DATA.voyager2) return false;
    var v1 = VOYAGER_DATA.voyager1;
    var v2 = VOYAGER_DATA.voyager2;
    var l = lang();
    var width = Math.min(el.clientWidth || 720, 980);
    var opts = {
      width: width,
      height: Math.max(260, Math.min(420, width * 0.46)),
      title: '',
      legend: { show: true },
      cursor: { drag: { x: false, y: false } },
      scales: { x: { time: false } },
      axes: [
        {
          stroke: '#8fa3c0',
          grid: { stroke: 'rgba(140,180,230,0.12)' },
          ticks: { stroke: 'rgba(140,180,230,0.25)' },
          font: '11px "IBM Plex Mono", monospace',
          values: function (u, vals) { return vals.map(function (v) { return String(Math.round(v)); }); }
        },
        {
          label: tr('chart.axisY', 'Distance from Earth (AU)'),
          labelFont: '12px "Space Grotesk", sans-serif',
          stroke: '#8fa3c0',
          grid: { stroke: 'rgba(140,180,230,0.12)' },
          ticks: { stroke: 'rgba(140,180,230,0.25)' },
          font: '11px "IBM Plex Mono", monospace'
        }
      ],
      series: [
        { label: tr('chart.axisX', 'Year') },
        {
          label: (v1.name && (v1.name[l] || v1.name.en)) || 'Voyager 1',
          stroke: '#4fd1ff', width: 2.5,
          points: { show: false },
          value: function (u, val) { return val == null ? '—' : val.toFixed(1) + ' AU'; }
        },
        {
          label: (v2.name && (v2.name[l] || v2.name.en)) || 'Voyager 2',
          stroke: '#ffb84f', width: 2.5,
          points: { show: false },
          value: function (u, val) { return val == null ? '—' : val.toFixed(1) + ' AU'; }
        }
      ]
    };
    if (chart) chart.destroy();
    el.replaceChildren();
    chart = new uPlot(opts, buildChartData(v1, v2), el);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', tr('chart.aria', 'Line chart of Voyager 1 and Voyager 2 estimated distance from Earth in AU, 1980 to 2035'));
    return true;
  }

  function initDistanceChart() {
    if (renderDistanceChart()) return;
    var tries = 0;
    var poll = setInterval(function () {
      tries += 1;
      if (renderDistanceChart() || tries > 40) clearInterval(poll);
    }, 250);
  }

  document.addEventListener('langchange', renderDistanceChart);
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderDistanceChart, 200);
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDistanceChart);
  } else {
    initDistanceChart();
  }
})();
