#!/usr/bin/env python3
"""One stretch of a recording, copied whole, for js15/trace/realTurn.js: places, bones' animations, camera, dice, effects, cheering, clouds,
fades, and when and where each thing written on the screen comes and goes.   (files of take.py in, one turn out)

  python3 turn.py out.json first last models.json a.z b.z ... [--ref folder] [--rec seg.wft ...]
--ref: the recorded pictures too, numbered like the frames.   --rec: the recording itself, for the vine's bones
"""
import base64, bisect, collections, json, os, pickle, sys, zlib
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

b64 = lambda a, t='<f4': base64.b64encode(np.asarray(a, t).tobytes()).decode()
f32 = lambda s: np.frombuffer(base64.b64decode(s), '<f4')
A = sys.argv[1:]; REF = None
if '--ref' in A: k = A.index('--ref'); REF = A[k + 1]; del A[k:k + 2]
REC = []
if '--rec' in A: k = A.index('--rec'); REC = A[k + 1:]; del A[k:]
out, first, last, models = A[0], int(A[1]), int(A[2]), json.load(open(A[3]))
F, D, TX, PIC = [], {}, {}, {}; prev = None; LOOK = {}; PANEL = {}
CROSS = {}
for p in A[4:]:
    q = pickle.loads(zlib.decompress(open(p, 'rb').read())); TX.update(q['tex']); LOOK.update(pickle.load(open(p[:-2] + '.h', 'rb')) if os.path.exists(p[:-2] + '.h') else {})
    PANEL.update(pickle.load(open(p[:-2] + '.p', 'rb')) if os.path.exists(p[:-2] + '.p') else {})
    CROSS.update(pickle.loads(zlib.decompress(open(p[:-2] + '.t', 'rb').read())) if os.path.exists(p[:-2] + '.t') else {f_: sorted(d_.get('cross', ())) for f_, d_ in q['draw'].items()})
    for f in q['frames']:
        if not first <= f[0] <= last: continue
        key = tuple((k, v[12], v[15]) for k, v in sorted(f[3].items())) + (f[2].get(0, ())[:9], tuple(m[4] for m in f[4] if m[3]))      # (the same Miis, the same camera, every animation at the same place: the same moment, recorded twice)
        d = q['draw'].get(f[0], {})
        if key != prev: F.append(f); D[len(F) - 1] = d
        elif d:                                                              # (the same moment, its drawing read the second time, or the rest of it)
            o = D[len(F) - 1]; both = {c: o.get('miis', {}).get(c, set()) | d.get('miis', {}).get(c, set()) for c in {*o.get('miis', {}), *d.get('miis', {})}}
            D[len(F) - 1] = {**d, **o} if o.get('ui') else {**o, **d}
            if both: D[len(F) - 1]['miis'] = both
            if o.get('full') and d.get('full'): D[len(F) - 1]['full'] = o['full'] + [q for q in d['full'] if q not in o['full']]
        prev = key
    for n, j in q['pics'].items(): PIC[n] = j
def slot_of(mat):
    r, g_, b = mat >> 24 & 255, mat >> 16 & 255, mat >> 8 & 255
    return min(range(4), key=lambda k: sum((p - q) ** 2 for p, q in zip((r, g_, b), ((0, 140, 255), (255, 56, 60), (16, 189, 13), (255, 155, 8))[k])))
# (one frame seen from somewhere else, between two that belong together: a slip where two files meet)
at = [np.array(f[2][0][:3]) if 0 in f[2] else None for f in F]; slip = [i for i in range(1, len(F) - 1) if all(at[j] is not None for j in (i - 1, i, i + 1)) and abs(at[i + 1] - at[i - 1]).max() < 150 < 500 < abs(at[i] - at[i - 1]).max()]
if slip: keep = [i for i in range(len(F)) if i not in slip]; F, D = [F[i] for i in keep], {j: D[i] for j, i in enumerate(keep)}; print('slips left out', slip)
def view_of(c):
    e, t, u = (np.array(c[k:k + 3], 'f8') for k in (0, 3, 6)); z = e - t; z /= np.linalg.norm(z); x = np.cross(u, z); x /= np.linalg.norm(x); y = np.cross(z, x); V = np.eye(4); V[:3, :3] = [x, y, z]; V[:3, 3] = -V[:3, :3] @ e; return V
n = len(F); S = [f[0] for f in F]; ix = {f: i for i, f in enumerate(S)}; say = []
J = dict(n=n, first=S[0], src=S)

# --- the Miis, the camera
names = sorted({c[0] for f in F for v in f[3].values() for c in v[12]}); who = {}
for k in sorted({k for f in F for k in f[3]}):
    V = [f[3].get(k) for f in F]; V = [v or next((V[j] for j in [*range(i, -1, -1), *range(i, n)] if V[j]), None) for i, v in enumerate(V)]
    V = [v if len(v[15]) == 12 else None for v in V]
    for i, v in enumerate(V):
        if v is None: V[i] = V[i - 1] if i else next(w for w in V if w)
    who[k] = dict(m=b64([v[15] for v in V]), face=[int(v[13]) for v in V], c=[[[names.index(c[0]), c[1], c[2]] for c in v[12]] for v in V], state=[v[7] for v in V], steps=[v[10] for v in V])
