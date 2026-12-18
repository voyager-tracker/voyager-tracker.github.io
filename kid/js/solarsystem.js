/**
 * solarsystem.js — schematic 2D/3D solar-system visualization.
 * Educational schematic (not a precision ephemeris).
 */
const PLANETS = [
  { name_en: 'Earth', name_zh: '地球', name_es: 'Tierra', name_ja: '地球', au: 1 },
  { name_en: 'Jupiter', name_zh: '木星', name_es: 'Júpiter', name_ja: '木星', au: 5.2 },
  { name_en: 'Saturn', name_zh: '土星', name_es: 'Saturno', name_ja: '土星', au: 9.5 },
  { name_en: 'Uranus', name_zh: '天王星', name_es: 'Urano', name_ja: '天王星', au: 19.2 },
  { name_en: 'Neptune', name_zh: '海王星', name_es: 'Neptuno', name_ja: '海王星', au: 30.1 }
];
const HELIOPAUSE_AU = 120;
const PLANET_ANGLE_DEG = -15;
const V1_ANGLE_DEG = -55;
const V2_ANGLE_DEG = 55;
const CANVAS_MONO_FONT = 'Consolas, "SFMono-Regular", ui-monospace, monospace';

let solarState = { view: '2d', scaleMode: 'log', rotY: 0, rotX: 18 };
const SOLAR_ROT_X_MIN = -10, SOLAR_ROT_X_MAX = 60;

function ssRadius(au, canvasMax, mode) {
  if (mode === 'log') {
    const maxLog = Math.log10(HELIOPAUSE_AU * 1.6 + 1);
    return (Math.log10(au + 1) / maxLog) * canvasMax;
  }
  const maxAU = HELIOPAUSE_AU * 1.6;
  return Math.min(canvasMax, (au / maxAU) * canvasMax);
}

