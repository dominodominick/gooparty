// Replay: the real game's set pieces, played back as they were recorded (tools/extract_recordings.py, from the traces
// of the real Board Game Island: mii/clips/recordings.json, indexed in js15/game/recIndex.js).
//
// A recording is a moment as the real game played it, frame by frame: each Mii in it (where they are, how they are
// turned, the animation their body plays at which frame, their face), what everyone else on the board did where they
// stood, and the camera (where it is, where it looks, which way is up). The board's spaces are where the real game's are,
// so a recording made on the same spaces plays exactly where it was made. One made from other spaces is moved onto ours:
// turned and shifted so it starts where our Mii starts, and eased so it ends where they end (the camera with them).
//
// It wraps the game's own set piece (which still plays its models: the springs, statues, the dragon wall, the tornado,
// the UFO...) and takes over the Miis and the camera on top of it, for as long as the recording lasts.

import { REC_INDEX } from '../game/recIndex.js';
import { pickRecording } from '../game/recPick.js';
import { momentKey } from '../game/moments.js';
import { MII_BASE } from '../world/miiHead.js';
import { ISLAND } from '../game/boardData.js';

let DATA = null, loading = null;
/** Fetch the recordings (once). The game plays its own set pieces until they are in. */
export function loadRecordings() {
  if (DATA || loading) return loading || Promise.resolve(true);
  if (typeof fetch !== 'function') return Promise.resolve(false);
  loading = fetch(`${MII_BASE}clips/recordings.json`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.rec) DATA = j.rec; settled = true; return !!DATA; }).catch(() => { settled = true; return false; });
  return loading;
}
/** For tests: use these recordings. */
export function setRecordings(rec) { DATA = rec; }
export const recordingsLoaded = () => !!DATA;
let settled = false;
/** Still fetching the recordings (worth waiting a moment for). */
export const recordingsPending = () => !DATA && !!loading && !settled;

const D2R = Math.PI / 180;
const spaceName = (track, idx) => (track && idx != null ? `${track === 'volcano' ? 'V' : 'I'}${idx}` : null);

/**
 * Landings that have a shot of their own, played as recorded (every other landing keeps the camera where the run left it):
 * arriving at the dragon wall, the camera cuts out wide and swings round the player to face the wall, as they wait to
 * roll; on a 1 vs 1 or 1 vs Rest space it cuts in front of them and closes in on their face as they turn to it, angry.
 * The summit gate, the volcano, the tornado, the dino, the skull and the statues have theirs too. (Not the UFO, whose
 * landing ends in the roll's shot, nor the spike ball, whose recordings run on into the next move.)
 * Ours stays until the real game's cut.
 */
const LAND_SHOT = new Set(['land.dragon', 'land.mg11', 'land.mgRest', 'land.final', 'land.volcano', 'land.tornado', 'land.dino', 'land.skull', 'land.statueBlue', 'land.statueRed']);
/** When a recorded camera first cuts (jumps more than 2 units between keys): s, or 0. */
function firstCut(cam) {
  const c = (cam || []).filter((q) => q[1] !== null);
  for (let i = 1; i < c.length; i++) if (Math.hypot(c[i][1] - c[i - 1][1], c[i][2] - c[i - 1][2], c[i][3] - c[i - 1][3]) > 2) return c[i][0];
  return 0;
}

/** The recording key for a scene event (none: '') and which of its Miis plays which part. */
export function recKeyOf(ev) {
  if (!ev) return '';
  if (ev.recKey) return REC_INDEX[ev.recKey] ? ev.recKey : ''; // (the event names its recording: a minigame's result)
  if (ev.t === 'turnStart') return REC_INDEX['turn.start'] ? 'turn.start' : ''; // (the turn camera cuts to whoever is to roll)
  if (ev.t === 'space' && ev.land && !ev.fx) return REC_INDEX[`land.${ev.land}`] ? `land.${ev.land}` : ''; // (landing on a 1 vs 1 or 1 vs Rest space)
  if (ev.t === 'ufo') return 'ufo';
  if (ev.t === 'move' && ev.mode === 'fly' && ev.dino) return `move.fly.${ev.dino}`;
  if (ev.t === 'move' && ev.mode === 'fast' && ev.spike) return 'move.fast.spike';
  if (ev.t === 'move' && ev.mode === 'drop') return 'move.drop'; // (which one: from where they are, in replay())
  const k = momentKey(ev);
  return REC_INDEX[k] ? k : '';
}

/** Value of a list of keys [t, ...values] at time t (linear between keys; null where the game does not place them). */
function keyAt(keys, t) {
  if (!keys || !keys.length) return null;
  let lo = 0, hi = keys.length - 1;
  if (t <= keys[0][0]) return keys[0][1] === null ? null : keys[0].slice(1);
  if (t >= keys[hi][0]) return keys[hi][1] === null ? null : keys[hi].slice(1);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (keys[m][0] <= t) lo = m; else hi = m; }
  const a = keys[lo], b = keys[hi];
  if (a[1] === null) return null;
  if (b[1] === null) return a.slice(1);
  const u = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
  return a.slice(1).map((v, i) => v + (b[i + 1] - v) * u);
}

/** The animation a recorded body plays at t: { clip, f } (the clip's frame), from its clip keys [t, clip, frame, speed]. */
export function clipAt(cl, t) {
  if (!cl || !cl.length) return null;
  let clip = null, k = null;
  for (const c of cl) {
    if (c[0] > t) break;
    if (c[1]) clip = c[1];
    k = c;
  }
  if (!k) { k = cl[0]; clip = k[1]; }
  return clip ? { clip, f: k[2] + Math.max(0, t - k[0]) * 60 * k[3] } : null;
}
const faceAt = (fs, t) => { let f = null; for (const x of fs || []) { if (x[0] > t) break; f = x[1]; } return f; };

