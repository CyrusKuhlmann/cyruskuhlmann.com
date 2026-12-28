// The tag game in the browser: menus, input, the loop, and everything you see. The rules are in core.js,
// the opponents in ai.js, the sounds in sound.js.
import { BLOCK, DT, GameMap, H, Match, SOLID, W } from './core.js';
import { Computer, SKILLS, Strategy, blend } from './ai.js';
import { play, setSound, wakeSound } from './sound.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#view');
const ctx = canvas.getContext('2d');
const setup = $('#setup');
const hud = $('#hud');
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const mix = (a, b, t) => a + (b - a) * t;
const rgb = (c, k = 1) => `rgb(${c.map((v) => clamp(Math.round(v * k), 0, 255)).join(' ')})`;

const COLORS = [[80, 150, 255], [80, 255, 80]];
const RED = [255, 80, 80];
const COUNTDOWN = 2.4;
const ABOUT = {
  easy: 'Slow reactions and frequent hesitation. Good for learning the map.',
  normal: 'Sees your moves a quarter of a second late, so jukes work.',
  hard: 'Quick reactions, reads your habits and avoids dead ends.',
  insane: 'No reaction delay, and a new plan 30 times a second.',
  adaptive: 'Gets tougher when you win and eases off when you lose.',
};
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches; // a phone or tablet
const label = (name) => name[0].toUpperCase() + name.slice(1);

// ---------------------------------------------------------------- settings, kept between visits
const store = {
  settings: {
    kind: 'ai', difficulty: 'easy', blue: 'hard', green: 'insane', map: coarse ? 'Glacier' : 'Classic', // the smallest map on a small screen
    mode: 'buzzer', bestOf: '1', seconds: '60',
    firstIt: 'p1', sound: true, effects: true, double: true,
  },
  records: {}, // level -> [won, lost]
  level: 1, // of the adaptive AI, 0 to 3
};
try {
  const saved = JSON.parse(localStorage.getItem('tag') || '{}');
  for (const k of ['settings', 'records']) Object.assign(store[k], saved[k]);
  if (saved.level >= 0 && saved.level <= 3) store.level = saved.level;
} catch { /* start afresh */ }
function save() {
  try { localStorage.setItem('tag', JSON.stringify(store)); } catch { /* not allowed here */ }
}
const set = store.settings;

// ---------------------------------------------------------------- maps
const THEMES = {
  dusk: { sky: [[24, 26, 48], [66, 48, 84]], hills: [[38, 36, 66], [48, 42, 76]], block: [104, 92, 120], edge: [176, 160, 206] },
  forest: { sky: [[16, 34, 44], [38, 78, 80]], hills: [[22, 50, 56], [28, 62, 62]], block: [92, 82, 66], edge: [122, 188, 98] },
  ember: { sky: [[34, 18, 28], [96, 44, 40]], hills: [[54, 26, 34], [70, 34, 38]], block: [92, 68, 70], edge: [240, 142, 92] },
  ice: { sky: [[18, 28, 52], [56, 92, 130]], hills: [[30, 46, 78], [40, 62, 96]], block: [84, 104, 136], edge: [204, 232, 255] },
};
async function get(path) {
  const res = await fetch(new URL(path, import.meta.url));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res;
}
const maps = get('data/maps.json').then((r) => r.json()).then((list) => new Map(list.map((m) => [m.name, new GameMap(m)])));
maps.catch(() => {}); // reported by whoever needs them
const pictures = new Map();
const strategies = new Map();

async function strategyFor(map, double) {
  const name = `${map.name.toLowerCase()}-${double ? 2 : 1}`;
  if (!strategies.has(name)) {
    const packed = (await get(`data/${name}.dat`)).body.pipeThrough(new DecompressionStream('gzip'));
    strategies.set(name, new Strategy(map, await new Response(packed).arrayBuffer()));
  }
  return strategies.get(name);
}

