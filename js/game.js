import * as THREE from 'three';

/* ============================================================
   Echo Location Turn
   Turn-based hex tactics. Kairo the sonar bat chains moths
   for score multipliers. Scene + HUD match game_design.png.
   ============================================================ */

const TAU = Math.PI * 2;
const HEX = 1.18;
const HP_MAX = 100;
const SONAR_MAX = 100;
const CRYSTAL_MAX = 5;
const MOVE_RANGE = 2;
const DASH_RANGE = 4;

const COL = {
  cyan: 0x00e5ff,
  cyanHot: 0x7af6ff,
  cyanDeep: 0x00b4d4,
  magenta: 0xe040e8,
  pink: 0xff48c8,
  orange: 0xff9a28,
  green: 0x40ff62,
  navy: 0x061018,
  floor: 0x071422,
  hexFill: 0x0a1c2e,
  hexEdge: 0x00d0e8,
  purple: 0xb060ff,
};

const ABIL = {
  ping:    { id: 'ping',    name: 'Ping Scan',        cost: 12, range: 5, dmg: 0,  ap: 1 },
  dash:    { id: 'dash',    name: 'Sonar Dash',       cost: 18, range: 4, dmg: 0,  ap: 1 },
  screech: { id: 'screech', name: 'Screech Blast',    cost: 22, range: 3, dmg: 18, ap: 1 },
  pulse:   { id: 'pulse',   name: 'Resonance Pulse',  cost: 30, range: 2, dmg: 12, ap: 1 },
  end:     { id: 'end',     name: 'End Turn',         cost: 0,  range: 0, dmg: 0,  ap: 0 },
};

const HEX_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

const keys = Object.create(null);
const pointer = { x: 0, y: 0, ndcX: 0, ndcY: 0, down: false };

let renderer, scene, camera, clock;
let audioCtx = null;
let muted = false;
let ready = false;
let fpsAvg = 60;

const T = {};
const hexMap = new Map();
const units = [];
const props = [];
const fx = [];
const beams = [];
const particles = [];
const floaters = [];
const sonarRings = [];

let player = null;
let hexGroup = null;
let ringGroup = null;
let beamGroup = null;
let hoverHex = null;
let selectedHex = null;
let worldRoot = null;

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tmp3 = new THREE.Vector3();
const lookTarget = new THREE.Vector3(0, 0, 0.6);

const state = {
  mode: 'menu',
  t: 0,
  hp: 68,
  sonar: 95,
  score: 52840,
  combo: 78,
  mult: 4.2,
  crystals: 4,
  lv: 14,
  ap: 2,
  turn: 'player',
  turnN: 12,
  selected: 'screech',
  kills: 0,
  bestChain: 4,
  wave: 1,
  over: false,
  victory: false,
  busy: 0,
  pingT: 0,
};

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(a, b) { return a + Math.random() * (b - a); }
function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
function $(id) { return document.getElementById(id); }
function setTxt(id, v) { const el = $(id); if (el) el.textContent = v; }
function fmt(n) { return Math.floor(n).toLocaleString('en-US'); }
function hexKey(q, r) { return `${q},${r}`; }
function hexDist(a, b) {
  return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
}
function hexToWorld(q, r, out = tmp) {
  const x = HEX * Math.sqrt(3) * (q + r / 2);
  const z = HEX * 1.5 * r;
  return out.set(x, 0, z);
}
function worldToHex(x, z) {
  const q = (Math.sqrt(3) / 3 * x - 1 / 3 * z) / HEX;
  const r = (2 / 3 * z) / HEX;
  return hexRound(q, r);
}
function hexRound(qf, rf) {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  let s = Math.round(sf);
  const qd = Math.abs(q - qf);
  const rd = Math.abs(r - rf);
  const sd = Math.abs(s - sf);
  if (qd > rd && qd > sd) q = -r - s;
  else if (rd > sd) r = -q - s;
  return { q, r };
}
function neighbors(q, r) {
  return HEX_DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr }));
}

/* ---------------- audio ---------------- */
function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function beep(freq, dur, type = 'sine', gain = 0.07, slide = 0) {
  if (muted || !audioCtx) return;
  const t0 = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(audioCtx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}
function sfx(kind) {
  ensureAudio();
  if (kind === 'ping') { beep(880, 0.18, 'sine', 0.05, -400); beep(1320, 0.28, 'sine', 0.03, -700); }
  else if (kind === 'dash') { beep(240, 0.16, 'triangle', 0.06, 600); }
  else if (kind === 'screech') { beep(420, 0.22, 'sawtooth', 0.05, 900); beep(980, 0.18, 'square', 0.03); }
  else if (kind === 'pulse') { beep(180, 0.3, 'sine', 0.07, 200); beep(360, 0.35, 'sine', 0.04); }
  else if (kind === 'chain') { beep(640, 0.12, 'sine', 0.06, 400); beep(960, 0.16, 'triangle', 0.05); }
  else if (kind === 'hit') { beep(140, 0.1, 'square', 0.05); }
  else if (kind === 'crystal') { beep(740, 0.12, 'sine', 0.05); beep(1180, 0.18, 'sine', 0.04); }
  else if (kind === 'turn') { beep(320, 0.1, 'triangle', 0.04); }
  else if (kind === 'ui') { beep(520, 0.06, 'sine', 0.03); }
  else if (kind === 'die') { beep(200, 0.28, 'sawtooth', 0.05, -160); }
  else if (kind === 'win') { beep(523, 0.15, 'sine', 0.05); beep(659, 0.2, 'sine', 0.05); beep(784, 0.35, 'sine', 0.06); }
  else if (kind === 'lose') { beep(160, 0.5, 'sawtooth', 0.05, -80); }
}

/* ---------------- textures / sprites ---------------- */
function loadTex(loader, path) {
  return new Promise((resolve) => {
    loader.load(path, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      resolve(t);
    }, undefined, () => resolve(null));
  });
}

function glowCanvas(hex, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, hex);
  grd.addColorStop(0.35, hex + '99');
  grd.addColorStop(1, hex + '00');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function spriteMat(map, opts = {}) {
  return new THREE.SpriteMaterial({
    map: map || null,
    transparent: true,
    depthWrite: false,
    blending: opts.add ? THREE.AdditiveBlending : THREE.NormalBlending,
    opacity: opts.opacity ?? 1,
    color: map ? (opts.color ?? 0xffffff) : (opts.fallback ?? 0xffffff),
  });
}

