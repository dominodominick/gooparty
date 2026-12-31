#!/usr/bin/env python3
"""Which stretch of which copied turn a moment of our game plays: js15/game/traceIndex.js, for the host (how long it is) and the
screen (js15/trace/stage.js: what to show).     python3 tools/trace/clips.py
Everything is found in the turns themselves: when the player lands (state 10), when a die leaves its place, when they run on (state 9;
18 with the space walker), when the picture is all black."""
import base64, gzip, json, os, sys
import numpy as np
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'); T = R + '/assets/board-game-island/turns/'
B = open(R + '/js15/game/boardMap.js').read(); B = json.loads(B[B.index('{'):B.rindex('}') + 1])
# (turn, kind, more): what each turn is good for. `me`: whose moment it is, when the game's own states do not say
SPEC = json.load(open(R + '/tools/trace/clips.json'))
f32 = lambda s: np.frombuffer(base64.b64decode(s), '<f4')


class Turn:
    def __init__(s, id):
        s.id = id; s.J = J = json.loads(gzip.open(T + id + '.json.gz.bin').read()); s.n = J['n']; s.st = {k: w['state'] for k, w in J['who'].items()}
        s.black = {int(i): v[0] for i, v in J['black'].items() if not any(v[1:])}; s.at = {k: f32(w['m']).reshape(-1, 12)[:, [3, 7, 11]] for k, w in J['who'].items()}
        s.volcano = [any(t['m'] == 'm001_10' and any(a <= i < b for a, b in t['on']) for t in J['things']) for i in range(s.n)]
        s.up = []                                                              # (every throw: when the die is there, when it leaves its place)
        for t in J['things']:
            if 'dice' not in t['m']: continue
            m = f32(t['m12']).reshape(-1, 12); F = [i for a, b in t['on'] for i in range(a, b)]; k0 = 0
            for k in range(1, len(F) + 1):
                if k < len(F) and F[k] - F[k - 1] <= 15: continue
                u = k0
                while u < k and m[u][7] <= m[k0][7] + 1: u += 1
                if k - k0 > 20: s.up.append((F[k0], F[min(u, k - 1)], F[k - 1] + 1, t['m'][6:]))
                k0 = k
        s.up.sort()
        s.g = lambda i, D=dict(map(tuple, J.get('pace') or [])): i + sum(v - 1 for k, v in D.items() if k < i)         # (a frame of the recording -> the turn's: even.py)
        s.cam = f32(J['cam']).reshape(-1, 9)[:, :3]; d = np.abs(np.diff(s.cam, axis=0)).max(1); s.cuts = [int(i) + 1 for i in np.where(d > 250)[0]]
    def when(s, me, states, a=0): return next((i for i in range(a, s.n) if s.st[me][i] in states), None)
    def dark(s, a, b=None): return next((i for i in range(a, b or s.n) if s.black.get(i, 0) > 0.96), None)
    def space(s, who, i):
        v = s.volcano[i]; P = np.array(B['volcano' if v else 'island']); d = np.hypot(P[:, 0] - s.at[who][i][0], P[:, 2] - s.at[who][i][2]); k = int(d.argmin()); return ('V' if v else 'I') + str(k), round(float(d[k]))