if LOOK:                                                                       # (where each head is turned to, on top of the animation: heads.py)
    for k, w in who.items():
        L = [LOOK.get(f[0], {}).get(k) for f in F]; L = [v or next((L[j] for j in [*range(i, -1, -1), *range(i, n)] if L[j]), (0, 0, 0)) for i, v in enumerate(L)]
        if any(abs(q) > 0.5 for v in L for q in v): w['look'] = b64(np.radians(L))
    say.append(('heads turned', [k for k, w in who.items() if 'look' in w]))
cam = []; nocam = 0
for f in F:
    if 0 in f[2]: cam.append(f[2][0][:10])
    else: cam.append(cam[-1] if cam else None); nocam += 1
cam = [c or next(x for x in cam if x) for c in cam]
fov = [D[i].get('fov') for i in range(n)]; fov = [v if v and 10 < v < 90 else next((fov[j] for j in [*range(i, -1, -1), *range(i, n)] if fov[j] and 10 < fov[j] < 90), 50) for i, v in enumerate(fov)]; cam = [c[:9] for c in cam]
if max(fov) - min(fov) > 0.1: J['fov'] = fov; say.append(('the camera zooms', min(fov), max(fov)))
# (who is on the picture: the game works out where a Mii is for the camera only when it draws him)
for k, w in who.items():
    see = []
    for i, f in enumerate(F):
        v = f[3].get(k); see.append(1 if not v or len(v) < 17 or len(v[15]) != 12 or len(v[16]) != 12 else int(abs((view_of(cam[i]) @ np.vstack([np.array(v[15]).reshape(3, 4), [0, 0, 0, 1]]))[:3] - np.array(v[16]).reshape(3, 4)).max() < 3))
    runs = []
    for i, v in enumerate(see):
        if v: continue
        if runs and i - runs[-1][1] <= 2: runs[-1][1] = i + 1
        else: runs.append([i, i + 1])
    runs = [r for r in runs if r[1] - r[0] >= 6]
    cut_ = lambda i: i < 3 or i > n - 4 or max(np.abs(np.array(cam[j][:3]) - np.array(cam[j - 1][:3])).max() for j in range(i - 2, i + 3)) > 100
    runs = [r for r in runs if r[1] - r[0] >= 30 or cut_(r[0]) or cut_(r[1])]      # (a few frames with no cut on either side: the camera was read a moment late, nobody left)
    if runs: w['away'] = runs
# (players who stand in the way are see-through: drawn last, then the picture without them laid over at so much strength)
ghosts = {}; amount = {}
for i, f in enumerate(F):
    g = D[i].get('ghost'); mm = D[i].get('miis')
    if mm is None: continue
    spot = {k: (np.array(v[16][3::4]) + 95 * np.array(v[16][1::4])) for k, v in f[3].items() if len(v) > 16 and len(v[16]) == 12}
    for cb, pts in mm.items():
        for q in pts:
            if not spot: break
            k = min(spot, key=lambda k: np.linalg.norm(spot[k] - np.array(q)))
            if np.linalg.norm(spot[k] - np.array(q)) < 160: ghosts.setdefault(k, {}).setdefault(i, set()).add(bool(g) and cb == g[0])
    if g: amount[i] = 1 - g[1] / 255
for k, w in who.items():
    seen_ = [(i, True in g) for i, g in sorted(ghosts.get(k, {}).items()) if True in g or D[i].get('ghost') or not any(True in (q.get(i) or ()) for q in ghosts.values())]
    now = [v if v or not any(w_ for _, w_ in seen_[max(0, j - 2):j + 3]) else True for j, (_, v) in enumerate(seen_)]                      # (one or two pictures read half: not a change)
    runs = []
    for j, (i, _) in enumerate(seen_):
        if not now[j]: continue
        end = seen_[j + 1][0] if j + 1 < len(seen_) else n
        if runs and i == runs[-1][1]: runs[-1][1] = end
        else: runs.append([i, end])
    runs = [r for r in runs if r[1] - r[0] > 8]
    for r in runs:                                                             # (right after a cut, with nothing read that says otherwise: since the cut)
        c_ = next((j for j in range(r[0], max(0, r[0] - 60), -1) if np.abs(np.array(cam[j][:3]) - np.array(cam[j - 1][:3])).max() > 250), None)
        if c_ is not None and not any(D[j].get('ghost') for j in range(c_, r[0])): r[0] = c_
    if runs: w['ghost'] = runs
if amount: J['seen'] = [[i, round(v, 3)] for i, v in sorted(amount.items()) if amount.get(i - 1) != v]; say.append(('see-through players', {k: w.get('ghost') for k, w in who.items()}, J['seen'][:4]))
smoke = [(i, D[i]['smoke']) for i in range(n) if D[i].get('smoke') is not None]
if smoke: J['smoke'] = [q for k, q in enumerate(smoke) if not k or abs((smoke[k - 1][1] + (q[0] - smoke[k - 1][0]) / 450 - q[1] + 0.5) % 1 - 0.5) > 0.004]
rays = [D[i].get('rays') for i in range(n)]
if any(v is not None for v in rays): J['rays'] = [next((rays[j] for j in [*range(i, -1, -1), *range(i, n)] if rays[j] is not None), 150) for i in range(n)]; say.append(('the light rays swell', min(J['rays']), max(J['rays'])))
J.update(clips=names, cam=b64(cam), who=who)