/** The first and last places a recorded Mii stands (their recorded start and end). */
function ends(keys) {
  const v = (keys || []).filter((k) => k[1] !== null);
  if (!v.length) return null;
  return { a: { x: v[0][1], y: v[0][2], z: v[0][3], t: v[0][0] }, b: { x: v[v.length - 1][1], y: v[v.length - 1][2], z: v[v.length - 1][3], t: v[v.length - 1][0] } };
}
/** When a recorded Mii starts and stops moving about (for easing the end of a moved recording in). */
function moving(keys, E) {
  let t0 = null, t1 = null;
  for (const k of keys || []) {
    if (k[1] === null) continue;
    const da = Math.hypot(k[1] - E.a.x, k[3] - E.a.z), db = Math.hypot(k[1] - E.b.x, k[3] - E.b.z);
    if (t0 === null && da > 0.3) t0 = k[0];
    if (db > 0.3) t1 = k[0];
  }
  return { t0: t0 ?? 0, t1: t1 ?? (t0 ?? 0) };
}

/**
 * How a recording is moved onto our spaces: turned by `rot` about its start and shifted onto our start, plus `fix`
 * eased in while they move (so they end where our move ends).
 */
function placement(E, ourA, ourB, sameSpaces) {
  if (!E || !ourA) return null;
  const rdx = E.b.x - E.a.x, rdz = E.b.z - E.a.z, odx = ourB ? ourB.x - ourA.x : 0, odz = ourB ? ourB.z - ourA.z : 0;
  let rot = 0;
  // (turned onto our way only for a move along the board: never into or out of the volcano, far away)
  if (!sameSpaces && Math.hypot(rdx, rdz) > 1 && Math.hypot(odx, odz) > 1 && Math.hypot(rdx, rdz) < 60 && Math.hypot(odx, odz) < 60) rot = Math.atan2(odx, odz) - Math.atan2(rdx, rdz);
  const c = Math.cos(rot), s = Math.sin(rot);
  const turn = (x, z) => ({ x: E.a.x + (x - E.a.x) * c + (z - E.a.z) * s, z: E.a.z - (x - E.a.x) * s + (z - E.a.z) * c });
  const sh = { x: ourA.x - E.a.x, y: ourA.y - E.a.y, z: ourA.z - E.a.z };
  let fix = { x: 0, y: 0, z: 0 };
  if (ourB) { const tb = turn(E.b.x, E.b.z); fix = { x: ourB.x - (tb.x + sh.x), y: ourB.y - (E.b.y + sh.y), z: ourB.z - (tb.z + sh.z) }; }
  return { rot, c, s, turn, sh, fix };
}
/** How much the board's way on space `ours` is turned from its way on `recorded` ('I12', 'V3'). */
export function boardTurn(scene, recorded, ours) {
  const at = (n) => { const tr = n[0] === 'V' ? 'volcano' : 'island', i = Number(n.slice(1)), L = scene.pos && scene.pos[tr]; if (!L || !L[i]) return null; const a = L[i], b = L[i + 1] || L[i - 1], sg = L[i + 1] ? 1 : -1; return b ? Math.atan2(sg * (b.x - a.x), sg * (b.z - a.z)) : null; };
  const r = at(recorded), o = at(ours);
  return r == null || o == null ? 0 : o - r;
}
function turned(P, E, rot) {
  if (!rot) return P;
  const c = Math.cos(rot), s = Math.sin(rot);
  return { ...P, rot, c, s, turn: (x, z) => ({ x: E.a.x + (x - E.a.x) * c + (z - E.a.z) * s, z: E.a.z - (x - E.a.x) * s + (z - E.a.z) * c }) };
}
function apply(P, x, y, z, w) {
  if (!P) return { x, y, z };
  const q = P.turn(x, z);
  return { x: q.x + P.sh.x + P.fix.x * w, y: y + P.sh.y + P.fix.y * w, z: q.z + P.sh.z + P.fix.z * w };
}

/**
 * The recording a moment plays, for our event: the same key, played from the same spaces if there is one (else the
 * nearest). Returns { rec, i } or null.
 */
function choose(key, from, to, otherFrom) {
  const i = pickRecording(key, from, to, otherFrom);
  if (i < 0 || !DATA || !DATA[key] || !DATA[key][i]) return null;
  return { rec: DATA[key][i], i };
}

/**
 * A move's legs (the scene cuts a move into steps, jumps, the vine, the crates...): the ones the real game recorded
 * (the vine; hopping across the crates or the barrels when they hold) take the recording's length, and remember it.
 */
