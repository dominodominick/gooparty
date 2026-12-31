#!/usr/bin/env python3
"""A copied turn put back into the game's own time: one frame for every step the game took.      python3 even.py turns/*.json.gz.bin
While it was being recorded the game now and then stood still for a frame (or got one further than was read), and one thing or another was read
just before or just after its step. The game's animations count its steps (one each), so they say which frames are which: a frame on which nothing
went on is left out, one that is missing is put between its neighbours, and whatever was read early or late goes back to its own step. What is
written on the picture, and any piece that could not be read for a frame or two, is filled in from the frames on both sides (it blinked).
The turn keeps its `pace`: [recorded frame, steps to the next one] wherever that is not one step (clips.py reads its frame numbers through it)."""
import base64, collections, gzip, json, sys
import numpy as np

f32 = lambda b: np.frombuffer(base64.b64decode(b), '<f4'); b64 = lambda a: base64.b64encode(np.asarray(a, '<f4').tobytes()).decode()
HOLE = 3


def at_frames(on, n):
    """Which of its own frames a thing shows on every frame of the turn (-1: not there)."""
    r = np.full(n, -1); k = 0
    for a, b in on:
        for i in range(a, b):
            if i < n: r[i] = k
            k += 1
    return r


def clock(J):
    n = J['n']; V = [collections.Counter() for _ in range(n - 1)]
    def add(L):
        D = [None if a is None or b is None or a[0] != b[0] or b[1] < a[1] else b[1] - a[1] for a, b in zip(L, L[1:])]
        for i, x in enumerate(D):
            if x is None: continue
            W = [y for y in D[max(0, i - 10):i + 11] if y is not None and y > 0.01]
            if len(W) < 6: continue
            q = x / np.median(W); k = round(q)
            if abs(q - k) < 0.2 and k <= 3: V[i][k] += 1
    for w in J['who'].values(): add([(c[0][0], c[0][1]) if c else None for c in w['c']])
    for t in J['things']:
        if t.get('c'): F = at_frames(t['on'], n); add([tuple(t['c'][k]) if 0 <= k < len(t['c']) else None for k in F])
    s = [max(v.items(), key=lambda q: (q[1], q[0] == 1))[0] if v else 1 for v in V]; return np.concatenate([[0], np.cumsum(s)]).astype(int)


def own_clock(X, G, cut, hold=()):
    """The step each reading of X belongs to: the turn's own, or one or two beside it where it was read early or late (so that it moves evenly)."""
    X = np.asarray(X, 'f8'); n = len(X); O = np.arange(-2, 3)
    if n < 4: return G.copy()
    D = np.diff(X, axis=0); s = np.linalg.norm(D, axis=1); dG = np.diff(G); jump = s > cut; jump[list(hold)] = True
    if s.max() < 1e-3: return G.copy()
    dt = dG[:, None, None] + O[None, None, :] - O[None, :, None]                 # (step i from place p to place q)
    ok = dt >= 0; w = np.maximum(dt, 1); e = 3.0
    stay = (0.3 * np.abs(O[None, :] - O[:, None]) + 0.03 * np.abs(O)[None, :])[None] + np.where(dt == 0, (1.5 * s / (s + e))[:, None, None], 0) + np.where(jump[:, None, None], 2.0 * (np.abs(O)[None, :, None] + np.abs(O)[None, None, :]), 0)
    stay = np.where(ok, stay, 1e6); DD = (D[1:] * D[:-1]).sum(1); cost = stay[0] + 1e6 * (O != 0)[:, None]; back = np.zeros((n - 1, 5, 5), int)
    for i in range(1, n - 1):
        if jump[i] or jump[i - 1]: c = cost[:, :, None] + stay[i][None]
        else:
            va, vb = s[i - 1] / w[i - 1], s[i] / w[i]; d2 = va[:, :, None] ** 2 + vb[None] ** 2 - 2 * DD[i - 1] / (w[i - 1][:, :, None] * w[i][None]); q = np.sqrt(np.maximum(d2, 0)) / (va[:, :, None] + vb[None] + e)
            c = cost[:, :, None] + stay[i][None] + np.where((dt[i - 1] == 0)[:, :, None] | (dt[i] == 0)[None], 0, q)
        back[i] = c.argmin(0); cost = c.min(0)
    cost = cost + 1e6 * (O != 0)[None]; p, q = np.unravel_index(int(cost.argmin()), (5, 5)); r = np.zeros(n, int); r[n - 1] = O[q]
    for i in range(n - 2, 0, -1): r[i] = O[p]; p, q = back[i][p, q], p
    r[0] = O[p] if n > 1 else 0; r[0] = 0; C = G + r; return np.maximum.accumulate(C)


