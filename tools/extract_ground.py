#!/usr/bin/env python3
"""How the game itself mixes the island's ground (grass, earth, rock): the raw light pictures and the mixer's colours, straight from the
map file, for js15/trace/ground.js.     python3 tools/extract_ground.py path/to/files/mr001 assets/board-game-island/ground.json"""
import base64, io, json, os, sys
SRC, OUT = sys.argv[1:3]; here = os.path.dirname(os.path.abspath(__file__))
ns = {'__name__': 'x'}; code = open(here + '/extract_models.py').read().split('\nmodels, clips = {}, {}')[0].replace('SRC, OUT = sys.argv[1], sys.argv[2]', '').replace('os.path.dirname(__file__)', repr(here)); exec(code, ns)
rd, brres, mdl0, be, tex0 = (ns[k] for k in ('rd', 'brres', 'mdl0', 'be', 'tex0')); from PIL import Image
d = rd(SRC + '/map.brres.lz'); R = brres(d); mats = {}; pics = {}
s = lambda v: (v & 0x7ff) - (0x800 if v & 0x400 else 0)
def regs(p, end):
    out = {}
    while p < end:
        if d[p] == 0x61: out.setdefault(d[p + 1], int.from_bytes(d[p + 2:p + 5], 'big')); p += 5
        elif d[p] == 0x10: p += 5 + 4 * (be('H', d, p + 1)[0] + 1)
        else: p += 1
    return out
for n in R['3DModels(NW4R)']:
    if not n.startswith('m001_00'): continue
    M = mdl0(d, R['3DModels(NW4R)'][n]); inv = {v: k for k, v in M['mats'].items()}; tex = {}
    for t, refs in M['texlinks'].items():
        for m, l in refs: tex.setdefault(inv[m], []).append((l, t))
    for m, a in M['mats'].items():
        T = [t for _, t in sorted(tex.get(m, []))]
        if m in mats or not any('t30' in t for t in T): continue
        dl = a + be('i', d, a + 0x3c)[0]; sh = a + be('i', d, a + 0x28)[0]; c = regs(dl, dl + 0x180); t = regs(sh + 0x20, sh + 0x200)
        col = lambda i: [s(c[0xe0 + 2 * i]), s(c[0xe1 + 2 * i] >> 12), s(c[0xe1 + 2 * i])]
        n4 = d[sh + 0xc]; assert t[0xc0] == 0x82ff8 and t[0xc2] & 0xffff == 0xf08f and t[0xc4] & 0xffff == 0xf840 and (n4 == 3 or t[0xc6] & 0xffff == 0xf0af), m
        mats[m] = dict(a=T[0], b=T[2], c0=col(1), c1=col(2), times=[1, 2, 4][t[0xc4] >> 20 & 3], painted=n4 == 4)
        for x in (T[0], T[2]):
            if x not in pics:
                k = R['Textures(NW4R)'][x]; im = tex0(d, k); im = im[0] if isinstance(im, tuple) else im
                im = im if isinstance(im, Image.Image) else Image.fromarray(im); b = io.BytesIO(); im.convert('L').save(b, 'PNG', optimize=True); pics[x] = base64.b64encode(b.getvalue()).decode()
# the water: its pictures, and how the foam breathes (the rest slides evenly: see ground.js)
w = {}
for x in ('mr001_t004l', 'mr001_t004i', 'mr001_t004', 'mr001_t008', 'mr001_t009', 'mr001_t051'):
    im = tex0(d, R['Textures(NW4R)'][x]); im = im[0] if isinstance(im, tuple) else im; im = im if isinstance(im, Image.Image) else Image.fromarray(im); b = io.BytesIO(); im.convert('RGBA').save(b, 'PNG', optimize=True); w[x] = base64.b64encode(b.getvalue()).decode()
a = rd(SRC + '/map/motion/m001_01.branm.lz'); foam = ns['srt0'](a, brres(a)['AnmTexSrt(NW4R)']['m001_01'], 6000)['mr001m051']
json.dump(dict(mats=mats, pics=pics, water=dict(pics=w, foam=dict(sv=foam['sv'], u=foam['u']))), open(OUT, 'w'), separators=(',', ':')); print(len(mats), 'materials', {k: len(v) // 1024 for k, v in pics.items()})
