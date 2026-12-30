#!/usr/bin/env python3
"""Every animated model of Board Game Island, straight from the game's files, for js15/trace/wiiModel.js.

  python3 tools/extract_models.py path/to/files/mr001 assets/board-game-island/models.json

For each model: its bones, its drawing pieces (points, colours, texture places, skin weights), how each material is mixed
with the picture behind it, its textures; and its clips: bone tracks (CHR0), which pieces show (VIS0), colours and
see-through (CLR0) and sliding textures (SRT0). Nothing is changed or tidied up on the way.
"""
import base64, glob, io, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'wii'))
import numpy as np
from PIL import Image
from lz import unlz
from brres import brres, be, group
from mdl0 import mdl0
from mesh import read_obj
from tex0 import tex0
from chr0 import chr0, read_track, sample

SRC, OUT = sys.argv[1], sys.argv[2]
WANT = '''m001_10 m001_11 m001_12 m001_20 m001_21 m001_22 m001_23 m001_25 m001_26 m001_27 m001_28 m001_29 m001_30 m001_31 m001_35 m001_35l m001_36
m001_40 m001_41 m001_43 m001_44 m001_50 m001_52 m001_60 m001_61 m001_62 m001_70 m001_78 m001_81 m001_82 m001_83 m001_84'''.split()
rd = lambda p: (lambda a: a if a[:4] == b'bres' else unlz(a))(open(p, 'rb').read())
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
r = lambda x, n=4: round(float(x), n)
textures = {}


def material(d, a):
    """How a material mixes: [see-through, source factor, destination factor, cull, alpha test, layers]."""
    flags = be('I', d, a + 0x10)[0]; cull = be('I', d, a + 0x18)[0]
    dl = a + be('i', d, a + 0x3c)[0]; out = dict(cull=cull); bp = {}
    p = dl
    while p < dl + 0x20 and d[p] in (0x61, 0):
        if d[p] == 0: p += 1; continue
        v = be('I', d, p + 1)[0]; bp.setdefault(v >> 24, v & 0xffffff); p += 5
    if 0x41 in bp:
        v = bp[0x41]; out['blend'] = [v & 1, v >> 8 & 7, v >> 5 & 7]      # on, source, destination
    if 0xF3 in bp:
        v = bp[0xF3]; out['test'] = [v & 255, v >> 8 & 255, v >> 16 & 7, v >> 19 & 7, v >> 22 & 3]
    if 0x40 in bp: out['z'] = [bp[0x40] & 1, bp[0x40] >> 4 & 1]
    # the mixer's first colour (what a piece with no picture of its own is painted), and where each picture's places come from
    reg = {}; p = dl; rows = {}
    while p < dl + 0x180:
        if d[p] == 0x61: reg.setdefault(d[p + 1], int.from_bytes(d[p + 2:p + 5], 'big')); p += 5
        elif d[p] == 0x10:
            n = be('H', d, p + 1)[0] + 1; x = be('H', d, p + 3)[0]; v = be('%dI' % n, d, p + 5)
            for i, w in enumerate(v):
                if 0x1040 <= x + i < 0x1048: rows[x + i - 0x1040] = w >> 7 & 31
            p += 5 + 4 * n
        else: p += 1
    if 0xe2 in reg: out['color'] = [reg[0xe2] & 255, reg[0xe3] >> 12 & 255, reg[0xe3] & 255]
    out['rows'] = rows
    return out