export function fitLegs(scene, ev, legs) {
  if (!DATA || !legs || scene.noReplay) return;
  const n = legs.reduce((x, l) => x + (l.steps || 0), 0);
  let k = 0, prevStep = false;
  legs.forEach((lg, i) => {
    let key = null, from = null, to = null;
    if (lg.kind === 'crates' && !ev.swim) { key = 'leg.crates'; from = scene.cratePick ? scene.cratePick[0] : null; }
    else if (false && lg.span && ev.mode === 'walk' && lg.steps === 1 && lg.kind !== 'swing') { // (build 114: no recorded steps; a run is the real game's own run, realWalk.js)
      const last = k + 1 >= n, first = k === 0 || !prevStep;
      key = `step.${first && last ? 'single' : first ? 'start' : last ? 'end' : 'mid'}`; [from, to] = lg.span;
    }
    const stepped = !!key && key.startsWith('step.');
    k += lg.steps || 0; prevStep = stepped;
    if (!key || !REC_INDEX[key]) return;
    const pick = choose(key, from, to, null);
    if (!pick) return;
    lg.ms = pick.rec.len * 1000; lg.rec = pick;
    if (stepped) { // (moved onto our step: from where we stand to where the step ends, turned onto it if it is another step)
      const w = pick.rec.who[0];
      lg.recA = lg.pose(0); lg.recB = lg.pose(1); lg.recSame = w.from === from && w.to === to;
    }
  });
}

/** Is there a recording of `key`? */
export const hasRecording = (key) => !!(DATA && DATA[key] && DATA[key].length);

/**
 * A pose to hold, as recorded (`roll`: the pose and the camera while the dice spin), for a Mii on space `from`. Past its
 * end it holds the last place and camera and the clip plays on. Returns null without one.
 *   { src, len, sample(t): { x, y, z, rx, ry, rz, clip, clipF, face }, cam(t) }
 */
/**
 * Whether a recording's camera is just the board's turn shot (the target 160 over the Mii, the eye 500 away at 35 degrees:
 * every turn start, plain roll and doubles roll in the traces). Those are not played: the board camera makes that shot
 * itself (boardCamera.js), so the turn, the roll and the run share one camera with no seam between recordings made in
 * different games.
 */
export function turnShotOnly(R) {
  const c = R && R.cam && R.cam[R.cam.length - 1]; if (!c) return false;
  const dx = c[1] - c[4], dy = c[2] - c[5], dz = c[3] - c[6], L = Math.hypot(dx, dy, dz);
  return Math.abs(L - 8) < 0.4 && Math.abs(Math.asin(dy / L) * 180 / Math.PI - 35) < 2;
}

/**
 * Whether a recorded Mii only stands where it is (never more than 0.5 units from where it started: a reaction, a roll,
 * a landing), as against going somewhere (a spring, the vine). Party Island puts a standing one on its own real spot
 * (the spot rules of build 115) and plays only its clips, faces, turning and any hop up and down there; carrying over
 * where the Mii happened to stand in the game it was recorded in put them in the wrong place, and the step over to it
 * slid them.
 */
export function standsStill(w) {
  if (!w || !w.k) return false;
  if (w.still !== undefined) return w.still;
  const ks = w.k.filter((k) => k[1] !== null); if (!ks.length) return (w.still = false);
  const k0 = ks[0]; let d = 0; for (const k of ks) d = Math.max(d, Math.hypot(k[1] - k0[1], k[3] - k0[3]));
  return (w.still = d < 0.5);
}
const firstY = (w) => { const k = w.k.find((x) => x[1] !== null); return k ? k[2] : 0; };
const firstRy = (w) => { const k = w.k.find((x) => x[1] !== null); return k ? k[5] : 0; };
const lastRy = (w) => { const v = w.k.filter((x) => x[1] !== null); return v.length ? v[v.length - 1][5] : 0; };

export function holdRecording(key, from) {
  if (!DATA || !DATA[key]) return null;
  const pick = choose(key, from, null, null);
  if (!pick) return null;
  const R = pick.rec, q = R.who[0], same = q.from === from;
  const end = Math.max(0.05, R.len - 0.05); // (the last moment before they move off)
  return {
    src: R.src, len: R.len, same, from: q.from,
    still: standsStill(q), y0: firstY(q), ry0: firstRy(q),
    sample(t) {
      const tt = Math.min(t, end), k = keyAt(q.k, tt); if (!k) return null;
      const c = clipAt(q.c, Math.min(t, end)), f = faceAt(q.f, tt);
      return { x: k[0], y: k[1], z: k[2], rx: k[3], ry: k[4], rz: k[5], clip: c ? c.clip : 'pm011_08', clipF: c ? c.f + Math.max(0, t - end) * 60 : null, face: f == null ? 0 : f };
    },
    ownShot: turnShotOnly(R) || (/^land\./.test(key) && !LAND_SHOT.has(key)), // (the board camera's own turn shot: see turnShotOnly)
    cam(t) { if (this.ownShot) return null; const c = keyAt(R.cam, Math.min(t, end)); return c ? { x: c[0], y: c[1], z: c[2], tx: c[3], ty: c[4], tz: c[5], up: [c[6], c[7], c[8]] } : null; },
  };
}

/**
 * Moving a recorded pose made on another space onto ours: turned by `rot` about the recorded space `o` and set down on
 * ours `to` (the way along the board turned onto ours). xf = { o, to, rot }.
 */
export function moveSample(smp, xf) {
  if (!smp || !xf) return smp;
  const c = Math.cos(xf.rot), s = Math.sin(xf.rot), dx = smp.x - xf.o.x, dz = smp.z - xf.o.z;
  return { ...smp, x: xf.to.x + dx * c + dz * s, y: smp.y + xf.to.y - xf.o.y, z: xf.to.z - dx * s + dz * c, ry: smp.ry + xf.rot / D2R };
}
export function moveCam(cam, xf) {
  if (!cam || !xf) return cam;
  const e = moveSample({ x: cam.x, y: cam.y, z: cam.z, ry: 0 }, xf), g = moveSample({ x: cam.tx, y: cam.ty, z: cam.tz, ry: 0 }, xf);
  const c = Math.cos(xf.rot), s = Math.sin(xf.rot), u = cam.up || [0, 1, 0];
  return { x: e.x, y: e.y, z: e.z, tx: g.x, ty: g.y, tz: g.z, up: [u[0] * c + u[2] * s, u[1], -u[0] * s + u[2] * c] };
}