function makeSprite(map, w, h, opts = {}) {
  const img = map && map.image;
  const aspect = img && img.width && img.height ? img.width / img.height : 1;
  const hh = h ?? w;
  const ww = opts.keepAspect ? hh * aspect : w;
  const s = new THREE.Sprite(spriteMat(map, opts));
  s.scale.set(ww, hh, 1);
  s.center.set(0.5, opts.anchorY ?? 0.5);
  return s;
}

function addFloater(kind, text, x, y, z, life = 0.95) {
  const el = document.createElement('div');
  el.className = 'floater ' + kind;
  if (kind === 'hpbar') {
    const i = document.createElement('i');
    el.appendChild(i);
  } else {
    el.textContent = text;
  }
  $('float-layer').appendChild(el);
  const f = { el, x, y, z, life, max: life, kind, vy: kind === 'hpbar' ? 0 : 1.35, text };
  floaters.push(f);
  return f;
}

function projectFloater(f) {
  tmp.set(f.x, f.y, f.z).project(camera);
  const nx = (tmp.x * 0.5 + 0.5) * innerWidth;
  const ny = (-tmp.y * 0.5 + 0.5) * innerHeight;
  f.el.style.left = nx + 'px';
  f.el.style.top = ny + 'px';
  if (tmp.z > 1) f.el.style.display = 'none';
  else f.el.style.display = '';
}

/* ---------------- hex grid ---------------- */
function hexShape(size) {
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const x = size * Math.cos(a);
    const y = size * Math.sin(a);
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

function buildGrid() {
  hexGroup = new THREE.Group();
  worldRoot.add(hexGroup);

  const fillGeo = new THREE.ShapeGeometry(hexShape(HEX * 0.92));
  fillGeo.rotateX(-Math.PI / 2);
  const edgePts = [];
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    edgePts.push(new THREE.Vector3(Math.cos(a) * HEX * 0.96, 0.02, Math.sin(a) * HEX * 0.96));
  }
  const edgeGeo = new THREE.BufferGeometry().setFromPoints(edgePts);

  const cells = [];
  for (let q = -6; q <= 6; q++) {
    for (let r = -5; r <= 6; r++) {
      const { x, z } = hexToWorld(q, r, tmp);
      const dist = Math.hypot(x, z);
      if (dist > 11.4) continue;
      // cave mouth: drop a few far-back tiles
      if (z < -8.6 && Math.abs(x) > 4) continue;
      cells.push({ q, r, x, z, dist });
    }
  }

  for (const c of cells) {
    const fillMat = new THREE.MeshStandardMaterial({
      color: COL.hexFill,
      emissive: 0x032030,
      roughness: 0.86,
      metalness: 0.12,
      transparent: true,
      opacity: 0.48,
    });
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.position.set(c.x, 0.015, c.z);
    fill.userData.hex = true;
    fill.userData.q = c.q;
    fill.userData.r = c.r;

    const edgeMat = new THREE.LineBasicMaterial({
      color: COL.hexEdge,
      transparent: true,
      opacity: 0.42,
    });
    const edge = new THREE.Line(edgeGeo, edgeMat);
    edge.position.set(c.x, 0.03, c.z);

    hexGroup.add(fill, edge);

    const blocked = c.dist > 10.2 && Math.random() < 0.35;
    hexMap.set(hexKey(c.q, c.r), {
      q: c.q, r: c.r, x: c.x, z: c.z,
      fill, edge, fillMat, edgeMat,
      blocked,
      walk: !blocked,
    });
  }
}

function tileAt(q, r) {
  return hexMap.get(hexKey(q, r));
}

function unitAt(q, r) {
  return units.find((u) => u.alive && u.q === q && u.r === r);
}

function clearHexStyles() {
  hexMap.forEach((h) => {
    h.fillMat.emissive.setHex(0x032030);
    h.fillMat.opacity = 0.48;
    h.edgeMat.color.setHex(COL.hexEdge);
    h.edgeMat.opacity = 0.38;
  });
}

function paintRanges() {
  clearHexStyles();
  if (!player || state.turn !== 'player' || state.busy > 0) {
    paintSelected();
    return;
  }
  const ab = ABIL[state.selected];
  if (state.selected === 'dash' || state.selected === 'ping' || !ab || ab.dmg === 0) {
    const range = state.selected === 'dash' ? DASH_RANGE : MOVE_RANGE;
    hexMap.forEach((h) => {
      if (!h.walk) return;
      const d = hexDist(player, h);
      if (d > 0 && d <= range && !unitAt(h.q, h.r)) {
        h.fillMat.emissive.setHex(0x044858);
        h.edgeMat.color.setHex(0x3af0ff);
        h.edgeMat.opacity = 0.7;
      }
    });
  }
  if (ab && ab.dmg > 0) {
    hexMap.forEach((h) => {
      const d = hexDist(player, h);
      const inR = state.selected === 'pulse' ? d <= ab.range : (d > 0 && d <= ab.range);
      if (inR) {
        h.fillMat.emissive.setHex(0x2a0840);
        h.edgeMat.color.setHex(0xc060ff);
        h.edgeMat.opacity = 0.55;
      }
    });
  }
  paintSelected();
  if (hoverHex) {
    const h = tileAt(hoverHex.q, hoverHex.r);
    if (h) {
      h.edgeMat.color.setHex(0xffffff);
      h.edgeMat.opacity = 0.95;
    }
  }
}

function paintSelected() {
  if (!player) return;
  const h = tileAt(player.q, player.r);
  if (!h) return;
  h.fillMat.emissive.setHex(0x0a6070);
  h.fillMat.opacity = 0.92;
  h.edgeMat.color.setHex(0x7af6ff);
  h.edgeMat.opacity = 1;
}

