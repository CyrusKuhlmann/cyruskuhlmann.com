// The rules and physics of the tag game: maps, how a player moves, and what a match is.
// A port of player.py, physics.py, ai/sim.py and match.py. No drawing and no input here.
// tools/tag_data.py --check compares it with the original, frame by frame.

export const BLOCK = 32;
export const W = 24; // a player
export const H = 36;
export const DT = 1 / 60;
export const PAD = 3; // empty cells around the map, so lookups never leave it
export const SOLID = 1, PLATFORM = 2, SPEED = 4, JUMP = 8;
export const TAGGER = 1.33; // the one who is IT is this much faster

const CODES = { '#': SOLID, S: SOLID | SPEED, J: SOLID | JUMP, '=': PLATFORM };

export class GameMap {
  constructor({ name, theme, rows, spawns, rightFirst }) {
    Object.assign(this, { name, theme, rows, spawns });
    this.gw = rows[0].length;
    this.gh = rows.length;
    this.width = this.gw * BLOCK;
    this.height = this.gh * BLOCK;
    this.stride = this.gw + 2 * PAD;
    this.code = new Uint8Array(this.stride * (this.gh + 2 * PAD));
    rows.forEach((row, y) => [...row].forEach((c, x) => { this.code[this.cell(x, y)] = CODES[c] || 0; }));
    this.rightFirst = new Uint8Array(this.code.length);
    for (const i of rightFirst) this.rightFirst[i] = 1;
  }
  cell(gx, gy) { return (gy + PAD) * this.stride + PAD + gx; }
}

export function newPlayer(x, y, double = true) {
  return {
    x, y, vx: 0, vy: 0, onGround: false, maxJumps: double ? 2 : 1, jumps: double ? 2 : 1, isJumping: false,
    coyote: 0, buffer: 0, jumpMult: 1, hold: false, tagger: false, cooldown: 0,
    jumped: 0, // in the last step: 1 = jumped, 2 = jumped in the air
    landed: false, // touched the ground in the last step, even if a waiting jump left it at once
    fall: 0, // vertical speed before the last step's collisions
  };
}

function jump(s, inAir) {
  s.vy = (inAir ? -500 : -600) * s.jumpMult;
  s.jumps--;
  s.isJumping = true;
  s.onGround = false;
  s.jumped = inAir ? 2 : 1;
}

/** Moves one player by 1/60 s. move is -1, 0 or 1; hold (jump) and drop are booleans. */
export function step(map, s, move, hold, drop) {
  const { code, stride, rightFirst } = map;
  s.jumped = 0;
  if (hold && !s.hold) {
    s.buffer = 0.15;
    if (s.jumps > 0) {
      if (s.coyote > 0) {
        s.coyote = 0;
        jump(s, false);
      } else if (s.onGround) jump(s, false);
      else if (s.maxJumps > 1) jump(s, true);
    }
  } else if (s.hold && !hold) {
    if (s.isJumping && s.vy < 0) s.vy *= 0.4; // let go early, jump lower
    s.isJumping = false;
  }
  s.hold = hold;
  if (s.coyote > 0) s.coyote -= DT;
  if (s.buffer > 0) s.buffer -= DT;

  // the block underfoot
  const ground = s.onGround;
  let speed = 1;
  let accel = 0.7;
  s.jumpMult = 1;
  if (ground) {
    accel = 1;
    const row = (((s.y + H) | 0) >> 5) + PAD;
    const fx = (s.x + 2) | 0;
    const a = row * stride + PAD + (fx >> 5);
    const b = row * stride + PAD + ((fx + 19) >> 5);
    const under = code[code[b] && (!code[a] || rightFirst[a]) ? b : a];
    if (under & SPEED) { speed = 1.8; accel = 2; }
    if (under & JUMP) s.jumpMult = 1.4;
  }

  const role = s.tagger ? TAGGER : 1;
  const target = move * 350 * speed * role;
  const rate = (move ? 2500 * accel * role : ground ? 2000 : 500) * DT;
  let vx = s.vx + Math.max(-rate, Math.min(rate, target - s.vx));
  let vy = Math.min(s.vy + 1800 * DT, 1000);
  let nx = s.x + vx * DT;
  let ny = s.y + vy * DT;
  s.fall = vy;

  // walls
  if (vx !== 0) {
    const ix = nx | 0;
    const iy = s.y | 0;
    const col = (vx > 0 ? ix + 23 : ix) >> 5;
    const r0 = iy >> 5;
    const r2 = (iy + 35) >> 5;
    const base = PAD * stride + PAD + col;
    if ((code[base + r0 * stride] | code[base + ((r0 + r2 + 1) >> 1) * stride] | code[base + r2 * stride]) & SOLID) {
      nx = vx > 0 ? col * BLOCK - W : (col + 1) * BLOCK;
      vx = 0;
    }
  }

  // floors and ceilings
  const ix = nx | 0;
  const iy = ny | 0;
  const falling = vy > 0;
  const row = (falling ? iy + 35 : iy) >> 5;
  const a = (row + PAD) * stride + PAD + (ix >> 5);
  const b = (row + PAD) * stride + PAD + ((ix + 23) >> 5);
  // A platform only catches feet that were above it, and only if there is room to stand.
  const catches = falling && !drop && s.y + H <= row * BLOCK + 5 && !((code[a - 2 * stride] | code[b - 2 * stride]) & SOLID);
  const hitA = catches ? code[a] : code[a] & SOLID;
  const hitB = catches ? code[b] : code[b] & SOLID;
  let land = false;
  if (hitA || hitB) {
    if (falling) { ny = row * BLOCK - H; vy = 0; land = true; }
    else if (vy < 0) { ny = (row + 1) * BLOCK; vy = 0; }
  }
  nx = Math.min(Math.max(nx, 0), map.width - W);
  ny = Math.max(ny, 0);
  const atFloor = ny >= map.height - H;
  if (atFloor) { ny = map.height - H; vy = 0; }

  s.onGround = s.landed = land || atFloor;
  if (ground && !s.onGround) s.coyote = 0.1; // a jump just after the edge still counts
  s.x = nx; s.y = ny; s.vx = vx; s.vy = vy;
  if (land && code[hitB && (!hitA || rightFirst[a]) ? b : a] & JUMP) s.jumpMult = 1.4;
  if (s.onGround) {
    s.jumps = s.maxJumps;
    s.isJumping = false;
    if (s.buffer > 0) { // jump was pressed just before landing
      s.coyote = Math.min(s.coyote, 0);
      jump(s, false);
    }
  }
}

