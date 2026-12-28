// The lookahead AI: a port of ai/planner.py, ai/controller.py and the lookups of ai/strategy.py.
//
// One decision: make up plans (sequences of key presses) for itself and for the opponent, run them all
// through the real physics, compare every pair, and pick the plan that holds up best against a smart
// reply. Futures that end without a tag are scored with tables worked out in advance for each map.
import { DT, H, W, step } from './core.js';

// reaction: frames until it sees a move. period: frames between decisions. solver: depth of the mind game.
// habit: belief that you carry on as you are. insight: 0 = plain distance, 1 = the solved chase.
// noise: misjudgement in frames. lapse: chance per decision to hesitate.
export const SKILLS = {
  easy: { reaction: 24, period: 14, mine: 16, theirs: 6, solver: 0, habit: 1, insight: 0, noise: 16, lapse: 0.28 },
  normal: { reaction: 15, period: 9, mine: 32, theirs: 12, solver: 12, habit: 0.7, insight: 0.4, noise: 14, lapse: 0.1 },
  hard: { reaction: 8, period: 5, mine: 64, theirs: 28, solver: 50, habit: 0.3, insight: 0.8, noise: 8, lapse: 0 },
  insane: { reaction: 0, period: 2, mine: 90, theirs: 40, solver: 120, habit: 0.1, insight: 1, noise: 0, lapse: 0 },
};
const LEVELS = Object.values(SKILLS);
const WHOLE = new Set(['reaction', 'period', 'mine', 'theirs', 'solver']);

/** A skill between the levels: 0 is Easy, 3 is Insane. */
export function blend(level) {
  const low = Math.min(Math.floor(level), 2);
  const mix = (k) => LEVELS[low][k] + (LEVELS[low + 1][k] - LEVELS[low][k]) * (level - low);
  return Object.fromEntries(Object.keys(LEVELS[0]).map((k) => [k, WHOLE.has(k) ? Math.round(mix(k)) : mix(k)]));
}

const HORIZON = 44; // frames of lookahead
const WIN = 700; // value, in frames, of a decided match

/** What is known about a map: for each cell the place a faller lands on, and for each pair of places
 *  how long the tagger needs to get there and how long the chase would last. */
export class Strategy {
  constructor(map, buffer) {
    const cells = map.code.length;
    const all = new Uint16Array(buffer);
    this.map = map;
    this.n = Math.sqrt((all.length - 2 * cells) / 2);
    if (!Number.isInteger(this.n)) throw new Error('The map data does not fit the map.');
    this.land = all.subarray(0, cells);
    this.drop = all.subarray(cells, 2 * cells);
    this.tagger = all.subarray(2 * cells, 2 * cells + this.n ** 2);
    this.chase = Float32Array.from(all.subarray(2 * cells + this.n ** 2), (v) => v / 64);
  }
  /** Where a player will touch down, and in how many frames. */
  locate({ x, y, vx, vy }) {
    const { map } = this;
    const column = (at) => Math.min(Math.max((at | 0) >> 5, 0), map.gw - 1);
    const row = Math.min(Math.max((y + 35) >> 5, 0), map.gh - 1);
    const up = Math.max(-vy, 0);
    const fall = Math.sqrt((2 * (this.drop[map.cell(column(x + 12), row)] + (up * up) / 3600)) / 1800);
    const air = Math.max(0, up / 1800 + fall - Math.max(vy, 0) / 1800);
    const drift = Math.min(Math.max(vx * air * 0.6, -160), 160);
    return [this.land[map.cell(column(x + 12 + drift), row)], Math.min(air * 60, 60)];
  }
}

// ---------------------------------------------------------------- plans
// A plan is 11 numbers, times in frames from now: steer D1 until T1, D2 until T2, then D3; hold jump for
// L1 from S1 and for L2 from S2; hold "drop" from Q0 to Q1.
const [D1, T1, D2, T2, D3, S1, L1, S2, L2, Q0, Q1] = Array(11).keys();
const NEVER = 9999;
const plan = (d1, { t1 = NEVER, d2 = 0, t2 = NEVER, d3 = 0, s1 = NEVER, l1 = 0, s2 = NEVER, l2 = 0, q0 = NEVER, q1 = NEVER } = {}) =>
  [d1, t1, d2, t2, d3, s1, l1, s2, l2, q0, q1];

const BASIC = [
  ...[1, -1, 0].flatMap((d) => [
    plan(d),
    plan(d, { s1: 1, l1: 26 }),
    plan(d, { s1: 1, l1: 4 }),
    plan(d, { s1: 1, l1: 12, s2: 15, l2: 26 }),
    plan(d, { s1: 1, l1: 20, s2: 26, l2: 26 }),
    plan(d, { s1: 10, l1: 26 }),
    plan(d, { q0: 0, q1: 12 }),
  ]),
  ...[1, -1].flatMap((d) => [
    plan(d, { t1: 14, d2: -d }),
    plan(d, { t1: 28, d2: -d }),
    plan(d, { t1: 14, d2: -d, s1: 1, l1: 26 }),
    plan(d, { t1: 22, d2: -d, s1: 1, l1: 12, s2: 18, l2: 26 }),
    plan(d, { t1: 14, d2: 0, s1: 1, l1: 26 }),
  ]),
];