/* ---------------- scene dressing ---------------- */
function addBackdrop() {
  if (T.cave) {
    const mat = new THREE.MeshBasicMaterial({ map: T.cave, color: 0xc8d8e8, depthWrite: false });
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(48, 27), mat);
    bg.position.set(0, 7.4, -16.5);
    bg.renderOrder = -10;
    worldRoot.add(bg);
    const bg2 = new THREE.Mesh(new THREE.PlaneGeometry(28, 22), mat);
    bg2.position.set(-18, 6.2, -6);
    bg2.rotation.y = 0.85;
    bg2.renderOrder = -10;
    worldRoot.add(bg2);
    const bg3 = new THREE.Mesh(new THREE.PlaneGeometry(28, 22), mat);
    bg3.position.set(18, 6.2, -6);
    bg3.rotation.y = -0.85;
    bg3.renderOrder = -10;
    worldRoot.add(bg3);
  }

  // floor
  const floorGeo = new THREE.CircleGeometry(16, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x08141e,
    roughness: 0.95,
    metalness: 0.05,
    map: T.floor || null,
    emissive: 0x021018,
  });
  if (T.floor) {
    T.floor.wrapS = T.floor.wrapT = THREE.RepeatWrapping;
    T.floor.repeat.set(6, 6);
  }
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  worldRoot.add(floor);

  // rim rocks
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x0c1a28,
    roughness: 0.92,
    emissive: 0x041018,
  });
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU + rand(-0.1, 0.1);
    const rad = rand(12.4, 15.2);
    const h = rand(1.6, 4.8);
    const rock = new THREE.Mesh(new THREE.ConeGeometry(rand(0.8, 1.7), h, 6), rockMat);
    rock.position.set(Math.cos(a) * rad, h * 0.35, Math.sin(a) * rad);
    rock.rotation.y = rand(0, TAU);
    rock.rotation.z = rand(-0.15, 0.15);
    worldRoot.add(rock);
  }

  // hanging stalactites around the cavern rim only
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + rand(-0.08, 0.08);
    const rad = rand(11.6, 15.2);
    const h = rand(1.8, 4.2);
    const st = new THREE.Mesh(
      new THREE.ConeGeometry(rand(0.22, 0.5), h, 5),
      new THREE.MeshStandardMaterial({ color: 0x0a1826, roughness: 0.9, emissive: 0x051018 })
    );
    st.rotation.x = Math.PI;
    st.position.set(Math.cos(a) * rad, 8.6, Math.sin(a) * rad * 0.55 - 5.2);
    worldRoot.add(st);
  }
}

function scatterProps() {
  const mushMap = T.mushroom;
  const xtalMap = T.crystal;
  const placements = [
    { q: -4, r: 2, kind: 'mush', s: 1.8 },
    { q: -5, r: 1, kind: 'mush', s: 1.2 },
    { q: -4, r: 0, kind: 'mush', s: 2.2 },
    { q: -3, r: -2, kind: 'mush', s: 1.5 },
    { q: -5, r: 3, kind: 'mush', s: 1.1 },
    { q: -2, r: 4, kind: 'mush', s: 1.6 },
    { q: 5, r: 2, kind: 'mush', s: 1.4 },
    { q: 4, r: 3, kind: 'mush', s: 1.9 },
    { q: 6, r: 0, kind: 'mush', s: 1.3 },
    { q: 3, r: -4, kind: 'mush', s: 1.7 },
    { q: -1, r: -4, kind: 'mush', s: 1.4 },
    { q: 5, r: -3, kind: 'crystal', s: 1.5 },
    { q: 4, r: 4, kind: 'crystal', s: 1.3 },
    { q: -3, r: 3, kind: 'crystal', s: 1.1 },
    { q: 2, r: 5, kind: 'crystal', s: 1.6 },
    { q: -5, r: -1, kind: 'crystal', s: 1.2 },
  ];
  for (const p of placements) {
    const tile = tileAt(p.q, p.r);
    if (!tile) continue;
    const map = p.kind === 'mush' ? mushMap : xtalMap;
    const spr = makeSprite(map, p.s, p.s * (p.kind === 'mush' ? 1.45 : 1.25), {
      keepAspect: true,
      fallback: p.kind === 'mush' ? 0x00e5ff : 0x40c8ff,
      anchorY: 0.0,
    });
    spr.position.set(tile.x, 0.02, tile.z);
    worldRoot.add(spr);
    const glow = makeSprite(T.glowCyan, p.s * 1.4, p.s * 1.4, { add: true, opacity: 0.28, fallback: 0x00e5ff });
    glow.position.set(tile.x, 0.4, tile.z);
    worldRoot.add(glow);
    const light = new THREE.PointLight(p.kind === 'mush' ? 0x00c8e8 : 0x40a0ff, 0.55, 5.5);
    light.position.set(tile.x, 1.1, tile.z);
    worldRoot.add(light);
    props.push({ spr, glow, light, kind: p.kind, q: p.q, r: p.r });
    if (p.kind === 'mush' || p.kind === 'crystal') {
      // decorative — still walkable but slightly blocked visually at edges
    }
  }
}

