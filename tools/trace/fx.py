#!/usr/bin/env python3
"""The effects (flashes, smoke, sparks...) exactly as the game drew them: every free quad in the board's own view, its corners in
the world, its picture, its colours and how the mixer was set up, frame by frame.

  python3 tools/trace/fx.py out.pkl first last seg_00255.wft ...
out: {'frames': {frame: [draw...]}, 'tex': {key: (w, h, RGBA bytes)}}; draw = (kind, corners (n x 3, seen from the camera), uv (n x 2) or None, colours (n x 4) or None, pictures, setup, projection when it is drawn flat)
setup = (mixer steps ((colour, alpha), ...), orders, konst choices, registers, konstants, blend, alpha test, depth, material colour, swap)
"""
import os, pickle, struct, sys, zlib
import numpy as np
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'wii')]
import ui

fl = lambda v: struct.unpack('>f', struct.pack('>I', v))[0]
SZ = ui.SIZES; CH = ui.CHARS


SEEN = {}


def picture(ram, addr, fmt, w, h):
    """GX pictures used by effects: I4 0, I8 1, IA4 2, IA8 3, RGB565 4, RGB5A3 5, RGBA8 6, CMPR 14."""
    bw, bh, bpp = {0: (8, 8, 4), 1: (8, 4, 8), 2: (8, 4, 8), 3: (4, 4, 16), 4: (4, 4, 16), 5: (4, 4, 16), 6: (4, 4, 32), 14: (8, 8, 4)}[fmt]
    W, H = (w + bw - 1) // bw * bw, (h + bh - 1) // bh * bh; d = np.frombuffer(ram.bytes(0x80000000 | addr if addr < 0x1800000 else 0x90000000 | addr & 0x3FFFFFF, W * H * bpp // 8), 'u1')
    tag = (zlib.crc32(d.tobytes()), fmt, w, h)
    if tag in SEEN: return SEEN[tag]
    out = np.zeros((H, W, 4), 'u1'); n = 0; size = bw * bh * bpp // 8
    for y in range(0, H, bh):
        for x in range(0, W, bw):
            b = d[n:n + size]; n += size
            if fmt == 3: q = b.reshape(4, 4, 2); t = np.dstack([q[..., 1]] * 3 + [q[..., 0]])
            elif fmt == 1: q = b.reshape(4, 8); t = np.dstack([q] * 4)
            elif fmt == 0: q = np.stack([b >> 4, b & 15], -1).reshape(8, 8) * 17; t = np.dstack([q] * 4)
            elif fmt == 2: q = b.reshape(4, 8); t = np.dstack([(q & 15) * 17] * 3 + [(q >> 4) * 17])
            elif fmt == 5:
                v = (b[0::2].astype(int) << 8 | b[1::2]).reshape(4, 4); o = v >> 15 == 1; t = np.zeros((4, 4, 4), 'u1')
                for k, (s5, s4) in enumerate(((10, 8), (5, 4), (0, 0))): t[..., k] = np.where(o, (v >> s5 & 31) * 255 // 31, (v >> s4 & 15) * 17)
                t[..., 3] = np.where(o, 255, (v >> 12 & 7) * 255 // 7)
            elif fmt == 6: q = b.reshape(2, 4, 4, 2); t = np.dstack([q[0, ..., 1], q[1, ..., 0], q[1, ..., 1], q[0, ..., 0]])
            else: raise ValueError(fmt)
            out[y:y + bh, x:x + bw] = t
    SEEN[tag] = out[:h, :w]; return SEEN[tag]


def draws(path, first, last, tex):
    H = []; ident = {}
    def hook(s, b, at, c, z, op, ram, out):
        flat = s['xf'][0x1026] != 0
        if (s['lo'] >> 9 & 3) != 1: return
        kind = op & 0xF8; f = op & 7; a, B, C = s['vat'][0][f], s['vat'][1][f], s['vat'][2][f]; bp = s['bp']; xf = s['xf']
        if kind not in (0x80, 0x90, 0x98, 0xA0): return
        t = a >> 1 & 7; dims = 3 if a & 1 else 2; scale = 1 if t == 4 else 1 / (1 << (a >> 4 & 31)); _, pos, col = ui.layout(s['lo'], s['hi'], s['vat'], f)
        cn = s['lo'] >> 13 & 3; ct = a >> 14 & 7; uvat = col + ui.index(cn, ui.COLOR[ct]) + ui.index(s['lo'] >> 15 & 3, ui.COLOR[a >> 18 & 7])
        P, U, K = [], [], []; ut = a >> 22 & 7; ud = 2 if a >> 21 & 1 else 1; us = 1 if ut == 4 else 1 / (1 << (a >> 25 & 31)); hasuv = s['hi'] & 3
        for k in range(c):
            q = at + k * z; m = b[q] & 63 if s['lo'] & 1 else xf[0x1018] & 63; M = [fl(v) for v in xf[m * 4:m * 4 + 12]]
            v = [w * scale for w in struct.unpack_from('>%d%s' % (dims, CH[t]), b, q + pos)] + [0] * (3 - dims)
            P.append([M[r * 4] * v[0] + M[r * 4 + 1] * v[1] + M[r * 4 + 2] * v[2] + M[r * 4 + 3] for r in range(3)])
            if hasuv == 1: U.append([w * us for w in struct.unpack_from('>%d%s' % (ud, CH[ut]), b, q + uvat)] + [0] * (2 - ud))
            elif hasuv: j = b[q + uvat] if hasuv == 2 else struct.unpack_from('>H', b, q + uvat)[0]; U.append([w * us for w in struct.unpack('>%d%s' % (ud, CH[ut]), ram.bytes(s['base'][4] + j * s['stride'][4], ud * SZ[ut]))])
            if cn == 1 and ct == 5: K.append(list(b[q + col:q + col + 4]))
        tm = None
        if U: # the picture's own placing (a matrix, when one is used)
            mi = xf[0x1018] >> 6 & 63
            if mi < 60: X = [fl(v) for v in xf[mi * 4:mi * 4 + 8]]; U = [[X[0] * u + X[1] * v + X[2] * 1 + X[3], X[4] * u + X[5] * v + X[6] * 1 + X[7]] for u, v in U]
        n = (bp[0] >> 10 & 15) + 1; ad = (bp[0x94] & 0xFFFFFF) << 5; fm, w, h = bp[0x88] >> 20 & 15, (bp[0x88] & 1023) + 1, (bp[0x88] >> 10 & 1023) + 1
        maps = sorted({(bp[0x28 + i // 2] >> (12 if i & 1 else 0) & 7) for i in range(n) if bp[0x28 + i // 2] >> (12 if i & 1 else 0) >> 6 & 1}); T = []
        for i in maps:
            ad = (bp[0x94 + i] & 0xFFFFFF) << 5; g = bp[0x88 + i]; fm, w, h = g >> 20 & 15, (g & 1023) + 1, (g >> 10 & 1023) + 1
            if w * h > 65536: T.append((i, 'screen')); continue                       # (a copy of the whole picture)
            try: im = picture(ram, ad, fm, w, h)
            except Exception as e: T.append((i, 'bad %x %d' % (ad, fm))); continue
            key = '%08x' % zlib.crc32(im.tobytes()); tex.setdefault(key, (w, h, im.tobytes())); T.append((i, key, bp[0x80 + i] & 15))
        setup = (tuple((bp[0xC0 + 2 * i], bp[0xC1 + 2 * i]) for i in range(n)), tuple(bp[0x28 + i] for i in range((n + 1) // 2)), tuple(bp[0xF6 + i] for i in range(8)), tuple(s.get('creg', [0] * 8)), tuple(s.get('konst', [0] * 8)), bp[0x41], bp[0xF3], bp[0x40], (xf[0x100C], xf[0x100A], xf[0x100E], xf[0x1010]))
        H.append((kind, np.array(P, 'f4'), np.array(U, 'f4') if U else None, np.array(K, 'u1') if K else None, tuple(T), setup, tuple(round(fl(v), 5) for v in xf[0x1020:0x1026]) if flat else None))
    for f, _ in ui.flat_draws(path, first, last, hook):
        yield f.number, list(H); H.clear()


if __name__ == '__main__':
    out = dict(frames={}, tex={})
    for p in sys.argv[4:]:
        for n, L in draws(p, int(sys.argv[2]), int(sys.argv[3]), out['tex']): out['frames'][n] = L
    open(sys.argv[1], 'wb').write(zlib.compress(pickle.dumps(out, 4), 1)); c = [len(v) for v in out['frames'].values()]
    print(len(c), 'frames', sum(c), 'draws', len(out['tex']), 'pictures')
