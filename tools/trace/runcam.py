#!/usr/bin/env python3
"""The running camera of the real board, copied: js15/game/runCam.js.   python3 runcam.py a.z b.z ... (files of take.py)
While somebody runs the camera depends on nothing but where they are: it is the same each time they pass (to a unit or two). So for every step
from one space to the next one real pass is kept: where they were, how far off, how steep and from which side the camera looked, and at which
point over them. When a run begins the roll's shot goes over into that: how far along (distance, pitch) after how many frames, space by space."""
import json, os, pickle, sys, zlib
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from even import own_clock, pick, blend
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


def in_step(r):
    """The run put back into the game's own time (as even.py does with the turns): the camera and whoever runs are read a step apart now and then."""
    p, c, st = np.array(r['p'], float), np.array(r['c'], float), np.array(r['st']); n = len(p); r['p'], r['c'] = p, c
    if n < 6: return
    v = c[:, 3:6] - c[:, :3]; D = np.linalg.norm(v, axis=1); good = np.abs(D - 600) > 0.06                       # (now and then the point looked at is written down nearer, on the same line: 600 away)
    for i in range(n):
        w = [D[k] for k in range(max(0, i - 6), min(n, i + 7)) if good[k] and k != i]
        if len(w) > 3 and abs(D[i] - np.median(w)) > 25: a = [k for k in range(i - 1, max(-1, i - 8), -1) if good[k] and abs(D[k] - np.median(w)) <= 25][:1]; b = [k for k in range(i + 1, min(n, i + 8)) if good[k] and abs(D[k] - np.median(w)) <= 25][:1]; c[i, 3:6] = c[i, :3] + v[i] / D[i] * (np.mean([D[k] for k in a + b]) if a or b else np.median(w))
    far = np.linalg.norm(c[:, 3:6] - p, axis=1) > 700; K = np.where(~far)[0]                                    # (another camera of the game, read for a frame or two)
    if far.any() and len(K) > 3: c[far] = np.stack([np.interp(np.where(far)[0], K, c[K, j]) for j in range(6)], 1)
    s = np.linalg.norm(np.diff(p, axis=0), axis=1); g = []
    for i in range(n - 1):
        w = [x for x in s[max(0, i - 6):i + 7] if 1 < x < 250]; m = np.median(w) if len(w) > 3 else 0; g.append(1 if not m or s[i] > 250 or st[i] != 9 else min(3, int(round(s[i] / m))))
    G = np.concatenate([[0], np.cumsum(g)]).astype(int); N = int(G[-1]) + 1; X = np.concatenate([c[:, :3], (c[:, 3:6] - c[:, :3]) / np.linalg.norm(c[:, 3:6] - c[:, :3], axis=1)[:, None] * 400], 1)
    J = [int(i) for i in np.where(np.linalg.norm(np.diff(c[:, :3], axis=0), axis=1) > 200)[0]]; r['p'] = blend(p, pick(own_clock(p, G, 250, J), N), 250, p); r['c'] = blend(c, pick(own_clock(X, G, 200, J), N), 200, X); r['st'] = [int(st[a]) for a, _, _ in pick(G, N)]


for r in runs:
    in_step(r); r['shot'] = np.array([shot(c, p) for c, p in zip(r['c'], r['p'])]); n = len(r['p'])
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
def rows_of(ri, a, b):
    r = runs[ri]; rows = []; lastc = None; s = a
    while s > 0 and r['st'][s - 1] == 9: s -= 1
    e = b
    while e < len(r['st']) - 1 and r['st'][e + 1] == 9: e += 1
    lead = lambda i: r['shot'][min(max(i, s + 5), max(s + 5, e - 2), len(r['shot']) - 1)][[3, 5]]                                       # (the look ahead comes in the first frames of a run: boardScene.js does that itself)
    for i in range(a, b + 1):
        if not r['ok'][i]: continue
        cut = lastc is not None and (np.linalg.norm(r['c'][i][:3] - r['c'][lastc][:3]) > 120 + 60 * (i - lastc)); lastc = i; o = lead(i)
        rows.append([round(float(r['p'][i][0]), 1), round(float(r['p'][i][2]), 1), *[round(float(x), 2) for x in r['shot'][i][:3]], round(float(o[0]), 1), round(float(r['shot'][i][4]), 1), round(float(o[1]), 1), int(cut)])
    return rows
def apart(A, B):
    d = np.array(B[0][2:8], float) - np.array(A[-1][2:8], float); d[2] = ang(B[0][4], A[-1][4]); return d
