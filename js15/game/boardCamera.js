// The real Board Game Island's board camera, measured from a trace of the real game (the owner's Wii Party recomp:
// see tools/trace_to_sequences.mjs and the project notes). It is not a free chase camera: every space has its own
// shot, set by the game's designers, that the camera eases between as a Mii runs along:
//   follow    the space's shot: [distance, pitch, yaw] (game units, degrees; yaw is the way from the target to the
//             camera, atan2(x, z)), looking at a point 160 above the Mii (wherever they are, in the air too)
//   turn      while the die spins: 500 away at 35 degrees, the same way as the space's follow shot
//   react     a Mii landing and reacting (pm001_06 with a smile, pm001_07 with sorrow): cut to 400 away, at the
//             space's pitch, 150 degrees round from the follow shot (a three-quarter view of their face). It cuts in
//             0.23 s after the reaction starts and holds 2.42 s, then cuts back (REACT.at, REACT.hold; 30+ times in the trace)
//   blends    the follow shot moves with the Mii along the path (no lag); turn <-> follow blends in a straight line over 1 s
// Game units are 0.016 of ours (the same map: the start space is (-1500, 30, 6280) there, (-24, 0.48, 100.48) here).

import { RUN, TURN_YAW, START } from './runCam.js';

export const GAME_UNIT = 0.016;
export const TARGET_UP = 160;
export const TURN = { d: 500, p: 35 };
export const REACT = { d: 400, turn: -150, at: 0.23, hold: 2.42 };

/** The follow shot of each island space: [distance, pitch, yaw]. (Spaces the trace never settled on are in between their neighbours.) */
export const SPACE_SHOTS = [
  [720, 5, 2],
  [720, 5, 2],
  [720, 5, 2],
  [720, 5, 2],
  [750, 7, -1],
  [780, 9, -4],
  [883, 11, 9],
  [987, 13, 23],
  [1090, 15, 36],
  [1090, 15, 26],
  [1090, 15, 15],
  [1090, 15, 4],
  [1090, 15, -6],
  [1090, 15, -17],
  [980, 15, -28],
  [870, 15, -40],
  [855, 10.5, -34],
  [840, 6, -29],
  [840, 6, -38],
  [840, 6, -46],
  [840, 6, -48],
  [840, 6, -51],
  [885, 10.5, -59],
  [930, 15, -67],
  [855, 12.5, -76],
  [780, 10, -84],
  [780, 10, -86],
  [780, 10, -87],
  [780, 10, -88],
  [780, 10, -90],
  [820, 10, -105],
  [860, 10, -120],
  [940, 10, -137],
  [1020, 16.5, -147],
  [1100, 23, -157],
  [1083, 21.3, -150],
  [1067, 19.7, -143],
  [1050, 18, -136],
  [990, 16, -153],
  [1100, 23, -123],
  [920, 20, 66],
  [953, 23, 91],
  [987, 26, 116],
  [1020, 29, 141],
  [1050, 20, 144],
  [1080, 11, 146],
  [1013, 16.3, 116],
  [947, 21.7, 86],
  [880, 27, 56],
  [840, 35, 34],
  [900, 10, 85],
  [960, 27, 75],
  [1020, 11, 59],
  [1080, 11, 45],
  [1080, 11, 37],
  [1080, 11, 28],
  [1080, 11, -40],
  [1080, 11, 12],
  [1080, 23, 5],
  [1180, 14, -8],
  [1290, 29, -21],
  [1342, 27.5, -35],
  [1395, 26, -50],
  [1448, 24.5, -64],
  [1500, 23, -78],
  [1500, 23, -86],
  [1500, 23, -94],
  [1500, 23, -101],
  [1500, 23, -93],
  [1500, 23, -84],
  [1500, 23, -76],
  [1360, 18.7, -92],
  [1220, 14.3, -107],
  [1080, 10, -123],
  [1080, 10, -182],
  [1080, 10, 119],
  [1080, 10, 103],
  [1080, 10, 87],
  [840, 5, 44],
  [600, 0, 0],
];

const lerpAngle = (a, b, u) => a + ((((b - a) % 360) + 540) % 360 - 180) * u;

/** The follow shot at a place along the island path (index i, and u of the way to the next space). */
export function followAt(i, u = 0) {
  const a = SPACE_SHOTS[Math.max(0, Math.min(SPACE_SHOTS.length - 1, i))], b = SPACE_SHOTS[Math.max(0, Math.min(SPACE_SHOTS.length - 1, i + 1))];
  return { d: a[0] + (b[0] - a[0]) * u, p: a[1] + (b[1] - a[1]) * u, yaw: lerpAngle(a[2], b[2], u) };
}