/** The blocks of a map, drawn once. */
function picture(map) {
  if (pictures.has(map)) return pictures.get(map);
  const S = 1.5; // canvas pixels per unit
  const c = Object.assign(document.createElement('canvas'), { width: map.width * S, height: map.height * S });
  const g = c.getContext('2d');
  g.scale(S, S);
  const { block, edge } = THEMES[map.theme];
  const box = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const solid = (x, y) => map.code[map.cell(x, y)] & SOLID;
  map.rows.forEach((row, gy) => [...row].forEach((kind, gx) => {
    if (kind === '.') return;
    const [x, y] = [gx * BLOCK, gy * BLOCK];
    if (kind === '=') {
      box('rgb(112 112 112)', x, y, BLOCK, 8);
      box('rgb(207 207 207)', x, y, BLOCK, 3);
      return;
    }
    const open = { up: !solid(gx, gy - 1), right: !solid(gx + 1, gy), down: !solid(gx, gy + 1), left: !solid(gx - 1, gy) };
    const inner = !(open.up || open.right || open.down || open.left);
    box(rgb(block, inner ? 0.72 : 0.86), x, y, BLOCK, BLOCK);
    box(rgb(block, inner ? 0.78 : 0.94), x + 6, y + 6, BLOCK - 12, BLOCK - 12);
    if (kind === '#') {
      if (open.up) box(rgb(edge), x, y, BLOCK, 4);
    } else {
      const accent = kind === 'S' ? [80, 200, 255] : [255, 180, 80];
      box(rgb(accent, 0.55), x, y, BLOCK, 11);
      box(rgb(accent), x, y, BLOCK, 4);
      g.fillStyle = rgb(accent, 1.2);
      g.beginPath();
      for (const [px, py] of kind === 'S' ? [[-4, -4], [4, 0], [-4, 4]] : [[-4, 4], [0, -4], [4, 4]]) g.lineTo(x + 16 + px, y + 8 + py);
      g.fill();
    }
    if (open.left) box(rgb(block, 1.25), x, y, 3, BLOCK);
    if (open.right) box(rgb(block, 0.6), x + BLOCK - 3, y, 3, BLOCK);
    if (open.down) box(rgb(block, 0.5), x, y + BLOCK - 3, BLOCK, 3);
  }));
  const stars = Array.from({ length: 90 }, () => [Math.random(), Math.random() * 0.7, 1.25 + Math.random()]);
  const made = { c, stars, phases: [Math.random() * TAU, Math.random() * TAU] };
  pictures.set(map, made);
  return made;
}

// ---------------------------------------------------------------- the view
// Everything is laid out for a view about 1280 by 720 units and scaled to the canvas.
const view = { w: 1280, h: 720, scale: 1 };
function resize() {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const [w, h] = [innerWidth, innerHeight];
  if (!w || !h) return;
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const s = Math.min(w / 1280, h / 720);
  Object.assign(view, { w: w / s, h: h / s, scale: s * ratio });
  if (!game) backdrop();
  else if (game.state !== 'playing') draw();
}

class Camera {
  constructor(map) { this.map = map; this.x = map.width / 2; this.y = map.height / 2; this.zoom = 0.8; this.snapped = false; }
  get minZoom() { return Math.min(0.4, view.w / (this.map.width + 180), view.h / (this.map.height + 180)); }
  follow(players, dt) {
    const EDGE = 90;
    const xs = players.map((p) => p.x + W / 2);
    const ys = players.map((p) => p.y + H / 2);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const zoom = clamp(Math.min(view.w / (x1 - x0 + 300), view.h / (y1 - y0 + 300)), this.minZoom, 1);
    const k = this.snapped ? 1 - 0.5 ** (5 * dt) : 1;
    this.snapped = true;
    this.x = mix(this.x, (x0 + x1) / 2, k);
    this.y = mix(this.y, (y0 + y1) / 2, k);
    this.zoom = mix(this.zoom, zoom, k);
    // catch up at once when someone is about to leave the view
    const fit = Math.min(view.w / (x1 - x0 + 2 * EDGE), view.h / (y1 - y0 + 2 * EDGE));
    this.zoom = Math.max(this.minZoom, Math.min(this.zoom, fit));
    const [hw, hh] = [view.w / this.zoom / 2 - EDGE, view.h / this.zoom / 2 - EDGE];
    if (x1 - hw <= x0 + hw) this.x = clamp(this.x, x1 - hw, x0 + hw);
    if (y1 - hh <= y0 + hh) this.y = clamp(this.y, y1 - hh, y0 + hh);
    this.keepInside();
  }
  keepInside() {
    const [hw, hh] = [view.w / this.zoom / 2, view.h / this.zoom / 2];
    this.x = 2 * hw > this.map.width ? this.map.width / 2 : clamp(this.x, hw, this.map.width - hw);
    this.y = 2 * hh > this.map.height ? this.map.height / 2 : clamp(this.y, hh, this.map.height - hh);
  }
  pan(x) { return clamp((2 * (x - this.x) * this.zoom) / view.w, -1, 1) * 0.6; }
}