const int = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo)); // lo <= result < hi
const chance = (p) => Math.random() < p;
const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

function randomPlan() {
  const p = plan(int(-1, 2), { t1: int(4, HORIZON + 12), d2: int(-1, 2), d3: int(-1, 2) });
  p[T2] = p[T1] + int(6, HORIZON);
  p[L1] = int(2, 28);
  p[L2] = int(4, 28);
  if (chance(0.75)) {
    p[S1] = int(0, 34);
    if (chance(0.6)) p[S2] = p[S1] + p[L1] + int(1, 18);
  }
  if (chance(0.15)) {
    p[Q0] = int(0, 24);
    p[Q1] = p[Q0] + int(6, 16);
  }
  return p;
}

const JITTER = [[T1, 7], [T2, 9], [S1, 5], [L1, 7], [S2, 6], [Q0, 5]];
function vary(base) {
  const p = base.slice();
  for (const [k, spread] of JITTER) if (p[k] < NEVER / 2 && chance(0.5)) p[k] += int(-spread, spread + 1);
  for (const k of [D2, D3]) if (chance(0.2)) p[k] = int(-1, 2);
  return p;
}

const TIMES = [T1, T2, S1, S2, Q0, Q1];
/** The same plan, seen some frames later. */
const shift = (p, frames) => p.map((v, k) => (TIMES.includes(k) && v < NEVER / 2 ? v - frames : v));

function keys(p, f) {
  return [
    f < p[T1] ? p[D1] : f < p[T2] ? p[D2] : p[D3],
    (f >= p[S1] && f < p[S1] + p[L1]) || (f >= p[S2] && f < p[S2] + p[L2]),
    f >= p[Q0] && f < p[Q1],
  ];
}

const argmax = (v) => { let k = 0; for (let i = 1; i < v.length; i++) if (v[i] > v[k]) k = i; return k; };
const argmin = (v) => { let k = 0; for (let i = 1; i < v.length; i++) if (v[i] < v[k]) k = i; return k; };

// ---------------------------------------------------------------- one computer player
export class Computer {
  constructor(strategy, skill) {
    this.s = strategy;
    this.skill = skill;
    this.reset();
  }
  /** New round: forget everything. */
  reset() {
    this.history = [];
    this.frame = 0;
    this.active = null; // the inputs being carried out
    this.next = null; // the inputs decided on for the next cycle
    this.wasTagger = null;
    this.myPlan = this.theirPlan = null;
    this.trust = 0.3; // how often "they carry on" came true lately
    this.forecast = null;
    this.debug = null;
  }

  /** The inputs for this frame: [move, jump, drop]. Call once a frame, before anyone moves. */
  update(me, other, framesLeft) {
    const { period, reaction, lapse } = this.skill;
    this.history.push({ ...other });
    if (this.history.length > reaction + 1) this.history.shift();
    const slot = this.frame++ % period;
    if (slot === 0) this.decide(me, framesLeft);
    const action = this.committed(slot);
    if (slot === period - 1) {
      this.active = chance(lapse) ? this.next.map(() => [0, false, false]) : this.next;
      this.myPlan = shift(this.myPlan, period);
    }
    return action;
  }
  committed(slot) { return this.active?.[Math.min(this.skill.period + slot, HORIZON - 1)] ?? [0, false, false]; }

  candidates(n, previous) {
    const plans = BASIC.slice(0, Math.max(4, Math.min(BASIC.length, n >> 1)));
    const left = n - plans.length;
    if (previous && left > 4) {
      plans.push(previous);
      for (let i = 1; i < left >> 1; i++) plans.push(vary(previous));
    }
    while (plans.length < n) plans.push(randomPlan());
    return plans;
  }