/** A preset shot ('follow', 'turn' or 'react') at a place along the path. */
export function presetAt(name, i, u = 0) {
  const f = followAt(i, u);
  if (name === 'turn') return { d: TURN.d, p: TURN.p, yaw: f.yaw };
  if (name === 'react') return { d: REACT.d, p: f.p, yaw: f.yaw + REACT.turn };
  return f;
}

/** Camera position and the point it looks at, in our units, for a shot {d, p, yaw} at a Mii standing at (x, y, z). */
export function shotAround(x, y, z, s) {
  if (s.oy != null) { x += s.ox * GAME_UNIT; z += s.oz * GAME_UNIT; }
  const ty = y + (s.oy != null ? s.oy : TARGET_UP) * GAME_UNIT, d = s.d * GAME_UNIT, p = s.p * Math.PI / 180, w = s.yaw * Math.PI / 180;
  return { x: x + d * Math.cos(p) * Math.sin(w), y: ty + d * Math.sin(p), z: z + d * Math.cos(p) * Math.cos(w), tx: x, ty, tz: z };
}

/** Where a point is along the island path: the nearest stretch (i to i + 1) and how far along it (u). */
export function placeOnPath(P, x, z, near = null) {
  let best = { i: 0, u: 0, d: Infinity };
  const from = near == null ? 0 : Math.max(0, near - 3), to = near == null ? P.length - 1 : Math.min(P.length - 1, near + 3);
  for (let i = from; i < to; i++) {
    const a = P[i], b = P[i + 1], vx = b.x - a.x, vz = b.z - a.z, L = vx * vx + vz * vz || 1;
    const u = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / L)), px = a.x + vx * u, pz = a.z + vz * u, d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best.d) best = { i, u, d };
  }
  return best;
}

// ---- the running camera, copied (runCam.js, tools/trace/runcam.py): it depends on nothing but where they are ----
const spot = (track, k) => (track === 'volcano' ? 'V' : 'I') + k;
const REST = { ox: 0, oy: 150, oz: 0 };                 // (standing still, it looks at a point 150 over them; running, a little ahead)
const along = {};                                       // (how far each recorded frame of a step is on its way, 0 to 1)
const wayOf = (name) => along[name] ||= (() => { const L = RUN[name], w = [0]; for (let i = 1; i < L.length; i++) w.push(w[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); const all = w[w.length - 1] || 1; return w.map((q) => q / all); })();
/** The recorded shot for a Mii at (x, z) in game units, on (or near) the step from space `k` to the next: { d, p, yaw, ox, oy, oz }. `P`: the spaces, { x, z } in game units.
 *  Goes by how far along the step they are, so that it never jumps from one recorded frame to another further on. */
export function runShot(track, k, x, z, P) {
  let at = placeOnPath(P, x, z, k); if (at.d > 200 * 200) at = placeOnPath(P, x, z);       // (not where they are said to be: wherever they are)
  let i = at.i, u = at.u; while (i > 0 && !RUN[spot(track, i)]) { i--; u = 1; } const L = RUN[spot(track, i)]; if (!L) return null;
  const w = wayOf(spot(track, i)); let j = 0; while (j < L.length - 2 && w[j + 1] <= u) j++; const a = L[j], b = L[j + 1], v = b[8] ? 0 : Math.max(0, Math.min(1, (u - w[j]) / (w[j + 1] - w[j] || 1))), m = (q) => a[q] + (b[q] - a[q]) * v;
  return { d: m(2), p: m(3), yaw: lerpAngle(a[4], b[4], v), ox: m(5), oy: m(6), oz: m(7) };
}
/** The shot of a space somebody stands on: the running camera's as they pass it, looking straight over them. */
export function restShot(track, k, P) { const c = P[k], s = c && runShot(track, k, c.x / GAME_UNIT, c.z / GAME_UNIT, P.map((q) => ({ x: q.x / GAME_UNIT, z: q.z / GAME_UNIT }))); return s && { ...s, ...REST }; }
/** The roll's shot on a space: from the recorded side; where nobody rolled in the recording, the side the running camera is on. */
export function turnShot(track, k, P) { const y = TURN_YAW[spot(track, k)], s = y == null ? restShot(track, k, P) : null; return y == null && !s ? null : { d: TURN.d, p: TURN.p, yaw: y != null ? y : s.yaw, ...REST }; }
/** How far the roll's shot has gone over into the run's, `f` frames after they set off from space `k`: [distance, pitch], 0 to 1. */
export function startOver(track, k, f) {
  let L = null, bd = Infinity; for (const n in START) { if (n[0] !== spot(track, 0)[0] || START[n].length < 8) continue; const d = Math.abs(Number(n.slice(1)) - k); if (d < bd) { bd = d; L = START[n]; } }
  if (!L) return [1, 1]; if (f >= L.length - 1) return [1, 1]; const i = Math.max(0, Math.floor(f)), u = Math.max(0, f - i), a = L[i], b = L[i + 1]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}
