// Compares the browser's tag game with the original; run through tools/tag_data.py --check.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { GameMap, newPlayer, step } from '../projects/tag/play/core.js';
import { Strategy, compare, expand, roll } from '../projects/tag/play/ai.js';

const data = new URL('../projects/tag/play/data/', import.meta.url);
const maps = new Map(JSON.parse(readFileSync(new URL('maps.json', data))).map((m) => [m.name, new GameMap(m)]));
const { physics, planner } = JSON.parse(readFileSync(process.argv[2]));
let bad = 0;

for (const { map, double, runs } of physics) {
  let worst = 0;
  for (const run of runs) {
    const p = newPlayer(run.x, run.y, double);
    p.tagger = run.tagger;
    run.inputs.forEach((k, f) => {
      step(maps.get(map), p, (k % 3) - 1, Math.floor(k / 3) % 2 === 1, k >= 6);
      [p.x, p.y, p.vx, p.vy].forEach((v, i) => { worst = Math.max(worst, Math.abs(v - run.path[f][i])); });
    });
  }
  const ok = worst < 1e-6;
  bad += !ok;
  console.log(`${ok ? 'ok ' : 'BAD'} physics ${map}, ${double ? 'double' : 'single'} jump: ${runs.length * runs[0].inputs.length} steps, largest difference ${worst.toExponential(1)}`);
}

for (const { map, cases } of planner) {
  const raw = gunzipSync(readFileSync(new URL(`${map.toLowerCase()}-2.dat`, data)));
  const s = new Strategy(maps.get(map), raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const player = (q) => Object.assign(newPlayer(q.x, q.y), q, { onGround: true });
  let worst = 0;
  for (const c of cases) {
    const [me, opp] = [player(c.me), player(c.opp)];
    const futures = (from, plans) => plans.map((p) => roll(s.map, from, expand(p)));
    const value = compare(s, futures(me, c.a), futures(opp, c.b), me, opp, c.left, 1);
    value.forEach((row, i) => row.forEach((v, j) => { worst = Math.max(worst, Math.abs(v - c.value[i][j])); }));
  }
  const ok = worst < 0.1; // the tables are stored in 1/64 frames
  bad += !ok;
  console.log(`${ok ? 'ok ' : 'BAD'} judgement ${map}: ${cases.length * 600} pairs, largest difference ${worst.toFixed(4)} frames`);
}
process.exit(bad ? 1 : 0);
