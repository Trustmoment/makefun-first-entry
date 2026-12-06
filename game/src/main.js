const VIEW_W = 1280;
const VIEW_H = 720;
const WORLD_W = 2400;
const WORLD_H = 1600;
const GOAL_CHARTS = 4;
const SCAN_RANGE = 190;
const SCAN_TIME = 2.3;

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 7;

function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(seed);
const stars = Array.from({ length: 260 }, () => ({
  x: rand() * WORLD_W,
  y: rand() * WORLD_H,
  r: 0.7 + rand() * 1.9,
  a: 0.35 + rand() * 0.65,
  hue: rand() > 0.82 ? '#ffe9a8' : '#dbeafe',
}));

const SITE_DEFS = [
  { name: 'Aurel', kind: 'amber planet', x: 430, y: 360, r: 54, color: '#f59e0b', ring: '#fde68a', find: 'Aurel: glass dunes ring a warm shallow sea.' },
  { name: 'Brine', kind: 'ocean world', x: 980, y: 300, r: 62, color: '#38bdf8', ring: '#bae6fd', find: 'Brine: bright currents braid around a calm equator.' },
  { name: 'Cinder', kind: 'volcanic moon', x: 1540, y: 470, r: 46, color: '#fb7185', ring: '#fecdd3', find: 'Cinder: black vents breathe slow ribbons of ash.' },
  { name: 'Dusk', kind: 'ringed giant', x: 1880, y: 980, r: 78, color: '#a78bfa', ring: '#ddd6fe', find: 'Dusk: a violet giant wears three pale rings.' },
  { name: 'Echo', kind: 'derelict beacon', x: 720, y: 1120, r: 34, color: '#34d399', ring: '#a7f3d0', find: 'Echo: an old beacon repeats one soft chime.' },
  { name: 'Fable', kind: 'ice garden', x: 1320, y: 1240, r: 56, color: '#e0f2fe', ring: '#ffffff', find: 'Fable: ice flowers open under a thin blue dawn.' },
];

let state;
let audioCtx = null;

function makeShards() {
  return Array.from({ length: 18 }, (_, i) => ({
    id: i,
    x: 140 + rand() * (WORLD_W - 280),
    y: 140 + rand() * (WORLD_H - 280),
    taken: false,
    spin: rand() * Math.PI * 2,
  }));
}

function makeAsteroids() {
  return Array.from({ length: 22 }, (_, i) => ({
    id: i,
    x: 120 + rand() * (WORLD_W - 240),
    y: 120 + rand() * (WORLD_H - 240),
    vx: -26 + rand() * 52,
    vy: -22 + rand() * 44,
    r: 16 + rand() * 24,
    rot: rand() * Math.PI * 2,
    vr: -0.7 + rand() * 1.4,
    seed: rand() * 1000,
  }));
}

function reset(screen = 'title') {
  state = {
    screen,
    time: 0,
    ship: { x: 300, y: 820, vx: 0, vy: 0, angle: -0.35, invuln: 0 },
    camera: { x: 0, y: 0 },
    fuel: 100,
    hull: 100,
    samples: 0,
    charts: 0,
    sites: SITE_DEFS.map((s) => ({ ...s, charted: false, scan: 0 })),
    shards: makeShards(),
    asteroids: makeAsteroids(),
    particles: [],
    log: ['Survey opened. Chart four sites to complete the sector.'],
    waypoint: null,
    scanning: null,
    message: 'Reach a glowing site and hold Space to scan.',
    best: Number.parseInt(localStorage.getItem('starlight-cartographer-best') ?? '0', 10) || 0,
  };
  updateCamera(1);
}

function announce(text) {
  statusEl.textContent = text;
}

function beep(freq, dur = 0.08, type = 'sine', gain = 0.035) {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(gain, audioCtx.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    osc.connect(amp).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch {
    // Sound is decorative; the game remains fully playable without it.
  }
}

function addLog(text) {
  state.log.unshift(text);
  state.log = state.log.slice(0, 7);
  announce(text);
}

function burst(x, y, color, n = 16) {
  for (let i = 0; i < n; i += 1) {
    const a = rand() * Math.PI * 2;
    const sp = 35 + rand() * 130;
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.7 + rand() * 0.5, color });
  }
}

