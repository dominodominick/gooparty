// The rope bridge, as the real game moves it (read from the recomp's mr001):
// - 0103e0b0 builds it: one Hermite curve from one post to the other, its handle (the middle point) 250 under the
//   middle of the posts; tangents are half the way from each end to the handle. It lays int(length / 110) - 1 boards.
// - 01047b30: the handle's rest height is -250 (absolute: the spring below sets it as -250 + its own height, not
//   relative to the posts, so from the bridge's first second on it hangs deeper than built); it keeps moving for
//   1 s (60 frames) after the last walker leaves, then holds still.
// - 0103eb00, each frame: a spring on the handle, (along the bridge, up): acc = -40 (pos - target) - 2 vel; vel +=
//   dt (acc + kick); pos += dt vel; then kick = -0.2 vel. The handle sits at the posts' middle + pos along the bridge,
//   at height -250 + pos up.
// - 0103e820 lays each board i at arc length (i + 0.5) / n of the curve, 10 under it, facing back along the bridge
//   and pitched to the curve.
// - 0103ef90, the walk: the target along the bridge follows the walker, (how far along - 0.5) x the posts' distance;
//   on each footfall (the run clip passing frames 14 and 28) the kick up gets 100 x 1000 x -sin(180 deg x how far
//   along); when the walk is over the target goes back to the middle.
// The traces of the real game agree: the 33 crossings' walk (bridgeRun.js) rides this curve to within a game unit,
// with the posts' ends 14.5 under the map's hook_bridge1 / hook_bridge2, and the walk's frame k on the boards being
// the trace's frame 20 + k (the run clip's frame then being the trace's frame mod 30).
import { MAP_SCALE } from './boardLayout.js';

const S = MAP_SCALE;
const END_DROP = 14.5;
const P0 = { x: -4617.6, y: 549.76 - END_DROP, z: -282.37 };   // hook_bridge1 (game units)
const P2 = { x: -4391.86, y: 549.76 - END_DROP, z: -1562.62 }; // hook_bridge2
const SAG = -250, K = 40, C = 2, DRAG = -0.2, KICK = 100 * 1000, BOARD_STEP = 110, BOARD_DROP = 10, SETTLE = 60;
const WALK_FROM = 20, WALK_FRAMES = 156, WALK_LOOP = WALK_FRAMES - 12; // (the walk's loop: frames(chord / 500) less frames(0.2 s))
const GX = [-0.9739065285, -0.8650633667, -0.6794095683, -0.4333953941, -0.1488743390, 0.1488743390, 0.4333953941, 0.6794095683, 0.8650633667, 0.9739065285];
const GW = [0.0666713443, 0.1494513492, 0.2190863625, 0.2692667193, 0.2955242247, 0.2955242247, 0.2692667193, 0.2190863625, 0.1494513492, 0.0666713443];

const mid = { x: (P0.x + P2.x) / 2, y: (P0.y + P2.y) / 2, z: (P0.z + P2.z) / 2 };
const chord = Math.hypot(P2.x - P0.x, P2.y - P0.y, P2.z - P0.z);
const dir = { x: (P2.x - P0.x) / chord, y: (P2.y - P0.y) / chord, z: (P2.z - P0.z) / chord };
const YAW = Math.atan2(-(P2.x - P0.x), -(P2.z - P0.z));

function curve(P1) {
  const T0 = { x: (P1.x - P0.x) / 2, y: (P1.y - P0.y) / 2, z: (P1.z - P0.z) / 2 }, T1 = { x: (P2.x - P1.x) / 2, y: (P2.y - P1.y) / 2, z: (P2.z - P1.z) / 2 };
  const at = (t) => {
    const t2 = t * t, t3 = t2 * t, a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, c = -2 * t3 + 3 * t2, d = t3 - t2;
    return { x: a * P0.x + b * T0.x + c * P2.x + d * T1.x, y: a * P0.y + b * T0.y + c * P2.y + d * T1.y, z: a * P0.z + b * T0.z + c * P2.z + d * T1.z };
  };
  const tan = (t) => {
    const t2 = t * t, a = 6 * t2 - 6 * t, b = 3 * t2 - 4 * t + 1, c = -6 * t2 + 6 * t, d = 3 * t2 - 2 * t;
    return { x: a * P0.x + b * T0.x + c * P2.x + d * T1.x, y: a * P0.y + b * T0.y + c * P2.y + d * T1.y, z: a * P0.z + b * T0.z + c * P2.z + d * T1.z };
  };
  const speed = (t) => { const v = tan(t); return Math.hypot(v.x, v.y, v.z); };
  const lenTo = (u) => { let s = 0; for (let i = 0; i < 10; i++) s += GW[i] * speed(u * 0.5 * (GX[i] + 1)); return s * u * 0.5; };
  const len = lenTo(1);
  const param = (dist) => { if (dist <= 0) return 0; if (dist >= len) return 1; let a = 0, b = 1; for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (lenTo(m) < dist) a = m; else b = m; } return (a + b) / 2; };
  return { at, tan, len, param };
}

/** How many boards the game lays: from the curve it builds (the handle 250 under the posts' middle). */
export const BRIDGE_BOARDS = Math.floor(curve({ x: mid.x, y: mid.y + SAG, z: mid.z }).len / BOARD_STEP) - 1;

