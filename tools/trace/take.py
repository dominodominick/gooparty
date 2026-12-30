#!/usr/bin/env python3
"""Everything a stretch of a recording shows, in one pass over a recording file: the scene (scene.py), the effects (fx.py's recipes), the
glow behind a bonus die, the dice as drawn, the clouds' turn, the flat pictures with what they show, the fades, and the small pictures.
  python3 take.py seg_00301.wft out.z [first last]        out: scene.py's dict + 'draw': {frame: {...}}, 'tex': {key: (w, h, RGBA)}, 'pics': {frame: PNG}"""
import io, os, pickle, struct, sys, zlib
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fx, ui, wft, scene
from PIL import Image

fl = lambda v: struct.unpack('>f', struct.pack('>I', v))[0]
RECIPES = {(0x08248F, 0x08E670), (0x08F28F, 0x08FF90)}; GLOW = (0x08F8AF, 0x08F2F0); CLOUD = 11419840
PH = 0.00313; PD = 0.00234


def take(path, first=0, last=1 << 30):
    tex = {}; D = {}; cur = {}; was = {}
    def key(*a):
        try: return name_of(*a)
        except IndexError: return '?'                                       # (a picture that is already gone)
    def name_of(ram, bp, k=0, tl=None):
        """A picture's name: its address and the check number of its bytes (worked out again when its first bytes change)."""
        ad = (bp[0x94 + k] & 0xFFFFFF) << 5; g = bp[0x88 + k]; fm, w, h = g >> 20 & 15, (g & 1023) + 1, (g >> 10 & 1023) + 1; a = 0x80000000 | ad if ad < 0x1800000 else 0x90000000 | ad & 0x3FFFFFF
        bits = {0: 4, 1: 8, 2: 8, 3: 16, 4: 16, 5: 16, 6: 32, 8: 4, 9: 8, 14: 4}.get(fm, 8); n = w * h * bits // 8; n = n if w * h < 200000 else 4096; c = zlib.crc32(ram.bytes(a, n))
        if fm in (8, 9) and tl and (bp[0x98 + k] & 0x3FF) in tl:      # (its palette: the same shapes come in several colours)
            t = tl[bp[0x98 + k] & 0x3FF]; c = zlib.crc32(ram.bytes(0x80000000 | t if t < 0x1800000 else 0x90000000 | t & 0x3FFFFFF, 32 if fm == 8 else 512), c)
        return '%08x' % zlib.crc32(struct.pack('>4I', c, fm, w, h))
    def hook(s, b, at, c, z, op, ram, out):
        bp = s['bp']; xf = s['xf']; flat = xf[0x1026] != 0; t0 = (bp[0xC0], bp[0xC1]); n = (bp[0] >> 10 & 15) + 1; p0 = fl(xf[0x1020]) if flat else 0
        if not flat and ('ui' in cur or 'full' in cur): was.clear(); was.update(cur); cur.clear()        # (a new picture begins: a frame's list can hold the one before it too)
        if n == 1 and t0 in RECIPES and bp[0x41] in (0x429, 0x4A9) and (not flat or abs(p0 - PD) < 2e-5): cur.setdefault('fx', []).append(quad(s, b, at, c, z, op, ram)); return
        if flat and out and c == 4:
            r = out[-1]
            if r[0] < 2 and r[1] < 2 and r[2] > 638 and r[3] > 470: cur.setdefault('full', []).append(((bp[0x94] & 0xFFFFFF) << 5, r[8], tuple(s.get('creg', [0] * 8)), tuple(s.get('konst', [0] * 8)), tuple(bp[0xE0:0xE8]), xf[0x100C], t0, bp[0x41], n))
        if not flat and t0 == (0x08F8AF, 0x0F2F0) and n == 2 and 'sea' not in cur and bp[0] >> 16 & 7: m = xf[0x1050] & 63; cur['sea'] = -fl(xf[0x507 + m * 4]) / 0.012       # (the river's waves: the water's place in its loop of 6000 frames)
        if not flat and 'fov' not in cur and xf[0x1022]: cur['fov'] = round(2 * float(np.degrees(np.arctan(1 / fl(xf[0x1022])))), 3)       # (how wide the camera really looked)
        if not flat and t0 == (0xF8AF, 0xFFD0) and n == 3 and xf[0x100C] >> 8 == 0xFFFFFF: cur['lava'] = max(cur.get('lava', 0), 255 - (xf[0x100C] & 255))          # (the spaces' own pictures give way to the -4 underneath: how far)
        if not flat and t0 == (0xF8AF, 0xFFD0) and n == 3 and c <= 16 and s.get('konst') and s['konst'][0] >> 12 & 255:      # (a space crossed out: somebody was carried there; see crossed.py)
            m = (b[at] & 63 if s['lo'] & 1 else xf[0x1018] & 63) * 4; cur.setdefault('cross', set()).add((s['konst'][0] >> 12 & 255, *(round(fl(xf[m + k_]), 1) for k_ in (3, 7, 11))))
        if not flat and bp[0xF1] and 'fog' not in cur: cur['fog'] = bp[0xF2] & 0xFFFFFF                   # (the colour of the haze)
        if not flat and t0 == (0x8248F, 0x8F2F0) and bp[0x41] == 0x34A9 and bp[0x88] >> 20 & 15 == 1 and 'smoke' not in cur: cur['smoke'] = round(fl(xf[0x507 + (xf[0x1050] & 63) * 4]), 5)       # (the volcano's smoke: how far its picture has moved)
        if not flat and xf[0x100E] >> 1 & 1 and xf[0x100A] in (0xA4897400, 0x73645500): m = xf[0x1018] & 63; cur.setdefault('miis', {}).setdefault(bp[0x4B], set()).add(tuple(round(fl(xf[m * 4 + k])) for k in (3, 7, 11)))      # (where Miis are drawn, before and after the picture is set aside)
        if flat and t0 == (0x8FFF8, 0x8FF90) and s.get('creg'): cur['ghost'] = ((bp[0x94] & 0xFFFFFF), s['creg'][2] >> 12 & 0x7FF)      # (the picture set aside, laid over again: whoever was drawn since shows through)
        if not flat and t0[0] == 0x8248F and n == 2 and bp[0x41] == 0x3429 and s.get('creg'): cur['rays'] = s['creg'][2] >> 12 & 0x7ff       # (how strong the light rays at the top are)
        if not flat:
            if (bp[0x94] & 0xFFFFFF) << 5 == CLOUD and 'cloud' not in cur: m = xf[0x1050] & 63; cur['cloud'] = float(np.degrees(np.arctan2(fl(xf[0x504 + m * 4]), fl(xf[0x500 + m * 4]))))
            return
        if abs(p0 - PD) < 2e-5:
            mi = xf[0x1018] & 63; M = tuple(fl(v) for v in xf[mi * 4:mi * 4 + 12])
            if M[11] > -500: return
            if t0 == GLOW and n == 1 and c == 4: cur.setdefault('glow', {})[key(ram, bp)] = (M, xf[0x100C] & 255, fl(xf[0x500 + (xf[0x1050] & 63) * 4]))
            elif c > 4: cur.setdefault('dice', {})[(bp[0x94] & 0xFFFFFF) << 5] = M
            return
        if abs(p0 - PH) < 2e-5 and out:
            r = out[-1]
            if r[2] - r[0] < 1 or c > 8: return
            uv = None
            if (s['lo'] >> 9 & 3) == 1 and (s['hi'] & 3) == 1:
                f = op & 7; a = s['vat'][0][f]; _, pos, col = ui.layout(s['lo'], s['hi'], s['vat'], f); ut = a >> 22 & 7; us = 1 if ut == 4 else 1 / (1 << (a >> 25 & 31)); q = at + col + ui.index(s['lo'] >> 13 & 3, ui.COLOR[a >> 14 & 7]) + ui.index(s['lo'] >> 15 & 3, ui.COLOR[a >> 18 & 7])
                U = [struct.unpack_from('>2%s' % ui.CHARS[ut], b, q + k * z) for k in range(c)]; uv = (round(min(u[0] for u in U) * us, 4), round(min(u[1] for u in U) * us, 4), round(max(u[0] for u in U) * us, 4), round(max(u[1] for u in U) * us, 4))
            cur.setdefault('ui', []).append((*[round(v, 1) for v in r[:4]], key(ram, bp, 0, s.get('tlut')), r[8], uv, tuple(s.get('creg', [0] * 8)[:8]), (r[6], r[7]), bp[0xC0], xf[0x100C], tuple(s.get('konst', [0] * 8)[:8]), n, tuple((bp[0xC2 + 2 * i], bp[0xC3 + 2 * i], bp[0xF6 + (i + 1) // 2]) for i in range(min(n - 1, 3))), vcol(s, b, at, c, z, op), bp[0xF6] & 15))   # (the last: how its colours are swapped round: 6 blue, 2 green)
    def vcol(s, b, at, c, z, op):
        """The corners' own colours, when they have them."""
        f = op & 7; a = s['vat'][0][f]
        if (s['lo'] >> 13 & 3) != 1 or (a >> 14 & 7) != 5: return None
        k = at + ui.layout(s['lo'], s['hi'], s['vat'], f)[2]; return tuple(bytes(b[k + j * z:k + j * z + 4]).hex() for j in range(c))
    def quad(s, b, at, c, z, op, ram):
        kind = op & 0xF8; f = op & 7; a = s['vat'][0][f]; bp = s['bp']; xf = s['xf']; t = a >> 1 & 7; dims = 3 if a & 1 else 2; scale = 1 if t == 4 else 1 / (1 << (a >> 4 & 31)); _, pos, col = ui.layout(s['lo'], s['hi'], s['vat'], f)
        uvat = col + ui.index(s['lo'] >> 13 & 3, ui.COLOR[a >> 14 & 7]) + ui.index(s['lo'] >> 15 & 3, ui.COLOR[a >> 18 & 7]); ut = a >> 22 & 7; ud = 2 if a >> 21 & 1 else 1; us = 1 if ut == 4 else 1 / (1 << (a >> 25 & 31)); P = []; U = []
        for k in range(c):
            q = at + k * z; m = b[q] & 63 if s['lo'] & 1 else xf[0x1018] & 63; M = [fl(v) for v in xf[m * 4:m * 4 + 12]]
            if (s['lo'] >> 9 & 3) != 1: return None
            v = [w * scale for w in struct.unpack_from('>%d%s' % (dims, ui.CHARS[t]), b, q + pos)] + [0] * (3 - dims); P.append([M[r * 4] * v[0] + M[r * 4 + 1] * v[1] + M[r * 4 + 2] * v[2] + M[r * 4 + 3] for r in range(3)])
            if s['hi'] & 3 == 1: U.append([w * us for w in struct.unpack_from('>%d%s' % (ud, ui.CHARS[ut]), b, q + uvat)] + [0] * (2 - ud))
            else: j = b[q + uvat] if s['hi'] & 3 == 2 else struct.unpack_from('>H', b, q + uvat)[0]; U.append([w * us for w in struct.unpack('>%d%s' % (ud, ui.CHARS[ut]), ram.bytes(s['base'][4] + j * s['stride'][4], ud * ui.SIZES[ut]))])
        mi = xf[0x1018] >> 6 & 63
        if mi < 60: X = [fl(v) for v in xf[mi * 4:mi * 4 + 8]]; U = [[X[0] * u + X[1] * v + X[2] + X[3], X[4] * u + X[5] * v + X[6] + X[7]] for u, v in U]
        ad = (bp[0x94] & 0xFFFFFF) << 5; g = bp[0x88]
        try: im = fx.picture(ram, ad, g >> 20 & 15, (g & 1023) + 1, (g >> 10 & 1023) + 1)
        except Exception: return None
        k = '%08x' % zlib.crc32(im.tobytes()); tex.setdefault(k, (im.shape[1], im.shape[0], im.tobytes()))
        return (kind, np.array(P, 'f4'), np.array(U, 'f4'), k, bp[0x80] & 15, (bp[0xC0], bp[0xC1]), tuple(s.get('creg', [0] * 8)), bp[0x41], bp[0x40] & 1, flat_(xf))
    flat_ = lambda xf: int(xf[0x1026] != 0)
    def each(f, r):
        if 'ui' not in cur and was: cur.update({k: v for k, v in was.items() if k not in cur})
        D[f.number] = dict(cur); cur.clear(); was.clear()
    o = scene.scene(path, first, last, hook=hook, each=each, with_bones=True)
    k = o['frames'][0][0]                                                     # (the first frames, before the drawing can be read: their scene alone)
    a = scene.scene(path, first, k - 1, flat=False, with_bones=True) if k > first else None
    if a and a['frames']: o['frames'] = [f for f in a['frames'] if f[0] < k] + o['frames']; o['bones'] = a['bones'][:len(o['frames']) - len(o['bones'])] + o['bones']; o['nodes'].update(a['nodes'])
    for i, f in enumerate(o['frames']): o['frames'][i] = f[:5]
    P = {}; pic = None
    for r in wft.records(path):
        if r.kind != wft.PICTURE: continue
        d = np.frombuffer(r.data(), np.uint8); pic = d.copy() if pic is None else pic ^ d
        if first <= r.frame <= last: b = io.BytesIO(); Image.fromarray(wft.picture_rgb(pic)).save(b, 'JPEG', quality=92); P[r.frame] = b.getvalue()
    o.update(draw=D, tex=tex, pics=P); return o


if __name__ == '__main__':
    a = sys.argv; o = take(a[1], *map(int, a[3:5])); open(a[2], 'wb').write(zlib.compress(pickle.dumps(o, 4), 1)); print(os.path.basename(a[1]), len(o['frames']), 'frames', len(o['pics']), 'pictures', os.path.getsize(a[2]) // 1024, 'KB')