def model(d, R, name):
    M = mdl0(d, R['3DModels(NW4R)'][name]); B = M['bones']; order = sorted(M['mats'], key=lambda n: M['mats'][n])
    inv = {v: k for k, v in M['mats'].items()}; tex = {}
    for t, refs in M['texlinks'].items():
        for m, layer in refs: tex.setdefault(inv[m], []).append((layer, t))
    # matrix numbers: a bone's own, or a mix of several
    single = {b['mtx']: i for i, b in enumerate(B)}; mixes = {}
    for op in M['defs'].get('NodeMix', []):
        if op[0] == 'mix': mixes[op[1]] = op[2]
    def skin(mid):
        if mid in mixes: return [(single[m], w) for m, w in mixes[mid]]
        return [(single.get(mid, 0), 1.0)]
    pieces = []
    for sec in ('DrawOpa', 'DrawXlu'):
        for x in M['defs'].get(sec, []):
            o = M['objs'][x[2]]; vs, tris = read_obj(d, o); P = M['pos'][o['ids'][0]][1]
            N = M['nrm'][o['ids'][1]][1] if o['ids'][1] >= 0 else None
            C = M['clr'][o['ids'][2]][1] if o['ids'][2] >= 0 else None
            UV = M['uv'][o['ids'][4]][1] if o['ids'][4] >= 0 else None
            key = {}; V = []; I = []
            for t in (t[::-1] for t in tris):      # (the Wii's front faces wind the other way)
                for i in t:
                    v = vs[i]; k = (v['pos'], v.get('nrm'), v.get('clr0'), v.get('uv0'), v.get('mid'), v.get('uv2', v.get('uv1')))
                    if k not in key: key[k] = len(V); V.append(k)
                    I.append(key[k])
            pos = np.array([[*P[k[0]], 0][:3] for k in V], '<f4')      # (flat pieces have no z)
            e = dict(bone=x[3], mat=order[x[1]], xlu=int(sec == 'DrawXlu'), n=len(V), pos=b64(pos), idx=b64(np.array(I, '<u2')), prio=x[4])
            if N is not None and V[0][1] is not None: e['nrm'] = b64(np.round(np.array([N[k[1]] for k in V]) * 127).astype('i1'))
            if C is not None and V[0][2] is not None: e['col'] = b64(np.round(np.array([C[k[2]] for k in V]) * 255).astype('u1'))
            if UV is not None and V[0][3] is not None: e['uv'] = b64(np.array([UV[k[3]] for k in V], '<f4'))
            u2 = 6 if 'uv2' in vs[0] else 5
            if V[0][5] is not None and o['ids'][u2] >= 0: U2 = M['uv'][o['ids'][u2]][1]; e['uv2'] = b64(np.array([U2[k[5]] for k in V], '<f4'))
            if o['node'] < 0:
                si = np.zeros((len(V), 4), 'u1'); sw = np.zeros((len(V), 4), '<f4')
                # a point of a single bone is kept in that bone's own space, a mixed one in the model's: put all in the model's
                for j, k in enumerate(V):
                    S = sorted(skin(k[4]), key=lambda q: -q[1])[:4]; tot = sum(w for _, w in S)
                    for q, (bi, w) in enumerate(S): si[j, q] = bi; sw[j, q] = w / tot
                    if k[4] not in mixes: pos[j] = B[S[0][0]]['W'][:, :3] @ pos[j] + B[S[0][0]]['W'][:, 3]
                e['pos'] = b64(pos); e['si'] = b64(si); e['sw'] = b64(sw)
                if 'nrm' in e:
                    nn = np.array([N[k[1]] for k in V])
                    for j, k in enumerate(V):
                        if k[4] not in mixes: nn[j] = B[skin(k[4])[0][0]]['W'][:, :3] @ nn[j]
                    e['nrm'] = b64(np.round(np.clip(nn, -1, 1) * 127).astype('i1'))
            pieces.append(e)
    mats = {}
    for m, a in M['mats'].items():
        e = material(d, a); L = sorted(tex.get(m, []))
        rows = e.pop('rows'); e['set'] = [rows.get(i, 5) - 5 for i in range(len(L)) if rows.get(i, 5) >= 5]; L = [x for i, x in enumerate(L) if rows.get(i, 5) >= 5 or x[1] == 'op001_spring']   # (pictures placed by the light's direction are shine, not paint)
        e['tex'] = [t for _, t in L]; e['wrap'] = [list(be('II', d, l + 0x18)) for l, _ in L]
        glow = e.get('blend', [0])[0] and e['blend'][2] == 1      # (light on top of the picture: a white shape in the mixer's colour)
        if (e['tex'] and not glow and m != 'cloud_01') or not any(e.get('color', [0])): e.pop('color', None)
        mats[m] = e
        for t in e['tex']:
            if t not in textures and t in R.get('Textures(NW4R)', {}):
                A, _ = tex0(d, R['Textures(NW4R)'][t]); buf = io.BytesIO(); Image.fromarray(A, 'RGBA').save(buf, 'PNG', optimize=True)
                textures[t] = base64.b64encode(buf.getvalue()).decode()
    return dict(bones=[[b['name'], b['parent']] + [r(v) for v in (*b['T'], *b['R'], *b['S'])] + [b['bb'], b['flags'] >> 8 & 1] for b in B],
                bind=b64(np.array([b['IW'] for b in B], '<f4')) if any('si' in p for p in pieces) else None, pieces=pieces, mats=mats)


