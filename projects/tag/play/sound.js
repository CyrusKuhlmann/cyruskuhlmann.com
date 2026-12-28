// Sound effects, synthesised the first time they are needed: a port of audio.py.
let audio = null;
let on = true;
const sounds = {};

/** A tone that slides from f0 to f1 and fades out. */
function sweep(f0, f1, seconds, soft = false) {
  let phase = 0;
  return tone(seconds, 2, (k) => {
    phase += (2 * Math.PI * (f0 + (f1 - f0) * k)) / audio.sampleRate;
    return soft ? Math.tanh(2.2 * Math.sin(phase)) * 0.8 : Math.sin(phase);
  });
}
/** Noise, smoothed over a few samples. */
function noise(seconds, smooth) {
  let v = 0;
  return tone(seconds, 2.5, () => (v += (Math.random() * 2 - 1 - v) / smooth) * Math.sqrt(smooth));
}
function tone(seconds, power, wave) {
  const n = Math.floor(seconds * audio.sampleRate);
  const attack = 0.005 * audio.sampleRate;
  return Float32Array.from({ length: n }, (_, i) => wave(i / n) * (1 - i / n) ** power * Math.min(1, i / attack));
}
function sound(...parts) { // [start in seconds, volume, samples]
  const at = (s) => Math.floor(s * audio.sampleRate);
  const buffer = audio.createBuffer(1, Math.max(...parts.map(([s, , w]) => at(s) + w.length)), audio.sampleRate);
  const out = buffer.getChannelData(0);
  for (const [s, gain, w] of parts) w.forEach((v, i) => { out[at(s) + i] += gain * v; });
  return buffer;
}
const make = {
  jump: () => sound([0, 0.35, sweep(300, 620, 0.13)]),
  double: () => sound([0, 0.32, sweep(440, 900, 0.15)]),
  land: () => sound([0, 0.45, sweep(150, 70, 0.09)], [0, 0.12, noise(0.06, 14)]),
  tag: () => sound([0, 0.55, sweep(200, 90, 0.22, true)], [0, 0.35, noise(0.12, 5)], [0.03, 0.35, sweep(700, 1150, 0.2)]),
  tick: () => sound([0, 0.3, sweep(880, 860, 0.06)]),
  count: () => sound([0, 0.4, sweep(520, 520, 0.16, true)]),
  go: () => sound([0, 0.45, sweep(780, 1040, 0.35, true)]),
  win: () => sound(...[523, 659, 784, 1047].map((f, i) => [i * 0.11, 0.32, sweep(f, f, 0.34, true)])),
  lose: () => sound(...[440, 370, 294].map((f, i) => [i * 0.16, 0.32, sweep(f, f * 0.97, 0.36, true)])),
};

export function setSound(value) { on = value; }

/** Browsers only allow sound after a click, so this is called from one. */
export function wakeSound() {
  if (!on || !window.AudioContext) return;
  try {
    audio ??= new AudioContext({ latencyHint: 'interactive' });
    audio.resume();
  } catch (e) { console.warn('Playing without sound:', e); }
}

/** pan: -1 is left, 1 is right. */
export function play(name, gain = 1, pan = 0) {
  if (!on || !audio) return;
  const source = audio.createBufferSource();
  source.buffer = sounds[name] ??= make[name]();
  source.connect(new GainNode(audio, { gain: gain * 0.7 }))
    .connect(new StereoPannerNode(audio, { pan }))
    .connect(audio.destination);
  source.start();
}