function makeSonarRings() {
  ringGroup = new THREE.Group();
  worldRoot.add(ringGroup);
  const cols = [0x00e5ff, 0x20d0f0, 0x7080ff, 0xb060ff, 0xd050ff];
  for (let i = 0; i < 5; i++) {
    const r = 1.35 + i * 1.15;
    const geo = new THREE.RingGeometry(r - 0.025, r + 0.025, 72);
    const mat = new THREE.MeshBasicMaterial({
      color: cols[i],
      transparent: true,
      opacity: 0.55 - i * 0.06,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.06;
    ringGroup.add(m);
    sonarRings.push({ mesh: m, base: r, mat });
  }
}

function makeBeam(ax, ay, az, bx, by, bz, color, life = 0.7) {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 0.05) return null;
  const geo = new THREE.CylinderGeometry(0.045, 0.045, len, 7, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  beamGroup.add(mesh);
  const rec = { mesh, mat, life, max: life };
  beams.push(rec);
  return rec;
}

/* ---------------- units ---------------- */
function spawnUnit(kind, q, r, extra = {}) {
  const tile = tileAt(q, r);
  if (!tile) return null;
  const defs = {
    player: { map: T.bat, h: 1.85, hp: HP_MAX, glow: T.glowCyan, gcol: 0x00e5ff, team: 'player', name: 'Kairo' },
    moth:   { map: T.moth, h: 2.05, hp: 28, glow: T.glowOrange, gcol: 0xff9a28, team: 'enemy', name: 'Echo Moth', chain: true },
    spiderG:{ map: T.spiderG, h: 1.45, hp: 36, glow: T.glowGreen, gcol: 0x40ff62, team: 'enemy', name: 'Venom Skitter' },
    spiderO:{ map: T.spiderO, h: 1.38, hp: 32, glow: T.glowOrange, gcol: 0xff9a28, team: 'enemy', name: 'Amber Skitter' },
    crystal:{ map: T.gem, h: 0.95, hp: 1, glow: T.glowCyan, gcol: 0x40c8ff, team: 'pickup', name: 'Echo Crystal' },
  };
  const d = defs[kind];
  const spr = makeSprite(d.map, d.h, d.h, { keepAspect: true, fallback: d.gcol, anchorY: 0.12 });
  spr.position.set(tile.x, 0.08, tile.z);
  worldRoot.add(spr);
  const glow = makeSprite(d.glow, d.h * 1.35, d.h * 1.35, { add: true, opacity: 0.32, fallback: d.gcol });
  glow.position.set(tile.x, 0.45, tile.z);
  worldRoot.add(glow);
  const u = {
    kind, q, r, x: tile.x, z: tile.z, y: 0.08,
    spr, glow, hp: extra.hp ?? d.hp, hpMax: extra.hp ?? d.hp,
    alive: true, team: d.team, name: d.name, chain: !!d.chain,
    bob: rand(0, TAU),
    revealed: kind === 'player' || kind === 'crystal' || extra.revealed === true,
  };
  units.push(u);
  return u;
}

function syncUnit(u) {
  const tile = tileAt(u.q, u.r);
  if (!tile) return;
  u.x = tile.x; u.z = tile.z;
  u.spr.position.set(tile.x, u.y, tile.z);
  u.glow.position.set(tile.x, u.y + 0.4, tile.z);
}

function killUnit(u) {
  if (!u.alive) return;
  u.alive = false;
  u.spr.visible = false;
  u.glow.visible = false;
  if (u.team === 'enemy') {
    state.kills++;
    sfx('die');
    burst(u.x, 0.8, u.z, u.kind === 'moth' ? 0xff9a28 : (u.kind === 'spiderG' ? 0x40ff62 : 0xff9a28));
  }
}

function burst(x, y, z, color) {
  for (let i = 0; i < 10; i++) {
    const s = makeSprite(T.glowCyan, 0.28, 0.28, { add: true, opacity: 0.9, fallback: color });
    s.material.color.setHex(color);
    s.position.set(x, y, z);
    worldRoot.add(s);
    particles.push({
      spr: s,
      vx: rand(-1.6, 1.6), vy: rand(0.6, 2.4), vz: rand(-1.6, 1.6),
      life: rand(0.35, 0.7),
    });
  }
}

function populateContinue() {
  units.length = 0;
  player = spawnUnit('player', 0, 2);
  spawnUnit('moth', 1, 0);
  spawnUnit('moth', 2, -2);
  spawnUnit('moth', 3, 1);
  spawnUnit('spiderG', 2, 0);
  spawnUnit('spiderO', 4, -2);
  spawnUnit('spiderO', 5, 0);
  spawnUnit('spiderO', 4, 2);
  spawnUnit('crystal', -1, 3);
  // 4 crystals already held; one left on the field
}

function populateNew() {
  units.length = 0;
  player = spawnUnit('player', 0, 2);
  spawnUnit('moth', 2, -1);
  spawnUnit('moth', 3, 1);
  spawnUnit('spiderG', 1, -2);
  spawnUnit('spiderO', 4, 0);
  spawnUnit('crystal', -2, 1);
  spawnUnit('crystal', 3, 3);
  spawnUnit('crystal', 5, -1);
  spawnUnit('crystal', -1, 4);
  spawnUnit('crystal', 2, -4);
}

function livingEnemies() {
  return units.filter((u) => u.alive && u.team === 'enemy');
}

/* ---------------- combat / chain ---------------- */
function showChainBanner(n, pts) {
  const el = $('chain-banner');
  setTxt('chain-title', `CHAIN REACTION x${n}!`);
  setTxt('chain-score', `+${fmt(pts)} Score`);
  el.classList.remove('hidden');
  clearTimeout(showChainBanner._t);
  showChainBanner._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

function toastTurn(msg) {
  const el = $('turn-toast');
  setTxt('turn-label', msg);
  el.classList.add('show');
  clearTimeout(toastTurn._t);
  toastTurn._t = setTimeout(() => el.classList.remove('show'), 900);
}

function gainScore(base, chainN) {
  const m = Math.max(1, state.mult);
  const pts = Math.round(base * m * (1 + chainN * 0.35));
  state.score += pts;
  state.combo = clamp(state.combo + 8 + chainN * 6, 0, 100);
  state.mult = clamp(1 + state.combo / 100 * 4.4, 1, 6);
  if (chainN > state.bestChain) state.bestChain = chainN;
  return pts;
}

function applyDamage(u, dmg, chainN) {
  if (!u.alive || u.team !== 'enemy') return 0;
  u.hp -= dmg;
  addFloater('dmg', `-${dmg}`, u.x, 1.4, u.z, 0.8);
  sfx('hit');
  burst(u.x, 0.7, u.z, u.kind === 'spiderG' ? 0x40ff62 : 0xff9a28);
  if (u.hp <= 0) {
    killUnit(u);
    return dmg;
  }
  return dmg;
}

function chainFrom(origin, already, maxJumps) {
  const hops = [];
  let current = origin;
  already.add(current);
  hops.push(current);
  for (let i = 0; i < maxJumps; i++) {
    const cand = livingEnemies()
      .filter((e) => !already.has(e) && hexDist(current, e) <= 3)
      .sort((a, b) => hexDist(current, a) - hexDist(current, b));
    if (!cand.length) break;
    // prefer moths (chain catalysts)
    const moths = cand.filter((e) => e.chain);
    const next = moths[0] || cand[0];
    hops.push(next);
    already.add(next);
    current = next;
    if (!next.chain && i >= 1) break;
  }
  return hops;
}

function resolveAttack(targets, baseDmg) {
  const already = new Set();
  let totalScore = 0;
  let maxChain = 0;
  const seq = [];
  for (const t of targets) {
    if (!t.alive) continue;
    const hops = chainFrom(t, already, 5);
    seq.push(hops);
    maxChain = Math.max(maxChain, hops.length);
  }
  let delay = 0;
  seq.forEach((hops) => {
    hops.forEach((u, i) => {
      delay += 0.12;
      const dmg = Math.round(baseDmg * (1 + i * 0.42));
      fx.push({
        t: delay,
        fn: () => {
          if (!u.alive) return;
          applyDamage(u, dmg, i);
          if (i > 0) {
            const prev = hops[i - 1];
            makeBeam(prev.x, 0.95, prev.z, u.x, 0.95, u.z, i % 2 ? 0xb060ff : 0x7af6ff, 0.85);
            sfx('chain');
          } else if (player) {
            makeBeam(player.x, 0.85, player.z, u.x, 0.95, u.z, 0x7af6ff, 0.7);
          }
        },
      });
    });
    const chainN = hops.length;
    const pts = Math.round(1200 * chainN * state.mult);
    totalScore += pts;
    fx.push({
      t: delay + 0.05,
      fn: () => {
        const last = hops[hops.length - 1] || hops[0];
        if (last) addFloater('score', `+${fmt(pts)}`, last.x, 1.8, last.z, 1.1);
      },
    });
  });
  if (maxChain >= 2) {
    fx.push({
      t: 0.08,
      fn: () => {
        const pts = gainScore(1800 * maxChain, maxChain);
        showChainBanner(maxChain, pts);
      },
    });
  } else {
    gainScore(900, 1);
  }
  state.busy = delay + 0.45;
  checkWave();
}

function checkWave() {
  fx.push({
    t: 0.6,
    fn: () => {
      if (livingEnemies().length === 0 && !state.over) {
        if (state.wave >= 3) {
          winGame();
        } else {
          state.wave++;
          spawnWave(state.wave);
          toastTurn(`WAVE ${state.wave}`);
        }
      }
    },
  });
}

function spawnWave(n) {
  const spots = [
    [3, -3], [4, -1], [5, 1], [-3, -2], [2, 3], [1, -3], [4, 3], [-2, 4],
  ];
  const kinds = n === 2
    ? ['moth', 'moth', 'spiderO', 'spiderG', 'spiderO']
    : ['moth', 'moth', 'moth', 'spiderO', 'spiderG', 'spiderO', 'spiderO'];
  let si = 0;
  for (const k of kinds) {
    while (si < spots.length) {
      const [q, r] = spots[si++];
      if (tileAt(q, r) && !unitAt(q, r) && !(player && player.q === q && player.r === r)) {
        spawnUnit(k, q, r);
        break;
      }
    }
  }
}

function spend(cost) {
  if (state.sonar < cost) return false;
  state.sonar -= cost;
  return true;
}

function spendAp() {
  state.ap -= 1;
  if (state.ap <= 0) endTurn();
}

function tryMove(q, r) {
  if (state.turn !== 'player' || state.busy > 0 || state.over) return;
  const tile = tileAt(q, r);
  if (!tile || !tile.walk) return;
  if (unitAt(q, r)) {
    const u = unitAt(q, r);
    if (u.team === 'pickup') {
      collectCrystal(u);
    } else if (u.team === 'enemy') {
      tryAbilityOn(u);
      return;
    } else return;
  }
  const range = state.selected === 'dash' ? DASH_RANGE : MOVE_RANGE;
  const d = hexDist(player, { q, r });
  if (d === 0 || d > range) return;
  if (state.selected === 'dash') {
    if (!spend(ABIL.dash.cost)) { toastTurn('LOW SONAR'); return; }
    sfx('dash');
  } else {
    sfx('ui');
  }
  player.q = q; player.r = r;
  syncUnit(player);
  const c = units.find((u) => u.alive && u.team === 'pickup' && u.q === q && u.r === r);
  if (c) collectCrystal(c);
  state.selected = 'screech';
  setSelected('screech');
  spendAp();
  paintRanges();
  updateHud();
}

function collectCrystal(u) {
  killUnit(u);
  u.alive = false;
  state.crystals = clamp(state.crystals + 1, 0, CRYSTAL_MAX);
  state.sonar = clamp(state.sonar + 22, 0, SONAR_MAX);
  state.score += 400;
  sfx('crystal');
  addFloater('chain', '+CRYSTAL', u.x, 1.3, u.z, 0.9);
  updateHud();
}

function tryAbilityOn(u) {
  if (state.turn !== 'player' || state.busy > 0 || state.over) return;
  const ab = ABIL[state.selected];
  if (!ab || ab.dmg <= 0) return;
  const d = hexDist(player, u);
  if (state.selected === 'pulse') {
    if (d > ab.range) return;
    if (!spend(ab.cost)) { toastTurn('LOW SONAR'); return; }
    sfx('pulse');
    pingBurst(player.x, player.z, ab.range * HEX * 1.2, 0xb060ff);
    const tgts = livingEnemies().filter((e) => hexDist(player, e) <= ab.range);
    resolveAttack(tgts, ab.dmg);
    spendAp();
    updateHud();
    return;
  }
  if (d === 0 || d > ab.range) return;
  if (!spend(ab.cost)) { toastTurn('LOW SONAR'); return; }
  sfx('screech');
  resolveAttack([u], ab.dmg);
  spendAp();
  updateHud();
}

function doPing() {
  if (state.turn !== 'player' || state.busy > 0) return;
  if (!spend(ABIL.ping.cost)) { toastTurn('LOW SONAR'); return; }
  sfx('ping');
  state.pingT = 1.1;
  pingBurst(player.x, player.z, 8, 0x00e5ff);
  livingEnemies().forEach((e) => {
    if (hexDist(player, e) <= ABIL.ping.range) e.revealed = true;
  });
  toastTurn('SONAR PING');
  spendAp();
  updateHud();
}

function pingBurst(x, z, radius, color) {
  const geo = new THREE.RingGeometry(0.2, 0.28, 64);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.08, z);
  worldRoot.add(m);
  fx.push({
    t: 0.7, mesh: m, mat,
    tick: (dt, rec) => {
      rec.mesh.scale.x += dt * (radius * 1.6);
      rec.mesh.scale.y += dt * (radius * 1.6);
      rec.mat.opacity *= 0.96;
    },
  });
}

function endTurn() {
  if (state.over) return;
  state.turn = 'enemy';
  state.ap = 0;
  toastTurn('ENEMY TURN');
  sfx('turn');
  paintRanges();
  runEnemyTurn();
}

function runEnemyTurn() {
  const foes = livingEnemies();
  let delay = 0.25;
  foes.forEach((e) => {
    delay += 0.28;
    fx.push({
      t: delay,
      fn: () => enemyAct(e),
    });
  });
  fx.push({
    t: delay + 0.35,
    fn: beginPlayerTurn,
  });
  state.busy = delay + 0.4;
}

function enemyAct(e) {
  if (!e.alive || !player) return;
  const d = hexDist(e, player);
  if (d <= 1) {
    const dmg = e.kind === 'spiderG' ? 14 : (e.kind === 'moth' ? 6 : 11);
    state.hp = clamp(state.hp - dmg, 0, HP_MAX);
    addFloater('dmg', `-${dmg}`, player.x, 1.5, player.z, 0.8);
    sfx('hit');
    burst(player.x, 0.7, player.z, 0xff48c8);
    updateHud();
    if (state.hp <= 0) loseGame();
    return;
  }
  // step closer
  const nbs = neighbors(e.q, e.r)
    .map((n) => ({ ...n, tile: tileAt(n.q, n.r) }))
    .filter((n) => n.tile && n.tile.walk && !unitAt(n.q, n.r))
    .sort((a, b) => hexDist(a, player) - hexDist(b, player));
  if (nbs.length && hexDist(nbs[0], player) < d) {
    e.q = nbs[0].q; e.r = nbs[0].r;
    syncUnit(e);
  }
}

function beginPlayerTurn() {
  if (state.over) return;
  state.turn = 'player';
  state.ap = 2;
  state.turnN++;
  state.sonar = clamp(state.sonar + 16, 0, SONAR_MAX);
  state.combo = clamp(state.combo - 6, 0, 100);
  state.mult = clamp(1 + state.combo / 100 * 4.4, 1, 6);
  toastTurn('YOUR TURN');
  sfx('turn');
  paintRanges();
  updateHud();
}

function winGame() {
  state.over = true;
  state.victory = true;
  sfx('win');
  $('hud').classList.add('hidden');
  $('results').classList.remove('hidden');
  setTxt('res-head', 'CAVERN CLEARED');
  setTxt('res-sub', 'ALL ECHO SIGNATURES SILENCED');
  setTxt('res-score', fmt(state.score));
  setTxt('res-chain', `x${state.bestChain}`);
  setTxt('res-turns', String(state.turnN));
  setTxt('res-kills', String(state.kills));
}

function loseGame() {
  state.over = true;
  state.victory = false;
  sfx('lose');
  $('hud').classList.add('hidden');
  $('results').classList.remove('hidden');
  setTxt('res-head', 'ECHO FADED');
  setTxt('res-sub', 'KAIRO WAS OVERWHELMED');
  setTxt('res-score', fmt(state.score));
  setTxt('res-chain', `x${state.bestChain}`);
  setTxt('res-turns', String(state.turnN));
  setTxt('res-kills', String(state.kills));
}

/* ---------------- HUD ---------------- */
function setSelected(id) {
  state.selected = id;
  document.querySelectorAll('.abil').forEach((b) => {
    b.classList.toggle('selected', b.dataset.abil === id);
    const frame = b.querySelector('.abil-frame');
    const name = b.querySelector('.abil-name');
    if (!frame) return;
    if (b.dataset.abil === 'end') {
      frame.classList.add('dim');
      if (name) name.classList.add('dim');
    } else {
      frame.classList.toggle('mag', b.dataset.abil === id);
      if (name) name.classList.toggle('mag', b.dataset.abil === id);
    }
  });
  paintRanges();
}

function updateHud() {
  setTxt('hud-hp', `${Math.round(state.hp)}/100`);
  setTxt('hud-sonar', `${Math.round(state.sonar)}%`);
  setTxt('hud-score', fmt(state.score));
  setTxt('hud-combo-pct', `${Math.round(state.combo)}%`);
  setTxt('hud-mult', `X${state.mult.toFixed(1)}`);
  setTxt('hud-lv', String(state.lv));
  setTxt('hud-crystals', String(state.crystals));
  const hp = $('bar-hp'); if (hp) hp.style.width = `${clamp(state.hp, 0, 100)}%`;
  const so = $('bar-sonar'); if (so) so.style.width = `${clamp(state.sonar, 0, 100)}%`;
  const cb = $('bar-combo'); if (cb) cb.style.width = `${clamp(state.combo, 0, 100)}%`;
  const gems = $('gems');
  if (gems) {
    [...gems.querySelectorAll('.gem')].forEach((g, i) => {
      g.classList.toggle('filled', i < state.crystals);
      g.classList.toggle('empty', i >= state.crystals);
      g.src = i < state.crystals ? 'assets/ui/crystal_gem.png' : 'assets/ui/crystal_gem_empty.png';
    });
  }
  drawRadar();
}

function drawRadar() {
  const c = $('radar');
  if (!c) return;
  const g = c.getContext('2d');
  const W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  g.save();
  g.beginPath();
  g.arc(cx, cy, W * 0.46, 0, TAU);
  g.clip();
  g.fillStyle = 'rgba(4, 22, 36, 0.2)';
  g.fillRect(0, 0, W, H);
  // hex grid
  g.strokeStyle = 'rgba(0, 220, 240, 0.28)';
  g.lineWidth = 1.2;
  const s = 16;
  for (let q = -4; q <= 4; q++) {
    for (let r = -4; r <= 4; r++) {
      const x = cx + s * Math.sqrt(3) * (q + r / 2);
      const y = cy + s * 1.5 * r;
      if (Math.hypot(x - cx, y - cy) > W * 0.44) continue;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i - 30);
        const px = x + Math.cos(a) * s * 0.92;
        const py = y + Math.sin(a) * s * 0.92;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      g.stroke();
    }
  }
  if (player) {
    units.forEach((u) => {
      if (!u.alive) return;
      const dq = u.q - player.q;
      const dr = u.r - player.r;
      const x = cx + s * Math.sqrt(3) * (dq + dr / 2);
      const y = cy + s * 1.5 * dr;
      if (u.team === 'player') {
        g.fillStyle = '#00e5ff';
        g.beginPath();
        g.moveTo(x, y - 7); g.lineTo(x + 6, y + 5); g.lineTo(x - 6, y + 5);
        g.closePath(); g.fill();
      } else if (u.team === 'enemy') {
        g.fillStyle = u.kind === 'spiderG' ? '#40ff62' : '#ff9a28';
        g.beginPath(); g.arc(x, y, 5.2, 0, TAU); g.fill();
      }
    });
  }
  g.restore();
  g.strokeStyle = 'rgba(0, 229, 255, 0.7)';
  g.lineWidth = 2;
  g.beginPath(); g.arc(cx, cy, W * 0.46, 0, TAU); g.stroke();
}

/* ---------------- input ---------------- */
function bindInput() {
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'KeyM') { muted = !muted; return; }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state.mode === 'play' && !state.over) {
        state.mode = 'pause';
        $('pause').classList.remove('hidden');
      } else if (state.mode === 'pause') {
        resume();
      }
      return;
    }
    if (state.mode !== 'play' || state.over) return;
    if (e.code === 'Digit1' || e.code === 'Numpad1') { setSelected('ping'); doPing(); }
    if (e.code === 'Digit2' || e.code === 'Numpad2') { setSelected('dash'); sfx('ui'); }
    if (e.code === 'Digit3' || e.code === 'Numpad3') { setSelected('screech'); sfx('ui'); }
    if (e.code === 'Digit4' || e.code === 'Numpad4') { setSelected('pulse'); sfx('ui'); }
    if (e.code === 'Digit5' || e.code === 'Numpad5' || e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      if (state.turn === 'player') endTurn();
    }
    nudgeFromKey(e.code);
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  const canvas = $('c');
  canvas.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    pointer.ndcX = (e.clientX / innerWidth) * 2 - 1;
    pointer.ndcY = -(e.clientY / innerHeight) * 2 + 1;
    updateHover();
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    ensureAudio();
    pointer.down = true;
    handleClick();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  document.querySelectorAll('.abil').forEach((b) => {
    b.addEventListener('click', () => {
      ensureAudio();
      const id = b.dataset.abil;
      if (id === 'end') { if (state.turn === 'player') endTurn(); return; }
      if (id === 'ping') { setSelected('ping'); doPing(); return; }
      setSelected(id);
      sfx('ui');
    });
  });

  $('btn-play').addEventListener('click', () => startGame('continue'));
  $('btn-new').addEventListener('click', () => startGame('new'));
  $('btn-again').addEventListener('click', () => {
    $('results').classList.add('hidden');
    $('menu').classList.remove('hidden');
    state.mode = 'menu';
  });
  $('btn-resume').addEventListener('click', resume);
  $('btn-quit').addEventListener('click', () => {
    $('pause').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('menu').classList.remove('hidden');
    state.mode = 'menu';
  });
}

