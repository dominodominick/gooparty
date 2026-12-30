"""The flat (2D) draws of a trace file: what the UI draws on each frame, in screen pixels (640 x 456), with its texture.

  python3 ui.py seg_00002.wft first last      one line per draw
  from ui import flat_draws; for frame, draws in flat_draws(path, first, last): draw = (x0, y0, x1, y1, texture address, format, w, h, alpha)
"""
import struct
import sys
import wft

SIZES = [1, 1, 2, 2, 4, 0, 0, 0]; KINDS = ['>u1', '>i1', '>u2', '>i2', '>f4']; CHARS = 'BbHhf'
COLOR = [2, 3, 4, 2, 3, 4, 0, 0]
index = lambda mode, direct: (0, direct, 1, 2)[mode]


def layout(lo, hi, vat, f):
    a, b, c = vat[0][f], vat[1][f], vat[2][f]
    at = (lo & 1) + bin(lo >> 1 & 255).count('1'); pos = at
    at += index(lo >> 9 & 3, (3 if a & 1 else 2) * SIZES[a >> 1 & 7])
    n = lo >> 11 & 3; nbt = a >> 9 & 1
    if n == 1: at += (9 if nbt else 3) * SIZES[a >> 10 & 7]
    elif n: at += (n - 1) * (3 if nbt and a >> 31 else 1)
    col = at
    at += index(lo >> 13 & 3, COLOR[a >> 14 & 7]) + index(lo >> 15 & 3, COLOR[a >> 18 & 7])
    for i, (e, t) in enumerate([(a >> 21, a >> 22), (b, b >> 1), (b >> 9, b >> 10), (b >> 18, b >> 19), (b >> 27, b >> 28), (c >> 5, c >> 6), (c >> 14, c >> 15), (c >> 23, c >> 24)]):
        at += index(hi >> 2 * i & 3, (2 if e & 1 else 1) * SIZES[t & 7])
    return at, pos, col


def flat_draws(path, first, last, hook=None):
    regs = {r.frame: r.data() for r in wft.records(path) if r.kind == wft.REGISTERS}
    s = None; buf = b''
    begin = max([f for f in regs if f < first], default=min(regs))
    for f in wft.frames(path):
        if f.number > last: return
        if s is None:
            if f.number == begin:
                x = struct.unpack('<4675I', regs[f.number][:18700])
                s = dict(bp=list(x[:256]), mask=x[256], lo=x[265], hi=x[266], vat=[list(x[267 + 8 * j:275 + 8 * j]) for j in range(3)], base=list(x[291:307]), stride=list(x[307:323]), xf=list(x[323:]), hook=hook)
                buf = regs[f.number][18700:]
            continue
        out = []
        buf += f.commands
        buf = buf[_run(s, buf, f.ram, out if f.number >= first else None):]
        if f.number >= first: yield f, out


