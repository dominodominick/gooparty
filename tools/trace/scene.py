"""Turns one trace file into a "scene": everything that is on the board on every frame.

  python3 scene.py seg_00013.wft out.pkl [first last]

out = {'frames': [Frame...], 'clips': [48 clip names of a Mii], 'nodes': {address: (id, kind, type, x, y, z)}}
Frame = (number, time, camera, players, models, ui)
  camera  = {which: (eye x3, target x3, up x3, fov)}          the board's camera: 50 degrees, near 7, far 60000 is 0; 1 is the dice's; 2 the flat things'
  players = {number: (x, y, z, rx, ry, rz, scale, state, node, next, steps, slot, face, ((clip, frame, weight), ...), expression, flags, matrix, view matrix)}
  models  = [(name, address, 12 matrix numbers, clip, clip frame, flags, camera)]    only those drawn on this frame
  ui      = [(x0, y0, x1, y1, texture, w, h, alpha)]
"""
import pickle, struct, sys, zlib
import numpy as np
import os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'wii'))
import wft, ui

from mdl0 import mdl0

CHR = (0x8020f838, 0x8020f7f0); SCN = (0x8020ff20, 0x8020fd18); BLEND = 0x8020f890
BASE = ((0, 0x80000000), (1, 0x90000000))
good = lambda a: 0x80000000 <= a < 0x81800000 or 0x90000000 <= a < 0x94000000


def find(r):
    cams, mdl, pl = [], [], []
    for i, b in BASE:
        w = r.mem[i].view('>u4').astype(np.uint32)
        for far, near, n in ((0x476A6000, 7.0, 0), (0x461C4000, 100.0, 1), (0x459C4000, 1.0, 2)):  # the board's, the dice's, the flat things'
            for k in np.nonzero(w == far)[0]:
                c = b + int(k) * 4 - 0xb8
                try:
                    if 1.3 < r.f32(c + 0xb0) < 1.8 and r.f32(c + 0xb4) == near: cams.append((n, c))
                except Exception: pass
        for k in np.nonzero((w == SCN[0]) | (w == SCN[1]))[0]:
            a = b + int(k) * 4
            try:
                m = r.u32(a + 0xe8)
                if r.bytes(m, 4) == b'MDL0': mdl.append((a, r.text(m + r.s32(m + 0x48))))
            except Exception: pass
    w = r.mem[0].view('>u4').astype(np.int64); k = len(w) - 0x100
    ok = (w[:k] > 0x80000000) & (w[2:k + 2] == w[:k] + 0xc) & (w[4:k + 4] == w[:k] + 0x20) & (w[0x17:k + 0x17] == w[:k] + 0x34) & (w[0x68:k + 0x68] == w[:k] + 0x54)
    for i in np.nonzero(ok)[0]:
        a = 0x80000000 + int(i) * 4
        if r.u32(a + 0x2dc) < 4: pl.append(a)
    return cams, mdl, pl


def view(cam):
    e, t, u = (np.array(cam[i:i + 3], float) for i in (0, 3, 6)); z = e - t; z = z / np.linalg.norm(z); x = np.cross(u, z); x /= np.linalg.norm(x)
    V = np.eye(4); V[:3, :3] = np.vstack([x, np.cross(z, x), z]); V[:3, 3] = -V[:3, :3] @ e
    return V


def mats(r, addrs, off):
    out = np.zeros((len(addrs), 4, 4)); out[:, 3, 3] = 1
    for i, a in enumerate(addrs): out[i, :3] = np.frombuffer(r.bytes(a + off, 48), '>f4').reshape(3, 4)
    return out


# A blender's children start at +0x50 and their weights at +0x250, both by slot. (Slot 0 is empty. Reading the children from
# +0x54 pairs every weight with the next slot's clip: build 148's mistake. Checked against the bones: tools/trace/bonecheck.mjs)
def mii(r, a, names):
    m = a + 0x5c; b = r.u32(m + 0x20); cl = []
    if good(b) and r.u32(b) == BLEND:
        ws = r.floats(b + 0x250, 64)
        for i, w in enumerate(ws):
            if w <= 0.0001 or w > 1.0001: continue
            o = r.u32(b + 0x50 + 4 * i)
            if not good(o) or r.u32(o) not in CHR: continue
            c = r.u32(o + 0x2c)
            if c not in names: names[c] = r.text(c + r.s32(c + 0x18)) if r.bytes(c, 4) == b'CHR0' else '?'
            cl.append((names[c], round(r.f32(o + 0x18), 2), round(w, 4)))
    p = r.floats(m + 0xa0, 9)
    return p[:3] + p[3:6] + (p[6], r.s32(a + 0x2fc), r.u32(a + 0x2e8), r.u32(a + 0x2ec), r.s32(a + 0x300), r.s32(a + 0x318)), tuple(cl)


def score0(c, W, G):
    return int((np.abs(view(c) @ W - G).max(axis=(1, 2)) < 1).sum())


def seen_from(live, W, G):
    """The camera most of the map's pieces were drawn with: view = (piece as seen) x (piece's own place) turned back."""
    C = {}
    for i, (a, n) in enumerate(live):
        if not n.startswith('m001'): continue
        try: V = G[i] @ np.linalg.inv(np.vstack([W[i][:3], [0, 0, 0, 1]]))
        except Exception: continue
        R = V[:3, :3]; e = -R.T @ V[:3, 3]
        if not np.isfinite(e).all() or np.abs(e).max() < 1 or np.abs(e).max() > 1e6: continue
        C.setdefault(tuple(np.round(e)), []).append((e, R))
    if not C: return None
    L = max(C.values(), key=len)
    if len(L) < 10: return None
    e, R = L[0]; t = e - R[2] * 600
    return tuple(map(float, (*e, *t, *R[1], 50.0)))