function drawMap(map, cam, shake = [0, 0]) {
  const { sky, hills } = THEMES[map.theme];
  const { c, stars, phases } = picture(map);
  const { w, h } = view;
  ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  sky.forEach((color, i) => fade.addColorStop(i, rgb(color)));
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  for (const [x, y, k] of stars) { ctx.fillStyle = rgb(sky[0], k); ctx.fillRect(x * w, y * h, 2, 2); }
  // two rows of hills that scroll slower than the level, the far one lighter
  [hills[1], hills[0]].forEach((color, i) => {
    const depth = 0.12 + 0.14 * i;
    const top = h / 2 + (map.height / 2 - cam.y) * depth * 0.4;
    ctx.fillStyle = rgb(color);
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 16; x += 16) {
      const a = ((x + cam.x * depth * cam.zoom) / 1280) * TAU;
      const y = 0.45 + 0.22 * Math.sin(a * (2 + i) + phases[i]) + 0.1 * Math.sin(a * (7 + 3 * i) + phases[i] * 2);
      ctx.lineTo(x, top + y * 360 * (0.75 + 0.25 * i));
    }
    ctx.lineTo(w + 16, h);
    ctx.fill();
  });
  // from here on in the map's own units
  ctx.translate(w / 2 + shake[0], h / 2 + shake[1]);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  ctx.drawImage(c, 0, 0, map.width, map.height);
}

function drawPlayer(i, now) {
  const p = game.match.players[i];
  const other = game.match.players[1 - i];
  const { at, squash } = game.looks[i];
  const [x, y] = at;
  const [w, h] = [W / squash, H * squash];
  const [left, top] = [x + W / 2 - w / 2, y + H - h];
  const body = (grow) => { ctx.beginPath(); ctx.roundRect(left - grow, top - grow, w + 2 * grow, h + 2 * grow, 7 + grow); };
  const color = COLORS[i];
  if (p.tagger) {
    ctx.fillStyle = rgb(RED);
    body(4 + Math.sin(now * 8));
    ctx.fill();
  }
  ctx.save();
  body(0);
  ctx.clip();
  ctx.fillStyle = rgb(color);
  ctx.fillRect(left, top, w, h);
  ctx.fillStyle = rgb(color, 0.72);
  ctx.fillRect(left, top + (h * 2) / 3, w, h / 3);
  ctx.restore();
  // the eyes follow the opponent
  let [dx, dy] = [other.x - x, other.y - y];
  const far = Math.hypot(dx, dy) || 1;
  dx /= far;
  dy /= far;
  const dot = (cx, cy, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill(); };
  for (const side of [-5.2, 5.2]) {
    const [ex, ey] = [x + W / 2 + side + dx * 3, top + h * 0.3 + dy * 2];
    dot(ex, ey, 4.2, '#fff');
    dot(ex + dx * 1.8, ey + dy * 1.8, 2.2, '#14161e');
  }
  if (p.tagger) {
    const tip = top - 10 - 3 * Math.sin(now * 6);
    ctx.fillStyle = rgb(RED);
    ctx.beginPath();
    ctx.moveTo(x + W / 2, tip);
    ctx.lineTo(x + W / 2 - 9, tip - 9);
    ctx.lineTo(x + W / 2 + 9, tip - 9);
    ctx.fill();
  }
  if (p.cooldown > 0) {
    ctx.fillStyle = '#1e2028';
    ctx.fillRect(x + W / 2 - 15, y + H + 5, 30, 4);
    ctx.fillStyle = '#ffdc46';
    ctx.fillRect(x + W / 2 - 15, y + H + 5, 30 * Math.min(1, p.cooldown), 4);
  }
}