/** Put a pawn in a recorded pose (a sample from holdRecording / vineRecording). */
export function posePawn(scene, pawn, smp) {
  if (!pawn || !smp) return;
  const ry = smp.ry * D2R;
  pawn.x = smp.x; pawn.y = smp.y; pawn.z = smp.z;
  pawn.fx = { x: smp.x, y: smp.y, z: smp.z, yaw: ry, raw: true, clip: smp.clip, clipF: smp.clipF, face: smp.face, groundY: null };
  if ((Math.abs(smp.rx) > 1e-3 || Math.abs(smp.rz) > 1e-3) && scene.T && scene.T.Quaternion) pawn.fx.quat = new scene.T.Quaternion().setFromEuler(new scene.T.Euler(smp.rx * D2R, ry, smp.rz * D2R, 'ZYX'));
  pawn.faceYaw = ry; pawn.yaw = ry;
  if (scene.place) scene.place(pawn);
}

/**
 * A step of a run as the real game recorded it (`step.end`, `step.single`...: from space `from` to `to`), up to where the
 * Mii stops: { src, stop (s), start, end: where they start and stop, sample(t): { x, y, z, ry, clip, clipF } }, or null.
 */
export function stepRecording(key, from, to) {
  if (!DATA || !DATA[key]) return null;
  const pick = choose(key, from, to, null);
  if (!pick) return null;
  const R = pick.rec, q = R.who[0], E = ends(q.k);
  if (!E || q.from !== from) return null;
  let stop = E.b.t; for (const k of q.k) if (k[1] !== null && Math.hypot(k[1] - E.b.x, k[3] - E.b.z) > 0.02) stop = Math.max(0, k[0]);
  for (const k of q.k) if (k[0] > stop && k[1] !== null) { stop = k[0]; break; } // (the first moment they stand still)
  return {
    src: R.src, stop, start: E.a, end: E.b,
    sample(t) { const k = keyAt(q.k, Math.min(t, stop)); if (!k) return null; const c = clipAt(q.c, t); return { x: k[0], y: k[1], z: k[2], ry: k[4], clip: c ? c.clip : null, clipF: c ? c.f : null }; },
  };
}

/**
 * The vine, as the real game recorded it (leg.swing): the leap, hanging on and the swings, then letting go, the flight and
 * the landing on the space the vine roll reaches (`toSpace`: the recording that landed there; all six are recorded).
 * While the die spins, the last whole swing before the let-go (from one forward swing, pm434_01, to the next) loops, so the
 * recording picks up from the start of that swing when the roll is in. Returns null when the recordings are not in.
 *   { src, a, b: that swing (s), len, sample(t): { x, y, z, rx, ry, rz, clip, clipF, face }, cam(t): camera or null }
 */
export function vineRecording(toSpace = null) {
  if (!DATA || !DATA['leg.swing']) return null;
  const pick = choose('leg.swing', null, toSpace, null);
  if (!pick) return null;
  const R = pick.rec, q = R.who[0];
  const starts = q.c.filter((c) => c[1] === 'pm434_01').map((c) => c[0]);
  if (starts.length < 3) return null;
  const a = starts[starts.length - 2], b = starts[starts.length - 1];
  return {
    src: R.src, a, b, len: R.len, clips: q.c,
    sample(t) {
      const k = keyAt(q.k, t); if (!k) return null;
      const c = clipAt(q.c, t), f = faceAt(q.f, t);
      return { x: k[0], y: k[1], z: k[2], rx: k[3], ry: k[4], rz: k[5], clip: c ? c.clip : 'pm011_08', clipF: c ? c.f : null, face: f == null ? 0 : f };
    },
    cam(t) { const c = keyAt(R.cam, t); return c ? { x: c[0], y: c[1], z: c[2], tx: c[3], ty: c[4], tz: c[5], up: [c[6], c[7], c[8]] } : null; },
  };
}

