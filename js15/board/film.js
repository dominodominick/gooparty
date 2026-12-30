// The recorded moments of the real game (films.json: camera, players, creatures and props, frame by frame), set down where
// they are needed. Everything is in the game's units and frames; nothing here makes anything up between two frames.
import { LEGS, stopName, VOLCANO_POINTS, PAST } from '../game/boardGame.js';

export const U = 0.016;          // the game's units -> the scene's
const R2D = 180 / Math.PI, D2R = Math.PI / 180;
let D = null, loading = null;
/** films.json, runs.json, throws.json and statics.json (once). `embedded`: their texts, in the single-file page. */
export function loadFilms(base = '', embedded = null) {
  if (!loading) {
    const get = (n) => (embedded && embedded[n] ? Promise.resolve(JSON.parse(embedded[n])) : fetch(base + n).then((r) => { if (!r.ok) throw new Error(`${n} ${r.status}`); return r.json(); }));
    loading = Promise.all(['films.json', 'runs.json', 'throws.json', 'statics.json'].map(get)).then(([films, runs, throws, statics]) => useFilms({ films, runs, throws, statics }));
  }
  return loading;
}
export function useFilms(d) { D = d; D.stops = stops(); return D; }
export const films = () => D;

/** A track at frame f: a number, or [frames, values]: straight lines between, except where it jumps from one frame to the next (a cut). */
export function at(t, f) {
  if (typeof t === 'number') return t;
  const K = t[0], V = t[1], n = K.length;
  if (f <= K[0]) return V[0]; if (f >= K[n - 1]) return V[n - 1];
  let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (K[m] <= f) a = m; else b = m; }
  if (K[b] - K[a] === 1 && Math.abs(V[b] - V[a]) > 60) return V[a];
  return V[a] + (V[b] - V[a]) * (f - K[a]) / (K[b] - K[a]);
}

/** Where every stop is (the game's units), and which way its camera looks from. */
function stops() {
  const out = {}, name = (q) => VOLCANO_POINTS[q] || PAST[q] || q;
  for (const [k, e] of Object.entries(D.runs.edges)) {
    const [a, b] = k.split('>'), last = e[2][0].length - 1;
    out[name(b)] = { x: e[2][0][last], y: e[2][1][last], z: e[2][2][last], q: b };
    if (!out[name(a)]) out[name(a)] = { x: e[2][0][0], y: e[2][1][0], z: e[2][2][0], q: a };
  }
  const f = D.films['vine.1'] && D.films['vine.1'].pts.me[0], g = D.films['final.miss'] && D.films['final.miss'].pts.me[0], von = D.films['volcano.dodge'] && D.films['volcano.dodge'].pts.me[0];
  if (f) out[7] = { x: f[0], y: f[1], z: f[2], q: '7' }; if (g) out[78] = { x: g[0], y: g[1], z: g[2], q: '78' }; if (von) out[49] = { x: von[0], y: von[1], z: von[2], q: '49' };
  out[79] = { x: 0, y: 3115, z: 700, q: '78' };
  return out;
}
export const stopAt = (p) => D.stops[stopName(p)] || D.stops[String(p.idx)] || D.stops[0];
/** The camera of a player about to roll on a stop: [angle, tilt, distance]. */
export function rollCam(p) { const s = stopAt(p), y = D.runs.roll[s.q] ?? D.runs.roll[stopName(p)] ?? (D.runs.walk[s.q] || [0])[0]; return [y, 35, 500]; }
/** ...and of one running past it. */
export const walkCam = (q) => D.runs.walk[q] || (q === '0' ? [0, 25, 500] : null);
const near = (x, y, z) => { let b = null, d = 1e9; for (const k in D.stops) { const s = D.stops[k], e = Math.hypot(s.x - x, (s.y - y) * 0.5, s.z - z); if (e < d) { d = e; b = k; } } return b; };
function yawNear(p) { const k = near(p[0], p[1], p[2]), s = D.stops[k]; return D.runs.roll[s.q] ?? D.runs.roll[k] ?? (walkCam(s.q) || [0])[0]; }

/** Inside the volcano? (Its own place in the scene, 700 to the side; the game keeps it where the island is.) */
export const inside = (x, y, z) => Math.abs(x) < 1150 && Math.abs(z) < 1150 && y < 1400;