# the passes that go best together: long on their way (the roll's shot left behind), and each beginning where the one before ends
STEPS = {}; SET = {}
for t in 'IV':
    K = sorted(k for q, k in best if q == t); C = {k: [(q[0], rows_of(*q[2:])) for q in sorted(best[(t, k)], reverse=True)[:14] if q[1] > 0.5] for k in K}; C = {k: [q for q in v if len(q[1]) > 2] for k, v in C.items()}; K = [k for k in K if C[k]]; tot = {}; frm = {}
    for k in K:
        own = [(75 - min(q[0], 75)) / 8 for q in C[k]]; tot[k] = []; frm[k] = []
        for j, q in enumerate(C[k]):
            if k - 1 in tot:
                c = [tot[k - 1][i] + min(40, abs((d := apart(p[1], q[1]))[0]) / 12 + abs(d[1]) * 2 + abs(d[2]) + np.abs(d[3:]).max() / 20) for i, p in enumerate(C[k - 1])]; i = int(np.argmin(c)); tot[k].append(c[i] + own[j]); frm[k].append(i)
            else: tot[k].append(own[j] + (min(tot[K[K.index(k) - 1]]) if K.index(k) else 0)); frm[k].append(None)
    j = None
    for k in reversed(K):
        if j is None: j = int(np.argmin(tot[k]))
        STEPS[t + str(k)] = C[k][j][1]; SET[t + str(k)] = min(C[k][j][0], 75); j = frm[k][j]
# --- where two passes meet they are made one: the one still on its way there gives way, or half each
odd = []
for key in sorted(STEPS):
    A, B = STEPS[key], STEPS.get(key[0] + str(int(key[1:]) + 1))
    if not B: continue
    d = apart(A, B); sa, sb = SET[key], SET[key[0] + str(int(key[1:]) + 1)]; big = abs(d[0]) > 30 or abs(d[1]) > 2 or abs(d[2]) > 3
    if big: odd.append((key, sa, sb, d.round(1).tolist()))
    if abs(d[0]) > 260 or abs(d[1]) > 16 or abs(d[2]) > 25: continue
    wa = 0.5 if abs(sa - sb) < 15 else 1.0 if sa < sb else 0.0
    for L, w in ((A[::-1], wa), (B, wa - 1)):
        if not w: continue
        m = next((i for i in range(1, len(L)) if L[i][8] or L[i - 1][8]), len(L))
        for i in range(m):
            f = 1 - i / m; f = f * f * (3 - 2 * f)
            for j in range(6): L[i][2 + j] = round(L[i][2 + j] + d[j] * w * f, 2)
print('ends that were apart', odd)
# --- steps nobody ever ran in the recording: evenly over from the end of the one before to the beginning of the one after (this alone is not copied)
for t in 'IV':
    for k in range(len(P[t]) - 1):
        a, b = STEPS.get(t + str(k - 1)), next((STEPS[t + str(q)] for q in range(k + 1, k + 3) if t + str(q) in STEPS), None)
        if t + str(k) in STEPS or not a: continue
        h = next((q for q in range(k + 1, k + 3) if t + str(q) in STEPS), k + 1); A = np.array(a[-1][2:8], float); Z = np.array((b or a)[0 if b else -1][2:8], float); Z[2] = A[2] + ang(Z[2], A[2]); p, q = P[t][k], P[t][k + 1]; n = max(2, int(round(np.hypot(*(q - p)[[0, 2]]) / 27.5)))
        STEPS[t + str(k)] = [[*[round(float(x), 1) for x in (p + (q - p) * i / n)[[0, 2]]], *[round(float(x), 2) for x in A + (Z - A) * i / n / (h - k)], 0] for i in range(n + 1)]; print('not recorded:', t + str(k))
for L in STEPS.values():                                                        # (what is left of being read a little early or late: a unit or two from frame to frame)
    c = [i for i, q in enumerate(L) if q[8]]; E = [0, *c, len(L)]
    for a, b in zip(E, E[1:]):
        if b - a < 5: continue
        X = np.array([q[2:8] for q in L[a:b]], float); X[:, 2] = np.degrees(np.unwrap(np.radians(X[:, 2]))); Y = X.copy(); Y[2:-2] = (X[:-4] + 4 * X[1:-3] + 6 * X[2:-2] + 4 * X[3:-1] + X[4:]) / 16; Y[1] = (X[0] + 2 * X[1] + X[2]) / 4; Y[-2] = (X[-1] + 2 * X[-2] + X[-3]) / 4
        for q, y in zip(L[a:b], Y): q[2:8] = [round(float(v), 2) for v in y]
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
    if i0 is None or i0 + 25 > len(r['p']) or abs(r['shot'][i0][0] - 500) > 30 or abs(r['shot'][i0][1] - 35) > 3: continue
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
