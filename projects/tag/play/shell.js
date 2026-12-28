// Starts Python in the page (Pyodide, from its CDN), unpacks the game, and calls it once per frame.
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const $ = (s) => document.querySelector(s);
const canvas = $('#canvas');
const status = $('#status');
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;

window.toggleFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
};

function cover(text, button = 'Play again') {
  $('#cover').hidden = false;
  $('#touch').hidden = true;
  $('#play').disabled = false;
  $('#play').textContent = button;
  $('#play').onclick = () => location.reload();
  status.textContent = text;
}

async function file(name) {
  const res = await fetch(name);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res;
}

async function start() {
  $('#play').disabled = true;
  let ready = false;
  try {
    status.textContent = 'Loading Python…';
    const [{ loadPyodide }, zip, launcher] = await Promise.all([
      import(`${PYODIDE}pyodide.mjs`),
      file('game.zip').then((r) => r.arrayBuffer()),
      file('web.py').then((r) => r.text()),
    ]);
    const py = await loadPyodide();
    status.textContent = 'Loading pygame…';
    py.canvas.setCanvas2D(canvas);
    await py.loadPackage(['numpy', 'pygame-ce'], { messageCallback: () => {} });
    status.textContent = 'Starting the game…';
    py.unpackArchive(zip, 'zip', { extractDir: '/game' });
    py.runPython(launcher);
    const frame = py.globals.get('frame');
    ready = true;
    $('#cover').hidden = true;
    $('#touch').hidden = !coarse;
    canvas.focus({ preventScroll: true });
    const next = (now) => {
      try {
        if (frame(now)) requestAnimationFrame(next);
        else cover('Thanks for playing.');
      } catch (e) {
        console.error(e);
        cover('The game stopped with an error.', 'Restart');
      }
    };
    requestAnimationFrame(next);
  } catch (e) {
    console.error(e);
    cover(ready ? 'The game stopped with an error.' : 'The game could not be loaded. Check your connection.', 'Try again');
  }
}
$('#play').onclick = start;

// The buttons on a touch screen press the game's keys.
for (const b of document.querySelectorAll('#touch button')) {
  const send = (type) => (e) => {
    e.preventDefault();
    if ((type === 'keydown') === (b.dataset.held === 'yes')) return;
    b.dataset.held = type === 'keydown' ? 'yes' : '';
    const { code, keycode } = b.dataset;
    window.dispatchEvent(new KeyboardEvent(type, { code, key: code, keyCode: Number(keycode), which: Number(keycode), bubbles: true, cancelable: true }));
  };
  b.addEventListener('pointerdown', send('keydown'));
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(end, send('keyup'));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
