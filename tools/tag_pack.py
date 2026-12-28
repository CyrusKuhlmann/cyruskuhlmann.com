"""Packs the tag game for the browser: projects/tag/play/game.zip.

    ../tag_game/.venv/Scripts/python.exe tools/tag_pack.py

The zip holds the game's own files from ../tag_game (next to this repository), unchanged. Run it again after changing the game.
What the AI knows about each map is worked out here, so the browser does not have to. ../tag_game is only read.
"""
import os, sys, tempfile, zipfile
from pathlib import Path

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parents[1]
GAME = HERE.parent / "tag_game"
sys.path.insert(0, str(GAME))

from ai import strategy
from game_map import GameMap, list_maps

files = {p.relative_to(GAME).as_posix(): p.read_bytes()
         for pattern in ("*.py", "ai/*.py", "maps/*.json") for p in sorted(GAME.glob(pattern))}
with tempfile.TemporaryDirectory() as tmp:
    strategy.CACHE_DIR = tmp
    for name in list_maps(str(GAME / "maps")):
        for double_jump in (True, False):
            strategy.Strategy(GameMap(name, str(GAME / "maps")), double_jump)
    files |= {f"ai/cache/{p.name}": p.read_bytes() for p in sorted(Path(tmp).glob("*.npz"))}

out = HERE / "projects" / "tag" / "play" / "game.zip"
with zipfile.ZipFile(out, "w") as z:
    for name, data in files.items():
        z.writestr(zipfile.ZipInfo(name), data, zipfile.ZIP_DEFLATED, 9)  # no dates: same game, same zip
print(f"{len(files)} files, {out.stat().st_size // 1024} KB")