# --- everything that moves
view = np.eye(4); e = np.array([0, 1850., 1000.]); z = e - np.array([0, 100., 0]); z /= np.linalg.norm(z); x = np.cross([0, 1, 0], z); x /= np.linalg.norm(x); view[:3, :3] = [x, np.cross(z, x), z]; view[:3, 3] = -view[:3, :3] @ e
h = lambda m: np.vstack([np.array(m, 'f8').reshape(3, 4), [0, 0, 0, 1]])
T = {}
for i, f in enumerate(F):
    for m in f[4]:
        if m[0].startswith(('np', 'pl', 'glow')) or m[6] == 2 or m[0] == '?': continue
        T.setdefault((m[0], m[1], m[6]), {})[i] = m
# the dice: seen on the frames they are drawn on; on the few frames the list of models lacks one, read from the drawing itself
drawn = {i: list(d.get('dice', {}).items()) for i, d in D.items()}; flat = {}
hole = [i for i in range(n) if not D[i].get('ui') and not D[i].get('fx')]
for (name, a, c), d in T.items():
    if c != 1: continue
    votes = collections.Counter(); 
    for i, m in d.items():
        p = (view @ h(m[2]))[:3, 3]
        for k, M in drawn.get(i, []):
            if abs(np.array(M).reshape(3, 4)[:, 3] - p).max() < 1.5: votes[k] += 1
    if not votes: continue
    k = votes.most_common(1)[0][0]; see = []; L = None
    for i in range(n):
        M = dict(drawn.get(i, [])).get(k)
        if M is None: continue
        if i in d and L is None: L = np.linalg.inv(h(M)) @ view @ h(d[i][2])
    fill = 0
    for i in range(n):
        M = dict(drawn.get(i, [])).get(k)
        if M is None: continue
        W = (np.linalg.inv(view) @ h(M) @ L)[:3]
        if i in d and abs(W[:, 3] - np.array(d[i][2]).reshape(3, 4)[:, 3]).max() < 2: see.append(i)
        elif i not in d: d[i] = (name, a, tuple(W.ravel()), None, 0, 0, 1); see.append(i); fill += 1
    # (a hole in the drawing of up to 4 frames is not the die going away)
    s = set(see); 
    for i in sorted(s):
        for g in range(2, 6):
            if i + g in s and not any(i + q in s for q in range(1, g)) and all(i + q in d for q in range(1, g)): s |= {i + q for q in range(1, g)}
    flat[(name, a, c)] = s; say.append((name, len(s), 'drawn', fill, 'filled in'))
things = []
for key, d in T.items():
    name, a, c = key
    if c == 1:
        if key not in flat or not flat[key]: continue
        d = {i: m for i, m in d.items() if i in flat[key]}
    elif name in ('op001_tornado', 'm001_52') and not any(m[3] for m in d.values()): continue        # (kept in memory, not on the picture)
    ks = sorted(d); ks = [k for j, k in enumerate(ks) if len(ks) < 9 or (j and k - ks[j - 1] < 4) or (j + 1 < len(ks) and ks[j + 1] - k < 4)] or ks        # (one frame on its own, far from the others: a slip where two files meet)
    M = np.array([d[k][2] for k in ks], 'f4'); same = np.ptp(M, axis=0).max() < 1e-4; on = []
    for k in ks:
        if on and k == on[-1][1]: on[-1][1] = k + 1
        else: on.append([k, k + 1])
    clips = [d[k][3] for k in ks]
    if same and not any(clips) and name[:7] in ('m001_00', 'm001_01'): continue        # (the island itself)
    e_ = dict(m=name, on=on, m12=b64(M[:1]) if same else b64(M), flat=c == 1)
    if any(clips): e_['c'] = [[q, round(d[k][4], 3)] for q, k in zip(clips, ks)]
    things.append(e_)
J['things'] = things

# --- the water's place in its loop of 6000 frames: [from this frame, its frame there] (it starts again now and then)
J['sea'] = []
for i in range(n):
    v = D[i].get('sea')
    if v is not None and (not J['sea'] or abs(J['sea'][-1][1] + (i - J['sea'][-1][0]) - v) > 3): J['sea'].append([i, round(v, 1)])