const keys = new Set();
const mouse = { x: VIEW_W / 2, y: VIEW_H / 2, down: false };

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyP' && state.screen === 'play') state.screen = 'pause';
  else if (e.code === 'KeyP' && state.screen === 'pause') state.screen = 'play';
  if (e.code === 'KeyR' && (state.screen === 'win' || state.screen === 'lose')) reset('play');
  if ((e.code === 'Space' || e.code === 'Enter') && state.screen === 'title') startSurvey();
});

window.addEventListener('keyup', (e) => keys.delete(e.code));

function canvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * VIEW_W,
    y: ((e.clientY - rect.top) / rect.height) * VIEW_H,
  };
}

canvas.addEventListener('pointermove', (e) => {
  const p = canvasPoint(e);
  mouse.x = p.x;
  mouse.y = p.y;
});

canvas.addEventListener('pointerdown', (e) => {
  const p = canvasPoint(e);
  mouse.x = p.x;
  mouse.y = p.y;
  mouse.down = true;
  if (state.screen === 'title') {
    startSurvey();
    return;
  }
  if (state.screen === 'win' || state.screen === 'lose') {
    reset('play');
    return;
  }
  state.waypoint = { x: state.camera.x + p.x, y: state.camera.y + p.y };
  state.message = 'Waypoint set. Follow the gold marker.';
  beep(520, 0.05, 'triangle', 0.02);
});

window.addEventListener('pointerup', () => {
  mouse.down = false;
});

