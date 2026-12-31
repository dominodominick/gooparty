#!/usr/bin/env python3
"""The running camera of the real board, copied: js15/game/runCam.js.   python3 runcam.py a.z b.z ... (files of take.py)
While somebody runs the camera depends on nothing but where they are: it is the same each time they pass (to a unit or two). So for every step
from one space to the next one real pass is kept: where they were, how far off, how steep and from which side the camera looked, and at which
point over them. When a run begins the roll's shot goes over into that: how far along (distance, pitch) after how many frames, space by space."""
import json, os, pickle, sys, zlib
import numpy as np
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'); B = open(R + '/js15/game/boardMap.js').read(); B = json.loads(B[B.index('{'):B.rindex('}') + 1])
P = {'I': np.array(B['island'])[:, :3], 'V': np.array(B['volcano'])[:, :3]}
files = {int(os.path.basename(f)[:3]): f for f in sys.argv[1:]}
runs = []; rolls = {}; cur = prev = last = None
for k in sorted(files):
    q = pickle.loads(zlib.decompress(open(files[k], 'rb').read()))
    gap = last is None or k != last + 1; cold = gap or cur is not None
    if gap: cur = None; prev = None
    last = k
    for f in q['frames']:
        key = tuple((s, v[12], v[15]) for s, v in sorted(f[3].items())) + (f[2].get(0, ())[:9], tuple(m[4] for m in f[4] if m[3]))
        if key == prev or 0 not in f[2]: continue
        prev = key; c = np.array(f[2][0][:6]); lava = any('m001_10' in str(m[0]) for m in f[4] if m[3]) if False else None
        s = next((s for s, v in f[3].items() if v[7] in (9, 18)), None)
        for s5, v in f[3].items():
            if v[7] in (5, 6): rolls.setdefault((round(v[0]), round(v[1]), round(v[2])), []).append((c, v[:3]))
        if s is None: cur = None; cold = False; continue
        v = f[3][s]
        if cur is None or cur['s'] != s: cur = dict(s=s, f0=f[0], st=[], p=[], c=[], cold=cold); runs.append(cur)
        cur['st'].append(v[7]); cur['p'].append(v[:3]); cur['c'].append(c)


def shot(c, p):
    v = c[:3] - c[3:6]; d = float(np.linalg.norm(v)); return [d, float(np.degrees(np.arcsin(v[1] / d))), float(np.degrees(np.arctan2(v[0], v[2]))), *(c[3:6] - p).tolist()]
def ang(a, b): return (a - b + 540) % 360 - 180


for r in runs:
    r['p'] = np.array(r['p'], float); r['c'] = np.array(r['c'], float); r['shot'] = np.array([shot(c, p) for c, p in zip(r['c'], r['p'])]); n = len(r['p'])
    # (now and then another camera of the game is read for a few frames: 600 away exactly; and one frame from elsewhere where two files meet)
    r['ok'] = np.abs(r['shot'][:, 0] - 600) > 0.06
    for i in range(1, n - 1):
        a, b, c = r['c'][i - 1][:3], r['c'][i][:3], r['c'][i + 1][:3]
        if np.linalg.norm(a - c) < 120 < 250 < np.linalg.norm(a - b): r['ok'][i] = False
    vol = r['p'][0]; dI = min(np.linalg.norm(P['I'] - vol, axis=1)); dV = min(np.linalg.norm(P['V'] - vol, axis=1)); r['t'] = 'V' if dV < dI else 'I'


def passes(r):
    Q = P[r['t']]; p = r['p']; out = {}
    for k in range(len(Q)):
        d = np.hypot(p[:, 0] - Q[k][0], p[:, 2] - Q[k][2]) + np.abs(p[:, 1] - Q[k][1]) * 0.5
        out[k] = [j for j in range(len(d)) if d[j] < 60 and d[j] == d[max(0, j - 6):j + 7].min()]
    return out


best = {}
for ri, r in enumerate(runs):
    if len(r['p']) < 8: continue
    X = passes(r)
    for k in range(len(P[r['t']]) - 1):
        for a in X[k]:
            for b in X[k + 1]:
                if b <= a or b - a > 260 or any(a < c < b for q in (k, k + 1) for c in X[q]) or not all(s == 9 for s in r['st'][a + 1:b + 1]): continue
                s = a
                while s > 0 and r['st'][s - 1] == 9: s -= 1
                fresh = 0 if r['shot'][s][0] < 510 and abs(r['shot'][s][1] - 35) < 2 else 5 if r['cold'] and s == 0 else 200                        # (began with the roll's shot, or already on the way)
                best.setdefault((r['t'], k), []).append((min(a - s + fresh, 75), float(r['ok'][a:b + 1].mean()), ri, a, b))
