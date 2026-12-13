#!/usr/bin/env python3
"""Board Game Island's own scene cameras (SCN0, files/mr001/scene/s001_*.branm), for the start of a game and of each round.

  s001_01 camera_op01  the flight in over the start, the game's opening (301 frames). The game plays it at 0.6x speed
                       from frame 10 and cuts away at about frame 205 (trace of 2026-12-12: eye matched to 0.01 units).
  s001_02 camera_in1   a slow circle high over the whole island (800 frames). Each round's title is shown over it,
                       from frame 316 at 0.25x speed.

Each kept frame is [eye x, y, z, aim x, y, z, fov y] in Party Island units (game units x 0.016; fov in degrees).
Written to js15/world/sceneCams.js.

Usage:  python3 tools/extract_scene_cams.py path/to/s001_01.branm(.lz) path/to/s001_02.branm(.lz)
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'wii'))
from lz import unlz
from scn0 import cameras, sample

S = 0.016
def load(p):
    raw = open(p, 'rb').read(); d = raw if raw[:4] == b'bres' else unlz(raw)
    tmp = p + '.unlz'; open(tmp, 'wb').write(d)
    try: return cameras(tmp)
    finally: os.remove(tmp)

def frames(F, a, b):
    out = []
    for f in range(a, b + 1):
        v = [sample(F[k], f) for k in ('px', 'py', 'pz', 'ax', 'ay', 'az')]
        out.append([round(x * S, 4) for x in v] + [round(sample(F['fovy'], f), 3)])
    return out

op = load(sys.argv[1])['cams']['camera_op01']['F']
inn = load(sys.argv[2])['cams']['camera_in1']['F']
data = {'op01': {'first': 0, 'frames': frames(op, 0, 300)}, 'in1': {'first': 300, 'frames': frames(inn, 300, 460)}}
out = os.path.join(os.path.dirname(__file__), '..', 'js15', 'world', 'sceneCams.js')
open(out, 'w').write('// Made by tools/extract_scene_cams.py from Board Game Island\'s scene cameras (s001_01 camera_op01, s001_02 camera_in1).\n'
                     '// Each frame: [eye x, y, z, aim x, y, z, fov y], Party Island units. `first`: the game frame of frames[0].\n'
                     f'export const SCENE_CAMS = {json.dumps(data, separators=(",", ":"))};\n')
print('op01', len(data['op01']['frames']), 'in1', len(data['in1']['frames']))