/** The futures an AI compared: its own (yellow), the replies it expects (blue), its choice and the reply it fears most (bold). */
function drawThoughts(computer) {
  const { debug } = computer;
  if (!debug) return;
  const path = ({ xs, ys }, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let f = 0; f < xs.length; f += 3) ctx.lineTo(xs[f] + W / 2, ys[f] + H / 2);
    ctx.stroke();
  };
  const some = (list, n) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0);
  for (const r of some(debug.mine, 40)) path(r, 'rgb(255 220 90 / 0.35)', 1.2);
  for (const r of some(debug.theirs, 24)) path(r, 'rgb(120 190 255 / 0.4)', 1.2);
  path(debug.theirs[debug.feared], 'rgb(120 190 255)', 3.5);
  path(debug.mine[debug.best], 'rgb(255 220 90)', 4.5);
}

function draw() {
  const { match, cam, fx } = game;
  const now = performance.now() / 1000;
  const reach = 9 * fx.shake ** 2;
  drawMap(match.map, cam, [(Math.random() * 2 - 1) * reach, (Math.random() * 2 - 1) * reach]);
  if (game.thoughts) game.computers.forEach((c) => c && drawThoughts(c));
  for (const t of fx.trails) {
    const k = 1 - t.age / 0.22;
    ctx.fillStyle = rgb(COLORS[t.i], 0.25 + 0.4 * k);
    ctx.beginPath();
    ctx.arc(t.x, t.y, 9 * k, 0, TAU);
    ctx.fill();
  }
  drawPlayer(0, now);
  drawPlayer(1, now);
  for (const p of fx.bits) {
    const s = p.size * (p.life / p.full);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
  }
  for (const r of fx.rings) {
    const k = r.age / 0.45;
    ctx.strokeStyle = '#ffebeb';
    ctx.lineWidth = Math.max(1, 7 * (1 - k));
    ctx.beginPath();
    ctx.arc(r.x, r.y, 20 + 120 * k, 0, TAU);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.font = `800 ${26 / cam.zoom}px ui-rounded, ui-sans-serif, system-ui, sans-serif`;
  for (const t of fx.words) {
    ctx.globalAlpha = Math.min(1, 2 * t.life);
    ctx.fillStyle = '#ff7878';
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}

/** Behind the menu: the chosen map. */
async function backdrop() {
  try {
    const map = (await maps).get(set.map);
    if (game) return;
    const cam = new Camera(map);
    cam.keepInside();
    drawMap(map, cam);
  } catch (e) { console.error(e); }
}

// ---------------------------------------------------------------- effects
class Effects {
  constructor() { this.bits = []; this.trails = []; this.rings = []; this.words = []; this.shake = 0; }
  burst(x, y, color, count, speed, size, life, gravity, up = false) {
    if (!set.effects) return;
    for (let i = Math.min(count, 260 - this.bits.length); i > 0; i--) {
      const a = up ? -Math.random() * Math.PI : Math.random() * TAU;
      const v = speed * (0.35 + 0.65 * Math.random());
      const full = life * (0.6 + 0.4 * Math.random());
      this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: full, full, size: size * (0.6 + 0.6 * Math.random()), color, gravity });
    }
  }
  dust(x, y, k) { this.burst(x, y, 'rgb(205 200 215)', Math.floor(3 + 7 * k), 60 + 110 * k, 3.5, 0.4, 120, true); }
  tag(x, y, color, text) {
    this.burst(x, y, 'rgb(255 90 90)', 34, 420, 5.5, 0.8, 700);
    this.burst(x, y, rgb(color), 20, 300, 4.5, 0.7, 700);
    this.words.push({ text, x, y: y - 44, life: 1 });
    if (set.effects) { this.rings.push({ x, y, age: 0 }); this.shake = calm ? 0 : 1; }
  }
  update(dt) {
    this.shake = Math.max(0, this.shake - 3.2 * dt);
    for (const p of this.bits) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.gravity * dt; p.life -= dt; }
    for (const t of [...this.trails, ...this.rings]) t.age += dt;
    for (const t of this.words) { t.y -= 46 * dt; t.life -= dt; }
    this.bits = this.bits.filter((p) => p.life > 0);
    this.trails = this.trails.filter((t) => t.age < 0.22);
    this.rings = this.rings.filter((r) => r.age < 0.45);
    this.words = this.words.filter((t) => t.life > 0);
  }
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- input
const KEYS = {
  wasd: { KeyA: 'left', KeyD: 'right', KeyS: 'drop', KeyW: 'jump' },
  arrows: { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'drop', ArrowUp: 'jump' },
};
const down = new Set(); // what is held, as "player:source:action"
const tapped = new Set(); // jumps pressed since the last step, so that a quick tap is never lost
function who(code) {
  if (code in KEYS.wasd) return [0, KEYS.wasd[code]];
  if (code in KEYS.arrows) return [game?.kind === 'pvp' ? 1 : 0, KEYS.arrows[code]];
  if (code === 'Space' && game?.kind !== 'pvp') return [0, 'jump'];
  return null;
}
function press(player, source, action, on) {
  const id = `${player}:${source}:${action}`;
  if (on && !down.has(id) && action === 'jump') tapped.add(player);
  if (on) down.add(id);
  else down.delete(id);
}
function human(player) {
  const held = (action) => [...down].some((id) => id.startsWith(`${player}:`) && id.endsWith(`:${action}`));
  const jump = held('jump') || tapped.has(player);
  tapped.delete(player);
  return [held('right') - held('left'), jump, held('drop')];
}
const running = () => game && (game.state === 'playing' || game.state === 'countdown');
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Escape' && game?.state === 'paused') { if (!e.repeat) resume(); return; }
  if (e.code === 'Space' && e.repeat && game) e.preventDefault(); // held since the match: not a button press
  if (!running()) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); pause(); return; }
  if (e.code === 'KeyT') { if (!e.repeat) toggleThoughts(); return; }
  const key = who(e.code);
  if (!key) return;
  e.preventDefault();
  press(key[0], e.code, key[1], true);
});
addEventListener('keyup', (e) => {
  const key = who(e.code);
  if (key) press(key[0], e.code, key[1], false);
});
for (const b of document.querySelectorAll('#touch button')) {
  const hold = (on) => (e) => {
    e.preventDefault();
    b.classList.toggle('on', on);
    press(0, 'touch', b.dataset.key, on);
  };
  b.addEventListener('pointerdown', hold(true));
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(end, hold(false));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------------------------------------------------------------- a match
let game = null; // null while the start menu is up
let starting = false;

async function start() {
  if (starting) return;
  starting = true;
  save();
  wakeSound();
  $('#about').textContent = 'Loading…';
  try {
    const { kind } = set;
    const map = (await maps).get(set.map);
    const levels = { ai: [null, set.difficulty], pvp: [null, null], demo: [set.blue, set.green] }[kind];
    const strategy = kind === 'pvp' ? null : await strategyFor(map, set.double);
    const labels = { ai: ['You', `${label(set.difficulty)} AI`], pvp: ['Blue', 'Green'], demo: [`Blue (${label(set.blue)})`, `Green (${label(set.green)})`] }[kind];
    game = {
      kind, levels, labels, thoughts: game?.thoughts ?? false,
      match: new Match(map, { mode: set.mode, seconds: Number(set.seconds), bestOf: Number(set.bestOf), double: set.double, firstIt: set.firstIt }),
      computers: levels.map((n) => n && new Computer(strategy, n === 'adaptive' ? blend(store.level) : SKILLS[n])),
      cam: new Camera(map),
    };
    startRound();
  } catch (e) {
    console.error(e);
    $('#about').textContent = 'The map could not be loaded. Check your connection and try again.';
  }
  starting = false;
}

function startRound() {
  down.clear();
  tapped.clear();
  Object.assign(game, { state: 'countdown', countdown: COUNTDOWN, beep: null, spare: 0, freeze: 0, fx: new Effects() });
  game.looks = game.match.players.map((p) => ({ was: [p.x, p.y], at: [p.x, p.y], squash: 1 }));
  game.computers.forEach((c) => c?.reset());
  game.cam.snapped = false;
  game.cam.follow(game.match.players, 0);
  $('#menu').hidden = true;
  hud.hidden = false;
  hud.classList.toggle('touch', coarse && game.kind !== 'demo');
  $('#touch').hidden = !coarse || game.kind !== 'ai';
  $('#thoughts').hidden = game.kind === 'pvp';
  canvas.focus({ preventScroll: true });
  loop();
}

function tick() {
  const { match, looks, fx, cam } = game;
  const before = Math.ceil(match.timeLeft);
  // The last second is not special when only the total counts.
  const framesLeft = Math.max(1, Math.floor((match.timeLeft + (match.mode === 'least' ? 20 : 0)) * 60));
  // Everyone decides from the same moment, then everyone moves.
  const inputs = game.computers.map((c, i) => (c ? c.update(match.players[i], match.players[1 - i], framesLeft) : human(i)));
  looks.forEach((l, i) => { l.was = [match.players[i].x, match.players[i].y]; });
  const events = match.step(inputs);
  match.players.forEach((p, i) => {
    const l = looks[i];
    l.squash += clamp(1 - l.squash, -3 * DT, 3 * DT);
    if (set.effects && Math.hypot(p.vx, p.vy) > 380) fx.trails.push({ i, x: p.x + W / 2, y: p.y + H / 2, age: 0 });
  });
  const seconds = Math.ceil(match.timeLeft);
  if (seconds !== before && seconds > 0 && seconds <= 10) play('tick', seconds <= 3 ? 1 : 0.6);
  for (const [kind, i, more] of events) {
    const p = match.players[i];
    const [x, feet, pan] = [p.x + W / 2, p.y + H, cam.pan(p.x)];
    if (kind === 'jump') {
      looks[i].squash = 1.25;
      play(more === 2 ? 'double' : 'jump', 0.55, pan);
      fx.dust(x, feet, more === 2 ? 0.5 : 0.25);
    } else if (kind === 'land') {
      const k = Math.min(1, more / 900);
      looks[i].squash = 0.8;
      play('land', 0.3 + 0.5 * k, pan);
      fx.dust(x, feet, k);
    } else if (kind === 'tag') {
      const o = match.players[more];
      const name = game.labels[more];
      play('tag', 1, pan);
      fx.tag(o.x + W / 2, o.y + H / 2, COLORS[more], name === 'You' ? 'You’re IT!' : `${name} is IT!`);
      game.freeze = 0.07; // a tiny pause, for impact
    } else if (kind === 'over') roundOver(i);
  }
}

let looping = false;
let last = 0;
function loop() {
  if (looping) return;
  looping = true;
  last = performance.now();
  requestAnimationFrame(frame);
}
function frame(now) {
  if (!running()) { looping = false; return; }
  const dt = clamp((now - last) / 1000, 0, 0.25);
  last = now;
  if (game.state === 'countdown') {
    game.countdown -= dt;
    const beep = Math.ceil(game.countdown / (COUNTDOWN / 3));
    if (beep !== game.beep) {
      game.beep = beep;
      play(beep > 0 ? 'count' : 'go');
      const it = game.labels[game.match.it];
      const text = it === 'You' ? 'You are IT: catch them!' : `${it} is IT${game.kind === 'ai' ? ': run!' : ''}`;
      $('#big').textContent = beep > 0 ? `${beep}\n${text}` : '';
    }
    if (game.countdown <= 0) game.state = 'playing';
  } else if (game.freeze > 0) game.freeze -= dt;
  else {
    game.spare = Math.min(game.spare + dt, 6 * DT); // after a long hitch, slow down instead of jumping
    while (game.spare >= DT && game.state === 'playing' && game.freeze <= 0) {
      game.spare -= DT;
      tick();
    }
    if (game.freeze > 0) game.spare = 0;
  }
  const between = game.state === 'playing' && game.freeze <= 0 ? game.spare / DT : 1;
  game.looks.forEach((l, i) => {
    const p = game.match.players[i];
    l.at = [mix(l.was[0], p.x, between), mix(l.was[1], p.y, between)];
  });
  game.fx.update(dt);
  game.cam.follow(game.match.players, dt);
  draw();
  drawHud();
  requestAnimationFrame(frame);
}

const boxes = document.querySelectorAll('.who');
const clock = $('.clock');
function drawHud() {
  const { match, labels } = game;
  const total = Math.max(1e-6, match.timeAsIt[0] + match.timeAsIt[1]);
  boxes.forEach((box, i) => {
    const it = match.players[i].tagger;
    const [name, state, time, bar] = box.children;
    box.classList.toggle('it', it);
    name.textContent = labels[i];
    state.textContent = it ? 'IT!' : 'RUN';
    time.textContent = `IT for ${match.timeAsIt[i].toFixed(1)} s${match.bestOf > 1 ? `, won ${match.score[i]}` : ''}`;
    bar.style.setProperty('--share', match.timeAsIt[i] / total);
  });
  const s = Math.ceil(match.timeLeft - 1e-6);
  clock.classList.toggle('late', s <= 10);
  clock.children[0].textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  clock.children[1].textContent = `${match.mode === 'least' ? 'Least time' : 'Buzzer'}${match.bestOf > 1 ? `, round ${match.round}` : ''}`;
}

// ---------------------------------------------------------------- menus
function panel(title, detail, buttons, wait = 0) {
  setup.hidden = true;
  $('#panel').hidden = false;
  $('#menu').hidden = false;
  $('#touch').hidden = true;
  $('#big').textContent = '';
  $('#panel h2').textContent = title;
  $('#panel .detail').innerHTML = detail;
  $('#panel .buttons').replaceChildren(...buttons.map(([text, action], i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, onclick: action });
    if (!i) b.className = 'go';
    return b;
  }));
  $('#menu').scrollTop = 0;
  // After a round, wait: whoever is still hammering the jump key should not press a button with it.
  const go = $('#panel .go');
  if (wait) setTimeout(() => go.isConnected && go.focus({ preventScroll: true }), wait);
  else go.focus({ preventScroll: true });
}

