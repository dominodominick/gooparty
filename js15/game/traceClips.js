// Which copied moment of the real game (traceIndex.js) each stretch of our events plays. The host decides everything as before; here the
// events that belong together (rolled, "Fireball!", blown back) are handed to one unbroken stretch of a recorded turn: the first of
// them carries it (ev.clip) and lasts as long as it does, the others take no time of their own (ev.held: what they do is simply done by then).
import { TRACE_CLIPS } from './traceIndex.js';
import { scaledMs } from './recPick.js';

const NAME = (p) => (p && p.idx != null ? `${p.track === 'volcano' ? 'V' : 'I'}${p.idx}` : null);
const num = (s) => Number(String(s).slice(1));
/** The best copy of a kind of moment: on the same space if there is one, then the nearest; `want`: what must match, `like`: what should. */
export function pickClip(k, part, at, want = {}, like = {}) {
  let best = null, bs = Infinity;
  TRACE_CLIPS.forEach((c, i) => {
    if (c.k !== k || !c.parts[part] || Object.entries(want).some(([q, v]) => c[q] !== v)) return;
    let s = 0; if (at) s += c.at === at ? 0 : c.at[0] !== at[0] ? 500 : 50 + Math.abs(num(c.at) - num(at));
    for (const [q, v] of Object.entries(like)) if (c[q] !== v) s += typeof v === 'number' && typeof c[q] === 'number' ? 10 * Math.abs(v - c[q]) : 10;
    if (s < bs) { bs = s; best = i; }
  });
  return best;
}
const ms = (a, b) => scaledMs((b - a) * 1000 / 60);

