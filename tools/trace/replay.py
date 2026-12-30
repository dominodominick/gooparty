#!/usr/bin/env python3
"""A stretch of a recording, copied frame by frame: every Mii, the camera and every piece of the board that moves.

  python3 tools/trace/replay.py out.json first last seg_00253.z seg_00254.z ...     (.z: scene files of scene.py)

Nothing is thinned out, smoothed or worked out: numbers are only rounded to what a float32 holds. Left out are the frames on
which the game had not moved on (the PC showed the same picture twice): there every number is the same as the frame before.
out: { n, first, src: [recording frame of each frame], cam: [9 numbers a frame], who: { player: { m, face, c } }, things: [...] }
  m: 12 numbers a frame, the Mii's own matrix; c: [[clip, frame, how much], ...] a frame.
  things: { m: model, m12 (one matrix, or one a frame), on: [[from, to], ...], c: [clip, frame] a frame, flat: drawn over the picture }
"""
import base64, json, pickle, sys, zlib
import numpy as np

b64 = lambda a: base64.b64encode(np.asarray(a, '<f4').tobytes()).decode()
out, a, b = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
F = []; last = None
for p in sys.argv[4:]:
    for f in pickle.loads(zlib.decompress(open(p, 'rb').read()))['frames']:
        if not a <= f[0] <= b: continue
        key = tuple((k, v[12], v[15]) for k, v in sorted(f[3].items()))
        if key != last: F.append(f)
        last = key
n = len(F); who = {}
names = sorted({c[0] for f in F for v in f[3].values() for c in v[12]})
for k in sorted(F[0][3]):
    V = [f[3][k] for f in F]
    who[k] = dict(m=b64([v[15] for v in V]), face=[int(v[13]) for v in V], c=[[[names.index(c[0]), c[1], c[2]] for c in v[12]] for v in V], state=[v[7] for v in V], steps=[v[10] for v in V])
T = {}
for i, f in enumerate(F):
    for m in f[4]:
        if m[0].startswith(('np', 'pl')) or m[6] == 2: continue
        T.setdefault((m[0], m[1], m[6]), {})[i] = m
things = []
for (name, _, cam), d in T.items():
    ks = sorted(d); M = np.array([d[k][2] for k in ks], 'f4'); same = np.ptp(M, axis=0).max() < 1e-4
    on = []
    for k in ks:
        if on and k == on[-1][1]: on[-1][1] = k + 1
        else: on.append([k, k + 1])
    clips = [d[k][3] for k in ks]
    if same and not any(clips) and name[:7] in ('m001_00', 'm001_01'): continue        # (the island itself: it is there already)
    e = dict(m=name, on=on, m12=b64(M[:1]) if same else b64(M)); e['flat'] = cam == 1
    if any(clips): e['c'] = [[c, round(d[k][4], 3)] for c, k in zip(clips, ks)]
    things.append(e)
json.dump(dict(n=n, first=F[0][0], src=[f[0] for f in F], clips=names, cam=b64([f[2][0][:9] for f in F]), who=who, things=things), open(out, 'w'), separators=(',', ':'))
import os; print(n, 'frames of', F[-1][0] - F[0][0] + 1, os.path.getsize(out) // 1024, 'KB', [(t['m'], len(t['on']), 'c' in t) for t in things])