def pick(C, N, first=0):
    """For every step: the reading that is its own, or the two it lies between and how far along: (a, b, u)."""
    last = {}
    for i, g in enumerate(C): last[int(g)] = i
    K = sorted(last); out = []; j = 0
    for g in range(first, first + N):
        if g in last: out.append((last[g], last[g], 0.0)); continue
        lo = [k for k in K if k < g]; hi = next((k for k in K if k > g), None)
        if not lo: out.append((last[hi],) * 2 + (0.0,)); continue
        if hi is None: out.append((last[lo[-1]],) * 2 + (0.0,)); continue
        out.append((last[lo[-1]], last[hi], (g - lo[-1]) / (hi - lo[-1])))
    return out


def blend(X, P, cut=None, dist=None, matrix=False):
    X = np.asarray(X, 'f8'); a = np.array([p[0] for p in P]); b = np.array([p[1] for p in P]); u = np.array([p[2] for p in P])[:, None]
    if cut is not None: D = np.linalg.norm(dist[b] - dist[a], axis=1) > cut; u = np.where(D[:, None], 0, u)
    R = X[a] * (1 - u) + X[b] * u
    if matrix:                                                                  # (the turning part square again)
        for i in np.where((u[:, 0] > 0))[0]:
            for o in range(0, R.shape[1], 12):
                m = R[i, o:o + 12].reshape(3, 4); A, B = X[a[i], o:o + 12].reshape(3, 4)[:, :3], X[b[i], o:o + 12].reshape(3, 4)[:, :3]; w = (np.linalg.norm(A, axis=0) * (1 - u[i]) + np.linalg.norm(B, axis=0) * u[i])
                U, _, Vt = np.linalg.svd(m[:, :3] / np.maximum(np.linalg.norm(m[:, :3], axis=0), 1e-9))
                Q = U @ Vt; m[:, :3] = Q * w; R[i, o:o + 12] = m.reshape(-1)
    return R


mat = lambda M, r=60: np.concatenate([M[:, [3, 7, 11]], M[:, [0, 1, 2, 4, 5, 6, 8, 9, 10]] * r], 1)


def runs(on):
    R = []; s = None
    for i, v in enumerate(list(on) + [False]):
        if v and s is None: s = i
        if not v and s is not None: R.append([s, i]); s = None
    return R


def mean(a, b, u):
    """Something drawn on the picture, between two frames: places and strength move over, what it is stays."""
    if isinstance(a, list) and isinstance(b, list):
        if a and isinstance(a[0], list): return [mean(x, y, u) for x, y in zip(a, b)] if len(a) == len(b) else a
        k = 2 if len(a) == 3 else min(5, len(a))                              # (3: a dot on the map)
        return [round(x + (y - x) * u, 4) if j < k and isinstance(x, (int, float)) and isinstance(y, (int, float)) and abs(y - x) < 200 else x for j, (x, y) in enumerate(zip(a, b))] + a[min(len(a), len(b)):]
    return a


def fill(D, hole=HOLE):
    K = sorted(D)
    for a, b in zip(K, K[1:]):
        gone = isinstance(D[a], list) and len(D[a]) == 5 and not isinstance(D[a][0], list) and D[a][4] < 130 and D[b][4] < 130       # (faded away and come again: it was not there)
        for g in range(a + 1, b) if 1 < b - a <= hole + 1 and not gone else (): D[g] = mean(D[a], D[b], (g - a) / (b - a))
    for g in sorted(D):                                                         # (one of several left out for a frame)
        a, b = D.get(g - 1), D.get(g + 1)
        if isinstance(D[g], list) and a and b and isinstance(a[0], list) and len(a) == len(b) > len(D[g]): D[g] = mean(a, b, 0.5)
    return D