/** Hands copied moments to a list of events. `at`: { slot: where they were before } is read from the events themselves (move.from). */
export function withClips(events, spaceOf) {
  const out = []; let i = 0;
  const after = (j) => { const m = events[j]; return m && m.t === 'move' && m.mode === 'walk' && m.count ? m.count.total : null; };          // (what is left to walk, once it is over)
  const give = (n, clip, ex = {}) => {
    const first = events[i], c = TRACE_CLIPS[clip], P = c.parts[ex.part], len = ms(P[0], ex.end ?? P[1]);
    const group = events.slice(i, i + n); if (ex.split) group.splice(-1, 1, ...ex.split);
    group.forEach((e, k) => {
      if (k >= (ex.split ? n : group.length)) { out.push(e); return; }                    // (the rest of a run that was cut in two)
      const was = e.dur || 0; out.push(k ? { ...e, dur: 0, was, held: true } : { ...e, dur: len, was, clip: { i: clip, part: ex.part, me: ex.me ?? first.slot, other: ex.other ?? null, at: ex.at || null, to: ex.to || null, back: ex.back || null, otherAt: ex.otherAt || null, frames: P, n: Math.min(n, group.length), roll: ex.roll || null, total: ex.total ?? null, ...(ex.runners && ex.runners.length ? { runners: ex.runners } : {}), left: after(i + n) } });
    });
    i += n;
  };
  while (i < events.length) {
    const e = events[i], b = events[i + 1], c = events[i + 2], d = events[i + 3], at = spaceOf ? spaceOf(e, i, events) : null;
    const end = (m) => (m && m.path && m.path.length ? NAME(m.stopShort && m.to ? m.to : m.path[m.path.length - 1]) : null);
    let k = null;
    if (e.t === 'space' && e.land && b && b.t === 'move' && b.mode === 'spring') { // a spring
      const n = (b.count ? b.count.total : b.path.length) * (b.count && b.count.dir === 'back' ? -1 : 1), red = b.spring === 'red' ? 1 : undefined; k = pickClip('spring', 'all', NAME(b.from), { red, by: n }) ?? pickClip('spring', 'all', NAME(b.from), { red }, { by: n });
      if (k != null) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; }
    }
    if (e.t === 'space' && e.land && b && b.t === 'move' && b.statue) { k = pickClip('statue', 'all', NAME(b.from)); if (k != null && TRACE_CLIPS[k].at === NAME(b.from)) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; } }
    if (e.t === 'space' && e.land && b && b.t === 'move' && b.dino) { k = pickClip('dino', 'all', NAME(b.from), { which: b.dino }); if (k != null) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; } }
    if (e.t === 'space' && e.land === 'skull' && b && b.mode === 'drop') { k = pickClip('skull', 'all', NAME(b.from)); if (k != null) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; } }
    if (e.t === 'space' && e.land === 'shout' && b && b.mode === 'drop') { k = pickClip('shout', 'all', null); if (k != null) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; } }
    if (e.t === 'space' && e.land === 'exit' && b && b.mode === 'drop') { k = pickClip('leave', 'all', null); if (k != null) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; } }
    if (e.t === 'space' && e.land === 'volcano' && b && b.t === 'eruption') { k = pickClip('eruption', 'all', null); if (k != null) { give(2, k, { part: 'all', at }); continue; } }
    if (e.t === 'space' && e.land && b && b.t === 'move' && b.meteor) { k = pickClip('erupted', 'all', NAME(b.from)); if (k != null) { give(2, k, { part: 'all', at: NAME(b.from), to: end(b) }); continue; } }
    if (e.t === 'space' && e.land === 'tornado' && e.none) { k = pickClip('tornado0', 'all', at); if (k != null) { give(1, k, { part: 'all', at }); continue; } }
    if (e.t === 'space' && LAND[e.land]) { k = pickClip(LAND[e.land], 'land', at); if (k != null) { give(1, k, { part: 'land', at }); continue; } }
    if (e.t === 'space' && (e.recKey === 'mg.won' || e.recKey === 'mg.lost')) {
      const won = e.recKey === 'mg.won', rest = e.moment && e.moment.startsWith('rest'), kind = (rest ? 'rest' : 'duel') + (won ? 'Won' : 'Lost'), me = e.recSlot ?? e.slot; k = pickClip(kind, 'all', at);
      if (k != null && won && b && b.mode === 'spring') { give(2, k, { part: 'all', me, at: NAME(b.from), to: end(b) }); const f = events[i]; if (!rest && f && f.mode === 'spring') { const q = pickClip('duelWon', 'back', null); if (q != null) give(1, q, { part: 'back', me: f.slot, at: NAME(f.from), to: end(f) }); } continue; }
      if (k != null && !won) { give(1, k, { part: 'all', me, at }); continue; }
    }
    if (e.t === 'broken' && e.challenge === 'final') { k = pickClip('final', 'win', null); if (k != null) { give(b && b.t === 'move' ? 3 : 2, k, { part: 'win' }); continue; } }   // (their dice were enough, on a later turn: straight to the gate)
    if (e.t === 'diceStop' && e.purpose) {
      const roll = e.dice.map((q) => q.v), v = roll[0], win = (kind, q = {}) => pickClip(kind, 'go', at, { win: 1, ...q }, { roll: v }), lose = (kind) => pickClip(kind, 'go', at, { win: 0 }, { roll: v }), more = { part: 'go', roll, total: e.total, at };
      if (e.purpose === 'vine' && b && c && c.mode === 'walk') {
        k = pickClip('vine', 'go', null, {}, { roll: v }); const s = Math.min(v, c.path.length), rest = c.path.length - s;
        if (k != null) { const first = { ...c, path: c.path.slice(0, s), swing: undefined }, on = rest ? { ...c, path: c.path.slice(s), swing: undefined, from: { ...c.path[s - 1] }, count: { ...c.count, total: c.count.total - v }, dur: null } : null; give(3, k, { ...more, to: end(first), split: on ? [first, on] : [first] }); continue; }
      }
      if (e.purpose === 'dragon') { const ok = c && c.t === 'broken'; k = ok ? win('dragon') : lose('dragon'); if (k != null) { give(3, k, { ...more, to: ok ? null : end(c) }); continue; } }
      if (e.purpose === 'volcanoOrNot') { const out_ = c && c.mode === 'drop'; k = out_ ? lose('von') : win('von'); if (k != null) { give(out_ ? 3 : 2, k, { ...more, to: out_ ? end(c) : null }); continue; } }
      if (e.purpose === 'spike') { if (b && b.fx === 'pit') { let n = 2; while (events[i + n] && (events[i + n].t === 'spikeShock' || events[i + n].t === 'move' || events[i + n].fx === 'spikeCount')) n++; k = lose('spike'); if (k != null) { const M = events.slice(i, i + n).filter((q) => q.t === 'move'); give(n, k, { ...more, to: end(M.find((q) => q.slot === e.slot)), runners: M.filter((q) => q.slot !== e.slot).filter((q) => q.from).map((q) => [q.slot, NAME(q.from)]) }); continue; } } else { k = win('spike'); if (k != null) { give(2, k, more); continue; } } }
      if (e.purpose === 'final') { const ok = b && b.t === 'broken'; k = ok ? win('final') : lose('final'); if (k != null) { give(ok ? (c && c.t === 'move' ? 4 : 3) : 2, k, more); continue; } }
      if (e.purpose === 'tornado' && c && c.tornado) { k = pickClip('tornado', 'go', at, {}, { by: e.total }); if (k != null) { give(3, k, { ...more, other: e.wheel.target, to: end(c), back: NAME(c.from) }); continue; } }
      if (e.purpose === 'ufo' && c && c.t === 'ufo') { const from = NAME(events[i + 4].to), there = NAME(events[i + 5].to); k = pickClip('ufo', 'go', from); if (k != null) { give(6, k, { ...more, at: from, other: e.wheel.target, otherAt: there }); continue; } }
    }
    if (e.t === 'choiceStop') { // 1 vs 1: the two who meet
      const n = b && b.moment === 'duel.challenge' ? 2 : c && c.moment === 'duel.challenge' ? 3 : 0;
      if (n) { k = pickClip('duel', 'go', at); if (k != null) { give(n, k, { part: 'go', at, other: events[i + n - 1].cast[0] }); continue; } }
    }
    if (e.t === 'choiceStop' && b && b.fx === 'crates' && c && c.t === 'move') {
      if (b.safe) { k = pickClip('crates', 'go', null, { win: 1 }, { which: b.picked ? 'B' : 'C' }); const rest = c.path.length - 1; if (k != null) { const first = { ...c, path: c.path.slice(0, 1) }, on = rest > 0 ? { ...c, path: c.path.slice(1), from: { ...c.path[0] }, count: { ...c.count, total: c.count.total - 1 }, dur: null } : null; give(3, k, { part: 'go', split: on ? [first, on] : [first], to: end(first) }); continue; } }
      else { k = pickClip('crates', 'go', null, { win: 0, which: `${b.picked ? 'B' : 'C'}${(b.hit | 0) + 1}` }); if (k != null) { give(3, k, { part: 'go' }); continue; } }
    }
    out.push(e); i++;
  }
  return out;
}
export const LAND = { vine: 'vine', dragon: 'dragon', crates: 'crates', volcanoOrNot: 'von', spike: 'spike', tornado: 'tornado', ufo: 'ufo', mgRest: 'rest', mg11: 'duel' };