function resume() {
  state.mode = 'play';
  $('pause').classList.add('hidden');
}

function nudgeFromKey(code) {
  if (state.turn !== 'player' || state.busy > 0) return;
  const map = {
    KeyW: [0, -1], ArrowUp: [0, -1],
    KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0],
    KeyD: [1, 0], ArrowRight: [1, 0],
    KeyQ: [-1, 1], KeyE: [1, -1],
  };
  const d = map[code];
  if (!d || !player) return;
  tryMove(player.q + d[0], player.r + d[1]);
}

function pickHexFromPointer() {
  ndc.set(pointer.ndcX, pointer.ndcY);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(hexGroup ? hexGroup.children : [], false);
  const hexHit = hits.find((h) => h.object.userData && h.object.userData.hex);
  if (hexHit) return { q: hexHit.object.userData.q, r: hexHit.object.userData.r };
  const pt = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(floorPlane, pt)) {
    return worldToHex(pt.x, pt.z);
  }
  return null;
}

function updateHover() {
  if (state.mode !== 'play') return;
  hoverHex = pickHexFromPointer();
  paintRanges();
}

function handleClick() {
  if (state.mode !== 'play' || state.over || state.turn !== 'player' || state.busy > 0) return;
  const h = pickHexFromPointer();
  if (!h) return;
  const u = unitAt(h.q, h.r);
  if (u && u.team === 'enemy') {
    if (state.selected === 'ping') { doPing(); return; }
    tryAbilityOn(u);
    return;
  }
  tryMove(h.q, h.r);
}