function pause() {
  if (!running()) return;
  game.before = game.state;
  game.state = 'paused';
  down.clear();
  panel('Paused', '', [['Resume', resume], ['Restart', start], ['Change settings', menu]]);
}
function resume() {
  game.state = game.before;
  $('#menu').hidden = true;
  $('#touch').hidden = !coarse || game.kind !== 'ai';
  if (game.state === 'countdown') game.beep = null;
  canvas.focus({ preventScroll: true });
  loop();
}

function roundOver(winner) {
  const { match, labels, kind, levels } = game;
  game.state = 'over';
  const done = match.winner !== null;
  let note = '';
  if (kind === 'ai') {
    const record = (store.records[levels[1]] ??= [0, 0]);
    record[winner]++;
    note = `Against ${label(levels[1])}: ${record[0]} won, ${record[1]} lost`;
    if (levels[1] === 'adaptive') {
      // move the level towards an even match
      const [mine, theirs] = match.timeAsIt;
      store.level = clamp(store.level + 0.5 * (theirs / (mine + theirs) - 0.5) + (winner ? -0.2 : 0.2), 0, 3);
      game.computers[1].skill = blend(store.level);
      note += `. It now plays at ${Math.round((store.level / 3) * 100)}% of Insane.`;
    }
    save();
  }
  play(kind === 'ai' && winner ? 'lose' : 'win');
  const you = labels[winner] === 'You';
  const what = match.bestOf === 1 ? '' : done ? ' the match' : ' the round';
  const row = (name, values) => `<tr><th scope="row">${name}</th>${values.map((v) => `<td>${v}</td>`).join('')}</tr>`;
  panel(`${labels[winner]} ${you ? 'win' : 'wins'}${what}!`, `
    <table>
      <thead><tr><td></td><th scope="col" class="blue">${labels[0]}</th><th scope="col" class="green">${labels[1]}</th></tr></thead>
      <tbody>${row('Time as IT', match.timeAsIt.map((t) => `${t.toFixed(1)} s`))}${row('Tags made', match.tags)}${match.bestOf > 1 ? row('Rounds won', match.score) : ''}</tbody>
    </table><p>${note}</p>`,
  done
    ? [['Play again', start], ['Change settings', menu]]
    : [['Next round', () => { match.startRound(); startRound(); }], ['Change settings', menu]], 700);
}