# --- straight from the recording: the bones of what the game bends itself (the vine, while someone hangs on it)
if REC:
    import wft
    from scene import BASE, good
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'wii')); from mdl0 import mdl0
    hang = dict(ix)
    addr = {}
    for (nm, a, c_), d in T.items():
        if nm == 'm001_20': addr[a] = 1
    got = {}
    for p in REC:
        if hang:
            for f in wft.frames(p):
                if f.number in hang:
                    r = f.ram
                    for a in addr:
                        if not good(r.u32(a + 0xe8)) or r.bytes(r.u32(a + 0xe8), 4) != b'MDL0': continue
                        M_ = r.u32(a + 0xe8); w = r.u32(a + 0xec); q_ = 0 if M_ < 0x90000000 else 1; o_ = M_ - BASE[q_][1]
                        B = getattr(sys, '_vine', None) or mdl0(bytes(r.mem[q_][o_:o_ + 0x60000]), 0)['bones']; sys._vine = B
                        got[hang[f.number]] = np.array([r.floats(w + 48 * b['mtx'], 12) for b in B], '<f4')
                if f.number > last: break
    # the die with players' faces: whose face is on which side (+x, -x, +y, -y, +z, -z), by the colour behind it
    J['sides'] = []; face = [t for t in things if t['m'].startswith('op001_dice2') and t['flat']]
    for t in face:
        import ui, fx, struct
        i0, i1 = t['on'][0][0], t['on'][-1][1]; side = {}
        def hook(s, b, at_, c_, z_, o, ram, out_):
            bp = s['bp']; xf = s['xf']; g_ = bp[0x88]
            if xf[0x1026] != 1 or abs(fx.fl(xf[0x1020]) - 0.00234) > 2e-5 or (g_ & 1023, g_ >> 10 & 1023, g_ >> 20 & 15) != (63, 63, 5): return
            f = o & 7; _, pos, col = ui.layout(s['lo'], s['hi'], s['vat'], f); m_ = s['lo'] >> 9 & 3; t_ = s['vat'][0][f] >> 1 & 7; sc = 1 if t_ == 4 else 1 / (1 << (s['vat'][0][f] >> 4 & 31))
            if m_ < 2: return
            j = b[at_ + pos] if m_ == 2 else struct.unpack_from('>H', b, at_ + pos)[0]; v = [q * sc for q in struct.unpack('>3' + ui.CHARS[t_], ram.bytes(s['base'][0] + j * s['stride'][0], 3 * ui.SIZES[t_]))]; k_ = int(np.argmax(np.abs(v)))
            r_, g2, b2 = map(int, fx.picture(ram, (bp[0x94] & 0xFFFFFF) << 5, 5, 64, 64)[2, 2, :3]); side[2 * k_ + (v[k_] < 0)] = slot_of(r_ << 24 | g2 << 16 | b2 << 8)
        for p in REC:
            if len(side) == 6: break
            for f, _ in ui.flat_draws(p, S[i0], S[i1 - 1], hook):
                if len(side) == 6: break
        J['sides'].append(dict(on=[i0, i1], who=[side.get(k, 0) for k in range(6)])); say.append((t['m'], 'sides', side))
    # the spring takes the colour of what it is for (blue: a space's; green: a 1 vs 1's)
    for t in [t for t in things if t['m'] == 'op001_jump1' and any(c_[0] for c_ in t.get('c', []))]:
        import ui
        i0 = next(a for a, b in t['on'] if b - a > 8); C_ = []
        def hook(s, b, at_, c_, z_, o, ram, out_):
            q = s.get('creg')
            if s['xf'][0x1026] != 1 and s['xf'][0x100A] == 0x60606000 and q and q[2] >> 12 == 0xFF: C_.append((q[2] & 0x7FF, q[3] >> 12, q[3] & 0x7FF))
        for p in REC:
            for f, _ in ui.flat_draws(p, S[min(i0 + 45, n - 1)], S[min(i0 + 49, n - 1)], hook):
                if C_: break
            if C_: break
        if C_ and C_[0] != (90, 186, 231): t['color'] = C_[0]; say.append(('spring coloured', C_[0]))
    if got:
        still = got[min(got)]; moves = [i for i in sorted(got) if np.abs(got[i] - still).max() > 0.01]
        if moves: a, b = max(0, min(moves) - 1), max(moves) + 1; J['rig'] = dict(m='m001_20', on=[a, b], bones=[b_[0] for b_ in models['models']['m001_20']['bones']], m12=b64(np.array([got[min(got, key=lambda q: abs(q - i))] for i in range(a, b)]))); say.append(('the vine moves on frames', a, b))