/* ---------------- start / reset ---------------- */
function resetWorldUnits() {
  for (const u of units) {
    if (u.spr) worldRoot.remove(u.spr);
    if (u.glow) worldRoot.remove(u.glow);
  }
  units.length = 0;
  player = null;
  for (const b of beams) { beamGroup.remove(b.mesh); b.mat.dispose(); }
  beams.length = 0;
  for (const p of particles) worldRoot.remove(p.spr);
  particles.length = 0;
  for (const f of floaters) f.el.remove();
  floaters.length = 0;
}

function startGame(kind) {
  ensureAudio();
  resetWorldUnits();
  state.mode = 'play';
  state.over = false;
  state.victory = false;
  state.busy = 0;
  state.turn = 'player';
  state.ap = 2;
  state.lv = 14;
  state.wave = 1;
  state.kills = 0;
  if (kind === 'continue') {
    state.hp = 68; state.sonar = 95; state.score = 52840;
    state.combo = 78; state.mult = 4.2; state.crystals = 4;
    state.turnN = 12; state.bestChain = 4;
    populateContinue();
  } else {
    state.hp = 100; state.sonar = 100; state.score = 0;
    state.combo = 12; state.mult = 1.2; state.crystals = 0;
    state.turnN = 1; state.bestChain = 1;
    populateNew();
  }
  setSelected('screech');
  $('menu').classList.add('hidden');
  $('results').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('hud').classList.remove('hidden');
  paintRanges();
  updateHud();
  toastTurn('YOUR TURN');
  if (kind === 'continue') {
    const moths = units.filter((u) => u.alive && u.kind === 'moth');
    const spiders = units.filter((u) => u.alive && u.kind.startsWith('spider'));
    if (player && moths.length >= 2) {
      makeBeam(player.x, 0.9, player.z, moths[0].x, 1.0, moths[0].z, 0x7af6ff, 2.4);
      makeBeam(moths[0].x, 1.0, moths[0].z, moths[1].x, 1.0, moths[1].z, 0xb060ff, 2.4);
      if (moths[2]) makeBeam(moths[0].x, 1.0, moths[0].z, moths[2].x, 1.0, moths[2].z, 0x7af6ff, 2.4);
      if (spiders[0]) makeBeam(moths[0].x, 1.0, moths[0].z, spiders[0].x, 0.85, spiders[0].z, 0x40ff62, 2.2);
    }
    showChainBanner(4, 12450);
  } else {
    $('chain-banner').classList.add('hidden');
  }
}

