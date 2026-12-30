#!/usr/bin/env python3
"""How far every Mii's head is turned away from where his animation holds it: whoever's turn it is looks up at the camera, and the game
adds that after the bones are worked out.      python3 tools/trace/heads.py seg_NNNNN.wft out.h
out.h: {frame: {player: (x, y, z)}}, a turn about an axis in the head's own space, in degrees. turn.py picks up a .h that lies beside its .z."""
import os, pickle, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, wft
from scene import find, good, bones
HEAD = 0xBBDC                                             # (from a Mii's model to the head's finished place, 12 numbers; checked against the drawing)
def turned(A, C):
    A, C = (m[:, :3] / np.linalg.norm(m[:, :3], axis=0) for m in (A, C)); R = A.T @ C
    ang = np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1))
    if ang < 0.005: return (0.0, 0.0, 0.0)
    v = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]); return tuple(round(float(q), 2) for q in np.degrees(ang) * v / (np.linalg.norm(v) or 1))
if __name__ == '__main__':
    out = {}; miss = 0; pl = ()
    for n, f in enumerate(wft.frames(sys.argv[1])):
        r = f.ram
        if n % 6 == 0: pl = find(r)[2]
        e = out[f.number] = {}
        for a in pl:
            try:
                k = r.u32(a + 0x2dc); s = r.u32(a + 0x74)
                if not good(s): continue
                A = np.array(bones(r, a)['head'], 'f8').reshape(3, 4); C = np.array(r.floats(s + HEAD, 12), 'f8').reshape(3, 4)
                if not np.isfinite(C).all() or np.linalg.norm(A[:, 3] - C[:, 3]) > 40 or not 0.5 < np.linalg.norm(C[:, 0]) < 1.5: miss += 1; continue
                e[k] = turned(A, C)
            except Exception: miss += 1
    pickle.dump(out, open(sys.argv[2], 'wb')); print(os.path.basename(sys.argv[1]), len(out), 'frames', miss, 'heads not read')