/** Camera from a point looked at, an angle, a tilt and a distance. */
export function orbit(T, y, p, d) {
  const cy = y * D2R, cp = p * D2R, h = Math.cos(cp) * d;
  return { eye: [T[0] + Math.sin(cy) * h, T[1] + Math.sin(cp) * d, T[2] + Math.cos(cy) * h], tgt: [...T], up: [-Math.sin(cy) * Math.sin(cp), Math.cos(cp), -Math.cos(cy) * Math.sin(cp)] };
}
/** ...and back. */
export function deorbit(c) {
  const x = c.eye[0] - c.tgt[0], y = c.eye[1] - c.tgt[1], z = c.eye[2] - c.tgt[2], d = Math.hypot(x, y, z) || 1;
  return [Math.atan2(x, z) * R2D, Math.asin(y / d) * R2D, d];
}

/**
 * One moment, for these players: { name, slot, cast, starts, ends } (a host event).
 * place(shot) moves everything of a camera shot to where the player it follows really is: a shot of someone standing is
 * turned to face as their space does; one that travels with someone is laid along their own way.
 */
export class Film {
  constructor(ev) {
    this.ev = ev; this.f = D.films[ev.name]; this.n = this.f.n;
    const who = [ev.slot, ...(ev.cast || [])];
    this.actors = Object.entries(this.f.who).map(([r, w], i) => ({ role: r, slot: who[i], w })).filter((a) => a.slot !== undefined);
    const real = (i, end) => { const q = who[i], p = (end ? ev.ends && ev.ends[q] : null) || (ev.starts && ev.starts[q]); return p ? stopAt(p) : null; };
    this.maps = this.f.shots.map((s) => {
      if (s.length < 3) return null;
      const i = s[1] === 'me' ? 0 : 1 + Number(s[1].slice(1)); if (!(ev.ends && ev.ends[who[i]])) s = [s[0], s[1], 0]; // (nobody has gone anywhere yet)
      const P = this.f.pts[s[1]], A = P[s[2]], a = real(i, s[2]);
      if (!a) return null;
      if (s.length === 4) {
        const B = P[s[3]], b = real(i, s[3]); if (!b) return null;
        if (Math.hypot(A[0] - a.x, A[2] - a.z) < 260 && Math.hypot(B[0] - b.x, B[2] - b.z) < 260) return null;
        const turn = Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(B[0] - A[0], B[2] - A[2]);
        return { A, B, a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], turn, c: Math.cos(turn), s: Math.sin(turn), L: (B[0] - A[0]) ** 2 + (B[2] - A[2]) ** 2 || 1 };
      }
      if (Math.hypot(A[0] - a.x, A[2] - a.z) < 260 && Math.abs(A[1] - a.y) < 300) return null;
      const turn = (yawNear([a.x, a.y, a.z]) - yawNear(A)) * D2R;
      return { A, a: [a.x, a.y, a.z], turn, c: Math.cos(turn), s: Math.sin(turn) };
    });
  }

  shotAt(f) { const S = this.f.shots; let k = 0; for (let i = 1; i < S.length; i++) if (f >= S[i][0]) k = i; return k; }
  /** The frame to show: never halfway across a cut. */
  frame(f) { const S = this.f.shots, g = Math.max(0, Math.min(this.n - 1, f)), n = Math.floor(g) + 1; for (const s of S) if (s[0] === n && g > n - 1) return n - 1; return g; }

  move(m, x, y, z) {
    if (!m) return [x, y, z];
    if (m.B) {
      const k = Math.max(0, Math.min(1, ((x - m.A[0]) * (m.B[0] - m.A[0]) + (z - m.A[2]) * (m.B[2] - m.A[2])) / m.L));
      const rx = x - (m.A[0] + (m.B[0] - m.A[0]) * k), ry = y - (m.A[1] + (m.B[1] - m.A[1]) * k), rz = z - (m.A[2] + (m.B[2] - m.A[2]) * k);
      return [m.a[0] + (m.b[0] - m.a[0]) * k + rx * m.c + rz * m.s, m.a[1] + (m.b[1] - m.a[1]) * k + ry, m.a[2] + (m.b[2] - m.a[2]) * k - rx * m.s + rz * m.c];
    }
    const rx = x - m.A[0], rz = z - m.A[2];
    return [m.a[0] + rx * m.c + rz * m.s, m.a[1] + y - m.A[1], m.a[2] - rx * m.s + rz * m.c];
  }

  /** The camera at a frame: { eye, tgt, up } in the game's units, and whether it is inside the volcano. */
  camera(f) {
    const c = this.f.cam, g = this.frame(f), m = this.maps[this.shotAt(g)], v = c.map((t) => at(t, g));
    const eye = this.move(m, v[0], v[1], v[2]), tgt = this.move(m, v[3], v[4], v[5]), u = [v[6], v[7], v[8]];
    return { eye, tgt, up: m ? [u[0] * m.c + u[2] * m.s, u[1], -u[0] * m.s + u[2] * m.c] : u, cave: inside(...tgt), shot: this.shotAt(g) };
  }

  /** A thing's place at a frame: { p, q, s } ([x, y, z], quaternion, size). */
  pose(tr, f) {
    const g = this.frame(f), m = this.maps[this.shotAt(g)], v = tr.map((t) => at(t, g)), l = Math.hypot(v[3], v[4], v[5], v[6]) || 1;
    let q = [v[3] / l, v[4] / l, v[5] / l, v[6] / l];
    if (m) { const h = m.turn / 2, y = Math.sin(h), w = Math.cos(h); q = [w * q[0] + y * q[2], w * q[1] + y * q[3], w * q[2] - y * q[0], w * q[3] - y * q[1]]; }
    return { p: this.move(m, v[0], v[1], v[2]), q, s: v.length > 8 ? [v[7], v[8], v[9]] : [v[7], v[7], v[7]] };
  }

  /** The eruption's burning rocks: [[frame it lands, island space], ...]. */
  rocks() {
    if (this._rocks) return this._rocks;
    const out = [];
    for (const p of this.f.props || []) if (p.m === 'm001_44') for (const c of p.clips) if (c[2] === 31 && c[3] === 0) {
      const x = at(p.at[0], c[0] - 1), y = at(p.at[1], c[0] - 1), z = at(p.at[2], c[0] - 1), k = near(x, y, z);
      if (/^\d+$/.test(k)) out.push([c[0], Number(k)]);
    }
    return (this._rocks = out);
  }

  /** What a Mii is doing at a frame: [[clip, frame, how much of it], ...], the older one first. */
  static clips(runs, f) {
    let i = 0; while (i + 1 < runs.length && runs[i + 1][0] <= f) i++;
    const r = runs[i], fr = (q, t) => q[2] + (t - q[0]) * q[3]; if (!r) return [];
    let j = i - 1; while (j >= 0 && runs[j][1] === r[1]) j--;
    let first = i; while (first > 0 && runs[first - 1][1] === r[1]) first--;
    const L = Math.max(...runs.slice(first, i + 1).map((q) => q[4] || 0), 0) || 15, w = (f - runs[first][0] + 1) / L;
    return j >= 0 && w < 1 ? [[runs[j][1], fr(runs[j], f), 1], [r[1], fr(r, f), w]] : [[r[1], fr(r, f), 1]];
  }
  static on(list, f) { return !list || list.some((r) => f >= r[0] && f < r[1]); }
  static clip(runs, f) { let r = null; for (const q of runs || []) if (q[0] <= f) r = q; return r && r[1] ? [r[1], r[2] + (f - r[0]) * r[3]] : null; }
}

