"""Which spaces are crossed out (someone was carried there, so the space does nothing), frame by frame, from one recording file.

  python3 crossed.py seg_00019.wft 019.t      -> {frame: [(strength 0-255, x, y, z as the camera sees it), ...]}

A space is drawn with its picture and a grey cross over it (mr001_t121); how strong the cross is stands in the first constant colour.
"""
import pickle, struct, sys, zlib
import ui
fl = lambda v: struct.unpack('>f', struct.pack('>I', v))[0]


def crossed(path):
    out = {}; cur = set()
    def hook(s, b, at, c, z, op, ram, o):
        bp = s['bp']; x = s['xf']
        if x[0x1026] == 1 or (bp[0xC0], bp[0xC1]) != (0xF8AF, 0xFFD0) or (bp[0] >> 10 & 15) != 2 or c > 16: return
        a = s.get('konst', [0])[0] >> 12 & 255
        if not a: return
        m = (b[at] & 63 if s['lo'] & 1 else x[0x1018] & 63) * 4
        cur.add((a, *(round(fl(x[m + k]), 1) for k in (3, 7, 11))))
    for f, _ in ui.flat_draws(path, 0, 1 << 30, hook):
        out[f.number] = sorted(cur); cur.clear()
    return out


if __name__ == '__main__':
    r = crossed(sys.argv[1]); open(sys.argv[2], 'wb').write(zlib.compress(pickle.dumps(r)))
    k = [f for f in r if r[f]]; print(sys.argv[1][-13:], len(r), 'frames', len(k), 'with a crossed space', k[:1], k[-1:])