/** A move with recorded legs: the move as the scene plays it, and in those legs the Mii and the camera as recorded. */
function legReplay(scene, anim, ev) {
  const pawn = scene.pawns && scene.pawns[ev.slot];
  if (!pawn) return anim;
  const windows = []; let at = 0;
  for (const lg of anim.legs) {
    if (lg.rec) {
      const R = lg.rec.rec, E = lg.recA ? ends(R.who[0].k) : null;
      const P = E ? placement(E, lg.recA, lg.recB, lg.recSame) : null; // (a step: moved onto ours; the vine and the crates: where they are)
      windows.push({ a: at, b: at + lg.ms, R, P, mv: P ? moving(R.who[0].k, E) : null, step: !!lg.recA, near: lg.span && lg.span[0][0] === 'I' ? Number(lg.span[0].slice(1)) : null }); // (a step of a run: the real game's own board camera follows it, as below)
    }
    at += lg.ms;
  }
  if (!windows.length) return anim;
  const hold = { v: scene.camHold }; // (the camera the move itself wants: it can let go of a challenge's camera as it goes)
  const W = {
    t: 0, dur: anim.dur, moment: anim.moment, inner: anim, replayed: { key: 'legs', src: windows.map((w) => w.R.src).join(' ') }, fast: anim.fast,
    step(u) {
      if (windows.some((w) => w.on)) scene.camHold = hold.v;
      anim.t = u * anim.dur; anim.step(u);
      hold.v = scene.camHold;
      const ms = anim.legsTotal != null ? Math.min(1, u / Math.max(1e-6, anim.moveFrac)) * anim.legsTotal : u * anim.dur;
      const live = windows.find((w) => ms >= w.a && ms <= w.b);
      for (const w of windows) {
        if (w === live) continue;
        if (w.on) { // (left it: unless the next step's recording carries straight on, back to the move's own)
          w.on = false;
          if (!live) pawn.fx = null;
          if (!w.step) { scene.camHold = hold.v; scene.snapCamera = true; }
        }
      }
      for (const w of [live].filter(Boolean)) {
        const t = (ms - w.a) / 1000, R = w.R, q = R.who[0];
        w.on = true; // (the vine and the pool are where the real ones are: played where it was recorded)
        const k = keyAt(q.k, t); if (!k) continue;
        const mv = w.mv, wgt = !mv ? 0 : mv.t1 <= mv.t0 ? (t >= mv.t1 ? 1 : 0) : Math.max(0, Math.min(1, (t - mv.t0) / (mv.t1 - mv.t0)));
        const c = clipAt(q.c, t), f = faceAt(q.f, t), p = apply(w.P, k[0], k[1], k[2], wgt), ry = k[4] * D2R + (w.P ? w.P.rot : 0);
        pawn.x = p.x; pawn.y = p.y; pawn.z = p.z;
        pawn.fx = { x: p.x, y: p.y, z: p.z, yaw: ry, raw: true, clip: c ? c.clip : 'pm011_08', clipF: c ? c.f : null, face: f == null ? 0 : f, groundY: null, near: w.near }; // (near: which step of the board, for the board camera)
        if ((Math.abs(k[3]) > 1e-3 || Math.abs(k[5]) > 1e-3) && scene.T && scene.T.Quaternion) pawn.fx.quat = new scene.T.Quaternion().setFromEuler(new scene.T.Euler(k[3] * D2R, ry, k[5] * D2R, 'ZYX'));
        pawn.faceYaw = ry; pawn.yaw = ry;
        if (scene.place) scene.place(pawn);
        const sw = scene.fx && scene.fx.sp && scene.fx.sp.swing; // the vine: hanging from it, it goes where they go
        if (sw && c && /^pm(001_13|434_0[12]|405_01)$/.test(c.clip)) {
          const d = (p.x - sw.pivot.x) * sw.u.x + (p.z - sw.pivot.z) * sw.u.z;
          scene.fx.ropeTheta = Math.atan2(d, Math.max(0.1, sw.pivot.y - p.y)); scene.fx.swinging = true;
        }
        // The camera: on a step, the real game's board camera (boardScene.realCamera, measured from the trace) follows them
        // as they go, as it does in the game; each step's own recording was made on a different run, whose camera (a
        // turn shot blending away, a different shot) jumps from one step to the next. The vine and the crates: theirs.
        const cam = w.step ? null : keyAt(R.cam, t);
        if (cam) {
          const e = apply(w.P, cam[0], cam[1], cam[2], wgt), g = apply(w.P, cam[3], cam[4], cam[5], wgt);
          let up = [cam[6], cam[7], cam[8]];
          if (w.P && w.P.rot) { const c2 = w.P.c, s2 = w.P.s; up = [up[0] * c2 + up[2] * s2, up[1], -up[0] * s2 + up[2] * c2]; }
          scene.camHold = { x: e.x, y: e.y, z: e.z, tx: g.x, ty: g.y, tz: g.z, up }; scene.snapCamera = true;
        }
      }
    },
    end() {
      if (windows.some((w) => w.on && !w.step)) { // (the vine, the crates: their last shot stays until the next thing happens, unless the move wants its own)
        const last = scene.camHold;
        if (hold.v && !hold.v.legCam) { scene.camHold = hold.v; scene.snapCamera = true; } else if (last) scene.camHold = { ...last, linger: true }; else scene.snapCamera = true;
      }
      if (anim.end) anim.end();
      if (scene.camHold && scene.camHold.legCam) scene.camHold = { ...scene.camHold, legCam: false, linger: true }; // (a leg's recorded camera never outlives its move)
    },
  };
  if (anim.cleanup) W.cleanup = anim.cleanup;
  return W;
}

/**
 * Wrap a set piece of the scene (an anim: { t, dur, step(u), end() }) in its recording. Unchanged when there is none
 * (or the recordings are not in yet).
 */