def pack(vals, dec):
    """A constant, or [first frame, value, value...] one per frame while it changes."""
    v = np.round(np.array(vals, float), dec); F = len(v)
    if np.ptp(v) < 10 ** -dec: return r(v[0], dec)
    a = int(np.nonzero(v != v[0])[0][0]) - 1; b = int(np.nonzero(v != v[-1])[0][-1]) + 2
    # keep only the frames a straight line can't give back
    keep = [a]; i = a
    while i < b - 1:
        j = i + 1
        while j + 1 < b and np.abs(np.interp(np.arange(i, j + 2), [i, j + 1], [v[i], v[j + 1]]) - v[i:j + 2]).max() <= 0.6 * 10 ** -dec * (4 if dec < 3 else 2): j += 1
        keep.append(j); i = j
    return [keep, [r(v[k], dec) for k in keep]]


def srt0(a, c, F):
    out = {}
    for mn, e in group(a, c + be('i', a, c + 0x10)[0]):
        en = be('I', a, e + 4)[0]; p = e + 12
        if not en & 1: continue
        td = e + be('i', a, p)[0]; fl = be('I', a, td)[0]; q = td + 4; vals = {}
        def take(fixed):
            nonlocal q
            v = be('f', a, q)[0] if fixed else read_track(a, q + be('i', a, q)[0], 3, F)
            q += 4; return v
        if not fl >> 1 & 1: su = take(fl >> 5 & 1); sv = su if fl >> 4 & 1 else take(fl >> 6 & 1); vals['su'] = su; vals['sv'] = sv
        if not fl >> 2 & 1: vals['r'] = take(fl >> 7 & 1)
        if not fl >> 3 & 1: vals['u'] = take(fl >> 8 & 1); vals['v'] = take(fl >> 9 & 1)
        if vals: out[mn] = {k: pack([sample(v, f) for f in range(F + 1)], 4) for k, v in vals.items()}
    return out


def clr0(a, c):
    """{material: {part: [r, g, b, a]}}; the parts: 0 lit colour, 1 surroundings, 2 to 4 the mixer's colours, 5 to 8 its constants."""
    F = be('H', a, c + 0x20)[0]; out = {}
    names = ['mat0', 'mat1', 'amb0', 'amb1', 'c0', 'c1', 'c2', 'k0', 'k1', 'k2', 'k3']
    for mn, e in group(a, c + be('i', a, c + 0x10)[0]):
        fl = be('I', a, e + 4)[0]; p = e + 8
        for k, nm in enumerate(names):
            if not fl >> 2 * k & 1: continue
            mask = be('I', a, p)[0]
            if fl >> 2 * k & 2: v = [list(a[p + 4:p + 8])] * (F + 1)
            else: q = p + 4 + be('i', a, p + 4)[0]; v = [list(a[q + 4 * i:q + 4 * i + 4]) for i in range(F + 1)]
            out.setdefault(mn, {})[nm] = [pack([x[i] / 255 for x in v], 3) for i in range(4)] + [mask]
            p += 8
    return out


