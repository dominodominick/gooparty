// How the real Board Game Island moves a Mii from one space to the next, read out of the game's own code (the
// recompiled mr001 module, Party Island build 114). Pure maths, no Three.js: the host uses it for timing, the scene
// for the run itself.
//
// The game (mr001 functions 0102fa60, 01035810, 01035bd0, 01035e60, DOL 80027c10 / 80027e80 / 80027fb0):
// - Each step is its own path, from the Mii's spot on the space it leaves to its spot on the next one. The points are
//   that spot, the map's path points in between (the "via" points of boardLayout.js), and the spot on the next space.
//   With nothing in between it adds the midpoint, so a plain step is a straight line.
// - The points are joined by cubic Hermite curves. A point's tangent is half the chord from the point before it to the
//   point after it; at the two ends it is half the chord of the first or last piece (Catmull-Rom).
// - The Mii moves along that curve at one speed, 16.5 x 100 game units a second (1650; 27.5 a frame, measured the same
//   in the traces). The game measures each piece with a 10-point Gauss-Legendre rule and finds the curve parameter for a
//   distance by iterating. What is left over at the end of a step carries on into the next one, so the speed never
//   drops between spaces.
// - Every frame the Mii faces the way it just moved (no turning: straight to the new heading), running backwards too.
// - The run clip pm000_04 is blended in over 0.25 s and plays at normal speed; on the last space the board idle
//   pm011_08 is blended in over 0.25 s (no walk to a stop).
import { MAP_SCALE, islandPositions, volcanoPositions, legVia } from './boardLayout.js';

export const RUN_SPEED = 1650 * MAP_SCALE;          // world units a second (26.4)
export const RUN_CLIP = 'pm000_04', RUN_BLEND = 0.25;

// the game's 10-point Gauss-Legendre rule (DOL 801df250 / 801df278)
const GX = [-0.9739065285, -0.8650633667, -0.6794095683, -0.4333953941, -0.1488743390, 0.1488743390, 0.4333953941, 0.6794095683, 0.8650633667, 0.9739065285];
const GW = [0.0666713443, 0.1494513492, 0.2190863625, 0.2692667193, 0.2955242247, 0.2955242247, 0.2692667193, 0.2190863625, 0.1494513492, 0.0666713443];

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const half = (v) => ({ x: v.x * 0.5, y: v.y * 0.5, z: v.z * 0.5 });

/** One Hermite piece: p0 to p1 with tangents t0, t1. */
function piece(p0, t0, p1, t1) {
  const at = (t) => {
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    return { x: h00 * p0.x + h10 * t0.x + h01 * p1.x + h11 * t1.x, y: h00 * p0.y + h10 * t0.y + h01 * p1.y + h11 * t1.y, z: h00 * p0.z + h10 * t0.z + h01 * p1.z + h11 * t1.z };
  };
  const speedAt = (t) => {
    const t2 = t * t;
    const d00 = 6 * t2 - 6 * t, d10 = 3 * t2 - 4 * t + 1, d01 = -6 * t2 + 6 * t, d11 = 3 * t2 - 2 * t;
    const x = d00 * p0.x + d10 * t0.x + d01 * p1.x + d11 * t1.x, y = d00 * p0.y + d10 * t0.y + d01 * p1.y + d11 * t1.y, z = d00 * p0.z + d10 * t0.z + d01 * p1.z + d11 * t1.z;
    return Math.hypot(x, y, z);
  };
  const lenTo = (u) => { let s = 0; for (let i = 0; i < 10; i++) s += GW[i] * speedAt(u * 0.5 * (GX[i] + 1)); return s * u * 0.5; };
  const len = lenTo(1);
  /** The curve parameter `dist` along this piece (the game iterates; bisection gives the same point). */
  const param = (dist) => {
    if (dist <= 0) return 0; if (dist >= len) return 1;
    let a = 0, b = 1;
    for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (lenTo(m) < dist) a = m; else b = m; }
    return (a + b) / 2;
  };
  return { at, len, param };
}

/**
 * The path through `points` (world units, at least two), as the game builds it. Returns
 *   { len, at(d): the point `d` along it, heading(d): the way it runs there (yaw, atan2(x, z)) }.
 */
