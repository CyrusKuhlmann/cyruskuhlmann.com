"""Writes the tag game's maps and AI tables for the browser version on /projects/tag/.

    ../tag_game/.venv/Scripts/python.exe tools/tag_data.py            # projects/tag/play/data/
    ../tag_game/.venv/Scripts/python.exe tools/tag_data.py --check    # is the browser's copy the same game?

Run it again after changing a map or the physics in ../tag_game (which is only read, never written).
The AI's tables come from the game's own ai/strategy.py, so the browser has nothing to work out.
--check plays the same random inputs through the real Player class and through play/core.js, and has both
planners judge the same futures. It needs node.
"""
import gzip, json, os, random, subprocess, sys, tempfile
from pathlib import Path

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parents[1]
GAME = HERE.parent / "tag_game"
PLAY = HERE / "projects" / "tag" / "play"
sys.path.insert(0, str(GAME))

import numpy as np
from ai import planner as planning
from ai import strategy as strategies
from ai.controller import SKILLS
from ai.sim import DT, PAD, BatchSim, PlayerState, Terrain
from game_map import GameMap, list_maps
from player import Player

strategies.Strategy._save = lambda self, path: None  # leave the game's folder alone
MAPS = str(GAME / "maps")


def export():
    (PLAY / "data").mkdir(parents=True, exist_ok=True)
    maps = []
    for name in list_maps(MAPS):
        gm = GameMap(name, MAPS)
        t = Terrain(gm)
        rows = [["."] * gm.grid_width for _ in range(gm.grid_height)]
        for b in gm.blocks:
            if not b.block_type.is_spawn:
                rows[b.grid_y][b.grid_x] = b.block_type.to_char()
        # Where a player stands on two blocks, the one listed first in the map counts. That is the
        # left one, except in these cells (numbered as in Terrain).
        o, solid = t.order, t.code > 0
        right_first = [int(i) for i in np.flatnonzero(solid[:-1] & solid[1:] & (o[1:] < o[:-1]))]
        maps.append(dict(name=name, theme=gm.theme, rows=["".join(r) for r in rows],
                         spawns=[list(gm.spawn1), list(gm.spawn2)], rightFirst=right_first))
        for double in (True, False):
            s = strategies.Strategy(gm, double)
            parts = [s.land_flat, s.drop_flat, s.tagger_flat, np.round(s.chase_flat * 64)]
            assert all(p.min() >= 0 and p.max() < 65536 for p in parts)
            raw = b"".join(np.asarray(p).astype("<u2").tobytes() for p in parts)
            out = PLAY / "data" / f"{name.lower()}-{2 if double else 1}.dat"
            out.write_bytes(gzip.compress(raw, 9, mtime=0))
            print(f"{out.name}: {s.n} places to stand, {out.stat().st_size // 1024} KB", flush=True)
    (PLAY / "data" / "maps.json").write_text(json.dumps(maps, separators=(",", ":")), encoding="utf-8")


def runs(name, double, players=40, frames=900):
    """Random players in the real game: their inputs and where they went."""
    gm, rng = GameMap(name, MAPS), random.Random(f"{name}{double}")
    out = []
    for i in range(players):
        while True:
            x, y = rng.uniform(0, gm.width - 24), rng.uniform(0, gm.height - 36)
            box = Player(1, x, y).get_hitbox()
            if not any(b.get_rect().colliderect(box) for b in gm.get_nearby_blocks(x, y, 24, 36)):
                break
        p = Player(1, x, y, double)
        p.is_tagger = bool(i % 2)
        m = h = d = held = 0
        inputs, path = [], []
        for _ in range(frames):
            if rng.random() < 0.08: m = rng.choice((-1, 0, 1, 1, -1))
            if rng.random() < 0.12: h = 1 - h
            if rng.random() < 0.05: d = int(rng.random() < 0.3)
            if h and not held: p.start_jump()
            elif held and not h: p.end_jump()
            held = h
            p.drop_through = bool(d)
            p.update(DT, m, gm)
            inputs.append((m + 1) + 3 * h + 6 * d)
            path.append([p.x, p.y, p.vx, p.vy])
        out.append(dict(x=x, y=y, tagger=p.is_tagger, inputs=inputs, path=path))
    return dict(map=name, double=double, runs=out)


def judgements(name, count=12):
    """Random situations, plans for both sides, and what the real planner thinks of every pair."""
    gm = GameMap(name, MAPS)
    s = strategies.Strategy(gm, True)
    skill, rng, out = SKILLS["insane"], np.random.default_rng(5), []
    for i in range(count):
        pl = planning.Planner(s, skill, 1)
        def state(tagger):
            gx, gy = s.nodes[rng.integers(s.n)]
            p = Player(1, float(gx * 32 + 4), float((gy + 1) * 32 - 36))
            p.on_ground, p.is_tagger, p.vx = True, tagger, float(rng.uniform(-300, 300))
            p.tag_cooldown = float(rng.choice([0, 0, 0.4]))
            return PlayerState.of(p, hold=False)
        me, opp = state(bool(i % 2)), state(not i % 2)
        if i % 3 == 0: opp.x, opp.y = me.x, me.y
        left = int(rng.choice([20, 90, 600, 3000]))
        a, b = pl._candidates(30, None), pl._candidates(20, None)
        move, hold, drop = (np.concatenate(z, 1) for z in zip(planning.expand(a, 44), planning.expand(b, 44)))
        sim = BatchSim(s.terrain, 50)
        sim.load(slice(0, 30), me); sim.load(slice(30, None), opp)
        xs, ys = np.empty((44, 50), np.int16), np.empty((44, 50), np.int16)
        for f in range(44):
            sim.step(move[f], hold[f], drop[f]); xs[f], ys[f] = sim.x, sim.y
        value = pl._compare(sim, xs, ys, 30, me, opp, left)
        side = lambda q: dict(x=q.x, y=q.y, vx=q.vx, tagger=q.is_tagger, cooldown=q.cooldown, jumpMult=q.jump_mult)
        out.append(dict(me=side(me), opp=side(opp), left=left, a=a.tolist(), b=b.tolist(), value=value.tolist()))
    return dict(map=name, cases=out)


def check():
    names = list_maps(MAPS)
    data = dict(physics=[runs(n, d) for n in names for d in (True, False)], planner=[judgements(n) for n in names])
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "check.json"
        path.write_text(json.dumps(data))
        sys.exit(subprocess.run(["node", str(HERE / "tools" / "tag_check.mjs"), str(path)]).returncode)


check() if "--check" in sys.argv else export()