# --- effects, and the glow behind a bonus die
reg = lambda r, i: [(r[2 * i] & 0x7FF), (r[2 * i + 1] >> 12 & 0x7FF), (r[2 * i + 1] & 0x7FF), (r[2 * i] >> 12 & 0x7FF)]
pics, wraps, all_ = [], [], []
GM = {m: models['models'][m] for m in ('glow_dice01', 'glow_dice02', 'glow_dice03') if m in models['models']}; gk = {}
def quad_of(p): return f32(p['pos']).reshape(-1, 3)[[0, 3, 1, 2]], f32(p['uv']).reshape(-1, 2)[[0, 3, 1, 2]]
die_now = lambda i: next((t['m'][-2:] for t in things if t['flat'] and t['m'] in ('op001_dice01', 'op001_dice02', 'op001_dice03') and any(a <= i < b for a, b in t['on'])), '03')
for i in range(n):
    L = []
    g = {k: v for k, v in (D[i].get('glow') or {}).items() if v[0][11] < -1000}      # (the cheering Miis' faces are drawn the same way, nearer)
    if g:
        G = GM['glow_dice' + die_now(i)]
        for M, a, zoom in g.values():
            k = 1 if zoom > 1.5 else 0; mat = G['pieces'][k]['mat']; tn = 'glow:' + G['mats'][mat]['tex'][0]
            if tn not in pics: pics.append(tn); wraps.append(10 if k else 5)
            P, U = quad_of(G['pieces'][k]); q = (np.array(M).reshape(3, 4) @ np.c_[P, np.ones(4)].T).T
            L.append([*q.ravel(), *(U * zoom).ravel(), 0, 0, 0, a, 255, 255, 255, pics.index(tn) * 16 + 4])
    for d in D[i].get('fx', []):
        if d is None: continue
        kind, P, U, k, wrap, st, cr, blend, depth, fl_ = d
        if k not in pics: pics.append(k); wraps.append(wrap)
        c0, c1 = reg(cr, 1), reg(cr, 2); mode = (1 if st[0] == 0x08F28F else 0) + (2 if blend == 0x4A9 else 0) + (4 if fl_ else 0) + (0 if depth else 8)
        for w in ([(0, 1, 2, 3)] if kind == 0x80 else [(j, j + 1, j + 3, j + 2) for j in range(0, len(P) - 2, 2)]):
            L.append([*P[list(w)].ravel(), *U[list(w)].ravel(), *[min(255, v) for v in c0], *[min(255, v) for v in c1[:3]], pics.index(k) * 16 + mode])
    all_.append(L)
i = 0; lost = 0
while i < n:
    if not all_[i] and i and all_[i - 1]:
        j = i
        while j < n and not all_[j]: j += 1
        if j < n and j - i <= 4:
            for k in range(i, j): all_[k] = all_[i - 1]; lost += 1
        i = j
    else: i += 1
import io; from PIL import Image
at = [0]; rows = []
for L in all_: rows += L; at.append(len(rows))
png = []
for k in pics:
    if k.startswith('glow:'): png.append(models['textures'][k[5:]]); continue
    w, h_, d = TX[k]; b = io.BytesIO(); Image.frombytes('RGBA', (w, h_), d).save(b, 'PNG'); png.append(base64.b64encode(b.getvalue()).decode())
assert len(pics) <= 60; J['fx'] = dict(at=at, pics=png, wrap=wraps); say.append((len(rows), 'effects', len(pics), 'pictures', lost, 'frames read from the frame before'))

# --- the Miis who cheer
C = {}
for i, f in enumerate(F):
    for m in f[4]:
        if m[0] == 'np001_01' and m[3]: C.setdefault(m[1], {})[i] = (m[2], m[4], m[3])
J['crowd'] = []
for a, d in sorted(C.items(), key=lambda x_: min(x_[1])):
    K = sorted(d); runs = [[K[0]]]
    for u, v in zip(K, K[1:]): runs[-1].append(v) if v - u <= 30 and d[u][2] == d[v][2] else runs.append([v])      # (they come up more than once)
    for R_ in runs:
        k0, k1 = R_[0], R_[-1]; M, fr = [], []
        for i in range(k0, k1 + 1):
            j = i
            while j not in d: j -= 1
            M.append(d[j][0]); fr.append(d[j][1] + (i - j))
        J['crowd'].append(dict(on=[k0, k1 + 1], m=b64(M), f=b64(fr), **({} if d[k0][2] == 'np001_01_1' else {'c': d[k0][2]})))

# --- the clouds, every 60 frames (they turn evenly)
c = [(i, D[i]['cloud']) for i in range(n) if 'cloud' in D[i]]; J['clouds'] = []
for i, a in c:
    if not J['clouds'] or i - J['clouds'][-1][0] >= 60 or i == c[-1][0]:
        p = J['clouds'][-1][1] if J['clouds'] else a
        while a < p - 180: a += 360
        J['clouds'].append([i, round(a, 4)])
if len(J['clouds']) == 1: J['clouds'].append([J['clouds'][0][0] + 1, J['clouds'][0][1]])

# --- fades: a picture kept from before a cut, or one colour, over everything
mix, black, tint = {}, {}, {}
for i in range(n):
    for q in D[i].get('full', []):
        if q[8] != 1 or q[7] & 1 == 0: continue
        k, strength = q[3], (q[3][0] >> 12 & 0xFF) / 255; dc = q[6][0] & 15
        if q[0] == 18426432 or q[6][1] == 0x08FF90: continue                                   # (the soft copy the game lays over every frame)
        if dc == 8 and k[0] & 0x7FF == 0 and k[1] & 0x7FFFFF == 0: mix[i] = strength
        elif strength and q[6] == (0x8FFFE, 0x8FFE0): tint[i] = [k[0] & 255, k[1] >> 12 & 255, k[1] & 255, round(strength, 3)]      # (one colour over the island, under what is written: the red of an eruption)
        elif strength and q[6] == (0xFFFC, 0xFFE0): black[i] = strength, (255, 255, 255)                     # (the white flash on the way out of the volcano)
        elif strength and q[6] == (0xFFFF, 0xFFE0): black[i] = max(black.get(i, (0,))[0], strength), (k[0] & 255, k[1] >> 12 & 255, k[1] & 255)
