# cyruskuhlmann.com

The site at [cyruskuhlmann.com](https://cyruskuhlmann.com), hosted on GitHub Pages. Plain HTML, CSS and JavaScript:
there is no build step, and whatever is on the published branch is the site.

| Path | What |
|---|---|
| `index.html` | Home |
| `projects/` | The list of projects. To add one, copy an `<li>` |
| `projects/prometheus/` | About the game; `play/` is the game itself |
| `projects/hyperion/` | About the Rocket League bot, with a match replay |
| `projects/tag/` | About the tag game; `play/` is the game itself |
| `assets/site.css` | Styles for every page under `projects/` |
| `wasm/prometheus/` | How the game is built for the browser |
| `tools/hyperion_match.py` | Turns one of Hyperion's flight logs into the replay's data |
| `tools/tag_pack.py` | Packs the tag game for the browser |

To look at it locally, run `python -m http.server` here and open <http://localhost:8000>. Opening the files directly
does not work, because the pages load their data and the game over HTTP.

## Prometheus in the browser

`wasm/prometheus/build.ps1` compiles the game from `../Boss` (next to this repository) and copies the result to
`projects/prometheus/play/`. The game's own source is used as it is, so after changing the game, run it again.
What the browser build replaces:

- **Clock and gamepad:** small stand-ins for `std::time::Instant` and `gilrs`, in `shims/`.
- **Sound:** the whole audio engine becomes a second WebAssembly module (`audio/`) that runs in an AudioWorklet.
  `game/src/audio.rs` passes the game's calls on to it.
- **Everything about the page:** `projects/prometheus/play/shell.js` handles loading, focus, fullscreen, rumble, and lowers the
  resolution on machines that can't keep up. `gl.js` is miniquad's loader, unchanged.

For testing, the play page takes options: `play/?fight=2` starts in Act II, and `god`, `debug`, `auto` (the game's
autopilot), `hp=0.5`, `msaa=1` and `scale=0.5` do what they say.

## Tag in the browser

The game is the Python code from `../tag_game` (next to this repository), unchanged, run by [Pyodide](https://pyodide.org/).
After changing the game, pack it again with its own Python; this writes `projects/tag/play/game.zip`:

```
../tag_game/.venv/Scripts/python.exe tools/tag_pack.py
```

`play/web.py` is the launcher: it replaces the game's loop, threads, window size and save file with what a page has.
`play/shell.js` loads Python and the game. Pyodide, pygame and NumPy come from the jsDelivr CDN, at the version named there.
The neural opponent needs PyTorch, so the game leaves it out of its menus here.
