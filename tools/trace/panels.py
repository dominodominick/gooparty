#!/usr/bin/env python3
"""The number beside the spike statue, frame by frame: four panels (5, 4, 3, 2) lie in one place, each with its own strength, and the old
number fades away over the new one.     python3 tools/trace/panels.py seg_NNNNN.wft out.p [first last]
out.p: {frame: {'panel': {5: strength, ...}, 'cover': (number, strength)}}.   turn.py picks up a .p that lies beside its .z."""
import os, pickle, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ui
AT = {0xbb5780: 5, 0xbb77c0: 4, 0xbb9800: 3, 0xbbb840: 2}                      # (where each number's picture lies in memory)
if __name__ == '__main__':
    cur, out = {}, {}
    def hook(s, b, at, c, z, op, ram, o):
        bp, xf = s['bp'], s['xf']; k = AT.get((bp[0x94] & 0xFFFFFF) << 5)
        if xf[0x1026] or not k: return
        if (bp[0xC0], bp[0xC1]) == (0x8FA8F, 0x8FFD0): cur.setdefault('panel', {})[k] = xf[0x100C] & 255
        elif (bp[0xC0], bp[0xC1]) == (0x8F8AF, 0x8F2F0): cur['cover'] = (k, xf[0x100C] & 255)
    a = [int(v) for v in sys.argv[3:5]] or [0, 1 << 30]
    for f, _ in ui.flat_draws(sys.argv[1], *a, hook): 
        if cur: out[f.number] = dict(cur)
        cur.clear()
    pickle.dump(out, open(sys.argv[2], 'wb')); print(os.path.basename(sys.argv[1]), len(out), 'frames')