def fillin(d, get, put):
    k = sorted(d)
    for a, b in zip(k, k[1:]):
        for i in range(a + 1, b):
            if b - a <= 3: d[i] = put(get(d[a]) + (get(d[b]) - get(d[a])) * (i - a) / (b - a), d[a])
fillin(mix, lambda v: v, lambda v, _: v); fillin(black, lambda v: v[0], lambda v, o: (v, o[1]))
dark = [i for i in sorted(black) if black[i][0] > 0.97 and not any(black[i][1])]                        # (all black: nothing else is drawn until it opens again, so nothing says so either)
if dark and dark[0] < 40 and dark[0] == min(black):
    for i in range(dark[0]): black[i] = black[dark[0]]
if dark and dark[-1] > n - 40 and dark[-1] == max(black):
    for i in range(dark[-1], n): black[i] = black[dark[-1]]
for a, b in zip(dark, dark[1:]):
    if 3 < b - a < 60 and not any(i in black for i in range(a + 1, b)):
        for i in range(a + 1, b): black[i] = black[a]
def steps(get):                                                              # (only where it changes; a picture that could not be read is as the one before)
    out = []
    for i in range(n):
        v = get(i)
        if v is not None and (not out or out[-1][1] != v): out.append([i, v])
    return out
kt = sorted(tint)                                                              # (the list of a picture is often cut in two, and the half with this in it lost: between two of one colour it was there all along)
for a, b in zip(kt, kt[1:]):
    if b - a < 200:
        for i in range(a + 1, b): tint[i] = tint[a]
if tint: J['tint'] = steps(lambda i: tint.get(i, 0)); say.append(('a colour over the island', J['tint'][:3], len(J['tint'])))
haze = steps(lambda i: D[i].get('fog'))
if len(haze) > 1 or haze and haze[0][1] != 0x96CDFF: J['haze'] = haze; say.append(('haze', haze[:4], len(haze)))
lav = [t for t in things if t['m'] == 'm001_41']
for i in range(1, n - 1):
    if D[i].get('lava') and not D[i - 1].get('lava') and not D[i + 1].get('lava'): D[i].pop('lava')      # (another thing drawn the same way)
if lav: J['lava'] = steps(lambda i: D[i].get('lava') if any(a <= i < b for a, b in lav[0]['on']) else 0); say.append(('the -4 spaces come up', J['lava'][:3], J['lava'][-1]))
# (spaces crossed out: whoever is carried to a space does nothing there. Which one: by where it lies)
SP = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../js15/game/boardMap.js')).read(); SP = json.loads(SP[SP.index('{'):SP.rindex('}') + 1]); cr = {}
for i, f in enumerate(F):
    inside = any(t['m'] == 'm001_10' and any(a <= i < b for a, b in t['on']) for t in things); P_ = np.array(SP['volcano' if inside else 'island'])
    for a, *q in CROSS.get(f[0], []):
        w = (np.linalg.inv(view_of(cam[i])) @ np.array([*q, 1]))[:3]; k = np.abs(P_ - w).max(1)
        if k.min() < 40: cr.setdefault(('volcano' if inside else 'island', int(k.argmin())), {})[i] = max(a, cr.get(('volcano' if inside else 'island', int(k.argmin())), {}).get(i, 0))
J['crossed'] = []
for (tr, k), d in cr.items():
    K = sorted(d); on = []
    for i in K:
        if on and i - on[-1][-1][0] <= 40:
            a0, v0 = on[-1][-1]
            on[-1].append([i, d[i]])
        else: on.append([[i, d[i]]])
    for L_ in on:                                                               # (first and last frame, and where its strength starts and stops growing)
        if len(L_) < 6: continue
        full = next((i for i, v in L_ if v == 255), L_[-1][0]); J['crossed'].append([tr, k, L_[0][0], L_[0][1], full, L_[-1][0] + 1])
if J['crossed']: say.append(('spaces crossed out (track, space, from, strength, full, to)', J['crossed']))
J['mix'] = {}; run = None
for i in sorted(mix):
    if i - 1 not in mix or mix[i] > mix[i - 1] + 0.2: run = max(0, i - 1)
    if mix[i] > 0: J['mix'][i] = [run, round(mix[i], 4)]
J['black'] = {i: [round(v, 4), *c_] for i, (v, c_) in black.items()}