BONES = {}
def bones(r, a):
    """A Mii's bones as the game has worked them out: {name: world matrix, 12 numbers}."""
    s = r.u32(a + 0x74); M = r.u32(s + 0xe8); w = r.u32(s + 0xec)
    if M not in BONES:
        i = 0 if M < 0x90000000 else 1; o = M - BASE[i][1]
        BONES[M] = [(b['name'], b['mtx']) for b in mdl0(bytes(r.mem[i][o:o + 0x60000]), 0)['bones']]
    return {n: r.floats(w + 48 * k, 12) for n, k in BONES[M]}


def scene(path, first=0, last=1 << 30, flat=True, every=6, with_bones=False, hook=None, each=None):
    out = {'frames': [], 'nodes': {}}; names = {}; tex = {}; cams = mdl = pl = (); same = {}
    src = ui.flat_draws(path, first, last, hook) if flat else ((f, []) for f in wft.frames(path) if f.number >= first)
    for n, (f, draws) in enumerate(src):
        if f.number > last: break
        r = f.ram
        if n % every == 0: cams, mdl, pl = find(r)
        cam = {}; many = []
        for k, c in cams:
            try:
                e = r.floats(c + 0x74, 9)
                if any(e) and all(abs(v) < 1e6 for v in e): many.append((k, e[:3] + e[6:9] + e[3:6] + (r.f32(c + 0xac),))); cam[k] = e[:3] + e[6:9] + e[3:6] + (r.f32(c + 0xac),)
            except Exception: pass
        P = {}; who = {}
        for a in pl:
            try:
                v, cl = mii(r, a, names); s = r.u32(a + 0x5c + 0x18); face = r.u32(a + 0x23c)
                num = r.u32(a + 0x2dc); body = r.text(r.u32(s + 0xe8) + r.s32(r.u32(s + 0xe8) + 0x48)) if good(s) else ''
                if num in P and body == 'pl036': continue                      # (the winner gets a second, better body; the old one stands where it was)
                who[num] = a
                P[num] = v + (cl, r.u8(face + 0x159) if good(face) else 0, r.u32(s + 0xcc) if good(s) else 0, r.floats(s + 0x3c, 12) if good(s) else (), r.floats(s + 0x6c, 12) if good(s) else ())
                nd = v[8]
                if nd not in out['nodes'] and good(nd): out['nodes'][nd] = (r.u32(nd), r.u32(nd + 4), r.u32(nd + 8)) + r.floats(nd + 0x44, 3)
            except Exception: pass
        M = []; live = [(a, nm) for a, nm in mdl if r.u32(a) in SCN]
        with np.errstate(all='ignore'):
            W = mats(r, [a for a, _ in live], 0x3c); G = mats(r, [a for a, _ in live], 0x6c); on = np.full(len(live), -1)
            if sum(k == 0 for k, _ in many) > 1:                        # (more than one board camera: the one the models were drawn with)
                score = lambda c: int((np.abs(view(c) @ W - G).max(axis=(1, 2)) < 1).sum())
                cam[0] = max((c for k, c in many if k == 0), key=score)
            if not many or sum(k == 0 for k, _ in many) == 0 or score0(cam[0], W, G) < 3:   # no board camera found: worked out from the pieces of the map it drew
                c = seen_from(live, W, G)
                if c: cam[0] = c
            for k, c in cam.items():
                try: on[(np.abs(view(c) @ W - G).max(axis=(1, 2)) < 1)] = k     # (a model's view matrix is worked out only on frames it is on screen)
                except Exception: pass
        for i, (a, nm) in enumerate(live):
            if on[i] < 0: continue
            try:
                q = r.u32(a + 0x124); cn = None; fr = 0
                if good(q) and r.u32(q) in CHR:
                    c = r.u32(q + 0x2c); fr = round(r.f32(q + 0x18), 2)
                    if c not in names: names[c] = r.text(c + r.s32(c + 0x18)) if r.bytes(c, 4) == b'CHR0' else '?'
                    cn = names[c]
                elif good(q) and r.u32(q) == BLEND and nm[:2] != 'pl':      # (a creature: the same blender as a Mii)
                    best = 0
                    for j, w in enumerate(r.floats(q + 0x250, 24)):          # (the big red one keeps its clips from slot 8 on)
                        o = r.u32(q + 0x50 + 4 * j)
                        if not (0 < w <= 1.0001) or w < best or not good(o) or r.u32(o) not in CHR: continue
                        c = r.u32(o + 0x2c); best = w
                        if c not in names: names[c] = r.text(c + r.s32(c + 0x18)) if r.bytes(c, 4) == b'CHR0' else '?'
                        cn = names[c]; fr = round(r.f32(o + 0x18), 2)
                t = (nm, a, tuple(np.round(W[i, :3], 3).ravel().tolist()), cn, fr, r.u32(a + 0xcc), int(on[i]))
                if same.get(a) != t: same[a] = t
                M.append(same[a])
            except Exception: pass
        out['frames'].append((f.number, f.time, cam, P, M, draws))
        if each: each(f, r)
        if with_bones: out.setdefault('bones', []).append({k: bones(r, a) for k, a in who.items() if good(r.u32(a + 0x74))})
    return out


if __name__ == '__main__':
    a = [x for x in sys.argv if x != '-ui']
    o = scene(a[1], int(a[3]) if len(a) > 3 else 0, int(a[4]) if len(a) > 4 else 1 << 30, '-ui' in sys.argv)
    open(a[2], 'wb').write(zlib.compress(pickle.dumps(o, 4), 1))