/**
 * A run over the path, as the real game runs it: 27.5 units a frame along the recorded route, and its camera: every point of
 * the path has an angle, a tilt and a distance; the camera slides between them as the player goes, eased by 0.6 a frame, and
 * looks 150 above where the player was two frames ago. The tilt left over from the roll goes at 0.4 of a degree a frame.
 * Everything frame by frame: { n, pos, yaw, cam, passes: [[frame, stop], ...], clip }.
 */
const BRIDGE = ['~-4638,-164', '~-4366,-1681']; // the rope bridge's two ends
export function makeRun(ev, cam0, tail = 24) {
  const pos = [], yaw = [], goal = [], clip = [], passes = [];
  let bridge = null, here = ev.start, g0 = [...cam0], first = true, W = null, extra = 0;
  const near180 = (a, b) => a + Math.round((b - a) / 360) * 360;
  ev.path.forEach((to, si) => {
    const legs = LEGS[`${stopName(here)}>${stopName(to)}`], parts = [];
    if (legs) for (const k of legs) { const e = D.runs.edges[k], [a, b] = k.split('>'); parts.push({ n: e[0], get: (i) => [at([e[1], e[2][0]], i), at([e[1], e[2][1]], i), at([e[1], e[2][2]], i), at([e[1], e[3]], i)], a, b, slow: e[0] > 40 && a !== '0' && /^(49|~1427,1229)>/.test(k) }); }
    else { const A = stopAt(here), B = stopAt(to), n = ev.steps[si], y = Math.atan2(B.x - A.x, B.z - A.z) * R2D; parts.push({ n, get: (i) => [A.x + (B.x - A.x) * i / n, A.y + (B.y - A.y) * i / n, A.z + (B.z - A.z) * i / n, y], a: A.q, b: B.q }); }
    for (const p of parts) {
      if (p.a === BRIDGE[0] && p.b === BRIDGE[1]) bridge = ['go', pos.length]; else if (p.a === BRIDGE[1] && p.b === BRIDGE[0]) bridge = ['back', pos.length + p.n - D.runs.bridge.back[0]];
      const Wa = walkCam(p.a) || W || g0, Wb = walkCam(p.b) || Wa;
      if (first) { W = [...g0]; extra = g0[1] - Wa[1]; }
      const from = first ? [g0[0], Wa[1], g0[2]] : [near180(W[0], g0[0]), W[1], W[2]], b = [near180(Wb[0], from[0]), Wb[1], Wb[2]];
      if (p.b !== p.a) for (let i = 0; i < p.n; i++) {
        const v = p.get(i), u = i / p.n; pos.push([v[0], v[1], v[2]]); yaw.push(v[3]); clip.push(p.slow ? 'pm001_18' : 'pm405_04');
        if (extra > 0) extra = Math.max(0, extra - 0.4); else if (extra < 0) extra = Math.min(0, extra + 0.4);
        goal.push([from[0] + (b[0] - from[0]) * u, from[1] + (b[1] - from[1]) * u + extra, from[2] + (b[2] - from[2]) * u]);
      }
      W = b; first = false;
    }
    passes.push([pos.length, to]); here = to;
  });
  const end = stopAt(here), E = [end.x, end.y, end.z], n = pos.length;
  for (let i = 0; i < tail; i++) { pos.push(E); yaw.push(yaw[n - 1] ?? 0); goal.push([W ? W[0] : g0[0], (W ? W[1] : g0[1]) + extra, W ? W[2] : g0[2]]); clip.push(i < 8 ? clip[n - 1] || 'pm000_16' : 'pm000_16'); }
  // the easing, frame by frame
  const S = stopAt(ev.start), cam = []; let y = [...cam0], T = [S.x, S.y + 150, S.z];
  if (ev.camT) T = [...ev.camT];
  for (let i = 0; i < pos.length; i++) {
    const g = goal[Math.max(0, i - 1)], q = pos[Math.max(0, i - 2)];
    if (i > 0) { y = y.map((v, k) => v + 0.6 * (g[k] - v)); T = [T[0] + 0.6 * (q[0] - T[0]), T[1] + 0.6 * (q[1] + 150 - T[1]), T[2] + 0.6 * (q[2] - T[2])]; }
    cam.push([...y, ...T]);
  }
  for (let i = 1; i < yaw.length; i++) yaw[i] = near180(yaw[i], yaw[i - 1]);
  return { n, total: pos.length, pos, yaw, cam, passes, clip, bridge };
}
export const lerpRow = (A, f) => { const i = Math.max(0, Math.min(A.length - 1, Math.floor(f))), j = Math.min(A.length - 1, i + 1), u = Math.max(0, Math.min(1, f - i)); return A[i].map ? A[i].map((v, k) => v + (A[j][k] - v) * u) : A[i] + (A[j] - A[i]) * u; };
