// Puts a Mii's bones where the game puts them: the same animations (mii-clips.json, copied whole out of the game's memory),
// at the same frame, mixed the same way. Checked bone by bone against the recordings: tools/trace/bonecheck.mjs.
const bytes = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
let CLIPS = null;
export function useMiiClips(json) {
  CLIPS = {};
  for (const [name, c] of Object.entries(json)) CLIPS[name] = { n: c.n, loop: !!c.loop, bones: Object.entries(c.b).map(([bone, [q, t, s]]) => ({ bone, q: new Int16Array(bytes(q)), t: new Float32Array(bytes(t)), s: s ? new Float32Array(bytes(s)) : null })) };
  return CLIPS;
}
export const miiClips = () => CLIPS;

/** The columns of the turn a quaternion makes, between two frames. */
function turn(q, i, j, u, out) {
  let x = q[i] + (q[j] - q[i]) * u, y = q[i + 1] + (q[j + 1] - q[i + 1]) * u, z = q[i + 2] + (q[j + 2] - q[i + 2]) * u, w = q[i + 3] + (q[j + 3] - q[i + 3]) * u;
  const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l;
  // (row by row: the first two rows are all the game keeps while it mixes)
  out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y - z * w); out[2] = 2 * (x * z + y * w);
  out[3] = 2 * (x * y + z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z - x * w);
}

/** A reusable poser for one body: `bones` by name (three.js), its rest pose taken now. */
export function miiPoser(T, bones) {
  const rest = Object.fromEntries(Object.entries(bones).map(([n, o]) => [n, { p: o.position.clone(), q: o.quaternion.clone() }]));
  const r = new Float64Array(6), m = new T.Matrix4();
  /** `list`: [[clip, frame, how much], ...] as recorded (the game counts frames itself, looping included). */
  return (list) => {
    const mix = {};
    for (const [name, frame, weight] of list) {
      const C = CLIPS[name]; if (!C) throw new Error('no such Mii animation: ' + name);
      const f = Math.max(0, Math.min(C.n, frame)), i = Math.floor(f), u = f - i;
      for (const b of C.bones) {
        const nq = b.q.length / 4, nt = b.t.length / 3, qi = Math.min(nq - 1, i) * 4, qj = Math.min(nq - 1, i + 1) * 4, ti = Math.min(nt - 1, i) * 3, tj = Math.min(nt - 1, i + 1) * 3;
        const a = mix[b.bone] ||= { w: 0, r: new Float64Array(6), t: [0, 0, 0], s: [0, 0, 0] };
        turn(b.q, qi, qj, u, r); a.w += weight;
        for (let k = 0; k < 6; k++) a.r[k] += r[k] * weight;
        for (let k = 0; k < 3; k++) { a.t[k] += (b.t[ti + k] + (b.t[tj + k] - b.t[ti + k]) * u) * weight; a.s[k] += (b.s ? b.s[i * 3 + k] + (b.s[Math.min(C.n, i + 1) * 3 + k] - b.s[i * 3 + k]) * u : 1) * weight; }
      }
    }
    for (const n in bones) {
      const o = bones[n], a = mix[n]; if (!a) { o.position.copy(rest[n].p); o.quaternion.copy(rest[n].q); o.scale.set(1, 1, 1); continue; }
      let [ax, ay, az, bx, by, bz] = a.r, l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l;     // the first row, made one long
      let cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx; l = Math.hypot(cx, cy, cz); cx /= l; cy /= l; cz /= l; // the third: square to the first two
      bx = cy * az - cz * ay; by = cz * ax - cx * az; bz = cx * ay - cy * ax;                       // and the second, square to both
      m.set(ax, ay, az, 0, bx, by, bz, 0, cx, cy, cz, 0, 0, 0, 0, 1); o.quaternion.setFromRotationMatrix(m);
      o.position.set(a.t[0] / a.w, a.t[1] / a.w, a.t[2] / a.w); o.scale.set(a.s[0] / a.w, a.s[1] / a.w, a.s[2] / a.w);
    }
  };
}