/**
 * A rope bridge. `walk(frame, fwd)` each frame someone is crossing (frame: the frame of the walk over it, bridgeRun.js,
 * from the space before it), `update(dt)` each frame; `boards()` gives each board's world position, yaw and pitch.
 */
export function makeRopeBridge() {
  const st = { ax: 0, ay: 0, vx: 0, vy: 0, px: 0, py: 0, tx: 0 };
  let walker = null, seen = 0, active = false, settle = 0, acc = 0, lastK = null, dirty = false;
  const handle = () => ({ x: mid.x + dir.x * st.px, y: SAG + st.py, z: mid.z + dir.z * st.px });
  const tick = () => {
    if (walker && seen > 2) walker = null; // (no walk this frame or last: they have left it)
    if (walker) { active = true; settle = 0; } else if (active && ++settle >= SETTLE) active = false;
    seen++;
    if (!active) return;
    if (walker) { // the walk: where they are on it (frame k of its loop), the target, and a kick on each footfall
      const f = Math.floor(walker.frame), k = f - WALK_FROM;
      if (k >= 0 && k < WALK_LOOP) {
        const u0 = k / (WALK_FRAMES - 1), u = walker.fwd ? u0 : 1 - u0;
        st.tx = (u - 0.5) * chord;
        for (let j = lastK == null || lastK >= k ? k : Math.max(0, lastK + 1); j <= k && lastK !== k; j++) { // (every footfall passed since the last frame: a slow frame can step over one)
          const cf = (WALK_FROM + j + 1) % 30, uj = walker.fwd ? j / (WALK_FRAMES - 1) : 1 - j / (WALK_FRAMES - 1);
          if (cf === 14 || cf === 28) st.ay += KICK * -Math.sin(Math.PI * uj);
        }
      } else if (k >= WALK_LOOP) st.tx = 0;
      lastK = k;
    } else { st.tx = 0; lastK = null; }
    const dt = 1 / 60, ax = -K * (st.px - st.tx) - C * st.vx, ay = -K * st.py - C * st.vy;
    const vx = st.vx + dt * (st.ax + ax), vy = st.vy + dt * (st.ay + ay);
    st.px += dt * vx; st.py += dt * vy; st.vx = vx; st.vy = vy; st.ax = DRAG * vx; st.ay = DRAG * vy;
    dirty = true;
  };
  return {
    walk(frame, fwd = true) { if (!walker) { walker = { frame, fwd }; lastK = null; } else { walker.frame = frame; walker.fwd = fwd; } seen = 0; },
    /** Steps the game's frames for `dt` seconds; true when the boards have moved. */
    update(dt) { acc += Math.min(1, Math.max(0, dt)); while (acc >= 1 / 60) { acc -= 1 / 60; tick(); } const d = dirty; dirty = false; return d; },
    get moving() { return active; },
    /** The handle's state (for tests). */
    state: () => ({ ...st, active }),
    boards() {
      const c = curve(handle()), n = BRIDGE_BOARDS, out = [];
      for (let i = 0; i < n; i++) {
        const t = c.param(((0.5 + i) / n) * c.len), p = c.at(t), v = c.tan(t);
        out.push({ x: p.x * S, y: (p.y - BOARD_DROP) * S, z: p.z * S, yaw: YAW, pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) });
      }
      return out;
    },
    /** Where world x, z is on the bridge: { y: the height of the boards' top there (world units), t: how far along
     *  (0 to 1) }, or null when it is off to the side or past either end. */
    surfaceAt(x, z) {
      const c = curve(handle()), gx = x / S, gz = z / S; let best = null;
      for (let q = 0; q <= 200; q++) { const p = c.at(q / 200), d = (p.x - gx) ** 2 + (p.z - gz) ** 2; if (!best || d < best.d) best = { d, q }; }
      let a = Math.max(0, best.q - 1) / 200, b = Math.min(200, best.q + 1) / 200; // (then closer, between its neighbours)
      for (let k = 0; k < 20; k++) { const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3, p1 = c.at(m1), p2 = c.at(m2); if ((p1.x - gx) ** 2 + (p1.z - gz) ** 2 < (p2.x - gx) ** 2 + (p2.z - gz) ** 2) b = m2; else a = m1; }
      const t = (a + b) / 2, p = c.at(t);
      if (Math.hypot(p.x - gx, p.z - gz) > 150 || t <= 0 || t >= 1) return null;
      return { y: p.y * S, t };
    },
    /** How far along the bridge world x, z is, straight down its length (0 at one post, 1 at the other). */
    alongAt(x, z) { const cx = P2.x - P0.x, cz = P2.z - P0.z; return ((x / S - P0.x) * cx + (z / S - P0.z) * cz) / (cx * cx + cz * cz); },
    /** The height (world units) of the curve's top of the boards under the walker at frame `frame` of the walk. */
    walkY(frame, fwd = true) { const k = frame - WALK_FROM, u0 = Math.max(0, Math.min(1, k / (WALK_FRAMES - 1))); return curve(handle()).at(fwd ? u0 : 1 - u0).y * S; },
  };
}