STEPS = {}
for key, L in best.items():
    _, _, ri, a, b = max(L); r = runs[ri]; rows = []; lastc = None
    for i in range(a, b + 1):
        if not r['ok'][i]: continue
        cut = lastc is not None and (np.linalg.norm(r['c'][i][:3] - r['c'][lastc][:3]) > 120 + 60 * (i - lastc)); lastc = i
        rows.append([round(float(r['p'][i][0]), 1), round(float(r['p'][i][2]), 1), *[round(float(x), 1) for x in r['shot'][i][:3]], *[round(float(x)) for x in r['shot'][i][3:]], int(cut)])
    STEPS[key[0] + str(key[1])] = rows
# --- the roll's shot of each space: the angle it looks from
TURN = {}
for key, L in rolls.items():
    p = np.array(L[0][1], float); t = 'V' if min(np.linalg.norm(P['V'] - p, axis=1)) < min(np.linalg.norm(P['I'] - p, axis=1)) else 'I'; d = np.linalg.norm(P[t] - p, axis=1); k = int(d.argmin())
    if d[k] > 60: continue
    S = [shot(c, p) for c, _ in L]; S = [s for s in S if abs(s[0] - 500) < 3 and abs(s[1] - 35) < 1]
    if len(S) > 20: TURN[t + str(k)] = round(float(np.median([s[2] for s in S])), 1)
# --- how the roll's shot goes over into the run's
def at(t, p):
    A = [(q, k) for k, rows in STEPS.items() if k[0] == t for q in rows]; d = [abs(q[0] - p[0]) + abs(q[1] - p[2]) for q, _ in A]; return A[int(np.argmin(d))][0]
START = {}
for r in runs:
    i0 = next((i for i, s in enumerate(r['st']) if s == 9), None)
    if i0 is None or i0 + 25 > len(r['p']) or abs(r['shot'][i0][0] - 500) > 8 or abs(r['shot'][i0][1] - 35) > 2: continue
    d = np.linalg.norm(P[r['t']] - r['p'][i0], axis=1); k = int(d.argmin()); w = []
    fwd = k == 0 or np.linalg.norm(P[r['t']][k - 1] - r['p'][i0 + 12]) > np.linalg.norm(P[r['t']][k - 1] - r['p'][i0])
    if d[k] > 60 or not fwd: continue
    for i in range(i0, min(len(r['p']), i0 + 90)):
        if r['st'][i] != 9: break
        g = at(r['t'], r['p'][i]); s = r['shot'][i]; 
        w.append(None if not r['ok'][i] else [round(float(np.clip((s[0] - 500) / (g[2] - 500 or 1), 0, 1)), 3) if abs(g[2] - 500) > 20 else None, round(float(np.clip((35 - s[1]) / (35 - g[3] or 1), 0, 1)), 3) if abs(35 - g[3]) > 3 else None])
    name = r['t'] + str(k)
    if name not in START or len(w) > len(START[name]): START[name] = w
for name, w in START.items():                                                 # (holes filled in between; ends when both are there)
    for j in (0, 1):
        v = [x[j] if x else None for x in w]; K = [i for i, x in enumerate(v) if x is not None] or [0]; v = np.interp(range(len(v)), K, [v[i] if v[i] is not None else 1 for i in K]); v = np.maximum.accumulate(v)
        for i in range(len(w)): w[i] = w[i] or [0, 0]; w[i][j] = round(float(v[i]), 3)
    n = next((i for i, x in enumerate(w) if min(x) > 0.985), len(w)); START[name] = [x for x in w[:n + 1]]
print('steps', len(STEPS), 'missing', [k for k in range(79) if f'I{k}' not in STEPS], [k for k in range(9) if f'V{k}' not in STEPS]); print('roll shots', len(TURN), 'run starts', {k: len(w) for k, w in sorted(START.items(), key=lambda x: (x[0][0], int(x[0][1:])))})
print('steps with a cut', {k: sum(q[-1] for q in v) for k, v in STEPS.items() if any(q[-1] for q in v)})
order = lambda d: dict(sorted(d.items(), key=lambda x: (x[0][0], int(x[0][1:]))))
open(R + '/js15/game/runCam.js', 'w').write('// Generated by tools/trace/runcam.py. Do not edit. The real board\'s running camera (game units, degrees), copied from a recording.\n'
    '// RUN[space]: on the way to the next space, frame by frame: [x, z of the Mii, distance, pitch, angle, the point looked at from the Mii (x, y, z), 1 = a cut]\nexport const RUN = {\n' + ''.join(f"  {k}: {json.dumps(v, separators=(',', ':'))},\n" for k, v in order(STEPS).items()) + '};\n'
    '// TURN_YAW[space]: the side the roll\'s shot looks from (500 away, 35 degrees up).\nexport const TURN_YAW = ' + json.dumps(order(TURN), separators=(',', ':')) + ';\n'
    '// START[space]: how far the roll\'s shot has gone over into the run\'s, frame by frame: [distance, pitch], 0 to 1.\nexport const START = {\n' + ''.join(f"  {k}: {json.dumps(v, separators=(',', ':'))},\n" for k, v in order(START).items()) + '};\n')