export function replay(scene, anim, ev) {
  if (!anim || !ev || !DATA || scene.noReplay) return anim;
  if (anim.legs && anim.legs.some((l) => l.rec)) return legReplay(scene, anim, ev);
  let key = recKeyOf(ev);
  if (!key) return anim;
  const pawns = scene.pawns || {};
  const actorSlot = ev.recSlot ?? ev.slot, actor = pawns[actorSlot];
  const fixed = key === 'win' || key === 'game.start'; // (played where it was recorded: the summit, the start space)
  if (!actor && key !== 'game.start') return anim;
  if (key === 'move.drop') { // into the volcano (from the volcano-or-not star, or a skull), or back out of it
    const dest = ev.path && ev.path[ev.path.length - 1], here = actor.track === 'island' ? ISLAND[actor.idx] : null;
    key = dest && dest.track === 'volcano' ? (here && here.type === 'skull' ? 'move.drop.skull' : here && here.type === 'volcanoOrNot' ? 'move.drop.von' : '') : dest ? 'move.drop.exit' : '';
    if (!key || !REC_INDEX[key]) return anim;
  }
  // who plays which recorded part, and where our move starts and ends
  let otherSlot = null;
  if (key === 'ufo') otherSlot = ev.with;
  const node = (p) => spaceName(p.track, p.idx);
  let from = key === 'move.swim' ? scene.cratePick || null : actor ? node(actor) : null, to = null, ourA = actor ? { x: actor.x, y: actor.y, z: actor.z } : null, ourB = null;
  if (ev.t === 'move' && ev.path && ev.path.length) {
    const last = ev.stopShort && ev.to ? ev.to : ev.path[ev.path.length - 1];
    to = spaceName(last.track, last.idx);
    const bank = last.across && last.track === 'island' && scene.farBank ? scene.farBank(last.idx) : null; // (swum across the pool: they come out on its far bank, not back on the space before it)
    ourB = bank ? { x: bank.x, y: bank.y + 0.05, z: bank.z } : scene.nodeXYZ(last.track, last.idx, actorSlot, true);
  }
  // the UFO: one recording for its four events; each event plays its own stretch of it (the phases)
  let window = null, roleSlots = { actor: actorSlot };
  let pick;
  if (key === 'ufo') {
    const lander = ev.phase === 'up' && !scene.ufoRec ? actorSlot : scene.ufoRec ? scene.ufoRec.lander : actorSlot;
    const other = lander === actorSlot ? ev.with : actorSlot;
    if (!scene.ufoRec || scene.ufoRec.done) {
      // (only from its first event: the lander beamed up, the other's next)
      const nx = scene.queue && scene.queue[0];
      if (ev.phase !== 'up' || (!ev.ufoFirst && (!nx || nx.t !== 'ufo' || nx.phase !== 'up' || nx.slot !== ev.with))) return anim;
      const lp = pawns[lander], op = pawns[other];
      if (!lp || !op) return anim;
      pick = choose(key, node(lp), node(op), node(op));
      if (!pick) return anim;
      scene.ufoRec = { pick, lander, other, n: 0, A: { x: lp.x, y: lp.y, z: lp.z }, B: { x: op.x, y: op.y, z: op.z }, done: false };
    }
    const U = scene.ufoRec; pick = U.pick;
    const ph = pick.rec.phases || [0, 0, 0, 0, pick.rec.len], n = U.n++;
    window = [ph[n] || 0, ph[n + 1] ?? pick.rec.len];
    if (n >= 3) U.done = true;
    roleSlots = { actor: U.lander, other: U.other };
    ourA = U.A; from = null;
  } else pick = choose(key, from, to, null);
  if (!pick) return anim;
  const R = pick.rec, t0 = window ? window[0] : 0, len = window ? Math.max(0, window[1] - window[0]) : R.len;
  const ownShot = (key === 'turn.start' && turnShotOnly(R)) || (/^land\./.test(key) && !LAND_SHOT.has(key)), camFrom = LAND_SHOT.has(key) ? firstCut(R.cam) : 0; // (a turn's start: the board's own turn shot; a landing: the camera stays where the run left it, not the recorded game's shot) // (the board camera makes the turn shot itself)
  // each recorded Mii: their part, our pawn, and how their recording is placed on our spaces
  const parts = [], taken = new Set();
  for (const w of R.who) {
    let slot = roleSlots[w.role];
    if (w.role === 'any') { // (one of everyone there, as the game's start: whoever of ours stands nearest where they stood)
      const k0 = (w.k || []).find((x) => x[1] !== null); slot = null;
      if (k0) { let best = 8; for (const [k, p] of Object.entries(pawns)) { const sl = Number(k); if (!p || taken.has(sl)) continue; const d = Math.hypot(p.x - k0[1], p.z - k0[3]); if (d < best) { best = d; slot = sl; } } }
      if (slot != null) taken.add(slot);
    }
    const p = slot != null ? pawns[slot] : null;
    if (!p) continue;
    const E = ends(w.k);
    let A, B = null, same;
    if (key === 'ufo') { // the lander: from their spot to the other's; the other: the other way round
      const U = scene.ufoRec; A = w.role === 'actor' ? U.A : U.B; B = w.role === 'actor' ? U.B : U.A;
      same = w.role === 'actor' ? w.from === node(pawns[U.lander]) && (R.who[1] || {}).from === node(pawns[U.other]) : (R.who[0].from === node(pawns[U.lander]) && w.from === node(pawns[U.other]));
    } else if (slot === actorSlot) { A = ourA; B = ourB; same = w.from === from && (to == null || !w.to || w.to === to); }
    else { A = { x: p.x, y: p.y, z: p.z }; same = w.from === node(p); }
    if (fixed && E) { A = { x: E.a.x, y: E.a.y, z: E.a.z }; B = null; same = true; }
    let P = placement(E, A, B, same);
    if (P && !same && !P.rot && E && Math.hypot(E.b.x - E.a.x, E.b.z - E.a.z) < 1 && w.from && node(p)) P = turned(P, E, boardTurn(scene, w.from, node(p))); // (made standing on another space: turned the way the board goes on ours)
    parts.push({ w, p, slot, E, P, skip: key === 'turn.start', still: standsStill(w), y0: standsStill(w) ? firstY(w) : 0, ry0: firstRy(w), ryEnd: lastRy(w), faceCam: LAND_SHOT.has(key) && !ownShot, yaw0: p.yaw, mv: E ? moving(w.k, E) : null, stood: p.fx && p.fx.x != null ? { x: p.fx.x, y: p.fx.y, z: p.fx.z } : { x: p.x, y: p.y, z: p.z } }); // (stood: where they were as it began)
  }
  // the camera follows the recorded Mii it is placed with (the actor's placement)
  const camP = parts.length ? parts[0].P : null, camMv = parts.length ? parts[0].mv : null;
  // everyone else: the recorded onlookers, matched to our pawns standing nearest where they stood
  const used = new Set(parts.map((q) => q.slot)), look = [];
  for (const L of R.look || []) {
    let best = null;
    for (const [k, p] of Object.entries(pawns)) {
      const s = Number(k); if (!p || used.has(s)) continue;
      const d = Math.hypot(p.x - L.at[0], p.z - L.at[2]);
      if (d < 8 && (!best || d < best.d)) best = { d, p, s };
    }
    if (best) { used.add(best.s); look.push({ L, p: best.p }); }
  }
  const camW = (t) => (camMv ? (camMv.t1 <= camMv.t0 ? (t >= camMv.t1 ? 1 : 0) : Math.max(0, Math.min(1, (t - camMv.t0) / (camMv.t1 - camMv.t0)))) : 0);
  const innerDur = Math.max(1, anim.dur || 1);
  const st = { hold: scene.camHold, ended: false };
  const W = {
    t: 0, dur: Math.max(1, len * 1000), moment: anim.moment, inner: anim, replayed: { key, src: R.src },
    fast: true,
    step(u) {
      const tl = u * len, t = t0 + tl;
      // the game's own set piece (its models), on its own clock
      anim.t = Math.min(innerDur, tl * 1000);
      if (anim.useRecording && !st.used) { st.used = true; anim.useRecording(R, t0); } // (a set piece that plays its own models as recorded: the eruption's meteors)
      scene.camHold = st.hold; // (the camera the set piece itself wants, under the recorded one: it can let go of a challenge's camera)
      if (anim.step) anim.step(Math.min(1, anim.t / innerDur));
      st.hold = scene.camHold;
      if (key.startsWith('move.drop') && scene.hideFade) scene.hideFade(); // (the real game does not fade to black: it shows it)
      // the Miis, as recorded
      for (const q of parts) {
        const k = keyAt(q.w.k, t), c = clipAt(q.w.c, t), f = faceAt(q.w.f, t);
        if (!k) { // carried (by the pterodactyl, inside the UFO...): out of sight in the UFO; hanging from what carries them
          if (key === 'ufo') { q.p.group.visible = false; q.p.scale = 0; continue; }
          const carrier = R.models && (R.models.mr001_02 || R.models.mr001_01);
          const m = carrier && keyAt(carrier.k, t);
          if (!m) continue;
          if (!q.hang) { // (where they were under it when it took them: they stay there)
            let last = null; for (const x of q.w.k) { if (x[0] > t) break; if (x[1] !== null) last = x; }
            const m0 = last && keyAt(carrier.k, last[0]);
            q.hang = last && m0 ? { x: last[1] - m0[0], y: last[2] - m0[1], z: last[3] - m0[2], ry: last[5] } : { x: 0, y: -2, z: 0, ry: m[4] };
          }
          const at = apply(q.P, m[0] + q.hang.x, m[1] + q.hang.y, m[2] + q.hang.z, camW(t)), ry = q.hang.ry * D2R + (q.P ? q.P.rot : 0);
          q.p.x = at.x; q.p.y = at.y; q.p.z = at.z; q.p.scale = 1; q.p.group.visible = true;
          q.p.fx = { x: at.x, y: at.y, z: at.z, yaw: ry, raw: true, clip: c ? c.clip : 'pm001_17', clipF: c ? c.f : null, face: f == null ? 0 : f, groundY: null };
          q.p.faceYaw = ry; q.p.yaw = ry;
          if (scene.place) scene.place(q.p);
          continue;
        }
        q.hang = null;
        if (q.skip) continue; // (a turn's start: the real arrangement (arrangeForTurn) and the board idles stand them; nothing recorded moves them)
        if (q.still) { // (standing: on their own real spot; only the recording's clips, faces, turn and hops play)
          const S = q.stood, rx = k[3] * D2R, rz = k[5] * D2R, y = S.y + (k[1] - q.y0);
          let ry = (q.yaw0 != null && isFinite(q.yaw0) ? q.yaw0 : (q.P ? q.P.rot : 0) + q.ry0 * D2R) + (k[4] - q.ry0) * D2R;
          if (q.faceCam) { // (a landing with its own shot: the real Mii turns to face its camera; ours turns the same way and ends facing it too)
            const whole = q.ryEnd - q.ry0, done = Math.abs(whole) > 1 ? Math.max(0, Math.min(1, (k[4] - q.ry0) / whole)) : 1;
            const want = k[4] * D2R + (camP ? camP.rot : 0), d = Math.atan2(Math.sin(want - ry), Math.cos(want - ry));
            ry += d * done;
          }
          q.p.x = S.x; q.p.y = y; q.p.z = S.z; q.p.scale = 1; q.p.group.visible = true;
          q.p.fx = { x: S.x, y, z: S.z, yaw: ry, raw: true, clip: c ? c.clip : 'pm011_08', clipF: c ? c.f : null, face: f == null ? 0 : f, groundY: null };
          if ((Math.abs(rx) > 1e-3 || Math.abs(rz) > 1e-3) && scene.T && scene.T.Quaternion) q.p.fx.quat = new scene.T.Quaternion().setFromEuler(new scene.T.Euler(rx, ry, rz, 'ZYX'));
          q.p.faceYaw = ry; q.p.yaw = ry;
          if (scene.place) scene.place(q.p);
          continue;
        }
        const mv = q.mv, wgt = !mv || mv.t1 <= mv.t0 ? (t >= (mv ? mv.t1 : 0) ? 1 : 0) : Math.max(0, Math.min(1, (t - mv.t0) / (mv.t1 - mv.t0)));
        const at = apply(q.P, k[0], k[1], k[2], wgt);
        if (q.from === undefined) { const f0 = q.stood; q.from = isFinite(f0.x) && Math.hypot(f0.x - at.x, f0.z - at.z) < 4 ? { x: f0.x, y: f0.y, z: f0.z, t: 0 } : null; }
        if (q.from && tl - q.from.t < 0.3) { // (from where they stood to where the recording's Mii starts: a step over, not a pop)
          const u2 = (tl - q.from.t) / 0.3, e = u2 * u2 * (3 - 2 * u2);
          at.x = q.from.x + (at.x - q.from.x) * e; at.y = q.from.y + (at.y - q.from.y) * e; at.z = q.from.z + (at.z - q.from.z) * e;
        }
        const ry = k[4] * D2R + (q.P ? q.P.rot : 0), rx = k[3] * D2R, rz = k[5] * D2R;
        q.p.x = at.x; q.p.y = at.y; q.p.z = at.z; q.p.scale = 1; q.p.group.visible = true;
        q.p.fx = { x: at.x, y: at.y, z: at.z, yaw: ry, raw: true, clip: c ? c.clip : 'pm011_08', clipF: c ? c.f : null, face: f == null ? 0 : f, groundY: null };
        if ((Math.abs(rx) > 1e-3 || Math.abs(rz) > 1e-3) && scene.T && scene.T.Quaternion) q.p.fx.quat = new scene.T.Quaternion().setFromEuler(new scene.T.Euler(rx, ry, rz, 'ZYX')); // (the real game's rotation: z, then y, then x)
        q.p.faceYaw = ry; q.p.yaw = ry;
        if (scene.place) scene.place(q.p);
      }
      for (const o of look) {
        const c = o.L.c.length && t >= o.L.c[0][0] ? clipAt(o.L.c.map((x) => [x[0], x[1], 0, 1]), t) : null; // (nothing before their first: they stand as they were)
        o.p.recClip = c && c.clip !== 'pm011_08' && c.clip !== 'pm000_16' && c.clip !== 'pm000_17' && c.clip !== 'pm000_03' && c.clip !== 'pm000_04' ? c : null;
        o.p.recFace = faceAt(o.L.f, t);
      }
      // the models in it (the UFO and its beam, the tornado...), as recorded: the scene puts its own copy there
      if (R.models && scene.recModel) {
        for (const [name, m] of Object.entries(R.models)) {
          const k = keyAt(m.k, t); if (!k) continue;
          const at = apply(camP, k[0], k[1], k[2], camW(t)), c = clipAt(m.c, t);
          scene.recModel(name, { x: at.x, y: at.y, z: at.z, ry: k[4] * D2R + (camP ? camP.rot : 0) }, c);
        }
      }
      // the camera, as recorded (moved with the actor's recording)
      const cam = ownShot || t < camFrom ? null : keyAt(R.cam, t); // (a landing with its own shot: ours until the real game's cut) // (a turn start's camera is the board's own turn shot: turnShotOnly)
      if (cam) {
        const w = camW(t);
        const e = apply(camP, cam[0], cam[1], cam[2], w), g = apply(camP, cam[3], cam[4], cam[5], w);
        let up = [cam[6], cam[7], cam[8]];
        if (camP && camP.rot) { const c2 = camP.c, s2 = camP.s; up = [up[0] * c2 + up[2] * s2, up[1], -up[0] * s2 + up[2] * c2]; }
        scene.camHold = { x: e.x, y: e.y, z: e.z, tx: g.x, ty: g.y, tz: g.z, up };
        scene.snapCamera = true;
      }
    },
    end() {
      if (st.ended) return; st.ended = true;
      // back to the camera the set piece wants; with none, its last shot stays until the next thing happens (startNext): no
      // flash of the board camera in between (the next turn's own shot cuts in, as in the game)
      const last = scene.camHold;
      if (st.hold) { scene.camHold = st.hold; scene.snapCamera = true; }
      else if (!ownShot && last && last.up && R.cam && R.cam.length) scene.camHold = { ...last, linger: true };
      else { scene.camHold = null; scene.snapCamera = true; }
      if (anim.step && anim.t < innerDur) anim.step(1);
      for (const q of parts) { // (they stay where the recording left them: no jump back to where it started)
        const f = q.p.fx;
        if (f && f.x != null && isFinite(f.x)) { q.p.x = f.x; q.p.y = f.y; q.p.z = f.z; if (f.yaw != null) { q.p.yaw = q.p.faceYaw = f.yaw; } }
        q.p.fx = null; q.p.scale = 1;
        if (scene.adoptSpot) scene.adoptSpot(q.p); // (where a recording set them down: the spot they are now on, for the spot rules)
      }
      for (const o of look) { o.p.recClip = null; o.p.recFace = null; }
      if (anim.end) anim.end();
      if (R.models && scene.recModel) for (const name of Object.keys(R.models)) scene.recModel(name, null);
      if (key === 'ufo' && scene.ufoRec && scene.ufoRec.done) scene.ufoRec = null;
    },
  };
  if (anim.cleanup) W.cleanup = anim.cleanup;
  return W;
}