export const touching = (a, b) => Math.abs((a.x | 0) - (b.x | 0)) < W && Math.abs((a.y | 0) - (b.y | 0)) < H;

/** One match. step() returns what happened, for sound and effects: [kind, player, ...details]. */
export class Match {
  constructor(map, { mode, seconds, bestOf, double, firstIt }) {
    Object.assign(this, { map, mode, seconds, bestOf, double });
    this.score = [0, 0];
    this.needed = (bestOf >> 1) + 1;
    this.round = 0;
    this.first = firstIt === 'random' ? Math.floor(Math.random() * 2) : firstIt === 'p2' ? 1 : 0;
    this.startRound();
  }
  startRound() {
    this.players = this.map.spawns.map(([x, y]) => newPlayer(x + (BLOCK - W) / 2, y + BLOCK - H, this.double));
    this.players[(this.first + this.round) % 2].tagger = true;
    this.round++;
    this.air = [0, 0];
    this.timeLeft = this.seconds;
    this.timeAsIt = [0, 0];
    this.tags = [0, 0];
    this.roundWinner = null;
  }
  get it() { return this.players[0].tagger ? 0 : 1; }
  get winner() { const i = this.score.indexOf(this.needed); return i < 0 ? null : i; }

  step(inputs) {
    const events = [];
    if (this.roundWinner !== null) return events;
    this.players.forEach((p, i) => {
      if (p.cooldown > 0) p.cooldown -= DT;
      step(this.map, p, ...inputs[i]);
      if (p.jumped) events.push(['jump', i, p.jumped]);
      // Someone standing still leaves the ground every other frame, so only a longer flight is a landing.
      if (p.landed) {
        if (this.air[i] > 3) events.push(['land', i, p.fall]);
        this.air[i] = 0;
      } else this.air[i]++;
    });
    const it = this.it;
    const [tagger, runner] = [this.players[it], this.players[1 - it]];
    if (tagger.cooldown <= 0 && touching(tagger, runner)) {
      tagger.tagger = false;
      runner.tagger = true;
      tagger.cooldown = runner.cooldown = 1;
      this.tags[it]++;
      events.push(['tag', it, 1 - it]);
    }
    this.timeAsIt[this.it] += DT;
    this.timeLeft -= DT;
    if (this.timeLeft <= 1e-9) {
      this.timeLeft = 0;
      const [a, b] = this.timeAsIt;
      this.roundWinner = this.mode === 'least' && Math.abs(a - b) > DT / 2 ? (a < b ? 0 : 1) : 1 - this.it;
      this.score[this.roundWinner]++;
      events.push(['over', this.roundWinner]);
    }
    return events;
  }
}