def even(J, q):
    if J.get('pace') is not None: return None
    n = J['n']; G = clock(J); N = int(G[-1]) + 1; to = lambda i: int(G[i]) if i < n else N + (i - n); ids = {}
    J['pace'] = [[i, int(G[i + 1] - G[i])] for i in range(n - 1) if G[i + 1] - G[i] != 1]
    cam = f32(J['cam']).reshape(-1, 9).astype('f8'); d = cam[:, 3:6] - cam[:, :3]; l = np.linalg.norm(d, axis=1); X = np.concatenate([cam[:, :3], d / l[:, None] * 400, cam[:, 6:] * 400], 1)
    step = np.abs(np.diff(cam[:, :3], axis=0)).max(1); cuts = [int(i) for i in np.where(step > 250)[0]]
    C = own_clock(X, G, 250, cuts); J['cam'] = b64(blend(cam, pick(C, N), 250, X)); same = pick(G, N); L = [p[0] for p in same]
    for w in J['who'].values():
        m = f32(w['m']).reshape(-1, 12); X = mat(m); C = own_clock(X, G, 250, cuts); w['m'] = b64(blend(m, pick(C, N), 250, X, True))
        if w.get('look'): k = f32(w['look']).reshape(-1, 3); w['look'] = b64(blend(k, pick(own_clock(k * 60, G, 200, cuts), N), 100, k * 60))
        c = w['c']; kind = [tuple(x[0] for x in y) for y in c]; ph = np.array([[y[0][1] if y else 0] for y in c], 'f8'); S = [i for i in range(n - 1) if kind[i] != kind[i + 1] or ph[i + 1] < ph[i]]
        P = pick(own_clock(ph * 10, G, 60, S), N); w['c'] = [c[a] if not u or kind[a] != kind[b] or any(y[1] < x[1] for x, y in zip(c[a], c[b])) else [[x[0], round(x[1] + (y[1] - x[1]) * u, 3), round(x[2] + (y[2] - x[2]) * u, 3)] for x, y in zip(c[a], c[b])] for a, b, u in P]
        for k in ('face', 'state', 'steps'): w[k] = [w[k][i] for i in L]
        for k in ('away', 'ghost'):
            if w.get(k): w[k] = [[to(a), to(b)] for a, b in w[k] if to(b) > to(a)]
    for t in J['things']:
        F = at_frames(t['on'], n); there = np.zeros(N, bool); own = {}
        for i in range(n):
            if F[i] >= 0: there[G[i]] = True; own[int(G[i])] = int(F[i])
        R = runs(there); M = [R[0]] if R else []
        for a, b in R[1:]:
            if a - M[-1][1] <= HOLE: M[-1][1] = b                               # (it was only not read)
            else: M.append([a, b])
        m = f32(t['m12']).reshape(-1, 12); many = len(m) > 1; Q = []; I = np.where(F >= 0)[0]; I = I[F[I] < max(len(m) if many else 0, len(t['c']) if t.get('c') else 0) if many or t.get('c') else True] if len(I) else I
        if len(I) and (many or t.get('c')):
            S = [k for k in range(len(I) - 1) if I[k + 1] - I[k] > HOLE + 2 or any(I[k] <= c < I[k + 1] for c in cuts)]
            if many: X = mat(m[F[I]], 200 if t['flat'] else 60); Cm = own_clock(X, G[I], 400, S)
            if t.get('c'): c = [t['c'][F[i]] for i in I]; ph = np.array([[x[1]] for x in c], 'f8'); Cc = own_clock(ph * 10, G[I], 60, S + [k for k in range(len(I) - 1) if c[k][0] != c[k + 1][0] or ph[k + 1] < ph[k]])
            want = [g for a, b in M for g in range(a, b)]; g0 = min(want); 
            if many: P = pick(Cm, max(want) - g0 + 1, g0); t['m12'] = b64(blend(m[F[I]], [P[g - g0] for g in want], 400, X, True))
            if t.get('c'): P = pick(Cc, max(want) - g0 + 1, g0); t['c'] = [c[a] if not u or c[a][0] != c[b][0] or c[b][1] < c[a][1] else [c[a][0], round(c[a][1] + (c[b][1] - c[a][1]) * u, 3)] for a, b, u in (P[g - g0] for g in want)]
        t['on'] = M
    for w in J.get('crowd') or []:
        a, b = w['on']; g = G[a:b] - G[a]; k = int(g[-1]) + 1; m = f32(w['m']).reshape(-1, 12); f = f32(w['f']).reshape(-1, 1); X = mat(m); w['m'] = b64(blend(m, pick(own_clock(X, g, 250), k), 250, X, True)); S = [i for i in range(len(f) - 1) if f[i + 1] < f[i]]; w['f'] = b64(blend(f, pick(own_clock(f * 10, g, 60, S), k), 60, f * 10)); w['on'] = [to(a), to(a) + k]
    if J.get('rig'):
        r = J['rig']; a, b = r['on']; g = G[a:b] - G[a]; k = int(g[-1]) + 1; m = f32(r['m12']).reshape(b - a, -1); r['m12'] = b64(blend(m, pick(own_clock(m, g, 1e4), k), None, None, True)); r['on'] = [to(a), to(a) + k]
    for k in ('fov', 'rays', 'src'):
        if J.get(k): J[k] = [J[k][i] for i in L]
    for k in ('sea', 'seen', 'clouds', 'turnOf', 'orders', 'left', 'smoke', 'haze', 'tint', 'lava', 'panel'):
        if J.get(k): z = {to(e[0]): [to(e[0]), *e[1:]] for e in J[k]}; J[k] = [z[g] for g in sorted(z)]
    J['next'] = [to(i) for i in J.get('next') or []]; J['titles'] = [[e[0], to(e[1]), *e[2:]] for e in J.get('titles') or []]
    if J.get('walk'): J['walk'] = [[to(a), to(b)] for a, b in J['walk']]
    J['crossed'] = [[a, b, to(c), e, to(f), to(g)] for a, b, c, e, f, g in J.get('crossed') or []]
    for s in J['sides']: s['on'] = [to(s['on'][0]), to(s['on'][1])]
    def keyed(D, hole=HOLE): return {str(g): v for g, v in sorted(fill({to(i): D[str(i)] for i in sorted(map(int, D))}, hole).items())}
    for k in list(J['ui']): J['ui'][k] = keyed(J['ui'][k], 4)
    J['black'] = keyed(J.get('black') or {}); M = J.get('mix') or {}; old = {to(int(i)): to(v[0]) for i, v in sorted(M.items(), key=lambda q: int(q[0]))}
    J['mix'] = {g: [old[max(k for k in old if k <= int(g))], v[0]] for g, v in keyed({i: [v[1]] for i, v in M.items()}).items()}
    # the effects: every step's squares; a step on which (nearly) none could be read keeps those of the one before
    at = J['fx']['at']; c = np.diff(at); best = {}
    for i in range(n):
        if int(G[i]) not in best or c[i] >= c[best[int(G[i])]]: best[int(G[i])] = i
    B = [best.get(g) for g in range(N)]; cn = lambda g: c[B[g]] if 0 <= g < N and B[g] is not None else 0
    for g in range(1, N):
        nxt = max(cn(g + 1), cn(g + 2), cn(g + 3) if g + 3 < N else 0)
        if B[g] is None or (min(c[B[g - 1]], nxt) >= 3 and c[B[g]] < 0.5 * min(c[B[g - 1]], nxt)): B[g] = B[g - 1]
    B[0] = 0 if B[0] is None else B[0]; Q = q.reshape(25, -1); ix = np.concatenate([np.arange(at[i], at[i + 1]) for i in B] or [[]]).astype(int)
    J['fx']['at'] = [0, *np.cumsum([int(c[i]) for i in B]).tolist()]; J['fx']['n'] = len(ix); J['n'] = N
    return Q[:, ix]


if __name__ == '__main__':
    for f in sys.argv[1:]:
        J = json.loads(gzip.open(f).read()); g = f.replace('.json.gz.bin', '.fx.gz.bin'); u = np.frombuffer(gzip.open(g).read(), 'u1'); h = len(u) // 2; q = (u[:h].astype('<u2') | u[h:].astype('<u2') << 8)
        n = J['n']; Q = even(J, q)
        if Q is None: print(f, 'is already in step'); continue
        a = np.frombuffer(np.ascontiguousarray(Q).astype('<u2').tobytes(), 'u1').reshape(-1, 2)
        open(f, 'wb').write(gzip.compress(json.dumps(J, separators=(',', ':')).encode(), 9, mtime=0)); open(g, 'wb').write(gzip.compress(a[:, 0].tobytes() + a[:, 1].tobytes(), 9, mtime=0)); print(f.split('/')[-1], n, '->', J['n'], 'left out', sum(1 for p in J['pace'] if p[1] == 0), 'put in', sum(p[1] - 1 for p in J['pace'] if p[1] > 1))
