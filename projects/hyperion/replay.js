// Plays a logged Rocket League match on a 2D canvas. The data comes from
// tools/hyperion_match.py: 30 frames a second, 20 sixteen-bit numbers a frame.
(async () => {
  const root = document.querySelector('.replay');
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const find = (s) => document.querySelector(s);
  const ui = {
    play: find('#play'), seek: find('#seek'), track: find('.seek'), view: find('#view'), speed: find('#speed'),
    clock: root.querySelector('.clock'), goal: root.querySelector('.goal'),
    score: root.querySelectorAll('.score b'), boost: root.querySelectorAll('.score .bar i'),
  };
  const [info, raw] = await Promise.all([
    fetch('match.json').then((r) => r.json()),
    fetch('match.bin').then((r) => r.arrayBuffer()),
  ]);
  const data = new Int16Array(raw);
  const TEAM = ['#2f6fa8', '#cf5a1e'];
  const INK = '#1c1915';

  // ------------------------------------------------------------------ vectors
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const sub = (a, b) => add(a, b, -1);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mix = (a, b, t) => add(a, sub(b, a), t);
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  // ------------------------------------------------------------------ the log
  // Rocket League's world is left-handed, so x is mirrored on the way in.
  function car(o) {
    const [pitch, yaw, roll] = [3, 4, 5].map((k) => data[o + k] / 10000);
    const [cp, sp, cy, sy, cr, sr] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw), Math.cos(roll), Math.sin(roll)];
    const gauge = data[o + 6];
    return {
      pos: [-data[o], data[o + 1], data[o + 2]],
      fwd: [-cp * cy, cp * sy, sp],
      up: [cr * cy * sp + sr * sy, -cr * sy * sp + sr * cy, cp * cr],
      boost: gauge % 128, burning: gauge >= 128,
    };
  }
  const at = (i) => { const o = i * info.stride; return { ball: [-data[o], data[o + 1], data[o + 2]], cars: [car(o + 3), car(o + 10)] }; };
  const point = (i) => info.points.findLastIndex((p) => p.start <= i);
  function sample(t) {
    const i = Math.min(Math.floor(t), info.frames - 1);
    const a = at(i);
    if (i + 1 >= info.frames || point(i) !== point(i + 1)) return a;
    const b = at(i + 1);
    const k = t - i;
    return {
      ball: mix(a.ball, b.ball, k),
      cars: a.cars.map((c, n) => {
        const d = b.cars[n];
        return { ...c, pos: mix(c.pos, d.pos, k), fwd: unit(mix(c.fwd, d.fwd, k)), up: unit(mix(c.up, d.up, k)) };
      }),
    };
  }
  const padOn = (i, k) => (data[i * info.stride + 17 + Math.floor(k / 15)] >> k % 15) & 1;

  // ------------------------------------------------------------------ camera
  const cam = { eye: [0, 0, 0], look: [0, 0, 0], x: null, y: null, z: null, f: 1 };
  let W = 0;
  let H = 0;
  function aim(state, dt, jump) {
    let eye;
    let look;
    let fov = 42;
    if (ui.view.value === 'above') {
      const upright = W < H * 1.2;
      look = [0, 0, 0];
      eye = upright ? [0, -900, 15500] : [900, 0, 13200];
    } else if (ui.view.value === 'side') {
      // between the ball and the cars, but never so close to a wall that half the view is empty
      const mid = mix(state.ball, mix(state.cars[0].pos, state.cars[1].pos, 0.5), 0.45);
      look = [clamp(mid[0], -3500, 2900), clamp(mid[1], -4200, 4200), mid[2] * 0.6 + 120];
      const spread = Math.max(...[state.ball, state.cars[0].pos, state.cars[1].pos].map((p) => Math.hypot(...sub(p, look))));
      const d = clamp((spread * 2.1 + 900) * Math.max(1, (H / W) * 1.5), 2400, 11000);
      eye = add(look, [d * 0.82, -d * 0.12, d * 0.42]);
    } else {
      const me = state.cars[Number(ui.view.value)];
      const to = unit(sub(state.ball, me.pos));
      const flat = unit([to[0], to[1], 0]);
      eye = add(add(me.pos, flat, -340), [0, 0, 130 - to[2] * 160]);
      eye = [clamp(eye[0], -4050, 4050), clamp(eye[1], -5700, 5700), clamp(eye[2], 40, 1980)];
      look = add(me.pos, to, 700);
      fov = 75;
    }
    const k = jump ? 1 : 1 - Math.exp(-dt * (ui.view.value === 'side' ? 3.2 : 9));
    cam.eye = mix(cam.eye, eye, k);
    cam.look = mix(cam.look, look, k);
    cam.z = unit(sub(cam.look, cam.eye));
    cam.x = unit(cross(cam.z, [0, 0, 1]));
    cam.y = cross(cam.x, cam.z);
    cam.f = Math.max(H, W * 0.56) / 2 / Math.tan((fov * Math.PI) / 360);
  }
  const NEAR = 20;
  const toCam = (p) => { const d = sub(p, cam.eye); return [dot(d, cam.x), dot(d, cam.y), dot(d, cam.z)]; };
  const toScreen = (c) => [W / 2 + (c[0] / c[2]) * cam.f, H / 2 - (c[1] / c[2]) * cam.f];

  // ------------------------------------------------------------------ drawing
  function path(points, closed) {
    const c = points.map(toCam);
    const out = [];
    const n = c.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = c[i];
      const b = c[(i + 1) % n];
      if (a[2] > NEAR) out.push(a);
      if (a[2] > NEAR !== b[2] > NEAR) out.push(mix(a, b, (NEAR - a[2]) / (b[2] - a[2])));
    }
    if (!closed && c[n - 1][2] > NEAR) out.push(c[n - 1]);
    if (out.length < 2) return false;
    ctx.beginPath();
    out.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...toScreen(p)));
    if (closed) ctx.closePath();
    return true;
  }
  const fill = (points, color) => { if (path(points, true)) { ctx.fillStyle = color; ctx.fill(); } };
  function stroke(points, color, width = 1, closed = false) {
    if (!path(points, closed)) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  const ring = (c, r, n = 28) => Array.from({ length: n }, (_, i) => add(c, [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI), 0]));

  const [X, Y, Z, CUT, GX, GZ, GD] = [4096, 5120, 2044, 1152, 893, 643, 880];
  const outline = [[X, Y - CUT], [X - CUT, Y], [CUT - X, Y], [-X, Y - CUT], [-X, CUT - Y], [CUT - X, -Y], [X - CUT, -Y], [X, CUT - Y]];
  const level = (z) => outline.map(([x, y]) => [x, y, z]);
  function arena(i) {
    fill(level(0), '#efe7d9');
    for (let k = -2; k <= 2; k += 2) fill([[-X, k * 1024 - 512, 0], [X, k * 1024 - 512, 0], [X, k * 1024 + 512, 0], [-X, k * 1024 + 512, 0]], '#ebe2d2');
    stroke([[-X, 0, 0], [X, 0, 0]], '#b9ad99', 1.5);
    stroke(ring([0, 0, 0], 920, 48), '#b9ad99', 1.5, true);
    [-1, 1].forEach((s) => {
      const color = TEAM[s < 0 ? 0 : 1];
      const y = s * Y;
      const back = s * (Y + GD);
      fill([[-GX, y, 0], [GX, y, 0], [GX, back, 0], [-GX, back, 0]], s < 0 ? '#d5dfe6' : '#f1d6c3');
      ctx.globalAlpha = 0.45;
      for (let k = 0; k <= 6; k++) {
        const x = -GX + (k * GX) / 3;
        stroke([[x, back, 0], [x, back, GZ], [x, y, GZ]], color, 0.6);
        if (k < 5) stroke([[-GX, y, (k * GZ) / 4], [-GX, back, (k * GZ) / 4], [GX, back, (k * GZ) / 4], [GX, y, (k * GZ) / 4]], color, 0.6);
      }
      ctx.globalAlpha = 1;
      stroke([[-GX, y, 0], [-GX, y, GZ], [GX, y, GZ], [GX, y, 0]], color, 2.5);
    });
    info.pads.forEach(([x, y, big], k) => {
      const on = padOn(i, k);
      const c = [-x, y, 2];
      if (on) fill(ring(c, big ? 130 : 55, 14), big ? '#e0a33c' : '#e6c27f');
      else stroke(ring(c, big ? 130 : 55, 14), '#cbbfa9', 1, true);
    });
    stroke(level(0), '#a2957f', 1.5, true);
    ctx.globalAlpha = 0.55;
    stroke(level(Z), '#b9ad99', 1, true);
    outline.forEach(([x, y]) => stroke([[x, y, 0], [x, y, Z]], '#b9ad99', 1));
    ctx.globalAlpha = 1;
  }

  // An Octane-like body in local (forward, right, up) coordinates.
  const prism = (low, high) => {
    const q = ([x0, x1, w, z]) => [[x1, w, z], [x1, -w, z], [x0, -w, z], [x0, w, z]];
    const a = q(low);
    const b = q(high);
    return [b, ...a.map((_, i) => [a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]]), [...a].reverse()];
  };
  const BODY = prism([-46, 70, 38, -8], [-46, 62, 35, 12]);
  const CABIN = prism([-38, 32, 32, 12], [-30, 8, 24, 34]);
  const WHEELS = [[50, 40, 13], [50, -40, 13], [-34, 41, 15], [-34, -41, 15]].map(([x, w, r]) =>
    Array.from({ length: 10 }, (_, i) => [x + r * Math.cos(i * 0.628), w, -15 + r * 0.9 + r * Math.sin(i * 0.628) - 6]));
  const shade = (hex, k) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${[16, 8, 0].map((s) => Math.round(clamp(((n >> s) & 255) * k, 0, 255))).join()})`;
  };
  const LIGHT = unit([0.5, -0.35, 0.8]);
  function drawCar(c, color, size) {
    const right = cross(c.fwd, c.up);
    const put = ([f, r, u]) => add(add(add(c.pos, c.fwd, f * size), right, r * size), c.up, u * size);
    const faces = (list, tone) => {
      for (const face of list) {
        const p = face.map(put);
        const n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
        const out = dot(n, sub(p[0], c.pos)) < 0 ? n.map((x) => -x) : n;
        if (dot(out, sub(p[0], cam.eye)) >= 0) continue;
        fill(p, shade(tone, 0.72 + 0.4 * Math.max(0, dot(out, LIGHT))));
        stroke(p, 'rgba(28,25,21,.55)', 0.7, true);
      }
    };
    if (c.burning) {
      const l = 70 + 45 * Math.random();
      fill([put([-46, 14, 4]), put([-46 - l, 0, 4]), put([-46, -14, 4])], '#e8932f');
      fill([put([-46, 7, 4]), put([-46 - l * 0.55, 0, 4]), put([-46, -7, 4])], '#ffe0a0');
    }
    // far wheels, body, near wheels; the cabin goes under the body when the car is upside down
    const seen = sub(cam.eye, c.pos);
    const side = Math.sign(dot(right, seen));
    const wheels = (near) => WHEELS.filter((w) => (Math.sign(w[0][1]) === side) === near).forEach((w) => { fill(w.map(put), '#2a2520'); });
    wheels(false);
    const parts = [() => faces(BODY, color), () => faces(CABIN, '#e9e2d5')];
    (dot(c.up, seen) > 0 ? parts : parts.reverse()).forEach((draw) => draw());
    wheels(true);
  }
  function shadow(c, size) {
    const right = cross(c.fwd, c.up);
    const fade = clamp(0.3 - c.pos[2] / 5000, 0.08, 0.3);
    fill([[70, 38], [70, -38], [-46, -38], [-46, 38]].map(([f, r]) => { const p = add(add(c.pos, c.fwd, f * size), right, r * size); return [p[0], p[1], 3]; }), `rgba(28,25,21,${fade})`);
  }
  function drawBall(b, R) {
    const c = toCam(b);
    if (c[2] < NEAR + R) return;
    const [x, y] = toScreen(c);
    const r = (R / c[2]) * cam.f;
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#bfb6a6');
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  function trail(t, get, seconds, color, width) {
    const from = Math.max(info.points[point(Math.floor(t))].start, Math.floor(t - seconds * info.hz));
    let prev = null;
    for (let i = from; i <= t; i++) {
      const p = get(at(i));
      if (p && prev) {
        ctx.globalAlpha = 0.6 * ((i - from) / (t - from + 1));
        stroke([prev, p], color, width);
      }
      prev = p;
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ playback
  let t = 0;
  let playing = false;
  let hold = 0;
  let last = 0;
  let queued = false;
  let visible = false;
  let jump = true;

  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function draw(dt) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    [W, H] = [w, h];
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round';
    const i = Math.floor(t);
    const s = sample(t);
    aim(s, dt, jump);
    jump = false;
    const chase = ui.view.value === '0' || ui.view.value === '1';
    const above = ui.view.value === 'above';
    const size = chase ? 1 : above ? 3.4 : 1.5;
    const radius = above ? 170 : 92;

    arena(i);
    fill(ring([s.ball[0], s.ball[1], 3], radius), `rgba(28,25,21,${clamp(0.32 - s.ball[2] / 6000, 0.1, 0.32)})`);
    if (s.ball[2] > 160) stroke([[s.ball[0], s.ball[1], 3], s.ball], 'rgba(28,25,21,.3)', 1);
    s.cars.forEach((c) => shadow(c, size));
    trail(t, (f) => f.ball, 0.9, '#8d8371', 2);
    s.cars.forEach((c, n) => trail(t, (f) => (f.cars[n].burning ? add(f.cars[n].pos, f.cars[n].fwd, -50) : null), 0.8, TEAM[n], 2.5));
    const things = [{ p: s.ball, draw: () => drawBall(s.ball, radius) }, ...s.cars.map((c, n) => ({ p: c.pos, draw: () => drawCar(c, TEAM[n], size) }))];
    things.sort((a, b) => toCam(b.p)[2] - toCam(a.p)[2]).forEach((o) => o.draw());

    const now = info.points[point(i)];
    const score = hold > 0 && now.end ? now.end : now.score;
    ui.score.forEach((e, n) => (e.textContent = score[n]));
    ui.boost.forEach((e, n) => (e.style.width = `${s.cars[n].boost}%`));
    ui.clock.textContent = mmss(t / info.hz);
    ui.seek.value = i;
    ui.seek.setAttribute('aria-valuetext', `${mmss(t / info.hz)}, blue ${score[0]}, orange ${score[1]}`);
    ui.goal.classList.toggle('on', hold > 0);
  }

  function step(now) {
    queued = false;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (playing) {
      if (hold > 0) {
        hold -= dt;
        if (hold <= 0) {
          t = Math.floor(t) + 1;
          jump = true;
        }
      } else {
        const next = t + dt * info.hz * Number(ui.speed.value);
        const p = point(Math.floor(t));
        const end = (info.points[p + 1]?.start ?? info.frames) - 1;
        if (next >= end) {
          t = end;
          if (info.points[p].end) {
            const [was, is] = [info.points[p].score, info.points[p].end];
            ui.goal.textContent = is[0] > was[0] ? 'Goal for blue' : 'Goal for orange';
            hold = 1.4;
          } else {
            t = 0;
            jump = true;
          }
        } else t = next;
      }
    }
    draw(dt);
    if (playing && visible) queue();
  }
  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(step);
  }
  function setPlaying(on) {
    playing = on;
    last = 0;
    ui.play.textContent = on ? 'Pause' : 'Play';
    queue();
  }
  function seek(frame) {
    t = clamp(frame, 0, info.frames - 1);
    hold = 0;
    jump = true;
    last = 0;
    queue();
  }

  ui.seek.max = info.frames - 1;
  for (const [n, p] of info.points.entries()) {
    if (!p.end) continue;
    const mark = document.createElement('i');
    mark.style.left = `${(100 * (info.points[n + 1].start - 1)) / (info.frames - 1)}%`;
    mark.style.background = TEAM[p.end[0] > p.score[0] ? 0 : 1];
    ui.track.append(mark);
  }
  let chosen = false; // once the reader has pressed the button, scrolling no longer starts it
  ui.play.addEventListener('click', () => { chosen = true; setPlaying(!playing); });
  ui.seek.addEventListener('input', () => seek(Number(ui.seek.value)));
  ui.view.addEventListener('change', () => { jump = true; queue(); });
  new ResizeObserver(() => queue()).observe(canvas);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    last = 0;
    if (visible && !chosen && !calm && !playing) setPlaying(true);
    else queue();
  }, { threshold: 0.35 }).observe(canvas);

  const ask = new URLSearchParams(location.search); // ?t=seconds&view=side|above|0|1 links to a moment
  if (ask.has('view')) ui.view.value = ask.get('view');
  if (ask.has('t')) { chosen = true; seek(Number(ask.get('t')) * info.hz); }
  root.dataset.ready = '';
})().catch((e) => {
  console.error(e);
  document.querySelector('.replay .goal').textContent = 'The replay could not be loaded.';
  document.querySelector('.replay .goal').classList.add('on');
});
