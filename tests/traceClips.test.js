// The copied moments (js15/game/traceClips.js): handing events to them changes how long things take and what is shown, never what happens.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { BoardGame } from '../js15/game/boardGame.js';
import { TRACE_CLIPS } from '../js15/game/traceIndex.js';
import { pickClip, talkHolds, READ } from '../js15/game/traceClips.js';
import { ISLAND } from '../js15/game/boardData.js';
import { mulberry32 } from '../js15/util/rng.js';

const T = new URL('../assets/board-game-island/turns/', import.meta.url), list = JSON.parse(readFileSync(new URL('index.json', T), 'utf8'));
for (const c of TRACE_CLIPS) {
  assert.ok(existsSync(new URL(`${c.id}.json.gz.bin`, T)) && existsSync(new URL(`${c.id}.fx.gz.bin`, T)), `${c.id}: its files are there`);
  assert.ok(list.some((t) => t.id === c.id), `${c.id}: in the list of turns`);
  for (const [name, [a, b]] of Object.entries(c.parts)) assert.ok(a >= 0 && b > a && b <= c.n, `${c.id} ${c.k} ${name}: ${a}..${b} of ${c.n}`);
}
assert.equal(new Set(list.map((t) => t.id)).size, list.length, 'no turn twice');
ISLAND.forEach((n, i) => { // every space the game has a moment for has one, and wherever it was recorded, its own
  const k = /^plus/.test(n.type) ? 'spring' : { tornado: 'tornado', ufo: 'ufo', skull: 'skull', mg11: 'duel', mgRest: 'rest', dino: 'dino', volcano: 'eruption', vine: 'vine', dragon: 'dragon', crates: 'crates', volcanoOrNot: 'von', spike: 'spike', final: 'final' }[n.type];
  if (k) assert.ok(TRACE_CLIPS.some((c) => c.k === k), `${n.type} on ${i}`);
});
assert.equal(TRACE_CLIPS[pickClip('spring', 'all', 'I56')].at, 'I56');

const play = (seed, copied, n) => {
  BoardGame.copied = copied; const g = new BoardGame({ slots: [...Array(n).keys()], rng: mulberry32(seed), isNpc: () => true }), all = []; g.start(0); let now = 0;
  for (let i = 0; i < 20000 && !g.over; i++) { now += 1e7; const r = g.update(now); if (r) all.push(...r.events); }
  return { g, all };
};
const seen = new Set();
for (let seed = 1; seed <= 60; seed++) {
  const n = 2 + (seed % 7), A = play(seed, false, n), B = play(seed, true, n);
  assert.ok(A.g.over && B.g.over); assert.deepEqual(B.g.positions, A.g.positions, `seed ${seed}: everyone ends up where they did`); assert.equal(B.g.winner, A.g.winner);
  const walked = (L) => { const w = {}; for (const e of L) if (e.t === 'move') (w[e.slot] ||= []).push(...e.path.map((p) => p.track[0] + p.idx)); return w; };
  assert.deepEqual(walked(B.all), walked(A.all), `seed ${seed}: over the same spaces`);
  let left = 0;
  for (const e of B.all) {
    if (e.clip) { assert.equal(left, 0, 'one moment at a time'); const c = TRACE_CLIPS[e.clip.i]; assert.ok(c && c.parts[e.clip.part]); assert.ok(e.dur > 0); left = e.clip.n - 1; seen.add(c.k); assert.ok(e.clip.other == null || e.clip.other !== e.clip.me); }
    else if (e.held) { assert.ok(left-- > 0, 'held by the moment before it'); assert.equal(e.dur, 0); }
    else assert.equal(left, 0, `seed ${seed}: ${e.t} ${e.mode || e.land || ''} in the middle of a moment`);
    assert.ok(e.dur == null || Number.isFinite(e.dur));
  }
}
BoardGame.copied = true;
for (const k of new Set(TRACE_CLIPS.map((c) => c.k))) if (!['roll', 'start', 'startFirst', 'startDie', 'tornado0'].includes(k)) assert.ok(seen.has(k), `${k} plays in a real game`);
// the text boxes: before the first turn the order of play, each bonus die the first time, how to roll the first time a player does; all of them long enough to read
for (const [seed, npc] of [[1, () => true], [2, () => false], [3, (s) => s !== 1]]) {
  const g = new BoardGame({ slots: [0, 1, 2, 3], rng: mulberry32(seed), isNpc: npc }); g.start(0); let now = 0; const say = []; for (let i = 0; i < 400 && !g.over; i++) { now += 1e7; const r = g.update(now); if (r) say.push(...r.events.filter((e) => e.t === 'turnStart')); }
  assert.deepEqual(say[0].talk.say.slice(0, 2), [['done'], ['order']]); assert.equal(say.filter((e) => e.talk && e.talk.say.length === 3).length, 1); const all = say.flatMap((e) => (e.talk ? e.talk.say.flat() : []));
  assert.equal(all.filter((k) => k === 'die').length, 3, 'three kinds of bonus dice among four'); assert.equal(all.filter((k) => k === 'how').length, npc(1) ? 0 : 1);
  for (const e of say) if (e.talk) assert.ok(e.dur > 3000 && e.dur < 16000, `${e.dur}`);
}
TRACE_CLIPS.forEach((c, i) => { for (const part of Object.keys(c.parts)) for (const cpu of [true, false]) for (const [at, n] of talkHolds(i, part, cpu)) assert.ok(at >= c.parts[part][0] && at < c.parts[part][1] && n > 0 && n <= READ.me); });
console.log('copied moments tests passed');