function polar(cx, cy, r, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function drawSolarSystem() {
  const canvas = document.getElementById('solar-canvas');
  if (!canvas || !VOYAGER_DATA.voyager1) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.parentElement.clientWidth || 320;
  const cssH = Math.max(320, Math.min(560, cssW * 0.62));
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const cx = cssW / 2, cy = cssH / 2;
  const maxR = Math.max(20, Math.min(cssW, cssH) / 2 - 30);
  const lang = getLang();
  const v1 = VOYAGER_DATA.voyager1, v2 = VOYAGER_DATA.voyager2;
  const e1 = currentEstimate(v1), e2 = currentEstimate(v2);

  ctx.strokeStyle = 'rgba(120,170,220,0.28)';
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, ssRadius(HELIOPAUSE_AU, maxR, solarState.scaleMode), 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(195,220,255,0.7)';
  ctx.font = `11px ${CANVAS_MONO_FONT}`;
  ctx.fillText(t('solar.legendHeliopause'), cx + ssRadius(HELIOPAUSE_AU, maxR, solarState.scaleMode) * 0.6, cy - 8);

  const sunPos = { x: cx, y: cy };
  const grad = ctx.createRadialGradient(sunPos.x, sunPos.y, 0, sunPos.x, sunPos.y, 14);
  grad.addColorStop(0, '#fff3c4');
  grad.addColorStop(1, '#ffb84f');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(sunPos.x, sunPos.y, 9, 0, Math.PI * 2);
  ctx.fill();

  // Planet labels alternate above/below their dot and are clamped inside
  // the canvas so the clustered inner-planet labels do not overlap.
  PLANETS.forEach((p, i) => {
    const r = ssRadius(p.au, maxR, solarState.scaleMode);
    const pos = polar(cx, cy, r, PLANET_ANGLE_DEG);
    ctx.fillStyle = '#8fb4e0';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(225,238,255,0.88)';
    ctx.font = `10px ${CANVAS_MONO_FONT}`;
    const label = p['name_' + lang] || p.name_en;
    const labelW = ctx.measureText(label).width;
    const lx = Math.max(4, Math.min(cssW - labelW - 4, pos.x + 6));
    const ly = i % 2 === 0 ? pos.y - 8 : pos.y + 16;
    ctx.fillText(label, lx, Math.max(12, Math.min(cssH - 4, ly)));
  });

  function drawVoyager(v, est, angle) {
    const r = ssRadius(est.sunAU ?? est.au, maxR, solarState.scaleMode);
    const pos = polar(cx, cy, r, angle);
    ctx.strokeStyle = v.color;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(sunPos.x, sunPos.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = v.color;
    ctx.font = `bold 11px ${CANVAS_MONO_FONT}`;
    const vLabel = v.name[lang] || v.name.en;
    const vLabelW = ctx.measureText(vLabel).width;
    // Flip the label to the left of the dot near the right edge.
    const vx = pos.x + 8 + vLabelW > cssW - 4 ? pos.x - vLabelW - 8 : pos.x + 8;
    ctx.fillText(vLabel, Math.max(4, vx), Math.max(12, Math.min(cssH - 4, pos.y + 4)));
    return pos;
  }
  drawVoyager(v1, e1, V1_ANGLE_DEG);
  drawVoyager(v2, e2, V2_ANGLE_DEG);
}

function applySolarViewTransform() {
  const wrap = document.getElementById('solar-canvas-wrap');
  if (!wrap) return;
  const isMobile = window.innerWidth < 768;
  if (solarState.view === '3d' && !isMobile) {
    wrap.style.transform = `perspective(900px) rotateX(${solarState.rotX}deg) rotateY(${solarState.rotY}deg)`;
  } else {
    wrap.style.transform = 'none';
  }
}

function initEyesEmbed() {
  const container = document.getElementById('eyes-embed');
  const btn = document.getElementById('eyes-embed-load');
  if (!container || !btn) return;
  btn.addEventListener('click', () => {
    const iframe = document.createElement('iframe');
    iframe.src = 'https://eyes.nasa.gov/apps/solar-system/';
    iframe.title = 'NASA Eyes on the Solar System';
    iframe.loading = 'lazy';
    iframe.allow = 'fullscreen';
    iframe.className = 'eyes-embed__iframe';
    container.replaceChildren(iframe);
  }, { once: true });
}

function initSolarSystemControls() {
  initEyesEmbed();
  const view2d = document.getElementById('solar-view-2d');
  const view3d = document.getElementById('solar-view-3d');
  const scaleReal = document.getElementById('solar-scale-real');
  const scaleLog = document.getElementById('solar-scale-log');
  const resetBtn = document.getElementById('solar-reset');
  const wrap = document.getElementById('solar-canvas-wrap');

  view2d?.addEventListener('click', () => {
    solarState.view = '2d';
    view2d.classList.add('active');
    view3d?.classList.remove('active');
    applySolarViewTransform();
  });
  view3d?.addEventListener('click', () => {
    if (window.innerWidth < 768) return;
    solarState.view = '3d';
    view3d.classList.add('active');
    view2d?.classList.remove('active');
    applySolarViewTransform();
  });
  scaleReal?.addEventListener('click', () => {
    solarState.scaleMode = 'real';
    scaleReal.classList.add('active');
    scaleLog?.classList.remove('active');
    drawSolarSystem();
  });
  scaleLog?.addEventListener('click', () => {
    solarState.scaleMode = 'log';
    scaleLog.classList.add('active');
    scaleReal?.classList.remove('active');
    drawSolarSystem();
  });
  resetBtn?.addEventListener('click', () => {
    solarState.rotY = 0;
    solarState.rotX = 18;
    applySolarViewTransform();
  });

  if (wrap) {
    let dragging = false, lastX = 0, lastY = 0;
    wrap.addEventListener('pointerdown', (e) => {
      if (solarState.view !== '3d') return;
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      wrap.classList.add('is-dragging');
      wrap.setPointerCapture?.(e.pointerId);
    });
    window.addEventListener('pointerup', () => { dragging = false; wrap.classList.remove('is-dragging'); });
    window.addEventListener('pointercancel', () => { dragging = false; wrap.classList.remove('is-dragging'); });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      solarState.rotY += (e.clientX - lastX) * 0.3;
      solarState.rotX = Math.min(SOLAR_ROT_X_MAX, Math.max(SOLAR_ROT_X_MIN, solarState.rotX - (e.clientY - lastY) * 0.3));
      lastX = e.clientX;
      lastY = e.clientY;
      applySolarViewTransform();
    });

    const KEY_STEP_DEG = 8;
    wrap.addEventListener('keydown', (e) => {
      if (solarState.view !== '3d') return;
      let handled = true;
      if (e.key === 'ArrowLeft') solarState.rotY -= KEY_STEP_DEG;
      else if (e.key === 'ArrowRight') solarState.rotY += KEY_STEP_DEG;
      else if (e.key === 'ArrowUp') solarState.rotX = Math.min(SOLAR_ROT_X_MAX, solarState.rotX + KEY_STEP_DEG);
      else if (e.key === 'ArrowDown') solarState.rotX = Math.max(SOLAR_ROT_X_MIN, solarState.rotX - KEY_STEP_DEG);
      else handled = false;
      if (handled) {
        e.preventDefault();
        applySolarViewTransform();
      }
    });
  }
  window.addEventListener('resize', () => { drawSolarSystem(); applySolarViewTransform(); });
}

document.addEventListener('langchange', drawSolarSystem);