function startSurvey() {
  reset('play');
  announce('Survey started. Chart four sites.');
  beep(660, 0.09, 'triangle', 0.03);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function updateCamera(snap = 0.12) {
  const tx = clamp(state.ship.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  const ty = clamp(state.ship.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
  state.camera.x += (tx - state.camera.x) * snap;
  state.camera.y += (ty - state.camera.y) * snap;
}

function nearestSite() {
  let best = null;
  let bestD = Infinity;
  for (const site of state.sites) {
    if (site.charted) continue;
    const d = dist(state.ship, site);
    if (d < bestD) {
      bestD = d;
      best = site;
    }
  }
  return { site: best, distance: bestD };
}

function completeScan(site) {
  site.charted = true;
  site.scan = 1;
  state.charts += 1;
  state.samples += 2 + Math.floor(rand() * 3);
  state.scanning = null;
  addLog(site.find);
  state.message = `${site.name} charted. ${state.charts} of ${GOAL_CHARTS} sites complete.`;
  burst(site.x, site.y, site.color, 26);
  beep(880, 0.14, 'sine', 0.045);
  if (state.charts >= GOAL_CHARTS) {
    state.screen = 'win';
    const score = Math.round(state.samples * 100 + state.fuel * 4 + state.hull * 3);
    if (score > state.best) {
      state.best = score;
      try { localStorage.setItem('starlight-cartographer-best', String(score)); } catch {}
    }
    addLog('Sector chart complete. The route home is drawn in gold.');
  }
}

function step(dt) {
  state.time += dt;
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const a of state.asteroids) {
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    a.rot += a.vr * dt;
    if (a.x < a.r || a.x > WORLD_W - a.r) a.vx *= -1;
    if (a.y < a.r || a.y > WORLD_H - a.r) a.vy *= -1;
    a.x = clamp(a.x, a.r, WORLD_W - a.r);
    a.y = clamp(a.y, a.r, WORLD_H - a.r);
  }
  if (state.screen !== 'play') {
    updateCamera(0.05);
    return;
  }

  const ship = state.ship;
  let ax = 0;
  let ay = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ax -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ax += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) ay -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) ay += 1;
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const thrust = boost ? 330 : 215;
  if (ax || ay) {
    const len = Math.hypot(ax, ay);
    ship.vx += (ax / len) * thrust * dt;
    ship.vy += (ay / len) * thrust * dt;
    ship.angle = Math.atan2(ay, ax);
    state.fuel -= dt * (boost ? 3.4 : 1.7);
    if (rand() > 0.45) {
      state.particles.push({ x: ship.x - Math.cos(ship.angle) * 18, y: ship.y - Math.sin(ship.angle) * 18, vx: -ship.vx * 0.15, vy: -ship.vy * 0.15, life: 0.35, color: boost ? '#fbbf24' : '#7dd3fc' });
    }
  }
  ship.vx *= Math.pow(0.42, dt);
  ship.vy *= Math.pow(0.42, dt);
  ship.x = clamp(ship.x + ship.vx * dt, 24, WORLD_W - 24);
  ship.y = clamp(ship.y + ship.vy * dt, 24, WORLD_H - 24);
  ship.invuln = Math.max(0, ship.invuln - dt);
  state.fuel -= dt * 0.32;

  for (const shard of state.shards) {
    shard.spin += dt * 2;
    if (!shard.taken && dist(ship, shard) < 34) {
      shard.taken = true;
      state.fuel = clamp(state.fuel + 18, 0, 100);
      state.message = 'Fuel shard collected. Tanks rise.';
      burst(shard.x, shard.y, '#fde68a', 12);
      beep(740, 0.07, 'triangle', 0.03);
    }
  }

  for (const a of state.asteroids) {
    if (ship.invuln <= 0 && dist(ship, a) < a.r + 17) {
      state.hull -= 17;
      ship.invuln = 1.1;
      const push = Math.atan2(ship.y - a.y, ship.x - a.x);
      ship.vx += Math.cos(push) * 170;
      ship.vy += Math.sin(push) * 170;
      state.message = 'Asteroid strike. Hull plating groans.';
      burst(ship.x, ship.y, '#fb7185', 18);
      beep(150, 0.16, 'sawtooth', 0.04);
    }
  }

  const near = nearestSite();
  const wantScan = keys.has('Space') || keys.has('KeyE') || mouse.down;
  if (near.site && near.distance < SCAN_RANGE && wantScan) {
    state.scanning = near.site;
    near.site.scan += dt / SCAN_TIME;
    state.fuel -= dt * 0.8;
    state.message = `Scanning ${near.site.name}... hold position.`;
    if (near.site.scan >= 1) completeScan(near.site);
  } else {
    if (state.scanning) state.scanning.scan = Math.max(0, state.scanning.scan - dt * 0.25);
    state.scanning = null;
    if (near.site) {
      state.message = near.distance < SCAN_RANGE
        ? `${near.site.name} is in range. Hold Space to scan.`
        : `Nearest site: ${near.site.name}, ${Math.round(near.distance)} km away.`;
    }
  }

  if (state.fuel <= 0 || state.hull <= 0) {
    state.fuel = Math.max(0, state.fuel);
    state.hull = Math.max(0, state.hull);
    state.screen = 'lose';
    addLog(state.fuel <= 0 ? 'The tanks ran dry before the chart was finished.' : 'The hull could not take another strike.');
    beep(110, 0.3, 'sawtooth', 0.04);
  }
  updateCamera(0.1);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(str, x, y, size = 16, color = '#e5e7eb', align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function wrapText(str, x, y, maxWidth, lineHeight, size, color) {
  ctx.font = `500 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  const words = str.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = word;
      yy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, yy);
  return yy + lineHeight;
}

function drawBar(x, y, w, label, value, color) {
  text(label, x, y, 13, '#cbd5e1', 'left', 700);
  roundRect(x + 58, y - 7, w, 14, 7);
  ctx.fillStyle = 'rgba(15,23,42,.82)';
  ctx.fill();
  roundRect(x + 58, y - 7, (w * clamp(value, 0, 100)) / 100, 14, 7);
  ctx.fillStyle = color;
  ctx.fill();
  text(`${Math.round(value)}`, x + 66 + w, y, 13, '#f8fafc', 'left', 700);
}

function drawShip(x, y, angle, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(-14, -12);
  ctx.lineTo(-7, 0);
  ctx.lineTo(-14, 12);
  ctx.closePath();
  ctx.fillStyle = state.ship.invuln > 0 && Math.floor(state.time * 14) % 2 ? '#fda4af' : '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(5, 0, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#0ea5e9';
  ctx.fill();
  ctx.restore();
}

function drawSite(site, sx, sy) {
  const pulse = 1 + Math.sin(state.time * 2 + site.x * 0.01) * 0.04;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.beginPath();
  ctx.arc(0, 0, site.r * 1.55 * pulse, 0, Math.PI * 2);
  ctx.strokeStyle = site.charted ? 'rgba(52,211,153,.75)' : 'rgba(125,211,252,.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.stroke();
  ctx.setLineDash([]);
  const grad = ctx.createRadialGradient(-site.r * 0.35, -site.r * 0.35, 4, 0, 0, site.r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.28, site.color);
  grad.addColorStop(1, '#111827');
  ctx.beginPath();
  ctx.arc(0, 0, site.r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = site.ring;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, site.r * 0.18, site.r * 1.35, site.r * 0.28, -0.25, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,.45)';
  ctx.stroke();
  if (site.scan > 0 && !site.charted) {
    ctx.beginPath();
    ctx.arc(0, 0, site.r + 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * site.scan);
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.restore();
  text(site.name, sx, sy - site.r - 24, 17, site.charted ? '#86efac' : '#f8fafc', 'center', 800);
  text(site.charted ? 'charted' : site.kind, sx, sy + site.r + 22, 12, '#cbd5e1', 'center', 600);
}

function drawWorld() {
  const cam = state.camera;
  const bg = ctx.createLinearGradient(0, 0, VIEW_W, VIEW_H);
  bg.addColorStop(0, '#050816');
  bg.addColorStop(0.55, '#0b1026');
  bg.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  for (const [x, y, r, color] of [[330, 180, 260, 'rgba(56,189,248,.16)'], [880, 520, 330, 'rgba(167,139,250,.15)'], [640, 260, 220, 'rgba(245,158,11,.10)']]) {
    const g = ctx.createRadialGradient(x - cam.x * 0.08, y - cam.y * 0.08, 10, x - cam.x * 0.08, y - cam.y * 0.08, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  ctx.strokeStyle = 'rgba(148,163,184,.12)';
  ctx.lineWidth = 1;
  for (let x = -((cam.x * 0.5) % 120); x < VIEW_W; x += 120) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, VIEW_H); ctx.stroke();
  }
  for (let y = -((cam.y * 0.5) % 120); y < VIEW_H; y += 120) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(VIEW_W, y); ctx.stroke();
  }

  for (const s of stars) {
    const x = s.x - cam.x * 0.72;
    const y = s.y - cam.y * 0.72;
    if (x < -5 || y < -5 || x > VIEW_W + 5 || y > VIEW_H + 5) continue;
    ctx.globalAlpha = s.a;
    ctx.fillStyle = s.hue;
    ctx.beginPath(); ctx.arc(x, y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (state.waypoint) {
    const x = state.waypoint.x - cam.x;
    const y = state.waypoint.y - cam.y;
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 14 + Math.sin(state.time * 5) * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 22, y); ctx.lineTo(x + 22, y); ctx.moveTo(x, y - 22); ctx.lineTo(x, y + 22); ctx.stroke();
  }

  for (const shard of state.shards) {
    if (shard.taken) continue;
    const x = shard.x - cam.x;
    const y = shard.y - cam.y;
    if (x < -30 || y < -30 || x > VIEW_W + 30 || y > VIEW_H + 30) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(shard.spin);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 0); ctx.lineTo(0, 12); ctx.lineTo(-8, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  for (const site of state.sites) {
    const x = site.x - cam.x;
    const y = site.y - cam.y;
    if (x > -180 && y > -180 && x < VIEW_W + 180 && y < VIEW_H + 180) drawSite(site, x, y);
  }

  for (const a of state.asteroids) {
    const x = a.x - cam.x;
    const y = a.y - cam.y;
    if (x < -60 || y < -60 || x > VIEW_W + 60 || y > VIEW_H + 60) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a.rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2;
      const rr = a.r * (0.72 + ((Math.sin(a.seed + i * 2.7) + 1) / 2) * 0.38);
      const px = Math.cos(ang) * rr;
      const py = Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();
    ctx.restore();
  }

  for (const p of state.particles) {
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x - cam.x, p.y - cam.y, 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (state.scanning) {
    ctx.strokeStyle = 'rgba(253,230,138,.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(state.ship.x - cam.x, state.ship.y - cam.y);
    ctx.lineTo(state.scanning.x - cam.x, state.scanning.y - cam.y);
    ctx.stroke();
  }
  drawShip(state.ship.x - cam.x, state.ship.y - cam.y, state.ship.angle, 1.05);
}

function drawHud() {
  roundRect(18, 16, 610, 86, 18);
  ctx.fillStyle = 'rgba(2,6,23,.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125,211,252,.35)';
  ctx.stroke();
  drawBar(34, 42, 150, 'Fuel', state.fuel, '#f59e0b');
  drawBar(34, 72, 150, 'Hull', state.hull, '#38bdf8');
  text(`Samples ${state.samples}`, 300, 42, 17, '#fde68a', 'left', 800);
  text(`Charts ${state.charts}/${GOAL_CHARTS}`, 300, 72, 17, '#86efac', 'left', 800);
  text(state.message, 452, 57, 14, '#e5e7eb', 'left', 600);

  roundRect(902, 16, 360, 300, 18);
  ctx.fillStyle = 'rgba(2,6,23,.74)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(167,139,250,.38)';
  ctx.stroke();
  text('Expedition log', 926, 44, 19, '#f8fafc', 'left', 800);
  let y = 76;
  for (const entry of state.log.slice(0, 6)) {
    y = wrapText(entry, 926, y, 312, 18, 13.5, '#dbeafe') + 7;
    if (y > 300) break;
  }

  roundRect(18, 548, 190, 150, 16);
  ctx.fillStyle = 'rgba(2,6,23,.68)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,.35)';
  ctx.stroke();
  text('Sector map', 34, 572, 13, '#cbd5e1', 'left', 800);
  for (const site of state.sites) {
    const x = 34 + (site.x / WORLD_W) * 158;
    const y = 590 + (site.y / WORLD_H) * 92;
    ctx.fillStyle = site.charted ? '#34d399' : site.color;
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  }
  const sx = 34 + (state.ship.x / WORLD_W) * 158;
  const sy = 590 + (state.ship.y / WORLD_H) * 92;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, Math.PI * 2); ctx.fill();
  text('WASD thrust · Space scan · Shift boost', 640, 692, 14, 'rgba(226,232,240,.86)', 'center', 600);
}

function drawOverlay() {
  if (state.screen === 'play') return;
  ctx.fillStyle = state.screen === 'title' ? 'rgba(2,6,23,.34)' : 'rgba(2,6,23,.58)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = state.screen === 'title' ? 560 : 520;
  const x = state.screen === 'title' ? 70 : (VIEW_W - w) / 2;
  const y = state.screen === 'title' ? 150 : 190;
  roundRect(x, y, w, state.screen === 'title' ? 330 : 260, 26);
  ctx.fillStyle = 'rgba(2,6,23,.84)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125,211,252,.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (state.screen === 'title') {
    text('Starlight Cartographer', x + 36, y + 54, 40, '#f8fafc', 'left', 900);
    wrapText('Chart four planets and derelict sites. Gather fuel, read the log, and bring the sector home.', x + 36, y + 104, w - 72, 24, 17, '#dbeafe');
    text('WASD / arrows — thrust', x + 36, y + 176, 17, '#e5e7eb');
    text('Space / E — scan a nearby site', x + 36, y + 206, 17, '#e5e7eb');
    text('Mouse — set a waypoint · Shift — boost', x + 36, y + 236, 17, '#e5e7eb');
    text('Press Space or click to begin', x + 36, y + 286, 19, '#fde68a', 'left', 800);
  } else if (state.screen === 'pause') {
    text('Paused', VIEW_W / 2, y + 86, 38, '#f8fafc', 'center', 900);
    text('Press P to return to the survey.', VIEW_W / 2, y + 136, 18, '#dbeafe', 'center', 600);
  } else {
    const won = state.screen === 'win';
    text(won ? 'Sector chart complete' : 'Survey ended', VIEW_W / 2, y + 70, 36, won ? '#86efac' : '#fda4af', 'center', 900);
    text(`Charts ${state.charts}/${GOAL_CHARTS} · Samples ${state.samples} · Fuel ${Math.round(state.fuel)} · Hull ${Math.round(state.hull)}`, VIEW_W / 2, y + 122, 17, '#e5e7eb', 'center', 700);
    text('Press R or click to fly again.', VIEW_W / 2, y + 168, 17, '#fde68a', 'center', 700);
  }
}

function draw() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(canvas.width / VIEW_W, 0, 0, canvas.height / VIEW_H, 0, 0);
  drawWorld();
  drawHud();
  drawOverlay();
}

function stageShot(name) {
  reset(name === 'cover' ? 'title' : 'play');
  if (name === 'cover') {
    state.ship.x = 560;
    state.ship.y = 620;
    state.ship.angle = -0.5;
    state.waypoint = { x: 980, y: 300 };
    state.log = ['Survey opened. Chart four sites to complete the sector.', 'Aurel glows amber beyond the first dust lane.'];
  } else if (name === 'survey') {
    const brine = state.sites[1];
    state.ship.x = brine.x - 118;
    state.ship.y = brine.y + 86;
    state.ship.angle = -0.65;
    state.sites[0].charted = true;
    state.sites[0].scan = 1;
    brine.scan = 0.58;
    state.scanning = brine;
    state.charts = 1;
    state.samples = 3;
    state.fuel = 76;
    state.hull = 92;
    state.log = ['Aurel: glass dunes ring a warm shallow sea.', 'Survey opened. Chart four sites to complete the sector.'];
    state.message = 'Scanning Brine... hold position.';
  } else if (name === 'log') {
    const echo = state.sites[4];
    state.ship.x = echo.x + 96;
    state.ship.y = echo.y - 72;
    state.ship.angle = 2.6;
    for (const i of [0, 1, 2]) {
      state.sites[i].charted = true;
      state.sites[i].scan = 1;
    }
    echo.scan = 0.34;
    state.scanning = echo;
    state.charts = 3;
    state.samples = 11;
    state.fuel = 58;
    state.hull = 82;
    state.log = ['Cinder: black vents breathe slow ribbons of ash.', 'Brine: bright currents braid around a calm equator.', 'Aurel: glass dunes ring a warm shallow sea.', 'Survey opened. Chart four sites to complete the sector.'];
    state.message = 'Scanning Echo... one site remains.';
  } else if (name === 'complete') {
    state.screen = 'win';
    state.ship.x = 1420;
    state.ship.y = 1080;
    state.ship.angle = -0.2;
    for (const i of [0, 1, 2, 4]) {
      state.sites[i].charted = true;
      state.sites[i].scan = 1;
    }
    state.charts = 4;
    state.samples = 14;
    state.fuel = 47;
    state.hull = 79;
    state.log = ['Sector chart complete. The route home is drawn in gold.', 'Echo: an old beacon repeats one soft chime.', 'Cinder: black vents breathe slow ribbons of ash.', 'Brine: bright currents braid around a calm equator.'];
    state.message = 'Sector chart complete.';
  }
  state.camera.x = clamp(state.ship.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  state.camera.y = clamp(state.ship.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
  let paints = 0;
  function paint() {
    draw();
    paints += 1;
    if (paints < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

reset('title');
announce('Starlight Cartographer. Press Space or click to begin.');

if (shotName) {
  stageShot(shotName);
} else {
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    step(dt);
    draw();
  }
  requestAnimationFrame(frame);
}