export function realPath(points) {
  let P = points.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  if (P.length === 2) P = [P[0], { x: (P[0].x + P[1].x) / 2, y: (P[0].y + P[1].y) / 2, z: (P[0].z + P[1].z) / 2 }, P[1]];
  const n = P.length, pieces = [];
  for (let i = 0; i < n - 1; i++) {
    const t0 = half(i === 0 ? sub(P[1], P[0]) : sub(P[i + 1], P[i - 1]));
    const t1 = half(i === n - 2 ? sub(P[i + 1], P[i]) : sub(P[i + 2], P[i]));
    pieces.push(piece(P[i], t0, P[i + 1], t1));
  }
  const len = pieces.reduce((s, q) => s + q.len, 0);
  const locate = (d) => {
    let k = 0, r = Math.max(0, d);
    while (k < pieces.length - 1 && r > pieces[k].len) { r -= pieces[k].len; k++; }
    return { q: pieces[k], t: pieces[k].param(r) };
  };
  const at = (d) => { const { q, t } = locate(d); return q.at(t); };
  const heading = (d) => {
    const e = Math.min(0.05, len / 50), a = at(Math.max(0, d - e)), b = at(Math.min(len, d + e));
    return Math.atan2(b.x - a.x, b.z - a.z);
  };
  return { len, at, heading };
}

let _isl = null, _vol = null;
const centre = (track, idx) => (track === 'volcano' ? (_vol ||= volcanoPositions()) : (_isl ||= islandPositions()))[idx];
/** The points of a plain step between neighbouring spaces (their centres and the map's path points between them). */
export function stepPoints(track, a, b) {
  const A = centre(track, a), B = centre(track, b);
  return A && B ? [A, ...legVia(track, a, b), B] : null;
}
/** How long the game takes to run a plain step between neighbours (ms), or null if they are not neighbours. */
export function stepMs(track, a, b) {
  const pts = stepPoints(track, a, b);
  return pts ? (realPath(pts).len / RUN_SPEED) * 1000 : null;
}

// ---- where Miis stand on a space (mr001 01033980, 0102d200, 0102d420) ----
// Spot 0 is the space's centre. Spot k is 100 game units out, at the space's facing + 180 + [315, 45, 135, 225, 270,
// 0, 90, 180][k - 1] degrees (sin for x, cos for z). A Mii keeps its spot: it runs from its spot on one space to the
// same spot on the next. When someone starts a step towards a space, the others standing there take spots 1, 2, 3 in
// player order (one already on its spot stays): they face the new spot at once, run there in a straight line in 0.1 s
// (the run clip blending in), and turn straight back to the way they faced. At the start of a turn the roller is put
// on the centre, facing the space's way (the board camera), and the others round it facing the other way, at once.
import { ISLAND_FACE, VOLCANO_FACE } from './nodeFacing.js';
export const SPOT_R = 100 * MAP_SCALE, STEP_ASIDE_MS = 100;
const SPOT_ANG = [315, 45, 135, 225, 270, 0, 90, 180];
const D2R = Math.PI / 180;
/** The way a space faces (radians, atan2(x, z)). */
export const nodeFace = (track, idx) => ((track === 'volcano' ? VOLCANO_FACE : ISLAND_FACE)[idx] || 0) * D2R;
/** Where spot `k` is from the space's centre: { x, z } world units. */
export function spotOffset(track, idx, k) {
  if (!k) return { x: 0, z: 0 };
  const a = nodeFace(track, idx) + (180 + SPOT_ANG[(k - 1) % SPOT_ANG.length]) * D2R;
  return { x: Math.sin(a) * SPOT_R, z: Math.cos(a) * SPOT_R };
}

// ---- the start space: waiting to the side (trace of 2026-12-12, 4 players) ----
// At every turn start on the start space the game first stands everyone as on any space (the roller in the centre, the
// others on spots 1, 2, 3), then two frames later moves the others off to the side: 235 game units from the centre, at
// the space's facing + 180 + [102.5, 75, 47.5] degrees for spots 1, 2, 3 (27.5 apart), each facing the centre. (Measured
// exactly the same at all four turn starts there; spots past 3, for more players, carry on 27.5 apart.)
export const SIDE_R = 235 * MAP_SCALE;
const SIDE_ANG = [102.5, 75, 47.5];
// More than four players (Party Island's own, the real game has four): the 4th to 7th waiting Miis stand in a second
// row behind the first, 340 out, staggered between them, so nobody waits on the path itself.
const SIDE2_R = 340 * MAP_SCALE, SIDE2_ANG = [116.25, 88.75, 61.25, 33.75];
/** Whether a Mii on this space, on spot k, waits to the side instead of on its spot. */
export const waitsAside = (track, idx, k) => track === 'island' && idx === 0 && k >= 1;
/** Where a Mii on spot k of the start space waits: { x, z } from the centre, and the yaw (radians) facing the centre. */
export function sideOffset(track, idx, k) {
  const two = k > SIDE_ANG.length, ang = two ? SIDE2_ANG[Math.min(k - SIDE_ANG.length, SIDE2_ANG.length) - 1] : SIDE_ANG[k - 1], R = two ? SIDE2_R : SIDE_R;
  const a = nodeFace(track, idx) + (180 + ang) * D2R;
  return { x: Math.sin(a) * R, z: Math.cos(a) * R, yaw: a + Math.PI }; // (a Mii at yaw y faces (sin y, cos y): back towards the centre)
}
