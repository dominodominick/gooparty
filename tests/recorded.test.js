// The recorded moments, runs, throws and models are all there and fit together; nothing of the old, made-up animations is left;
// and whole games of every size only ever ask for moments that exist, for exactly as long as they are.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILMS, EDGES } from '../js15/board/filmIndex.js';
import { BoardGame, LEGS, stopName, ms } from '../js15/game/boardGame.js';
import { useFilms, makeRun, rollCam, Film, at } from '../js15/board/film.js';
import { CLIP_TABLE } from '../js15/world/clipTable.js';
import { mulberry32 } from '../js15/util/rng.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), A = path.join(root, 'assets', 'board-game-island');
const json = (f) => JSON.parse(fs.readFileSync(path.join(A, f), 'utf8'));
const films = json('films.json'), runs = json('runs.json'), throws = json('throws.json'), statics = json('statics.json'), models = json('models.json');
useFilms({ films, runs, throws, statics });

// ---- no file asks for one that is gone, and none of the old animation files is back
const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : /\.js$/.test(f.name) && files.push(path.join(d, f.name)); })(path.join(root, 'js15'));
for (const f of files) for (const [, s] of fs.readFileSync(f, 'utf8').matchAll(/^import[^;]*?from\s*'(\.[^']+)'/gm)) assert.ok(fs.existsSync(path.resolve(path.dirname(f), s)), `${path.relative(root, f)} imports ${s}`);
for (const old of ['challengeFx', 'replay', 'director', 'studioScene', 'moments', 'sequences', 'recPick', 'realTimings', 'startTimings', 'boardCamera', 'bridgeRun', 'ropeBridge', 'breakRig', 'spikeHead', 'statueRig', 'tornado', 'spring', 'eruption', 'dragon']) assert.ok(!files.some((f) => path.basename(f, '.js') === old), `${old}.js is gone`);

// ---- every moment: its length, its camera, its clips and its models
const more = JSON.parse(fs.readFileSync(path.join(root, 'mii', 'clips', 'more-clips.json'), 'utf8')).clips;
for (const [name, f] of Object.entries(films)) {
  assert.equal(FILMS[name].n, f.n, `${name}: length`); assert.ok(f.cam.length >= 9); assert.equal(f.shots[0][0], 0);
  for (const w of Object.values(f.who)) for (const c of w.clips) assert.ok(CLIP_TABLE[c[1]] || more[c[1]], `${name}: the Mii clip ${c[1]}`);
  for (const p of f.props || []) { if (!p.c) assert.ok(models.models[p.m], `${name}: the model ${p.m}`); for (const c of p.clips || []) if (c[1]) assert.ok(models.clips[c[1]], `${name}: the clip ${c[1]}`); }
  for (let i = 0; i < f.n; i += 7) assert.ok(f.cam.every((t) => Number.isFinite(at(t, i))), `${name}: camera at ${i}`);
}
for (const s of statics) assert.ok(models.models[s[0]], s[0]);
assert.equal(runs.bridge.go[2].length, 10, 'the rope bridge: 10 boards'); for (const k of Object.keys(EDGES)) assert.equal(runs.edges[k][0], EDGES[k]);

// ---- whole games
for (let seed = 1; seed <= 24; seed++) {
  const n = 2 + (seed % 7), G = new BoardGame({ slots: [...Array(n).keys()], rng: mulberry32(seed), isNpc: () => true }); let evs = [...G.start(0)], t = 0, guard = 0;
  const check = (e) => {
    assert.ok(!('dur' in e) || (Number.isFinite(e.dur) && e.dur >= 0), `${e.t}: dur`);
    if (e.t === 'film') { const F = new Film(e); assert.ok(FILMS[e.name] && e.to <= FILMS[e.name].n && e.from < e.to, `${e.name} ${e.from}-${e.to}`); assert.equal(e.dur, ms(e.to - e.from + (e.wait || 0)));
      for (const f of [e.from, (e.from + e.to) / 2, e.to - 1]) { const c = F.camera(f); assert.ok([...c.eye, ...c.tgt].every(Number.isFinite), e.name); } }
    if (e.t === 'move') { const R = makeRun(e, rollCam(e.start), 0); assert.ok(Math.abs(ms(R.n) - e.dur) < 400, `${stopName(e.start)}: a run of ${R.n} frames given ${e.dur} ms`); assert.ok(R.cam.every((c) => c.every(Number.isFinite))); }
  };
  while (!G.over && guard++ < 20000) { evs.forEach(check); t = Math.max(t + 50, G.readyAt || 0); const r = G.update(t); evs = r ? r.events : []; }
  assert.ok(G.over, `game ${seed} (${n} players) ends`);
}
assert.ok(Object.keys(LEGS).length > 80);
console.log('recorded tests passed');