function menu() {
  game = null;
  hud.hidden = true;
  $('#touch').hidden = true;
  $('#big').textContent = '';
  $('#panel').hidden = true;
  setup.hidden = false;
  $('#menu').hidden = false;
  showSettings();
  backdrop();
}

function showSettings() {
  for (const el of setup.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== set.kind;
  const rule = set.mode === 'least' ? 'Whoever was IT for less time in all wins.' : 'Whoever is IT when time runs out loses.';
  const keys = coarse ? 'Two players need a keyboard.' : 'Blue: A and D to run, W to jump, S to drop. Green: the arrow keys.';
  const [won, lost] = store.records[set.difficulty] ?? [0, 0];
  const line = {
    ai: ABOUT[set.difficulty] + (won + lost ? ` So far you won ${won} and lost ${lost}.` : ''),
    pvp: keys,
    demo: 'Turn on “AI thoughts” to see what they are weighing up.',
  }[set.kind];
  $('#about').textContent = `${line} ${rule}`;
}

const levels = [...Object.keys(SKILLS), 'adaptive'];
for (const name of ['difficulty', 'blue', 'green']) {
  setup.elements[name].append(...levels.filter((l) => name === 'difficulty' || l !== 'adaptive').map((l) => new Option(label(l), l)));
}
for (const [name, value] of Object.entries(set)) {
  const field = setup.elements[name];
  if (typeof value === 'boolean') field.checked = value;
  else {
    field.value = value;
    if (!field.value) { // a saved value that no longer exists
      field.value = name === 'kind' ? 'ai' : field.options[0].value;
      set[name] = field.value;
    }
  }
}
setSound(set.sound);
setup.addEventListener('input', ({ target }) => {
  set[target.name] = target.type === 'checkbox' ? target.checked : target.value;
  if (target.name === 'sound') setSound(set.sound);
  if (target.name === 'map') backdrop();
  save();
  showSettings();
});
setup.addEventListener('submit', (e) => { e.preventDefault(); start(); });

function toggleThoughts() {
  if (!game || game.kind === 'pvp') return;
  game.thoughts = !game.thoughts;
  $('#thoughts').setAttribute('aria-pressed', game.thoughts);
}
$('#thoughts').addEventListener('click', () => { toggleThoughts(); canvas.focus({ preventScroll: true }); });
$('#pause').addEventListener('click', pause);
$('#full').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
});
$('#full').hidden = !document.documentElement.requestFullscreen;
addEventListener('blur', () => { down.clear(); if (game?.kind !== 'demo') pause(); });
document.addEventListener('visibilitychange', () => document.hidden && pause());
addEventListener('resize', resize);
resize();
menu();
