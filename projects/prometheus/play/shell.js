// Launches PROMETHEUS and connects it to the browser: sound, gamepads, rumble, fullscreen,
// focus, and render resolution. gl.js (miniquad's loader) is loaded first and provides
// `canvas`, `gl`, `importObject`, `wasm_exports`, `wasm_memory` and `into_sapp_keycode`.
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const env = importObject.env;
  const query = new URLSearchParams(location.search);
  const cover = $('cover');
  const status = $('status');

  let running = false;
  let paused = false;

  function show(state, text) {
    cover.dataset.state = state;
    if (text !== undefined) status.textContent = text;
  }
  function fail(text) {
    running = false;
    audio?.suspend();
    show('failed', text);
  }
  window.alert = (text) => fail(text); // gl.js reports trouble with alert()

  // ------------------------------------------------------------------ files
  const wanted = ['prometheus.wasm', 'prometheus-audio.wasm'];
  const progress = new Map();
  async function download(name) {
    const res = await fetch(name);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    // Content-Length counts compressed bytes, so it only serves as a rough guide here.
    const total = Number(res.headers.get('content-length')) || 1.5e6;
    const parts = [];
    let got = 0;
    for (const reader = res.body.getReader(); ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      progress.set(name, Math.min(got / total, 0.99));
      drawProgress();
    }
    progress.set(name, 1);
    drawProgress();
    return new Blob(parts).arrayBuffer();
  }
  function drawProgress() {
    const sum = wanted.reduce((s, n) => s + (progress.get(n) || 0), 0);
    cover.style.setProperty('--loaded', sum / wanted.length);
  }
  const again = (name) => new Promise((r) => setTimeout(r, 800)).then(() => download(name));
  const files = wanted.map((name) =>
    download(name).catch(() => again(name)).catch((e) => {
      console.error(e);
      throw new Error('The game could not be downloaded. Check your connection.');
    }),
  );
  files.forEach((f) => f.catch(() => {})); // reported when the player presses Play

  // ------------------------------------------------------------------ sound
  let audio = null;
  let node = null;
  let clock = null; // [seconds of music, audio time at which that is rendered]
  async function startAudio() {
    audio = new AudioContext({ latencyHint: 'interactive' });
    const resumed = audio.resume();
    await audio.audioWorklet.addModule('audio-worklet.js');
    const bytes = await files[1];
    await resumed;
    node = new AudioWorkletNode(audio, 'prometheus', {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { bytes },
    });
    await new Promise((ready, broken) => {
      node.onprocessorerror = broken;
      node.port.onmessage = ({ data }) => {
        if (data === 'ready') ready();
        else clock = data;
      };
    });
    node.connect(audio.destination);
  }
  const post = (...message) => node?.port.postMessage(message);
  env.prom_audio_ok = () => (node ? 1 : 0);
  env.prom_audio_play = (id, vol, pan, pitch) => post('audio_play', id, vol, pan, pitch);
  env.prom_audio_stop = (id) => post('audio_stop', id);
  env.prom_audio_music = (state, act, quant) => post('audio_music', state, act, quant);
  env.prom_audio_paused = (p) => post('audio_paused', p);
  env.prom_audio_clock = () => {
    if (!clock) return -1;
    const latency = (audio.baseLatency || 0) + (audio.outputLatency || 0);
    return Math.max(clock[0] + (audio.currentTime - clock[1]) - latency, 0);
  };

  // ------------------------------------------------------------------ gamepads
  const PADS = 4;
  const STRIDE = 20; // must match shims/gilrs
  const connected = () => [...(navigator.getGamepads?.() || [])].filter((p) => p?.connected);
  env.prom_pads = (ptr) => {
    const out = new Float32Array(wasm_memory.buffer, ptr, PADS * STRIDE).fill(0);
    connected().slice(0, PADS).forEach((pad, i) => {
      const o = i * STRIDE;
      out[o] = 1;
      out[o + 1] = pad.axes[0] || 0;
      out[o + 2] = -(pad.axes[1] || 0);
      for (let b = 0; b < 17; b++) out[o + 3 + b] = pad.buttons[b]?.value || 0;
    });
  };
  let nextRumble = 0;
  env.prom_rumble = (strongMagnitude, weakMagnitude, leftTrigger, rightTrigger) => {
    const now = performance.now();
    if (now < nextRumble || strongMagnitude + weakMagnitude + leftTrigger + rightTrigger < 0.02) return;
    nextRumble = now + 30;
    for (const { vibrationActuator: motor } of connected()) {
      if (!motor?.playEffect) continue;
      const kind = motor.effects?.includes('trigger-rumble') ? 'trigger-rumble' : 'dual-rumble';
      motor.playEffect(kind, { duration: 70, strongMagnitude, weakMagnitude, leftTrigger, rightTrigger }).catch(() => {});
    }
  };

  // ------------------------------------------------------------------ graphics
  env.init_webgl = () => {
    gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false, // the game multisamples its own HDR target
      depth: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('This browser has no WebGL 2, which the game needs.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('This graphics chip cannot draw in HDR, which the game needs.');
    }
  };
  env.glRenderbufferStorageMultisample = (target, samples, format, w, h) => {
    const best = gl.getInternalformatParameter(target, format, gl.SAMPLES)?.[0] || 0;
    gl.renderbufferStorageMultisample(target, Math.min(samples, best), format, w, h);
  };

  // Resolution: the screen's own, up to 1440p, and lower if this machine cannot keep up.
  const MAX_PIXELS = 2560 * 1440;
  const realRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio').get.bind(window);
  const fixedScale = Number(query.get('scale')) || 0;
  let scale = fixedScale || 1;
  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true,
    get: () => {
      const ratio = realRatio();
      const pixels = innerWidth * innerHeight * ratio * ratio;
      return ratio * scale * Math.min(1, Math.sqrt(MAX_PIXELS / pixels));
    },
  });

  const SLOW = 1000 / 50;
  let times = [];
  let steps = []; // median frame time before each reduction
  let watching = !fixedScale;
  function watch(ms) {
    if (!watching || ms > 250) return;
    times.push(ms);
    if (times.length < 60) return;
    const median = times.sort((a, b) => a - b)[30];
    times = [];
    if (steps.length >= 2 && median > steps[0] * 0.9) {
      scale = 1; // fewer pixels did not help, so pixels are not the problem
      watching = false;
    } else if (median > SLOW && scale > 0.45) {
      steps.push(median);
      scale *= 0.8;
    } else {
      return;
    }
    window.onresize();
  }

  // ------------------------------------------------------------------ the frame loop
  const nextFrame = window.requestAnimationFrame.bind(window);
  let held = null;
  let last = 0;
  window.requestAnimationFrame = (draw) => {
    if (paused) {
      held = draw;
      return 0;
    }
    return nextFrame((t) => {
      if (!running) return;
      if (last) watch(t - last);
      last = t;
      draw(t);
    });
  };

  // ------------------------------------------------------------------ focus
  const down = new Set();
  const translate = into_sapp_keycode;
  // P also pauses: Escape leaves fullscreen first in some browsers.
  into_sapp_keycode = (code) => translate(code === 'KeyP' ? 'Escape' : code);
  canvas.addEventListener('keydown', (e) => {
    down.add(e.code);
    if (e.code === 'F11') e.preventDefault();
  });
  canvas.addEventListener('keyup', (e) => down.delete(e.code));

  function pause() {
    if (!running || paused || query.has('auto')) return;
    paused = true;
    last = 0;
    for (const code of down) wasm_exports.key_up(into_sapp_keycode(code), 0);
    down.clear();
    audio?.suspend();
    show('paused', '');
  }
  function resume() {
    paused = false;
    audio?.resume();
    show('playing');
    canvas.focus();
    const draw = held;
    held = null;
    if (draw) window.requestAnimationFrame(draw);
  }
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());

  // ------------------------------------------------------------------ fullscreen
  env.sapp_set_fullscreen = () => {
    // Follow the browser rather than the game's own flag: Escape can leave without telling it.
    if (document.fullscreenElement) document.exitFullscreen();
    else goFullscreen();
  };
  async function goFullscreen() {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await navigator.keyboard?.lock?.(['Escape']);
    } catch {
      // Not allowed here; the game simply stays in its frame.
    }
  }

  // ------------------------------------------------------------------ launch
  env.prom_now = () => performance.now();
  const options = ['msaa', 'fight', 'auto', 'god', 'debug', 'hp'];
  env.prom_option = (i) => {
    const v = query.get(options[i]);
    if (v === null) return i === 0 ? 4 : -1;
    return v === '' ? 1 : Number(v);
  };
  env.prom_started = () => show('playing');
  env.prom_quit = () => location.reload();

  async function launch() {
    show('loading', 'Lighting the kiln…');
    try {
      const sound = startAudio().catch((e) => {
        console.warn('Playing without sound:', e);
        node = null;
      });
      const module = await WebAssembly.compile(await files[0]);
      await sound;
      const instance = await WebAssembly.instantiate(module, importObject);
      wasm_memory = instance.exports.memory;
      wasm_exports = instance.exports;
      running = true;
      canvas.focus();
      wasm_exports.main();
    } catch (e) {
      console.error(e);
      fail(e instanceof WebAssembly.RuntimeError ? 'The game stopped with an error.' : e.message);
    }
  }
  window.addEventListener('error', (e) => running && fail(`The game stopped with an error: ${e.message}`));

  $('play').addEventListener('click', launch);
  $('play-full').addEventListener('click', () => {
    goFullscreen();
    launch();
  });
  $('retry').addEventListener('click', () => location.reload());
  cover.addEventListener('click', () => cover.dataset.state === 'paused' && resume());
  window.addEventListener('keydown', (e) => {
    if (cover.dataset.state === 'paused' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      resume();
    }
  });
  if (!document.documentElement.requestFullscreen) $('play-full').hidden = true;
  show('ready', '');
})();
