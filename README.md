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
| `tools/tag_data.py` | Writes the tag game's maps and AI tables, and checks the browser version against the original |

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

`projects/tag/play/` is a JavaScript port of the Python game in `../tag_game` (next to this repository), without the
neural opponent, which needs PyTorch. `core.js` has the physics and rules, `ai.js` the planner, `game.js` everything you
see. After changing a map or the physics there, run both with the game's own Python:

```
../tag_game/.venv/Scripts/python.exe tools/tag_data.py
../tag_game/.venv/Scripts/python.exe tools/tag_data.py --check
```

The first writes `play/data/`. The second (needs node) plays the same inputs through both versions and compares them.
A change to the physics or the AI has to be made in the JavaScript by hand; the check shows whether it fits.