/* ---------------- loop ---------------- */
function tick(dt) {
  state.t += dt;
  // fx timers
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t -= dt;
    if (f.tick) f.tick(dt, f);
    if (f.t <= 0) {
      if (f.fn) f.fn();
      if (f.mesh) worldRoot.remove(f.mesh);
      fx.splice(i, 1);
    }
  }
  if (state.busy > 0) state.busy = Math.max(0, state.busy - dt);

  // bob units
  for (const u of units) {
    if (!u.alive) continue;
    u.bob += dt * (u.kind === 'player' ? 2.4 : 1.6);
    const y = 0.08 + Math.sin(u.bob) * (u.kind === 'player' ? 0.16 : 0.1);
    u.y = y;
    u.spr.position.y = y;
    u.glow.position.y = y + 0.42;
    u.glow.material.opacity = 0.22 + Math.sin(u.bob * 1.4) * 0.08;
    if (u.team === 'enemy' && !u.revealed && state.pingT <= 0) {
      u.spr.material.opacity = 0.35;
    } else {
      u.spr.material.opacity = 1;
    }
  }
  if (state.pingT > 0) state.pingT -= dt;

  if (player && ringGroup) {
    ringGroup.position.set(player.x, 0, player.z);
    ringGroup.rotation.y += dt * 0.15;
    sonarRings.forEach((r, i) => {
      const pulse = 1 + Math.sin(state.t * 1.6 + i * 0.7) * 0.03;
      r.mesh.scale.set(pulse, pulse, 1);
      r.mat.opacity = 0.5 - i * 0.06 + Math.sin(state.t * 2 + i) * 0.06;
    });
  }

  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i];
    b.life -= dt;
    b.mat.opacity = Math.max(0, (b.life / b.max) * 0.9);
    if (b.life <= 0) {
      beamGroup.remove(b.mesh);
      b.mat.dispose();
      beams.splice(i, 1);
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    p.spr.position.x += p.vx * dt;
    p.spr.position.y += p.vy * dt;
    p.spr.position.z += p.vz * dt;
    p.vy -= 2.4 * dt;
    p.spr.material.opacity = Math.max(0, p.life * 1.4);
    if (p.life <= 0) {
      worldRoot.remove(p.spr);
      particles.splice(i, 1);
    }
  }

  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt;
    f.y += f.vy * dt;
    projectFloater(f);
    f.el.style.opacity = String(clamp(f.life / f.max, 0, 1));
    if (f.life <= 0) {
      f.el.remove();
      floaters.splice(i, 1);
    }
  }

  // camera gentle follow
  if (player && state.mode === 'play') {
    lookTarget.x = lerp(lookTarget.x, player.x * 0.35, 0.04);
    lookTarget.z = lerp(lookTarget.z, player.z * 0.35 + 0.8, 0.04);
    camera.lookAt(lookTarget.x, 0.2, lookTarget.z);
  }

  // mushroom glow pulse
  for (const p of props) {
    if (p.glow) p.glow.material.opacity = 0.2 + Math.sin(state.t * 1.8 + p.q) * 0.08;
  }
}

