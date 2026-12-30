#!/usr/bin/env python3
"""Reads, from the drawing itself: the glow behind the bonus die (two pictures that always face us, with their turn and strength)
and the dice on the few frames where the game was still loading them under another name (their models are not in the list yet).
  python3 dicefix.py turn.json models.json out.json seg.wft ...      turn.json: from replay.py; writes it back completed, plus out.json (the glow, for overlay.py)"""
import sys, struct, json, base64, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ui, wft, numpy as np
turn, models, out = sys.argv[1:4]
J = json.load(open(turn)); S = J['src']; ix = {f: i for i, f in enumerate(S)}; fl = lambda v: struct.unpack('>f', struct.pack('>I', v))[0]
A, B = min(a for a, *_ in J['flatOn']), max(b for _, b, *_ in J['flatOn'])
GLOW = {19911840: 1, 19870624: 0}; DICE = {19671744: 'op001_dice00', 19755200: 'op001_dice03'}; got, dice = {}, {}
def hook(s, b, at, c, z, o, ram, o_):
    xf = s['xf']; bp = s['bp']
    if xf[0x1026] != 1 or abs(fl(xf[0x1020]) - 0.00234) > 2e-5 or cur[0] not in ix: return
    t = (bp[0x94] & 0xffffff) << 5; mi = xf[0x1018] & 63; M = [fl(v) for v in xf[mi * 4:mi * 4 + 12]]
    if t in GLOW and M[11] < -500: got.setdefault(ix[cur[0]], {})[GLOW[t]] = (M, xf[0x100c] & 255, fl(xf[0x500 + (xf[0x1050] & 63) * 4]))
    if t in DICE: dice.setdefault(DICE[t], {})[ix[cur[0]]] = M
cur = [0]; old = wft.frames
def frames(p, *k):
    for f in old(p, *k): cur[0] = f.number; yield f
ui.wft.frames = frames
for p in sys.argv[4:]:
    for _ in ui.flat_draws(p, S[A], S[B - 1] + 1, hook): pass
D = json.load(open(models)); G = {}
f32 = lambda s: np.frombuffer(base64.b64decode(s), '<f4')
P = [(f32(p['pos']).reshape(-1, 3)[[0, 3, 1, 2]], f32(p['uv']).reshape(-1, 2)[[0, 3, 1, 2]]) for p in D['models']['glow_dice03']['pieces']]
for i, g in got.items(): G[i] = [[(np.array(M).reshape(3, 4) @ np.c_[P[k][0], np.ones(4)].T).T.ravel().round(3).tolist(), (P[k][1] * z).ravel().tolist(), a] for k, (M, a, z) in sorted(g.items())]
json.dump(dict(pics=[D['textures'][D['models']['glow_dice03']['mats'][m]['tex'][0]] for m in ('glow5', 'glow6')], wrap=[5, 10], at=G), open(out, 'w'))
print(len(G), 'frames with the glow')
h = lambda m: np.vstack([np.array(m, 'f8').reshape(3, 4), [0, 0, 0, 1]])
for t in J['things']:
    if t['m'] not in dice: continue
    a = f32(t['m12']).reshape(-1, 12); row = {}; k = 0
    for x, y in t['on']:
        for i in range(x, y): row[i] = a[k]; k += 1
    d = dice[t['m']]; both = [i for i in d if i in row]; r = both[0]; view = np.eye(4)
    e = np.array([0, 1850., 1000.]); z = e - np.array([0, 100., 0]); z /= np.linalg.norm(z); x = np.cross([0, 1, 0], z); x /= np.linalg.norm(x); y = np.cross(z, x); view[:3, :3] = [x, y, z]; view[:3, 3] = -view[:3, :3] @ e
    L = np.linalg.inv(h(d[r])) @ view @ h(row[r]); off = max(abs(np.linalg.inv(view) @ h(d[i]) @ L - h(row[i]))[:3].max() for i in both); new = [i for i in d if i not in row and any(p <= i < q and t['m'] in w for p, q, w in J['flatOn'])]
    for i in new: row[i] = (np.linalg.inv(view) @ h(d[i]) @ L)[:3].ravel()
    on = []; M = []
    for i in sorted(row):
        if on and on[-1][1] == i: on[-1][1] += 1
        else: on.append([i, i + 1])
        M.append(row[i])
    t['on'] = on; t['m12'] = base64.b64encode(np.array(M, '<f4').tobytes()).decode(); print(t['m'], len(both), 'frames in both, at most', round(float(off), 3), 'apart;', 'filled in', new)
json.dump(J, open(turn, 'w'), separators=(',', ':'))