# --- what is written on the screen: [x0, y0, x1, y1, see-through ...]
U = {k: {} for k in ('num', 'name', 'title', 'sign', 'left', 'order', 'map', 'marks', 'box', 'ok', 'prompt', 'band', 'big', 'card', 'glow', 'place', 'vs', 'strip')}; other = collections.defaultdict(list)
turnof = []; orders = []; left = []; titles = collections.OrderedDict(); used = -1
for i in range(n):
    L = [u for u in D[i].get('ui', []) if u[5] > 0]
    if not L and i and i - used <= 4:                                          # (a hole in the drawing: as the frame before)
        for k in U:
            if i - 1 in U[k]: U[k][i] = U[k][i - 1]
        continue
    used = i; dots = []
    for u in L:
        r = list(u[:4]); w, h_ = u[8]; X = [*r, u[5]]
        if (w, h_) == (64, 640) and u[6]: q = [*X, int(round(u[6][1] * 10)) % 10, u[15]]; (q in U['num'].get(i, [])) or U['num'].setdefault(i, []).append(q)
        elif (w, h_) == (48, 480) and u[6] and r[0] < 204 and r[1] < 110: U['left'].setdefault(i, [0, 0, 204, 0, 255, {}])[5][r[0]] = int(round(u[6][1] * 10)) % 10
        elif (w, h_) == (320, 64) and r[0] < 1: a = U['left'].setdefault(i, [0, 0, 204, 0, 255, {}]); a[1], a[3], a[4] = r[1], r[3], u[5]; a[5]['dark'] = u[10] == 0x3C3C3C80
        elif (w, h_) == (320, 64): U['name'][i] = [*X, slot_of(u[10])]
        elif (w, h_) == (256, 256) and 100 < r[2] - r[0] < 156 and r[0] > 440 and u[6]: U['map'][i] = X
        elif (w, h_) == (64, 64) and r[0] > 440 and r[1] > 240 and u[6] and 5 < r[2] - r[0] < 18: U['marks'].setdefault(i, []).append([round((r[0] + r[2]) / 2, 1), round((r[1] + r[3]) / 2, 1), slot_of(u[10])])
        elif (w, h_) == (64, 64) and r[0] > 440 and r[1] < 110 and u[6] and u[5] == 255 and u[9] == 561146: dots.append((r[0], r[2] - r[0], slot_of(u[10])))
        elif (w, h_) == (32, 32) and 170 < r[0] < 440 and 178 < r[3] < 250 and r[1] >= 110: a = U['strip'].setdefault(i, [*X]); U['strip'][i] = [min(a[0], r[0]), min(a[1], r[1]), max(a[2], r[2]), max(a[3], r[3]), max(a[4], u[5])]   # (the order of play, in the middle of the picture before the first turn)
        elif (w, h_) == (32, 32) and r[0] > 440 and r[1] < 110: a = U['order'].setdefault(i, [r[0], r[1], r[2], r[3]]); U['order'][i] = [min(a[0], r[0]), min(a[1], r[1]), max(a[2], r[2]), max(a[3], r[3])]
        elif w >= 400 and h_ < 128 and u[6]: U['title'][i] = [*X, u[4]]; titles.setdefault(u[4], [i, w, h_])
        elif (w, h_) == (464, 960) and u[6]: U['big'][i] = [*X, int(round(u[6][1] * 10))]                       # (1 vs 1, 1 vs Rest: the name of the minigame to come)
        elif (w, h_) == (4, 4) and r[0] < 1 and r[2] > 638 and r[3] - r[1] < 80: a = U['band'].get(i, X); U['band'][i] = [min(a[0], r[0]), min(a[1], r[1]), max(a[2], r[2]), max(a[3], r[3]), max(a[4], u[5])]
        elif (w, h_) == (114, 114): U['card'].setdefault(i, []).append([*X, slot_of(u[10]) if len({u[10] >> 24, u[10] >> 16 & 255, u[10] >> 8 & 255}) > 1 else -1])
        elif (w, h_) == (24, 24) and r[1] > 150 and r[3] < 320: a = U['glow'].setdefault(i, []); a.append(X)
        elif (w, h_) == (64, 160) and u[6]: U['place'].setdefault(i, []).append([*X, int(round(u[6][1] * 5)) + 1])
        elif (w, h_) == (96, 48): U['vs'][i] = X
        elif (w, h_) == (22, 22): a = U['sign'].setdefault(i, []); a.append([*[round(v, 1) for v in r], u[5], u[6] is None])
        elif (w, h_) == (36, 360) and u[6] and r[3] - r[1] > 2:                   # (a button's picture: in the corner of a text box, or beside what it does)
            if r[0] > 480 and r[1] > 380: U['ok'][i] = X
            else: U['prompt'].setdefault(i, []).append([*X, int(round(u[6][1] * 10))])
        elif (w, h_) == (30, 30): a = U['box'].setdefault(i, [*X]); U['box'][i] = [min(a[0], r[0]), min(a[1], r[1]), max(a[2], r[2]), max(a[3], r[3]), max(a[4], u[5])]
        elif r[2] - r[0] < 600 and (w, h_) != (640, 480) and u[6] and r[0] < 640 and r[2] > 0 and r[1] < 480: other[(u[4], w, h_)].append((i, r, u[5]))
    if dots:
        dots.sort(); o = [q[2] for q in dots]; big = max(dots, key=lambda q: q[1])[2]
        if len(o) == 4 and len(set(o)) == 4 and (not orders or orders[-1][1] != o): orders.append([i, o])
        if len(o) == 4 and (not turnof or turnof[-1][1] != big): turnof.append([i, big])
    if i in U['left']:
        d = U['left'][i].pop(); dark = d.pop('dark', False); U['left'][i] += [1] if dark else []; v = int(''.join(str(d[k]) for k in sorted(d)) or -1)
        if v >= 0 and (not left or left[-1][1] != v): left.append([i, v])
    if i in U['sign']: # one box round it, and whether it is a tick or a cross
        a = U['sign'][i]; b_ = [min(q[0] for q in a), min(q[1] for q in a), max(q[2] for q in a), max(q[3] for q in a)]; U['sign'][i] = [*b_, max(q[4] for q in a), len(a)]