function onResize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}

function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  fpsAvg = lerp(fpsAvg, 1 / Math.max(0.0001, dt), 0.08);
  if (state.mode === 'play' || state.mode === 'pause') tick(state.mode === 'pause' ? 0 : dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/* ---------------- boot ---------------- */
async function boot() {
  renderer = new THREE.WebGLRenderer({
    canvas: $('c'),
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.setClearColor(0x030b12, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x041018, 0.018);

  camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 120);
  camera.position.set(0.6, 13.6, 15.2);
  camera.lookAt(0.2, 0.15, 0.4);

  clock = new THREE.Clock();
  worldRoot = new THREE.Group();
  scene.add(worldRoot);
  beamGroup = new THREE.Group();
  worldRoot.add(beamGroup);

  scene.add(new THREE.AmbientLight(0x1a3048, 0.55));
  const hemi = new THREE.HemisphereLight(0x206080, 0x040810, 0.55);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0x80e8ff, 0.55);
  key.position.set(-6, 14, 8);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x4060a0, 0.25);
  fill.position.set(8, 6, -4);
  scene.add(fill);
  const rim = new THREE.PointLight(0x00e5ff, 1.1, 28);
  rim.position.set(0, 5, 2);
  scene.add(rim);

  const loader = new THREE.TextureLoader();
  const jobs = {
    bat: 'assets/sprites/kairo_bat.png',
    moth: 'assets/sprites/moth_orange.png',
    spiderG: 'assets/sprites/spider_green.png',
    spiderO: 'assets/sprites/spider_orange.png',
    mushroom: 'assets/sprites/mushroom_cyan.png',
    crystal: 'assets/sprites/crystal_cluster.png',
    gem: 'assets/ui/crystal_gem.png',
    cave: 'assets/bg/cave_backdrop.png',
    floor: 'assets/textures/cave_floor.png',
  };
  const loaded = await Promise.all(Object.entries(jobs).map(async ([k, p]) => {
    T[k] = await loadTex(loader, p);
    return k;
  }));
  T.glowCyan = glowCanvas('#00e5ff');
  T.glowOrange = glowCanvas('#ff9a28');
  T.glowGreen = glowCanvas('#40ff62');
  T.glowMagenta = glowCanvas('#e040e8');
  void loaded;

  addBackdrop();
  buildGrid();
  scatterProps();
  makeSonarRings();

  bindInput();
  window.addEventListener('resize', onResize);

  $('btn-play').disabled = false;
  $('btn-new').disabled = false;
  ready = true;
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  $('btn-play').disabled = false;
  $('btn-new').disabled = false;
});