def vis0(a, v, F):
    out = {}
    for bn, e in group(a, v + be('i', a, v + 0x10)[0]):
        fl = be('I', a, e + 4)[0]
        bits = [fl & 1] * (F + 1) if fl & 2 else [int(c) for c in ''.join(format(be('I', a, e + 8 + 4 * k)[0], '032b') for k in range((F + 32) // 32))[:F + 1]]
        out[bn] = [bits[0]] + [f for f in range(1, len(bits)) if bits[f] != bits[f - 1]]
    return out


def clip(a, R, nm, bones):
    C = chr0(a, R['AnmChr(NW4R)'][nm]); F = C['frames']; tr = {}
    rest = {b[0]: b for b in bones}
    for bn, e in C['bones'].items():
        if bn not in rest: continue
        t = e['tracks']; code = e['code']; b = rest[bn]; ident = code >> 1 & 1; row = []
        base = [(0, 0, 0) if ident or code >> 2 & 1 else b[2:5], (0, 0, 0) if ident or code >> 2 & 1 else b[5:8], (1, 1, 1) if ident or code >> 3 & 1 else b[8:11]]
        for k, bs, dec in (('T', base[0], 2), ('R', base[1], 2), ('S', base[2], 3)):
            for c in range(3):
                x = t[k][c] if k in t else float(bs[c])
                row.append(pack([x] * (F + 1) if isinstance(x, float) else [sample(x, f) for f in range(F + 1)], dec))
        if row != [r(v, 2) for v in b[2:8]] + [r(v, 3) for v in b[8:11]]: tr[bn] = row
    out = dict(frames=F, loop=int(bool(C['loop'])), bones=tr)
    for sec, fn, k in (('AnmVis(NW4R)', lambda c: vis0(a, c, F), 'vis'), ('AnmClr(NW4R)', lambda c: clr0(a, c), 'clr'), ('AnmTexSrt(NW4R)', lambda c: srt0(a, c, F), 'srt')):
        for n, c in R.get(sec, {}).items():
            if n == nm:
                v = fn(c)
                if v: out[k] = v
    return out


models, clips = {}, {}
files = [(os.path.join(SRC, 'map.brres.lz'), WANT)] + [(p, None) for p in sorted(glob.glob(os.path.join(SRC, 'npc', 'mr001_0[123].brres.lz')) + glob.glob(os.path.join(SRC, 'option', 'op001_*.brres.lz')))]
for p, want in files:
    d = rd(p); R = brres(d)
    for n in R['3DModels(NW4R)']:
        if want and n not in want: continue
        models[n] = model(d, R, n)
for p in sorted(glob.glob(os.path.join(SRC, '**', 'motion', '*.branm.lz'), recursive=True)):
    a = rd(p); R = brres(a)
    for nm in R.get('AnmChr(NW4R)', {}) or R.get('AnmClr(NW4R)', {}):
        own = max((m for m in models if nm.startswith(m)), key=len, default=None)
        if own is None: continue
        if 'AnmChr(NW4R)' in R and nm in R['AnmChr(NW4R)']: clips[nm] = clip(a, R, nm, models[own]['bones'])
        else: clips[nm] = dict(frames=be('H', a, R['AnmClr(NW4R)'][nm] + 0x20)[0], loop=1, bones={}, clr=clr0(a, R['AnmClr(NW4R)'][nm]))
# (the dice's glow and the cloud keep their colour animation beside the model)
for f in ('op001_glow', 'op001_cloud'):
    d = rd(os.path.join(SRC, 'option', f + '.brres.lz')); R = brres(d)
    for nm, c in R.get('AnmClr(NW4R)', {}).items(): clips.setdefault(nm, dict(frames=be('H', d, c + 0x20)[0], loop=1, bones={}, clr=clr0(d, c)))
json.dump(dict(models=models, clips=clips, textures=textures), open(OUT, 'w'), separators=(',', ':'))
print(len(models), 'models', len(clips), 'clips', len(textures), 'textures', os.path.getsize(OUT) // 1024, 'KB')