words = {}                                                                     # (which sentence is in the text box: only where one gives way to the next, never what it says)
for i in range(n):
    if i in U['box']:
        b_ = U['box'][i]; q = {(round(u[0]), round(u[1]), round(u[6][0], 3), round(u[6][1], 3)) for u in D[i].get('ui', []) if u[8] == (1024, 128) and u[5] > 0 and u[6] and b_[0] < u[0] and u[2] < b_[2] and b_[1] < u[1] and u[3] < b_[3]}
        if q: words[i] = q
J['next'] = []; ago = None
for i in sorted(words):
    if ago is not None and i - ago[0] <= 40 and len(words[i] & ago[1]) < 0.5 * min(len(words[i]), len(ago[1])): J['next'].append(i)       # (inside one box)
    ago = (i, words[i])
if J['next']: say.append(('the words change on', J['next']))
for k in ('card', 'place'):                                                    # (one picture's drawing read in two parts)
    for i in sorted(U[k]):
        now = {round(q[0] + q[2]) // 40 for q in U[k][i]}; soon = {round(q[0] + q[2]) // 40 for j in range(i + 1, i + 4) for q in U[k].get(j, [])}
        U[k][i] += [q for q in U[k].get(i - 1, []) if round(q[0] + q[2]) // 40 not in now and round(q[0] + q[2]) // 40 in soon]; U[k][i].sort()
for i, L in U['glow'].items(): U['glow'][i] = [min(q[0] for q in L), min(q[1] for q in L), max(q[2] for q in L), max(q[3] for q in L), max(q[4] for q in L)]
for i, L in U['prompt'].items():                                               # (the button, then the bar with the word on it)
    bars = [u for u in D[i].get('ui', []) if u[8] == (16, 16) and u[5] > 0]
    for q in L:
        near = [u for u in bars if abs((u[1] + u[3]) / 2 - (q[1] + q[3]) / 2) < 22 and q[0] - 12 < u[0] < q[0] + 170]
        q[:] = [*[round(v, 1) for v in q[:5]], q[5], *([round(min(u[0] for u in near), 1), round(min(u[1] for u in near), 1), round(max(u[2] for u in near), 1), round(max(u[3] for u in near), 1)] if near else [])]
walk = []                                                                      # (the space walker, recording only: from its first step to the landing. Not the game's own pace)
for k, w in who.items():
    st = w['state']; i = 0
    while i < n:
        if st[i] == 18:
            e = i
            while e < n and st[e] in (9, 18): e += 1
            a = i
            while a > 0 and st[a - 1] in (9, 18): a -= 1
            if e >= n or st[e] != 10: e = max(j for j in range(a, min(e, n)) if st[j] == 18) + 1      # (a challenge follows: it runs in the same state)
            walk.append([a, e]); i = e
        i += 1
if walk: J['walk'] = walk; say.append(('space walker on frames', walk))
if PANEL:
    last_ = None; J['panel'] = []
    for i, f in enumerate(F):
        q = PANEL.get(f[0], {}); v = {str(k): a for k, a in q.get('panel', {}).items()}
        if v and v != last_: J['panel'].append([i, v]); last_ = v
    say.append(('the number by the spike statue', len(J['panel']), J['panel'][:1], J['panel'][-1:]))
if turnof: turnof[0][0] = 0
J.update(ui={k: v for k, v in U.items()}, turnOf=turnof, orders=orders, left=left, titles=[[k, *v] for k, v in titles.items()])
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import fxpack; fxpack.save(out, J, np.array(rows, 'f4').reshape(-1, 28))
print(n, 'frames of', S[-1] - S[0] + 1, os.path.getsize(out) // 1024, 'KB; without a camera', nocam, '; holes', len(hole)); [print('  ', *s) for s in say]
print('   water', J['sea']); print('   turns', turnof, 'orders', orders, 'left', left[:3], '...', left[-2:], 'titles', J['titles'], '\n   fades', len(J['mix']), len(J['black']), 'things', collections.Counter(t['m'] for t in things if not t['m'].startswith('m001')))
print('   not used:', [(k[0], k[1:], len(v), 'frames', v[0][0], v[-1][0], [round(q) for q in v[len(v) // 2][1]]) for k, v in other.items() if len(v) > 5])
if REF:
    os.makedirs(REF, exist_ok=True)
    for f in PIC:
        if f in ix: open('%s/%05d.jpg' % (REF, ix[f]), 'wb').write(PIC[f])
