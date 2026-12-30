#!/usr/bin/env python3
"""Adds to models.json (extract_models.py) what is painted over a model by the way it faces: the sheen of the saucer, the statues, the rocks,
the dice. Straight from the map and option files.      python3 tools/extract_shine.py path/to/files/mr001 assets/board-game-island/models.json
A material gets 'shine': [[how, picture, wrap, zoom, colour], ...]: how = 'times' (the picture, this many times as strong, times what is there) or 'plus' (added, in a colour);
and 'blendTo': 1 where the points' colours mix between the mixer's colour and the picture (the saucer's beam)."""
import base64, glob, io, json, os, sys
SRC, OUT = sys.argv[1:3]; here = os.path.dirname(os.path.abspath(__file__))
ns = {'__name__': 'x'}; exec(open(here + '/extract_models.py').read().split('\nmodels, clips = {}, {}')[0].replace('SRC, OUT = sys.argv[1], sys.argv[2]', '').replace('os.path.dirname(__file__)', repr(here)), ns)
rd, brres, mdl0, be, tex0 = (ns[k] for k in ('rd', 'brres', 'mdl0', 'be', 'tex0')); from PIL import Image
J = json.load(open(OUT)); done = []; clear = set(); import numpy as np
s = lambda v: (v & 0x7ff) - (0x800 if v & 0x400 else 0)
for p in [SRC + '/map.brres.lz'] + sorted(glob.glob(SRC + '/option/*.brres.lz') + glob.glob(SRC + '/npc/*.brres.lz')):
    d = rd(p); R = brres(d)
    for n in R.get('3DModels(NW4R)', {}):
        if n not in J['models']: continue
        M = mdl0(d, R['3DModels(NW4R)'][n]); inv = {v: k for k, v in M['mats'].items()}; tex = {}
        for t, refs in M['texlinks'].items():
            for m, l in refs: tex.setdefault(inv[m], []).append((l, t))
        for m, a in M['mats'].items():
            if m not in J['models'][n]['mats']: continue
            L = sorted(tex.get(m, [])); sh = a + be('i', d, a + 0x28)[0]; q = a + be('i', d, a + 0x3c)[0]; bp = {}; kr = {}; cr = {}; xf = {}
            for q, end in ((sh + 0x20, sh + 0x200), (q, q + 0x180)):
                while q < end:
                    if d[q] == 0x61:
                        r_, v = d[q + 1], int.from_bytes(d[q + 2:q + 5], 'big')
                        if 0xe0 <= r_ < 0xe8: (kr if v >> 23 & 1 else cr).setdefault(r_, v & 0x7fffff)
                        elif r_ == 0xfe: pass
                        else: bp.setdefault(r_, v)
                        q += 5
                    elif d[q] == 0x10:
                        k = be('H', d, q + 1)[0] + 1; x = be('H', d, q + 3)[0]
                        for i, w in enumerate(be('%dI' % k, d, q + 5)): xf[x + i] = w
                        q += 5 + 4 * k
                    else: q += 1
            # (the choice of constants is set with a mask, five bits a step: read it from the last write to each register)
            ks = {}; q = sh + 0x20
            mask = 0xffffff
            while q < sh + 0x200:
                if d[q] == 0x61:
                    r_, v = d[q + 1], int.from_bytes(d[q + 2:q + 5], 'big')
                    if r_ == 0xfe: mask = v
                    else:
                        if 0xf6 <= r_ < 0xfe: ks[r_] = ks.get(r_, 0) & ~mask | v & mask
                        mask = 0xffffff
                    q += 5
                else: q += 1
            out = []
            for i in range(d[sh + 0xc]):
                o = bp.get(0x28 + i // 2, 0) >> (12 * (i & 1)); mp, tc = o & 7, o >> 3 & 7; op = bp.get(0xc0 + 2 * i, 0)
                if not o >> 6 & 1 or xf.get(0x1040 + tc, 0) >> 7 & 31 != 1 or mp >= len(L): continue
                t = L[mp][1]; wrap = list(be('II', d, L[mp][0] + 0x18)); zoom = round(be('f', d, a + 0x1b0 + 20 * tc)[0], 4)
                kc = ks.get(0xf6 + i // 2, 0) >> (14 if i & 1 else 4) & 31; c = 0xe0 + 2 * (kc - 12)
                if op & 0xfffff == 0x8f08f and i: out.append(['times', t, wrap, zoom, [1, 2, 4][op >> 20 & 3]])
                elif op == 0x8fd80: out.append(['plus', t, wrap, zoom, [128, 128, 128]])
                elif op == 0x8f8e0 and 12 <= kc < 16: out.append(['plus', t, wrap, zoom, [s(kr.get(c, 0)), s(kr.get(c + 1, 0) >> 12), s(kr.get(c + 1, 0))]])
            e = J['models'][n]['mats'][m]
            if L: # the first picture's own size and place, when it has one
                st = [round(v, 4) for v in be('5f', d, a + 0x1b0)]
                if st != [1, 1, 0, 0, 0] and xf.get(0x1040, 0) >> 7 & 31 >= 5 and not any(bp.get(q, 0) for q in range(0x10, 0x18)):   # (not where another picture bends it back into place: the glowing numbers)
                    e['st'] = st; done.append((n, m, 'st', st))
            if be('I', d, a + 0x3fc)[0] >> 1 & 1: e['light'] = [list(d[a + 0x3f8:a + 0x3fb]), [255, 255, 255] if d[a + 0x3ff] & 1 else list(d[a + 0x3f4:a + 0x3f7])]; done.append((n, m, 'light', e['light']))    # (lit by the scene's lamps: its own glow, its own colour)
            c_ = list(d[a + 0x3f4:a + 0x3f7])
            if not be('I', d, a + 0x3fc)[0] >> 1 & 1 and not d[a + 0x3ff] & 1 and c_ != [255, 255, 255] and bp.get(0xc0, 0) & 0xfffff in (0x8f8af, 0xf8af): e['paint'] = c_; done.append((n, m, 'paint', c_))                      # (unlit, in one colour)
            if bp.get(0xc0) == 0x828af and d[sh + 0xc] == 1: e['blendTo'] = 1; done.append((n, m, 'blendTo'))
            if bp.get(0xc0, 0) & 0xfffff == 0x8248f and all(k in cr for k in (0xe2, 0xe3, 0xe4, 0xe5)):  # (the picture mixes two colours; then the points' colours, and the first colour's own strength)
                e['mix'] = [[s(cr[0xe2]), s(cr[0xe3] >> 12), s(cr[0xe3])], [s(cr[0xe4]), s(cr[0xe5] >> 12), s(cr[0xe5])], round(s(cr[0xe2] >> 12) / 255, 4) if any(bp.get(0xc1 + 2 * i, 0) & 0xfff0 in (0xe0f0, 0xf070) for i in range(1, d[sh + 0xc])) else 1]
                done.append((n, m, 'mix', e['mix'], [hex(bp.get(0xc0 + i, 0)) for i in range(2 * d[sh + 0xc])]))
            if L and L[0][1] in J['textures'] and L[0][1] not in clear and be('I', d, R['Textures(NW4R)'][L[0][1]] + 0x20)[0] in (0, 1) and e['blend'][0] and (bp.get(0xc1, 0) >> 10 & 7 == 4 or bp.get(0xc1, 0) >> 4 & 7 == 4) and not e.get('blendTo'):
                t = L[0][1]; clear.add(t); A = np.array(Image.open(io.BytesIO(base64.b64decode(J['textures'][t]))).convert('RGBA')); A[..., 3] = A[..., 0]; b = io.BytesIO(); Image.fromarray(A, 'RGBA').save(b, 'PNG'); J['textures'][t] = base64.b64encode(b.getvalue()).decode(); done.append((t, 'grey pictures are as see-through as they are dark'))
            if bp.get(0xc0) == 0x8428f and bp.get(0xc2) == 0x8f03f: e['mist'] = 1; done.append((n, m, 'mist'))                  # (the mixer's colour x the picture, x the picture once more)
            if out:
                e['shine'] = out; done.append((n, m, out))
                for _, t, *_ in out:
                    if t not in J['textures'] and t in R.get('Textures(NW4R)', {}): A, _ = tex0(d, R['Textures(NW4R)'][t]); b = io.BytesIO(); Image.fromarray(A, 'RGBA').save(b, 'PNG', optimize=True); J['textures'][t] = base64.b64encode(b.getvalue()).decode()
json.dump(J, open(OUT, 'w'), separators=(',', ':')); [print(*x) for x in done]; print(os.path.getsize(OUT) // 1024, 'KB')