def _run(s, b, ram, out):
    i = 0; n = len(b)
    while i < n:
        o = b[i]
        if o in (0, 0x48): i += 1; continue
        need = 6 if o == 8 else 5 if o in (0x10, 0x61) or 0x20 <= o < 0x40 else 9 if o == 0x40 else 3 if o >= 0x80 else 0
        assert need, hex(o)
        if i + need > n: break
        if o == 8:
            r = b[i + 1]; v = struct.unpack_from('>I', b, i + 2)[0]
            if r == 0x50: s['lo'] = v
            elif r == 0x60: s['hi'] = v
            elif 0x70 <= r < 0xA0: s['vat'][(r >> 4) - 7][r & 7] = v
            elif 0xA0 <= r < 0xB0: s['base'][r & 15] = v
            elif 0xB0 <= r < 0xC0: s['stride'][r & 15] = v
        elif o == 0x61:
            v = struct.unpack_from('>I', b, i + 1)[0]; r = v >> 24; m = s['mask']
            s['bp'][r] = s['bp'][r] & ~m & 0xFFFFFF | v & m; s['mask'] = v & 0xFFFFFF if r == 0xFE else 0xFFFFFF
            if r == 0x65: s.setdefault('tlut', {})[v & 0x3FF] = (s['bp'][0x64] & 0xFFFFFF) << 5              # (a palette put in place)
            if 0xE0 <= r < 0xE8: s.setdefault('konst' if v >> 23 & 1 else 'creg', [0] * 8)[r - 0xE0] = v & 0x7FFFFF   # (two sets of colours share these numbers)
        elif o == 0x10:
            c, a = struct.unpack_from('>HH', b, i + 1); c = (c & 15) + 1; need += 4 * c
            if i + need > n: break
            if a + c <= 0x1100: s['xf'][a:a + c] = struct.unpack_from('>%dI' % c, b, i + 5)
        elif 0x20 <= o < 0x40:
            k, v = struct.unpack_from('>HH', b, i + 1); arr = 12 + (o - 0x20) // 8; c = (v >> 12) + 1; a = v & 0xFFF
            s['xf'][a:a + c] = struct.unpack('>%dI' % c, ram.bytes(s['base'][arr] + k * s['stride'][arr], 4 * c))
        elif o == 0x40:
            a, z = struct.unpack_from('>II', b, i + 1)
            s['deep'] = s.get('deep', 0) + 1
            try: _run(s, ram.bytes(a, z), ram, out)
            except (AssertionError, IndexError, struct.error): pass                # (a stored list the game had already reused by the end of the frame)
            finally: s['deep'] -= 1
        else:
            c = struct.unpack_from('>H', b, i + 1)[0]; z, pos, col = layout(s['lo'], s['hi'], s['vat'], o & 7); need += c * z
            if i + need > n: break
            if out is not None and s['xf'][0x1026] == 1 and c: _flat(s, b, i + 3, c, z, pos, col, o & 7, ram, out)
            if out is not None and c and s.get('hook'): s['hook'](s, b, i + 3, c, z, o, ram, out)      # (every draw: see fx.py)
        i += need
    return i


def _flat(s, b, at, count, z, pos, col, f, ram, out):
    fl = lambda v: struct.unpack('>f', struct.pack('>I', v))[0]
    xf = s['xf']; a = s['vat'][0][f]; mode = s['lo'] >> 9 & 3; t = a >> 1 & 7; dims = 3 if a & 1 else 2; scale = 1 if t == 4 else 1 / (1 << (a >> 4 & 31))
    P = [fl(v) for v in xf[0x1020:0x1026]]; view = [fl(v) for v in xf[0x101A:0x1020]]
    xs = []; ys = []
    for k in range(count):
        q = at + k * z
        m = b[q] & 63 if s['lo'] & 1 else xf[0x1018] & 63
        M = [fl(v) for v in xf[m * 4:m * 4 + 12]]
        if mode == 1: v = struct.unpack_from('>%d%s' % (dims, CHARS[t]), b, q + pos)
        else:
            j = b[q + pos] if mode == 2 else struct.unpack_from('>H', b, q + pos)[0]
            v = struct.unpack('>%d%s' % (dims, CHARS[t]), ram.bytes(s['base'][0] + j * s['stride'][0], dims * SIZES[t]))
        v = [w * scale for w in v] + [0] * (3 - dims)
        x, y = (M[r * 4] * v[0] + M[r * 4 + 1] * v[1] + M[r * 4 + 2] * v[2] + M[r * 4 + 3] for r in (0, 1))
        xs.append((P[0] * x + P[1]) * view[0] + view[3] - 342); ys.append((P[2] * y + P[3]) * view[1] + view[4] - 342)
    bp = s['bp']; alpha = b[at + col + 3] if (s['lo'] >> 13 & 3) == 1 and (a >> 14 & 7) == 5 else 255
    out.append((min(xs), min(ys), max(xs), max(ys), (bp[0x94] & 0xFFFFFF) << 5, bp[0x88] >> 20 & 15, (bp[0x88] & 1023) + 1, (bp[0x88] >> 10 & 1023) + 1, alpha))


if __name__ == '__main__':
    for fr, d in flat_draws(sys.argv[1], int(sys.argv[2]), int(sys.argv[3])):
        print('frame', fr.number, len(d), 'flat draws')
        for x in d: print('  x %.0f..%.0f y %.0f..%.0f tex %08x fmt %d %dx%d alpha %d' % (x[0], x[2], x[1], x[3], *x[4:]))
