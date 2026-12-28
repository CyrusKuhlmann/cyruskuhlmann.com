"""Turns Hyperion's flight log into the small file the replay on /projects/hyperion/ plays.

    python tools/hyperion_match.py "../Hyperion/runs/phase5/real/ladder_1662_0.npz"

The log has every packet of a real Rocket League match (120 a second). This keeps play only
(no countdowns, no goal replays), at 30 frames a second. Needs numpy.
"""
import json, sys
from pathlib import Path
import numpy as np

HZ = 30
LEAD = 0.7  # seconds shown before the cars are let go
OUT = Path(__file__).resolve().parents[1] / "projects" / "hyperion"

z = np.load(sys.argv[1])
rows, name = z["rows"], [str(c) for c in z["columns"]]
# "seconds" appears twice (time of the packet, time to decide); index() finds the first.
col = lambda n: rows[:, name.index(n)]
t, phase = col("seconds"), col("phase")
score = np.stack([col("score_blue"), col("score_orange")], 1)
KICKOFF, ACTIVE = 2, 3

starts = np.flatnonzero((phase == KICKOFF) & (np.roll(phase, 1) != KICKOFF))
goals = np.flatnonzero(np.abs(np.diff(score, axis=0)).sum(1)) + 1

frames, points = [], []
for i, a in enumerate(starts):
    after = goals[goals > a]
    b = after[0] - 1 if len(after) else len(rows) - 1
    first = max(t[a] - LEAD, t[a - 1] if phase[a - 1] != 1 else t[a] - LEAD)
    clock = np.arange(first, t[b], 1 / HZ)
    lo = np.searchsorted(t, clock).clip(0, len(t) - 1)
    line = lambda n: np.interp(clock, t, col(n))
    near = lambda n: col(n)[lo]
    f = [line(n) for n in ("bx", "by", "bz")]
    for p in "01":
        f += [line(f"{n}_{p}") for n in ("px", "py", "pz")]
        f += [near(f"{n}_{p}") * 10000 for n in ("pitch", "yaw", "roll")]
        burning = (near(f"i_boost_{p}") > 0) & (near(f"boost_{p}") > 0)
        f += [near(f"boost_{p}").round() + 128 * burning]
    pads = np.stack([near(f"pad{k}_active") for k in range(34)], 1).astype(int)
    for w in range(3):
        bits = pads[:, w * 15:w * 15 + 15]
        f += [(bits << np.arange(bits.shape[1])).sum(1)]
    at = sum(len(x) for x in frames)
    frames.append(np.stack(f, 1))
    end = score[b + 1].astype(int).tolist() if len(after) else None
    points.append(dict(start=at, score=score[a].astype(int).tolist(), end=end))

data = np.concatenate(frames).round()
assert np.abs(data).max() < 32768
data.astype("<i2").tofile(OUT / "match.bin")
big = lambda x, y: abs(x) == 3584 and y == 0 or abs(x) == 3072 and abs(y) == 4096
info = dict(hz=HZ, stride=data.shape[1], frames=len(data), points=points,
            pads=[[int(x), int(y), int(big(x, y))] for x, y, _ in z["pads"]])
(OUT / "match.json").write_text(json.dumps(info, separators=(",", ":")))
print(f"{len(data)} frames, {len(data) / HZ:.0f} s, {len(points)} points, {data.nbytes // 4 // 1024} KB")
print([p["end"] for p in points])
