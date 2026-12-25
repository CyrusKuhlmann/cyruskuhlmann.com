// Runs the game's own audio engine (prometheus-audio.wasm) on the browser's audio thread.
class Prometheus extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const module = new WebAssembly.Module(processorOptions.bytes);
    const imports = { env: { prom_now: () => currentTime * 1000 } };
    this.engine = new WebAssembly.Instance(module, imports).exports;
    this.engine.audio_init(sampleRate);
    this.blocks = 0;
    this.port.onmessage = ({ data: [name, ...args] }) => this.engine[name](...args);
    this.port.postMessage('ready');
  }

  process(_, [out]) {
    const n = out[0].length;
    const ptr = this.engine.audio_render();
    const mix = new Float32Array(this.engine.memory.buffer, ptr, n * 2);
    const left = out[0];
    const right = out[1] || out[0];
    for (let i = 0; i < n; i++) {
      left[i] = mix[i * 2];
      right[i] = mix[i * 2 + 1];
    }
    // The game strikes on the beat, so it needs to know where the music is.
    if (this.blocks++ % 8 === 0) this.port.postMessage([this.engine.audio_clock(), currentTime]);
    return true;
  }
}
registerProcessor('prometheus', Prometheus);
