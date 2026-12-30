import { stepMs } from './realWalk.js';
// Which recording of the real game a moment plays (js15/scenes/replay.js), and how long it is: the host times the
// moment by it (the index is bundled with the game; the recordings themselves are fetched).
import { REC_INDEX } from './recIndex.js';

const num = (s) => (s ? Number(s.slice(1)) : NaN);
/**
 * The best recording of `key` for a moment from space `from` to `to` ('I12', 'V3'; to may be null), and, when it has
 * another Mii in it (the UFO), where that one starts: the same spaces first, then the same start, then the same end, then
 * the nearest distance. -1 if there is none. The same answer everywhere (the host and every screen).
 */
export function pickRecording(key, from, to = null, otherFrom = null) {
  const L = REC_INDEX[key];
  if (!L || !L.length) return -1;
  let best = -1, bs = Infinity;
  L.forEach((e, i) => {
    let s = (e[0] === from ? 0 : 4) + (to == null || e[1] === to ? 0 : 2) + (otherFrom == null || e[3] === otherFrom ? 0 : 1);
    if (from && to && e[0] && e[1] && from[0] === e[0][0]) s += Math.abs((num(to) - num(from)) - (num(e[1]) - num(e[0]))) * 0.25;
    if (!e[0]) s += 0.5; // (a recording whose start was not on a space: last)
    if (key.startsWith('step.') && from && e[0]) s += (from[0] === e[0][0] ? 0 : 1) + Math.abs(num(from) - num(e[0])) * 0.01; // (a step from elsewhere: the nearest one)
    if (s < bs) { bs = s; best = i; }
  });
  return best;
}
/** The length (ms) of the recording a moment plays, or `fallback` if there is none. */
let scale = 1;
/** Tests only: run every recorded moment's time faster (0.001: a thousandth). */
export const setRecordingScale = (f) => { scale = f; };
/** A real-game time (ms), at the test speed when one is set. */
export const scaledMs = (ms) => Math.max(1, Math.round(ms * scale));
export function recordingMs(key, from, to, fallback, otherFrom = null) {
  const i = pickRecording(key, from, to, otherFrom);
  return i < 0 ? fallback : Math.max(1, Math.round(REC_INDEX[key][i][2] * 1000 * scale));
}

/** Which recording a step of a move plays ('step.start' running off, 'step.mid', 'step.end' arriving, 'step.single'). */
export const stepKind = (k, n) => (n === 1 ? 'single' : k === 0 ? 'start' : k === n - 1 ? 'end' : 'mid');
/**
 * How long a walk along `path` from `start` takes, step by step as the real game's recordings of each step run it (ms);
 * `fallback(i)` for a step without one (a gap with its own: the vine, the crates).
 */
export function walkMs(start, path, fallback) {
  let ms = 0, prev = start;
  path.forEach((p, k) => {
    const from = prev ? `${prev.track === 'volcano' ? 'V' : 'I'}${prev.idx}` : null, to = `${p.track === 'volcano' ? 'V' : 'I'}${p.idx}`;
    const f = fallback(k, prev, p);
    const real = f == null && prev && !prev.across && prev.track === p.track && Math.abs(prev.idx - p.idx) === 1 ? stepMs(p.track, prev.idx, p.idx) : null; // (a plain step: as long as the real game runs it, realWalk.js)
    ms += f != null ? f : real != null ? Math.max(1, Math.round(real * scale)) : Math.round(270 * scale);
    prev = p;
  });
  return ms;
}
