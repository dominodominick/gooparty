#!/usr/bin/env python3
"""The Mii animations the board uses, whole, straight out of a recording's memory: every frame of every bone.

  python3 tools/trace/clips.py seg_00020.wft assets/board-game-island/mii-clips.json

A clip: { n: frames, loop, b: { bone: [turns, places] } }; turns: base64 int16 x 4 a frame (/32767), places: base64 float32 x 3
a frame; one frame only where a bone holds still; sizes: float32 x 3, only for the few bones that change size. Frames 0 to n, both included. Nothing is thinned out.
"""
import base64, json, os, sys
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'wii')]
import numpy as np
from scene import wft, find, good, CHR, BASE
from chr0 import chr0, sample
from mdl0 import mdl0


def rot(R):
    x, y, z = np.radians(R); cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    return np.array([[cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz], [cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz], [-sy, sx * cy, cx * cy]])


def quat(m):
    t = np.trace(m)
    if t > 0: s = np.sqrt(t + 1) * 2; return np.array([(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4])
    i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3; s = np.sqrt(1 + m[i, i] - m[j, j] - m[k, k]) * 2; q = np.zeros(4)
    q[i] = s / 4; q[j] = (m[j, i] + m[i, j]) / s; q[k] = (m[k, i] + m[i, k]) / s; q[3] = (m[k, j] - m[j, k]) / s; return q


b64 = lambda a: base64.b64encode(a.tobytes()).decode()
for f in wft.frames(sys.argv[1]):
    r = f.ram; _, _, pl = find(r)
    if len(pl) == 4: break
a = pl[0]; M = r.u32(r.u32(a + 0x74) + 0xe8); i = 0 if M < 0x90000000 else 1
skel = {b['name']: b for b in mdl0(bytes(r.mem[i][M - BASE[i][1]:M - BASE[i][1] + 0x60000]), 0)['bones']}
b = r.u32(a + 0x7c); out = {}; scaled = set()
for k in range(1, 64):
    o = r.u32(b + 0x50 + 4 * k)
    if not good(o) or r.u32(o) not in CHR: continue
    c = r.u32(o + 0x2c); name = r.text(c + r.s32(c + 0x18)); j = 0 if c < 0x90000000 else 1
    C = chr0(bytes(r.mem[j][c - BASE[j][1]:c - BASE[j][1] + r.u32(c + 4)]) + bytes(r.mem[j][c - BASE[j][1] + r.u32(c + 4):c - BASE[j][1] + 0x200000]), 0); F = C['frames']; B = {}
    for bn, e in C['bones'].items():
        if bn not in skel: continue
        t, code, s = e['tracks'], e['code'], skel[bn]; ident = code >> 1 & 1; V = {}
        for key, rest, idv, flag in (('T', s['T'], (0, 0, 0), ident or code >> 2 & 1), ('R', s['R'], (0, 0, 0), ident or code >> 2 & 1), ('S', s['S'], (1, 1, 1), ident or code >> 3 & 1)):
            V[key] = np.array([[sample(x, f) if not isinstance(x, float) else x for x in t[key]] if key in t else (list(idv) if flag else list(rest)) for f in range(F + 1)], float)
        if np.abs(V['S'] - 1).max() > 1e-3: scaled.add((name, bn))
        Q = np.array([quat(rot(x)) for x in V['R']])
        for n in range(1, len(Q)):
            if Q[n] @ Q[n - 1] < 0: Q[n] = -Q[n]
        one = lambda A, eps: A[:1] if np.ptp(A, axis=0).max() < eps else A
        B[bn] = [b64(np.round(one(Q, 1e-6) * 32767).astype('<i2')), b64(one(V['T'], 1e-4).astype('<f4'))]
        if (name, bn) in scaled: B[bn].append(b64(V['S'].astype('<f4')))   # (the kicks stretch a leg)
    out[name] = dict(n=F, loop=int(bool(C['loop'])), b=B)
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':')); print(len(out), 'clips', os.path.getsize(sys.argv[2]) // 1024, 'KB; bones that change size:', scaled)