out = []
for id, kind, more in SPEC:
    if not os.path.exists(T + id + '.json.gz.bin'): print('no such turn yet:', id); continue
    t = Turn(id); more = {k: t.g(v) if k in ('L', 'sum', 'counts', 'chase') else {q: [t.g(x) for x in w] for q, w in v.items()} if k == 'parts' else v for k, v in more.items()}   # (written down as frames of the recording)
    me = str(more['me']) if 'me' in more else next((k for k, s in t.st.items() if 10 in s and 11 in s), next(iter(t.st)))
    L = more.get('L') or t.when(me, (10,)) or 0; e = dict(id=id, k=kind, me=int(me), n=t.n, cuts=t.cuts); e.update({k: v for k, v in more.items() if k not in ('me', 'L', 'parts')})
    done = t.when(me, (15,), L); E = t.dark((done or L) + 1); E = t.n - 1 if E is None else E
    th = [q for q in t.up if q[1] >= L]
    P = {}
    if more.get('whole', kind in ('spring', 'statue', 'skull', 'tornado0', 'eruption', 'erupted', 'shout')): P['all'] = [L, E]
    elif th:
        D0, up, off, _ = th[0]; run = next((i for i in sorted(map(int, t.J['ui']['left'])) if i > off + 20), None); P['land'] = [L, D0]; P['dice'] = [D0, up]
        P['go'] = [up, run if run and run < E and not more.get('last') else E]
        if more.get('win') and run:                                              # (the count of what is left to walk comes back)
            NU = t.J['ui']['num']; e['rest'] = next((i for i in range(off + 100, run) if str(i) in NU and not any(str(i - q) in NU for q in range(1, 30))), run - 2)
    if kind in ('spike', 'von', 'dragon', 'tornado', 'ufo', 'final', 'vine') and th and 'cpu' not in e: e['cpu'] = int(40 <= th[0][1] - th[0][0] <= 46)   # (a computer's turn there: nobody reading or making up their mind)
    if kind == 'vine' and th:                                                 # (from getting hold of the vine: thrown, gone, the back of the swing they let go from, 31 frames before they are down)
        W = t.when(me, (10,), L) - L - 31; e['vine'] = [L, th[0][1] - L, th[0][2] - L, W]
    if kind.startswith('start'): P = {}
    P.update(more.get('parts', {})); e['parts'] = P
    e['at'] = t.space(me, L)[0]; e['to'] = t.space(me, max(v[1] for v in P.values()) - 1)[0] if P else None
    e.update({k: more[k] for k in ('at', 'to') if k in more})
    if kind in ('tornado', 'ufo', 'duelWon'):                                   # (the other one in it: who else ends up somewhere else)
        far = [(float(np.hypot(*(t.at[k][t.n - 1] - t.at[k][L])[[0, 2]])), k) for k in t.st if k != me]
        if kind == 'ufo': far = [(900 if t.space(k, L)[0] == e['to'] and t.space(k, t.n - 1)[0] == e['at'] else 0, k) for k in t.st if k != me]   # (it is two who change places)
        if max(far)[0] > 200: k = max(far)[1]; e['other'] = int(k); e['otherAt'] = t.space(k, L)[0]; e['otherTo'] = t.space(k, t.n - 1)[0]
    e['dark'] = [q for q, (a, b) in P.items() if t.black.get(b - 1, 0) > 0.9]                                       # (the parts that end all black: the turn is over with them)
    if e.get('grab'): X = t.at[me][L:]; e['grab'] = next(i for i in range(len(X)) if np.linalg.norm(X[i] - X[0]) > 5) - 2    # (they stand there first, reading: when they get hold of the vine)
    box = {int(i): v[4] for i, v in t.J['ui']['box'].items()}; B_ = sorted(box); R_ = []                                # (the text boxes: [first frame, the last on which it is all there, which sentence, when its button is there])
    for i in B_:
        if R_ and i - R_[-1][1] <= 6: R_[-1][1] = i
        else: R_.append([i, i])
    G_ = sorted([a for a, _ in R_] + t.J['next']); T_ = []
    for j, a in enumerate(G_):
        z = next(b for x, b in R_ if x <= a <= b); z = min(z, G_[j + 1] - 1) if j + 1 < len(G_) else z; full = [i for i in range(a, z + 1) if box.get(i, 0) >= 254]; sign = {int(k): v[4] for k, v in t.J['ui']['ok'].items()}; h = next((i for i in range(a + 10, z) if sign.get(i, 0) >= 200), z)     # (from here on the game waits for a button: nothing in the picture moves)
        if full and any(p0 <= full[-1] < p1 for p0, p1 in P.values()): T_.append([a, full[-1], j, min(h, full[-1])])
    if T_: e['talk'] = T_
    e['inside'] = []; v = False
    for i in range(t.n):
        if t.volcano[i] != v: v = t.volcano[i]; e['inside'].append([i, int(v)])
    out.append(e); print(f"{id:14} {kind:9} me {me} at {e['at']} to {e['to']} n {t.n} parts {P} cuts {t.cuts[:14]} dark {E} throws {[(a, b, c, d) for a, b, c, d in t.up]}")
if '--write' in sys.argv:
    open(R + '/js15/game/traceIndex.js', 'w').write('// Generated by tools/trace/clips.py. Do not edit. The moments copied from the real game: which turn, which frames (60 a second).\n// id: the turn; k: what it is; me: whose moment it is there; at, to: from space to space; parts: [first frame, last frame + 1].\nexport const TRACE_CLIPS = [\n' + ''.join('  ' + json.dumps(e, separators=(',', ':')) + ',\n' for e in out) + '];\n')
