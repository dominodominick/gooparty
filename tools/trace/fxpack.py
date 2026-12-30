#!/usr/bin/env python3
"""A turn's effects, packed small beside it (ID.fx.gz.bin): the squares' corners and picture places as half floats, their colours as they
are, everything of a kind together, low bytes first and then high bytes (js15/trace/fxDraw.js reads them).
python3 tools/trace/fxpack.py turns/*.json.gz.bin   # takes the squares out of turns that still have them inside"""
import base64, gzip, json, sys
import numpy as np


def pack(q):
    q = np.asarray(q, '<f4').reshape(-1, 28); H = q[:, :20].astype('<f2').view('<u2'); C = q[:, 20:28].round().astype('<u2')
    P = np.stack([*H.T, C[:, 0] | C[:, 1] << 8, C[:, 2] | C[:, 3] << 8, C[:, 4] | C[:, 5] << 8, C[:, 6], C[:, 7]]) if len(q) else np.zeros((25, 0), '<u2')
    a = np.frombuffer(P.astype('<u2').tobytes(), 'u1').reshape(-1, 2); return gzip.compress(a[:, 0].tobytes() + a[:, 1].tobytes(), 9, mtime=0)


def save(out, J, q):
    """The turn without its squares, and the squares in their own file."""
    J['fx']['n'] = len(q); J['fx'].pop('q', None)
    if '.gz' not in out: raise SystemExit('a turn is written as .json.gz.bin')
    open(out, 'wb').write(gzip.compress(json.dumps(J, separators=(',', ':')).encode(), 9, mtime=0)); open(out.replace('.json.gz.bin', '.fx.gz.bin'), 'wb').write(pack(q))


if __name__ == '__main__':
    for f in sys.argv[1:]:
        J = json.loads(gzip.open(f).read())
        if 'q' in J.get('fx', {}): save(f, J, np.frombuffer(base64.b64decode(J['fx']['q']), '<f4').reshape(-1, 28))
