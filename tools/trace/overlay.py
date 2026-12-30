#!/usr/bin/env python3
"""Adds to a copied stretch (replay.py) what the game draws on top of the board: the effects, the cheering Miis and the clouds' turn.

  python3 overlay.py real-turn.json crowd.json out.json --fx fx_1.pkl fx_2.pkl ... --scenes seg_1.z ... --clouds "frame:degrees,..."
effects: one list for the whole stretch. For frame i: quads fxAt[i] to fxAt[i+1]; a quad = 4 corners (x, y, z from the camera) + 4 picture
places + two colours + which picture, how it is mixed, whether it is drawn flat with the dice, and whether things in front hide it: 28 numbers.
"""
import base64, io, json, pickle, sys, zlib
import numpy as np
from PIL import Image

b64 = lambda a, t='<f4': base64.b64encode(np.asarray(a, t).tobytes()).decode()
reg = lambda r, i: [(r[2 * i] & 0x7FF), (r[2 * i + 1] >> 12 & 0x7FF), (r[2 * i + 1] & 0x7FF), (r[2 * i] >> 12 & 0x7FF)]    # red, green, blue, see-through
A = sys.argv; opt = {}; k = None
for x in A[1:]:
    if x.startswith('--'): k = x; opt[k] = []
    else: opt.setdefault(k, []).append(x)
turn, crowd, out = opt[None]; J = json.load(open(turn)); S = J['src']; ix = {f: i for i, f in enumerate(S)}
F, TX = {}, {}
for p in opt['--fx']: q = pickle.loads(zlib.decompress(open(p, 'rb').read())); F.update(q['frames']); TX.update(q['tex'])
LERP, PLAIN = ((0x08248F, 0x08E670),), ((0x08F28F, 0x08FF90),)          # the two ways the game mixes an effect: between two colours by the picture; one colour x the picture
names, wraps, rows, at, lost, all_ = [], [], [], [0], 0, []
for i, f in enumerate(S):
    L = []
    for kind, P, U, K, T, st, flat in F.get(f, []):
        if st[0] not in (LERP, PLAIN) or not T or T[0][1] == 'screen' or st[5] not in (0x429, 0x4A9): continue
        if flat and abs(flat[0] - 0.00234) > 2e-5: continue                                  # (flat, but not with the dice)
        key = T[0][1]
        if key not in names: names.append(key); wraps.append(T[0][2] & 15)
        cr = st[3]; c0, c1 = reg(cr, 1), reg(cr, 2); mode = (1 if st[0] == PLAIN else 0) + (2 if st[5] == 0x4A9 else 0) + (4 if flat else 0) + (0 if st[7] & 1 else 8)
        q = [(0, 1, 2, 3)] if kind == 0x80 else [(j, j + 1, j + 3, j + 2) for j in range(0, len(P) - 2, 2)]
        for w in q: L.append([*P[list(w)].ravel(), *U[list(w)].ravel(), *[min(255, v) for v in c0], *[min(255, v) for v in c1[:3]], names.index(key) * 16 + mode])
    all_.append(L)
# a few frames' lists had been reused before they were read: a hole of up to 4 frames with effects on both sides shows the frame before it
i = 0
while i < len(all_):
    if not all_[i] and i and all_[i - 1]:
        j = i
        while j < len(all_) and not all_[j]: j += 1
        if j < len(all_) and j - i <= 4:
            for k_ in range(i, j): all_[k_] = all_[i - 1]; lost += 1
        i = j
    else: i += 1
if '--glow' in opt:         # (dicefix.py: the glow behind the bonus die, drawn before the sparkles)
    g = json.load(open(opt['--glow'][0])); g0 = len(names); names += ['glow0', 'glow1']; wraps += g['wrap']
    for i, L in g['at'].items(): all_[int(i)] = [[*p_, *u_, 0, 0, 0, a, 255, 255, 255, (g0 + k_) * 16 + 4] for k_, (p_, u_, a) in enumerate(L)] + all_[int(i)]
for L in all_: rows += L; at.append(len(rows))
J['fx'] = dict(at=at, q=b64(np.array(rows, 'f4')), pics=[], wrap=wraps)
for n in names:
    if n.startswith('glow'): J['fx']['pics'].append(g['pics'][int(n[4])]); continue
    w, h, d = TX[n]; b = io.BytesIO(); Image.frombytes('RGBA', (w, h), d).save(b, 'PNG'); J['fx']['pics'].append(base64.b64encode(b.getvalue()).decode())
print(len(rows), 'quads', len(names), 'pictures', lost, 'frames read from the frame before')
C = {}
for p in opt['--scenes']:
    for f in pickle.loads(zlib.decompress(open(p, 'rb').read()))['frames']:
        if f[0] in ix:
            for m in f[4]:
                if m[0] == 'np001_01' and m[3]: C.setdefault(m[1], {})[ix[f[0]]] = (m[2], m[4])
J['crowd'] = dict(who=[], **json.load(open(crowd)))
for a, d in sorted(C.items(), key=lambda x: min(x[1])):
    k0, k1 = min(d), max(d); M, fr = [], []
    for i in range(k0, k1 + 1):
        j = i
        while j not in d: j -= 1
        M.append(d[j][0]); fr.append(d[j][1] + (i - j))
    J['crowd']['who'].append(dict(on=[k0, k1 + 1], m=b64(M), f=b64(fr)))
J['clouds'] = [[int(x.split(':')[0]), float(x.split(':')[1])] for x in opt['--clouds'][0].split(',')]
json.dump(J, open(out, 'w'), separators=(',', ':')); print(len(C), 'Miis cheering', len(open(out).read()) // 1024, 'KB')