  decide(me, framesLeft) {
    const { map } = this.s;
    const { period } = this.skill;
    if (me.tagger !== this.wasTagger) {
      this.myPlan = null; // the roles changed, so the old plan is pointless
      this.wasTagger = me.tagger;
    }
    // It sees where you were a moment ago. Who is IT is common knowledge.
    const now = this.history.at(-1);
    const them = { ...this.history[0], tagger: now.tagger, cooldown: now.cooldown };
    const steer = Math.abs(them.vx) < 60 ? 0 : Math.sign(them.vx);
    const lag = this.history.length - 1;

    // Predictable opponents get read; tricky ones are treated as able to do anything.
    if (this.forecast) {
      const hit = Math.abs(them.x - this.forecast[0]) < 10 && Math.abs(them.y - this.forecast[1]) < 14;
      this.trust += 0.12 * (hit - this.trust);
      this.forecast = null;
    }

    const mine = this.candidates(this.skill.mine, this.myPlan);
    const theirs = this.candidates(this.skill.theirs, null);
    theirs[0] = plan(steer, { s1: 0, l1: them.hold ? 12 : 0 }); // carry on exactly as now
    for (let f = 1; f <= lag; f++) { // bring them up to date, supposing they kept steering
      step(map, them, steer, them.hold, false);
      if (f === period) this.forecast = [them.x, them.y];
    }

    const fixed = Array.from({ length: period }, (_, f) => this.committed(f));
    const a = mine.map((p) => this.roll(me, p, fixed));
    const b = theirs.map((p) => this.roll(them, p, []));
    if (lag < period) this.forecast = [b[0].xs[period - lag - 1], b[0].ys[period - lag - 1]];

    const value = compare(this.s, a, b, me, them, framesLeft, this.skill.insight);
    const best = this.choose(me.tagger ? value.map((row) => row.map((v) => -v)) : value);
    this.debug = { mine: a, theirs: b, best, feared: this.feared };
    this.myPlan = mine[best];
    this.next = a[best].inputs;
  }

  roll(from, p, fixed) {
    return roll(this.s.map, from, Array.from({ length: HORIZON }, (_, f) => fixed[f] ?? keys(p, f)));
  }

  /** Picks a row of the table (my gain; rows are my plans, columns theirs). */
  choose(payoff) {
    const { noise, solver, habit } = this.skill;
    if (noise) payoff = payoff.map((row) => { const e = noise * normal(); return row.map((v) => v + e); });
    const columns = payoff[0].length;
    // Fictitious play: each side keeps answering the other's average.
    const rowTotal = payoff.map((row) => row[0]);
    const colTotal = new Float64Array(columns);
    const belief = new Float64Array(columns);
    for (let k = 0; k < solver; k++) {
      const row = payoff[argmax(rowTotal)];
      for (let j = 0; j < columns; j++) colTotal[j] += row[j];
      const j = argmin(colTotal);
      for (let i = 0; i < payoff.length; i++) rowTotal[i] += payoff[i][j];
      belief[j]++;
    }
    const same = solver ? habit + (0.92 - habit) * Math.max(0, this.trust) ** 3 : 1;
    for (let j = 0; j < columns; j++) belief[j] *= (1 - same) / (solver || 1);
    belief[0] += same;
    const best = argmax(payoff.map((row) => row.reduce((sum, v, j) => sum + v * belief[j], 0)));
    this.feared = argmin(payoff[best]);
    return best;
  }
}

/** One future: the inputs, the path, and where it ends. */
export function roll(map, from, inputs) {
  const end = { ...from };
  const xs = new Int16Array(inputs.length);
  const ys = new Int16Array(inputs.length);
  for (let f = 0; f < inputs.length; f++) {
    step(map, end, ...inputs[f]);
    xs[f] = end.x;
    ys[f] = end.y;
  }
  return { inputs, xs, ys, end };
}
export const expand = (p) => Array.from({ length: HORIZON }, (_, f) => keys(p, f));

/** The value for the runner, in frames, of every pair of futures. */
export function compare(s, a, b, me, them, framesLeft, insight) {
  const cooldown = Math.ceil(Math.max(me.cooldown, them.cooldown, 0) / DT);
  const end = Math.min(HORIZON, Math.max(1, framesLeft));
  const left = framesLeft - HORIZON;
  const pull = me.tagger ? 0.8 : 0.25; // a tagger also needs plain distance, or it dithers between two routes
  const placeA = a.map((r) => s.locate(r.end));
  const placeB = b.map((r) => s.locate(r.end));
  return a.map((ra, i) => b.map((rb, j) => {
    const [[tag, tagAir], [run, runAir]] = me.tagger ? [placeA[i], placeB[j]] : [placeB[j], placeA[i]];
    for (let f = cooldown; f < end; f += 2) {
      if (Math.abs(ra.xs[f] - rb.xs[f]) < W && Math.abs(ra.ys[f] - rb.ys[f]) < H) {
        // Being tagged costs more the less time there is to pass it on, and position matters afterwards.
        return f - 180 - 350 * Math.exp(-(framesLeft - f) / 150) - 0.2 * s.chase[run * s.n + tag];
      }
    }
    if (left <= 0) return WIN;
    const near = s.tagger[tag * s.n + run];
    const chase = Math.max(near + insight * (s.chase[tag * s.n + run] - near) + pull * near + tagAir * 0.7 - runAir * 0.3, 0);
    // Once the clock beats the chase, the runner has as good as won.
    const safe = 1 / (1 + Math.exp(Math.min(Math.max((left - chase) / 30, -30), 30)));
    return HORIZON + chase * (1 - safe) + WIN * safe;
  }));
}
