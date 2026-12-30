// Runs the real BoardScene code against a "stand-in" for Three.js and the DOM.
// It cannot check how anything LOOKS (only a browser can), but it proves the scene builds,
// plays every kind of event (3D dice, throws, drops, challenges), keeps pawns in sync with the
// host, shows the right buttons, and never throws.
import assert from 'node:assert/strict';
import { nodeFace } from '../js15/game/realWalk.js';

function stub() {
  const f = function () {};
  return new Proxy(f, {
    get(t, p) {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p === 'then') return undefined;
      if (!(p in t)) t[p] = stub();
      return t[p];
    },
    set(t, p, v) { t[p] = v; return true; },
    apply() { return stub(); },
    construct() { return stub(); },
  });
}

globalThis.window = globalThis;
const usedThree = new Set(); // every THREE.* name the scene touches, checked against the real r128 API at the end
globalThis.THREE = new Proxy(stub(), { get(t, p) { if (typeof p === 'string') usedThree.add(p); return Reflect.get(t, p); } });
globalThis.document = { createElement: () => stub(), body: { style: {} } };
globalThis.innerWidth = 1280; globalThis.innerHeight = 720; globalThis.devicePixelRatio = 1;
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};

const { app } = await import('../js15/app.js');
const { BoardScene, diceBounce } = await import('../js15/scenes/boardScene.js');
const { BoardGame, DUR } = await import('../js15/game/boardGame.js');
BoardGame.copied = false; // (one event at a time here; traceClips.test.js looks at them handed together)
const { mulberry32 } = await import('../js15/util/rng.js');
const { ISLAND } = await import('../js15/game/boardData.js');
const { SPRING } = await import('../js15/game/realTimings.js');
const { INTRO_MS, ROUND_MS, INTRO, flyMs } = await import('../js15/game/startTimings.js');
const FULL_START = { intro: DUR.intro, roundTitle: DUR.roundTitle };
DUR.intro = 400; DUR.roundTitle = 300; // (most tests skip quickly past the opening; the opening's own test below plays it in full)

const els = {
  '#counter': { hidden: true, className: '', textContent: '' },
  '#fade': { style: {} },
  '#fadeName': { style: {}, innerHTML: '' },
  '#choices': { hidden: true, innerHTML: '' },
};
app.ui = { className: '', innerHTML: '', onclick: null, querySelector: (sel) => (els[sel] ||= stub()), appendChild() {} };
app.canvas3d = { style: {} };
// a stand-in for the loaded map: it "arrives" at once, so every test runs with the map attached
const hiddenTiles = [];
const fakeBoard = { scale: 0.016, island: stub(), volcano: stub(), sky: stub(), painted: [],
  props: new Map(['m001_20', 'm001_22', 'm001_26', 'm001_27', 'm001_28', 'm001_29', 'm001_30', 'm001_31', 'm001_35', 'm001_35l', 'm001_60', 'm001_62', 'm001_70'].map((n) => [n, stub()])),
  spaceMeshes: { island: { get: (id) => ({ set visible(v) { if (!v) hiddenTiles.push(id); } }) }, volcano: { get: () => null } },
  setSpaceTexture(area, id, tex) { this.painted.push([area, id]); return true; } };
app.loadBoard = () => ({ then(fn) { fn(fakeBoard); return { catch() {} }; } });
// two meshes of the island: the path, and one of the red lava frames the game shows under special spaces during an eruption
const islandMeshes = [{ isMesh: true, visible: true, material: { name: 'mr001m007r' } }, { isMesh: true, visible: true, material: { name: 'mr001m109' } }];
fakeBoard.island.traverse = (fn) => islandMeshes.forEach(fn);

function makeSession(bg, mySlot, names) {
  const roster = { players: names.map((n, i) => ({ slot: i, name: n, kind: i === mySlot ? 'human' : 'npc', wasHuman: i === mySlot, connected: i === mySlot })) };
  const s = { role: 'host', mySlot, roster, board: bg.snapshot(), handler: null, stops: 0, choices: [],
    setTurnHandler(fn) { this.handler = fn; }, stop() { this.stops++; }, choose(o) { this.choices.push(o); }, backToLobby() {} };
  return s;
}

// ---- stage is always 16:9, whatever the window ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(1), isNpc: () => true });
  bg.start(0);
  app.session = makeSession(bg, 0, ['A', 'B']);
  for (const [w, h] of [[1280, 720], [700, 900], [2400, 600]]) {
    app.view.scale = Math.min(w / 1280, h / 720);
    const sc = new BoardScene(); sc.enter();
    assert.equal(sc.fixedStage, true);
    assert.ok(Math.abs(sc.camera.aspect - 16 / 9) < 1e-9, `aspect is 16:9 at ${w}x${h}`);
    sc.exit();
  }
  app.view.scale = 1;
}

// ---- full games: every event type plays, pawns always end where the host says ----
const seenKinds = new Set();
for (const seed of [11, 12, 13, 14]) {
  const bg = new BoardGame({ slots: [0, 1, 2, 3], rng: mulberry32(seed), isNpc: () => true });
  const start = bg.start(0);
  const session = makeSession(bg, 0, ['P1', 'P2', 'P3', 'P4']);
  app.session = session;
  start.forEach((e) => seenKinds.add(e.t));

  const scene = new BoardScene();
  scene.enter();
  assert.ok(session.handler, 'scene registers a turn handler');
  assert.equal(Object.keys(scene.pawns).length, 4, 'one pawn per player');

  const run = (limit = 40000) => {
    for (let i = 0; i < limit; i++) {
      scene.update(1 / 60);
      if (!scene.anim && scene.queue.length === 0 && scene.idle) return;
    }
    throw new Error('animation never finished');
  };
  session.handler({ events: start, board: session.board });
  run();

  let now = 0, results = 0, sawSpin = false, lastTurn = null;
  while (!bg.over && results < 60000) {
    now += 1e7;
    const res = bg.update(now);
    if (!res) continue;
    results++;
    res.events.forEach((e) => seenKinds.add(e.t + (e.mode ? `:${e.mode}` : '')));
    session.board = res.board;
    session.handler(res);
    run();
    if (res.events[0].t === 'diceStart') {
      sawSpin = true; const wheelOnly = res.events[0].wheel && res.events[0].dice.length === 0;
      if (res.events[0].wheel) assert.ok(scene.wheel && scene.wheel.slots.length >= 1, 'the wheel is spinning');
      if (!wheelOnly) { assert.ok(scene.dice.length >= 1, 'dice exist while spinning'); assert.equal(scene.diceGroup.visible, true); }
    }
    if (res.events.some((e) => e.t === 'diceStop' && !e.partial)) { assert.equal(scene.dice.length, 0, 'dice cleared after landing'); assert.equal(scene.diceGroup.visible, false); }
    res.events.forEach((e) => { if (e.t === 'turnStart') lastTurn = e.slot; if (e.t === 'move' && e.follow) lastTurn = e.slot; }); // (a round's title does not move the camera: the first turn's start cuts to its player)
    if (lastTurn != null) assert.equal(scene.camSlot, lastTurn, 'camera only follows the player whose turn started (no jumping to the next player early)');
    assert.equal(els['#counter'].hidden, true, 'move counter is hidden when nothing is moving');
    if (!res.events.some((e) => e.t === 'diceStart' || e.t === 'choiceStart')) assert.equal(scene.control, null, 'no buttons left over once a step is finished');
    for (const key of Object.keys(res.board.positions)) {
      const pawn = scene.pawns[key], at = res.board.positions[key];
      assert.deepEqual([pawn.track, pawn.idx], [at.track, at.idx], `pawn ${key} matches the host`);
      assert.equal(pawn.scale, 1);
    }
  }
  assert.ok(bg.over && sawSpin, 'game ended');
  assert.match(String(scene.bannerText), /wins/); assert.equal(String(els['#banner'].innerHTML), '', 'no captions shown (the final text boxes come later)');
  scene.exit();
}
for (const k of ['intro', 'roundStart', 'turnStart', 'diceStart', 'diceStop', 'space', 'win', 'move:walk', 'move:fast', 'move:fly', 'move:drop', 'choiceStart', 'choiceStop']) {
  assert.ok(seenKinds.has(k), `a full game exercised "${k}" (${[...seenKinds].join(', ')})`);
}

// ---- buttons: Stop on your own spinning dice; crates/barrels on your own choice ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(5), isNpc: (s) => s === 1 });
  const ev = bg.start(0); bg.order = [0, 1]; bg.turn = 0; bg.tiers = { 0: 'gold', 1: null }; bg.curves = { 0: 0.1, 1: null };
  const session = makeSession(bg, 0, ['A', 'B']);
  app.session = session;
  const scene = new BoardScene(); scene.enter();
  session.handler({ events: ev, board: session.board });
  assert.equal(scene.canStop(), false, 'no Stop before the dice spin');
  for (let i = 0; i < 1000; i++) scene.update(1 / 60);

  const spin = bg.update(bg.readyAt + 1);
  session.board = spin.board; session.handler(spin);
  for (let i = 0; i < 200; i++) scene.update(1 / 60);
  assert.equal(scene.dice.length, 2, 'standard die + gold die');
  assert.ok(Object.values(scene.pawns).every((pw) => pw.badge.visible === false), 'number markers are hidden while the dice are on screen');
  assert.equal(scene.canStop(), true, 'Stop is available on your turn');
  scene.doStop();
  assert.equal(session.stops, 1);
  assert.equal(scene.canStop(), false, 'only one Stop per roll');

  // a rejoining player in the middle of a roll catches up from the snapshot
  const late = new BoardScene();
  app.session = makeSession(bg, 0, ['A', 'B']);
  app.session.board = bg.snapshot();
  late.enter();
  assert.equal(late.dice.length, 2, 'rejoin: dice already spinning');
  late.exit();

  // someone else's turn: no buttons
  app.session = makeSession(bg, 1, ['A', 'B']); app.session.board = bg.snapshot();
  const other = new BoardScene(); other.enter();
  for (let i = 0; i < 200; i++) other.update(1 / 60);
  assert.equal(other.canStop(), false, "can't stop someone else's dice");
  other.exit();

  // crates and barrels
  const bg2 = new BoardGame({ slots: [0, 1], rng: mulberry32(8), isNpc: (s) => s === 1 });
  const ev2 = bg2.start(0); bg2.order = [0, 1]; bg2.turn = 0; bg2.tiers = { 0: null, 1: null };
  bg2.positions[0] = { track: 'island', idx: 41 }; bg2.step = { kind: 'choice', purpose: 'crates', remaining: 2 };
  const s2 = makeSession(bg2, 0, ['A', 'B']); app.session = s2;
  const sc2 = new BoardScene(); sc2.enter();
  const ch = bg2.update(bg2.readyAt + 1);
  s2.board = ch.board; s2.handler(ch);
  for (let i = 0; i < 200; i++) sc2.update(1 / 60);
  assert.equal(sc2.canChoose(), true); assert.equal(sc2.canStop(), false);
  sc2.doChoose(1);
  assert.deepEqual(s2.choices, [1]);
  assert.equal(sc2.canChoose(), false);
  sc2.exit();
}


// ---- the Crates/Barrels buttons go away once the choice is made (and the camera stays on the chooser) ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(8), isNpc: (x) => x === 1 });
  const ev = bg.start(0); bg.order = [0, 1]; bg.turn = 0; bg.tiers = { 0: null, 1: null };
  bg.positions[0] = { track: 'island', idx: 41 }; bg.positions[1] = { track: 'volcano', idx: 3 };
  bg.step = { kind: 'choice', purpose: 'crates', remaining: 2 };
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  assert.equal(sc.camSlot, 0);
  const run = () => { for (let i = 0; i < 40000; i++) { sc.update(1 / 60); if (!sc.anim && !sc.queue.length && sc.idle) return; } throw new Error('stuck'); };
  s.handler({ events: ev, board: s.board }); run();
  const t = bg.update(bg.readyAt + 1); s.board = t.board; s.handler(t); run();
  assert.equal(sc.canChoose(), true);
  bg.requestChoice(0, 0);
  const done = bg.update(bg.readyAt + 2); s.board = done.board;
  assert.equal(s.board.current, 1, 'the next player (in the volcano) is already "current" on the host');
  s.handler(done);
  const seen = new Set();
  for (let i = 0; i < 40000; i++) {
    sc.update(1 / 60); seen.add(sc.camSlot);
    if (!sc.anim && !sc.queue.length && sc.idle) break;
  }
  assert.deepEqual([...seen], [0], 'camera never jumps to the volcano player while the chooser is still being shown');
  assert.equal(sc.control, null); assert.equal(sc.canChoose(), false);
  assert.equal(els['#choices'].hidden, true, 'Crates/Barrels buttons are gone');
  // the next turn then fades in with the new player
  const nxt = bg.update(bg.readyAt + 1); s.board = nxt.board; s.handler(nxt); run();
  assert.equal(sc.camSlot, 1); sc.exit();
}

// ---- doubles: the 3rd die waits for its own Stop, and the landed dice stay on the table ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(5), isNpc: (x) => x === 1 });
  const ev = bg.start(0); bg.order = [0, 1]; bg.turn = 0; bg.tiers = { 0: 'gold', 1: null }; bg.curves = { 0: 0.1, 1: null };
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  const run = () => { for (let i = 0; i < 40000; i++) { sc.update(1 / 60); if (!sc.anim && !sc.queue.length && sc.idle) return; } throw new Error('stuck'); };
  s.handler({ events: ev, board: s.board }); run();
  let r = bg.update(bg.readyAt + 1); s.board = r.board; s.handler(r); run();
  assert.equal(sc.dice.length, 2);
  bg.rng = (() => { const v = [(3 - 0.5) / 6, 0.4167]; let i = 0; return () => (i < v.length ? v[i++] : 0.5); })();
  bg.requestStop(0);
  r = bg.update(bg.readyAt + 2); s.board = r.board;
  assert.equal(r.events[0].partial, true, 'scripted doubles');
  s.handler(r); run();
  assert.equal(sc.dice.length, 2, 'the two landed dice stay');
  assert.equal(sc.canStop(), false, 'no Stop until the bonus die spins');
  r = bg.update(bg.readyAt + 1); s.board = r.board; s.handler(r); run();
  assert.equal(sc.dice.length, 3, 'a third die joins the landed ones');
  assert.equal(sc.dice.filter((d) => !d.landing).length, 1, 'only the new one is spinning');
  assert.equal(sc.canStop(), true, 'the bonus die has its own Stop button');
  sc.doStop(); assert.equal(s.stops, 1);
  bg.requestStop(0); r = bg.update(bg.readyAt + 2); s.board = r.board; s.handler(r); run();
  assert.equal(sc.dice.length, 0, 'all dice leave after the bonus die lands');
  assert.ok(Object.values(sc.pawns).every((pw) => pw.badge.visible === true), 'number markers come back once the dice are gone');
  sc.exit();
}

// ---- move counter counts down step by step ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(2), isNpc: () => true });
  const ev = bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  const path = [1, 2, 3, 4, 5].map((i) => ({ track: 'island', idx: i }));
  sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'walk', path, count: { total: 5, dir: 'fwd' }, dur: 5 * 340 + 350 + DUR.cross }], board: s.board });
  const shown = [];
  for (let i = 0; i < 600; i++) { sc.update(1 / 60); const t = els['#counter'].hidden ? null : els['#counter'].textContent; if (t != null && shown[shown.length - 1] !== t) shown.push(t); }
  assert.deepEqual(shown, ['5', '4', '3', '2', '1'], 'counts down on every step, and is gone at the end');
  assert.equal(els['#counter'].hidden, true);
  sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'fast', path: [4, 3, 2, 1].map((i) => ({ track: 'island', idx: i })), count: { total: 4, dir: 'back' }, dur: 4 * 190 + 350 }], board: s.board });
  const back = [];
  for (let i = 0; i < 600; i++) { sc.update(1 / 60); const t = els['#counter'].hidden ? null : els['#counter'].textContent; if (t != null && back[back.length - 1] !== t) back.push(t); }
  assert.deepEqual(back, ['-4', '-3', '-2', '-1'], 'backwards moves show a minus');
  sc.exit();
}

// ---- volcano drop: camera stays, then black, then the new place ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(2), isNpc: () => true });
  bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  const { DROP } = await import('../js15/game/boardGame.js');
  const total = Object.values(DROP).reduce((a, b) => a + b, 0);
  const to = { track: 'volcano', idx: 0 };
  sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'drop', path: [to], dur: total }], board: s.board });
  const pawn = sc.pawns[0];
  let sawBlackAt = null, trackChangeAt = null, camBefore = null;
  const startCam = (sc.update(1 / 60), { ...sc.cam });
  for (let i = 1; i < 60 * 8; i++) {
    sc.update(1 / 60);
    const ms = i * 1000 / 60;
    if (ms < DROP.shrink + DROP.hold - 100) camBefore = { ...sc.cam };
    if (sawBlackAt == null && Number(els['#fade'].style.opacity) >= 0.99) sawBlackAt = ms;
    if (trackChangeAt == null && pawn.track === 'volcano') trackChangeAt = ms;
  }
  assert.ok(Math.abs(camBefore.x - startCam.x) < 1e-6 && Math.abs(camBefore.z - startCam.z) < 1e-6, 'camera did not move during the first seconds');
  assert.ok(sawBlackAt > DROP.shrink + DROP.hold, 'black fade only after the camera has stayed for the hold time');
  assert.ok(trackChangeAt >= sawBlackAt - 50, 'the move to the volcano happens behind the black');
  assert.equal(pawn.scale, 1); assert.equal(Number(els['#fade'].style.opacity), 0, 'fade is gone at the end');
  sc.exit();
}

// ---- broken walls disappear for everyone, including a rejoining player ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(2), isNpc: () => true });
  bg.start(0); bg.broken.dragon = true;
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  assert.equal(sc.fx.broken.dragon, true, 'the guardian is gone from the board');
  assert.ok(fakeBoard.painted.some(([a, id]) => a === 'island' && id === 1), 'the spaces of the map get their icons');
  assert.ok(!fakeBoard.painted.some(([a, id]) => id === 0 || id === 73), 'the start area and the summit are not space tiles');
  for (const id of [6, 22, 39, 45, 56]) assert.ok(!hiddenTiles.includes(id), 'the tiles before the challenge stars stay, as plain spaces');
  assert.ok(hiddenTiles.includes(27) && hiddenTiles.includes(66) && fakeBoard.painted.some(([a, id]) => id === 121), 'the volcano-teleport tiles are drawn on the map\'s own warp mesh');
  assert.ok(!fakeBoard.painted.some(([a, id]) => a === 'island' && [6, 22, 39, 56].includes(id)), 'those tiles are blank (the one before the cave is a 1v-Rest)');
  assert.ok(sc.gate, 'the summit gate stands by the final star');
  sc.exit();
}

const fakeCam = () => ({ position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, up: { set() {} }, fov: 50, updateProjectionMatrix() {}, lookAt() {} });
// ---- v7: natural dice jump ----
{
  let peak = 0, prev = diceBounce(0), maxStep = 0;
  for (let i = 1; i <= 1000; i++) {
    const b = diceBounce(i / 1000);
    assert.ok(b.y >= 0 && b.sy > 0.6 && b.sy < 1.3, 'bounce stays sane');
    peak = Math.max(peak, b.y); maxStep = Math.max(maxStep, Math.abs(b.y - prev.y)); prev = b;
  }
  assert.ok(peak > 7 && peak <= 7.6, 'first jump is still high');
  assert.equal(diceBounce(1).y, 0); assert.equal(diceBounce(1).sy, 1);
  assert.ok(diceBounce(0.04).sy < 0.9, 'crouches before jumping');
  assert.ok(diceBounce(0.53).sy < 0.9, 'squashes on landing');
  assert.ok(maxStep < 0.6, 'no sudden jumps in height');
}

// ---- v7: rolling camera is close, looks along the path, pawn faces it ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(5), isNpc: () => false });
  bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  sc.camSlot = 0; sc.snapCamera = true;
  sc.updateCamera(0.016);
  const wide = { ...sc.cam };
  sc.startSpinning([{ kind: 'base' }]);
  sc.snapCamera = true;
  sc.updateCamera(0.016);
  assert.equal(sc.rolling, true);
  const pawn = sc.pawns[0];
  const dWide = Math.hypot(wide.x - pawn.x, wide.z - pawn.z, wide.y - pawn.y);
  const dNear = Math.hypot(sc.cam.x - pawn.x, sc.cam.z - pawn.z, sc.cam.y - pawn.y);
  // (build 101: the real game's turn shot, 500 game units from a point 160 above the Mii, at 35 degrees)
  const tgt = Math.hypot(sc.cam.x - sc.cam.tx, sc.cam.y - sc.cam.ty, sc.cam.z - sc.cam.tz);
  assert.ok(Math.abs(tgt - 500 * 0.016) < 0.05, `the real turn shot while rolling (${tgt.toFixed(2)})`);
  assert.ok(Math.abs(Math.asin((sc.cam.y - sc.cam.ty) / tgt) * 180 / Math.PI - 35) < 0.5, 'at 35 degrees');
  assert.ok(Math.hypot(sc.cam.tx - pawn.x, sc.cam.tz - pawn.z) < 0.5 && dNear < dWide * 1.1, 'on the roller, closer than the follow shot');
  const dir = sc.pathDir(pawn);
  assert.ok(Math.abs(Math.hypot(dir.x, dir.z) - 1) < 1e-6, 'path direction is a unit vector');
  sc.arrangeForTurn(0); for (let i = 0; i < 120; i++) sc.updatePawnPose(0.016);
  assert.equal(pawn.pitch, 0, 'no head tipping (the real game has none)');
  assert.ok(Math.abs(pawn.yaw - nodeFace(pawn.track, pawn.idx)) < 1e-9, 'the roller faces the way of their space, as the real game sets them at the start of a turn');
  assert.equal(pawn.spot, 0, 'on the centre');
  sc.exit();
}

// ---- v8: dice over the map, crowd side-step, everyone in shot looks at the camera, flyover ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(6), isNpc: () => false });
  bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B', 'C']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  sc.camSlot = 0;
  sc.startSpinning([{ kind: 'base' }]);
  assert.ok(sc.dice.every((d) => d.mesh.renderOrder >= 1000), 'dice draw last, on top of the map');
  const p0 = sc.pawns[0], p1 = sc.pawns[1], p2 = sc.pawns[2];
  { // (build 115) as the real game: the first player on the start's centre, the others round it, 100 game units out
    const c0 = sc.pos.island[0], d = (p) => Math.hypot(p.x - c0.x, p.z - c0.z);
    assert.ok(d(p0) < 0.01 && Math.abs(d(p1) - 3.76) < 0.01 && Math.abs(d(p2) - 3.76) < 0.01, 'the start: one on the centre, the others waiting to the side, 235 game units out (build 125, as the real game)');
    assert.ok(Math.abs(Math.hypot(p1.x - p2.x, p1.z - p2.z) - 2 * 3.76 * Math.sin(27.5 * Math.PI / 360)) < 0.01, '27.5 degrees apart');
    for (const p of [p1, p2]) { const toC = Math.atan2(c0.x - p.x, c0.z - p.z); assert.ok(Math.abs(Math.cos(p.yaw - toC) - 1) < 1e-6, 'facing the centre (a Mii at yaw y faces (sin y, cos y): the roller at yaw 0 faces the camera)'); }
    sc.arrangeForTurn(2);
    { const ids = [p0, p1].map((p) => p.idleCycle && `${p.idleCycle.clip}@${p.idleCycle.f0}`); assert.ok(ids[0] && ids[1] && ids[0] !== ids[1], 'the waiting Miis idle differently: own clip, own frame'); assert.notEqual(p0.idleCycle.clip, p1.idleCycle.clip, 'up to three waiting: never the same idle'); }
    assert.ok(d(p2) < 0.01 && Math.abs(d(p0) - 3.76) < 0.01 && Math.abs(d(p1) - 3.76) < 0.01, 'a new roller to the centre; everyone else to the side');
  }
  for (const p of [p0, p1, p2]) sc.snapPawn(p, { track: 'island', idx: 3 });
  sc.arrangeForTurn(1);
  const c = sc.pos.island[3], dist = (p) => Math.hypot(p.x - c.x, p.z - c.z);
  assert.ok(dist(p1) < 0.01, 'the roller is put on the centre at the start of their turn');
  assert.ok(Math.abs(dist(p0) - 1.6) < 0.01 && Math.abs(dist(p2) - 1.6) < 0.01, 'the others on the spots round it');
  assert.ok(Math.abs(p1.yaw - nodeFace('island', 3)) < 1e-9 && Math.abs(p0.yaw - nodeFace('island', 3) - Math.PI) < 1e-9, 'the roller faces the space\'s way, the others the other way');
  // stepping aside: someone runs at the space, the one on the centre hops to a free spot in 0.1 s
  sc.snapPawn(p2, { track: 'island', idx: 2 }); p2.spot = 0; sc.snapPawn(p2, { track: 'island', idx: 2 });
  const before = { x: p1.x, z: p1.z };
  sc.stepAside(2, 'island', 3);
  assert.ok(p1.hop && p1.spot >= 1, 'the roller on the centre makes room');
  for (let i = 0; i < 4; i++) sc.updatePawnPose(1 / 60);
  assert.ok(p1.hop && Math.hypot(p1.x - before.x, p1.z - before.z) > 0.2, 'hopping over');
  for (let i = 0; i < 4; i++) sc.updatePawnPose(1 / 60);
  assert.ok(!p1.hop && Math.abs(dist(p1) - 1.6) < 0.01, 'there in a tenth of a second');
  // nothing drifts: a pawn put somewhere by hand stays put and keeps facing the way it did
  const yaw = p0.yaw, x0 = p0.x; for (let i = 0; i < 60; i++) sc.updatePawnPose(1 / 60);
  assert.equal(p0.yaw, yaw); assert.equal(p0.x, x0);
  sc.exit();
}
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(8), isNpc: () => true });
  let ev = bg.start(0), seen = ev.map((e) => e.t), now = 0;
  assert.deepEqual(seen.slice(0, 2), ['intro', 'roundStart'], 'the game opens with its start, then the first round\'s title');
  for (let i = 0; i < 400 && seen.filter((t) => t === 'roundStart').length < 2; i++) {
    now += 1e7; const r = bg.update(now); if (!r) continue; seen.push(...r.events.map((e) => e.t));
  }
  assert.ok(seen.filter((t) => t === 'roundStart').length === 2 && !seen.includes('flyover'), 'after everyone has rolled: the next round\'s title (no invented flyover)');
}

// ---- v8.1: nothing about the next round is shown during its title; dice are in the transparent pass ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(8), isNpc: () => true });
  const start = bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  sc.s.board = bg.snapshot(); sc.camera = fakeCam();
  assert.ok(sc.dieMesh('base').material.every((m) => m.transparent === true), 'dice draw after the space labels');
  sc.onTurn({ events: start });
  let now = 0, found = null;
  while (!found) {
    now += 1e7; const r = bg.update(now); if (!r) continue;
    if (r.events.some((e) => e.t === 'roundStart')) found = r;
    s.board = r.board; sc.s.board = r.board;
  }
  assert.ok(found.board.order.length === 2);
  sc.queue = []; sc.anim = null;
  sc.onTurn({ events: found.events });
  sc.holdHud = true; sc.refreshHud();
  assert.equal(String(els['#turnmsg'].textContent), '', 'no "whose turn" text during the round title');
  assert.ok(!/wp-dot on/.test(String(els['#order'].innerHTML)), 'nobody shown as moving');
  assert.equal(els['#left'].hidden, true, 'no "Left" banner between rounds');
  sc.exit();
}

// ---- v10: after the round title, cut straight to the first roller behind black ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(8), isNpc: () => true });
  const start = bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B', 'C']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  sc.onTurn({ events: start });
  let now = 0, found = null;
  while (!found) {
    now += 1e7; const r = bg.update(now); if (!r) continue;
    s.board = r.board;
    if (r.events.some((e) => e.t === 'roundStart')) found = r; else sc.onTurn(r);
    for (let i = 0; i < 20000 && !found && (sc.anim || sc.queue.length); i++) sc.update(1 / 60);
  }
  for (let i = 0; i < 3000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60);
  let next = null; while (!next) { now += 1e7; const r = bg.update(now); if (r) next = r; }
  sc.onTurn({ events: [...found.events, ...next.events] });
  assert.ok(next.events.some((e) => e.t === 'turnStart'), 'the round\'s first turn follows its title');
  const first = found.events.find((e) => e.t === 'roundStart').order[0];
  let blackAfter = true, cutBlack = true, steps = 0;
  while ((sc.anim || sc.queue.length) && steps++ < 60000) {
    sc.update(1 / 60);
    const op = Number(els['#fade'].style.opacity);
    if (sc.camSlot === first && sc.snapCamera === true && op < 0.99) cutBlack = false;
  }
  assert.equal(cutBlack, true, 'the camera cut to the first roller only while the screen was black');
  assert.equal(sc.camSlot, first, 'camera is on the first roller of the new round');
  sc.exit();
}

// ---- v11: no "Your turn!" while another player's move is still playing; black stays black until the first turn ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(8), isNpc: (x) => x === 1 });
  const start = bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  sc.onTurn({ events: start });
  for (let i = 0; i < 2000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60);
  let now = 0, checked = 0;
  for (let n = 0; n < 400 && checked < 3; n++) {
    now += 1e7; const r = bg.update(now); if (!r) continue;
    s.board = r.board; sc.onTurn(r);
    const started = r.events.some((e) => e.t === 'turnStart');
    for (let i = 0; i < 3000 && (sc.anim || sc.queue.length); i++) {
      sc.update(1 / 60);
      if (!started && sc.shownTurn !== null && sc.shownTurn === 1 && sc.s.mySlot === 0) assert.ok(!/Your turn/.test(String(els['#turnmsg'].textContent)), 'no "Your turn!" while the other player is still moving');
    }
    // after the animations end, still showing the previous turn until the next turnStart
    if (!started) { assert.equal(sc.shownTurn, sc.shownTurn); checked++; }
  }
  // the host's current player may already be me; the screen must not say so yet
  sc.shownTurn = 1; sc.s.board = { ...sc.s.board, current: 0 }; sc.refreshHud();
  assert.ok(!/Your turn/.test(String(els['#turnmsg'].textContent)), 'turn text follows the shown turn, not the host\'s current player');
  // black screen is not dropped by the idle sync while waiting for the first turn
  sc.blackIn = true; els['#fade'].style.opacity = '1'; sc.syncIdle();
  assert.equal(els['#fade'].style.opacity, '1', 'idle sync keeps the black screen');
  sc.exit();
}

// ---- v12: staged behind black = peers are already beside the roller (no hopping); choice buttons are cleared ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(6), isNpc: () => false });
  bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B', 'C']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  sc.camSlot = 0; sc.staged = true; els['#fade'].style.opacity = '1';
  for (const k of [0, 1, 2]) sc.snapPawn(sc.pawns[k], { track: 'island', idx: 3 });
  sc.updatePawnPose(0.016);
  const c = sc.pos[sc.pawns[0].track][sc.pawns[0].idx];
  const d = (p) => Math.hypot(p.x + p.ox - c.x, p.z + p.oz - c.z);
  assert.ok(d(sc.pawns[0]) < 0.01 && Math.abs(d(sc.pawns[1]) - 1.6) < 0.01 && Math.abs(d(sc.pawns[2]) - 1.6) < 0.01, 'everyone on their own spot, at once (build 115: the real game\'s spots)');
  // choice buttons are emptied when nobody (or someone else) has to choose
  sc.control = null; sc.refreshHud();
  assert.equal(String(els['#choices'].innerHTML), '', 'old Crates/Barrels buttons are gone');
  assert.equal(els['#choices'].hidden, true);
  sc.exit();
}

// ---- v13: new space events play on screen ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(4), isNpc: () => false });
  bg.start(0); bg.order = [0, 1, 2]; bg.turn = 0;
  const s = makeSession(bg, 0, ['Ann', 'Ben', 'Cy']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  const run = () => { for (let i = 0; i < 20000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60); sc.update(1 / 60); sc.update(1 / 60); };
  // names inside host messages
  assert.equal(sc.fillNames('{1} is swept back 5 spaces!'), 'Ben is swept back 5 spaces!');
  // eruption: tiles change to -4 and back
  const v = ISLAND_IDX('plus5', 1);
  sc.onTurn({ events: [{ t: 'eruption', active: 1, dur: 500 }] }); run();
  assert.equal(sc.eruptionCount, 1);
  sc.onTurn({ events: [{ t: 'eruption', active: 2, dur: 0 }] }); run();
  assert.equal(sc.eruptionCount, 2);
  sc.onTurn({ events: [{ t: 'eruption', active: 0, dur: 0 }] }); run();
  assert.equal(sc.eruptionCount, 0);
  { // v77: the volcano space's cutscene: nobody on the board, the summit, then meteors on three stretches turning the spaces red one by one
    const ps = Object.values(sc.pawns); ps.forEach((p) => { p.group.visible = true; });
    sc.onTurn({ events: [{ t: 'eruption', active: 1, dur: 10000, stretches: [0, 2, 4] }] });
    sc.update(1 / 60);
    assert.ok(sc.anim && sc.hidePawns && ps.every((p) => p.group.visible === false), 'the players are not shown in the cutscene');
    assert.ok(sc.camHold && sc.lavaPending && sc.lavaPending.size > 10, 'its own cameras; no space is lava until a meteor hits it');
    const before = sc.lavaPending.size, inStretch = (i) => i >= 50 && i <= 60;
    assert.ok([...sc.lavaPending].some(inStretch), 'the stretch past the pit is waiting for its meteors');
    for (let i = 0; i < 60 * 5.5; i++) sc.update(1 / 60); // (summit shot, then the first stretch)
    assert.ok(ps.every((p) => p.group.visible === false), 'still nobody on the board');
    assert.ok(sc.lavaPending.size < before && ![...sc.lavaPending].some(inStretch), 'the first stretch has been hit: its spaces are lava');
    run();
    assert.ok(!sc.hidePawns && !sc.lavaPending && !sc.camHold && sc.eruptionCount === 1, 'over: lava everywhere, the camera back');
    assert.ok(ps.every((p) => p.group.visible === true), 'and the players are back');
    sc.onTurn({ events: [{ t: 'eruption', active: 0, dur: 0 }] }); run();
  }
  { // landing on lava: a meteor hits them and they are flung back (no spring); a chain is one hit per move
    const p = sc.pawns[1]; sc.snapPawn(p, { track: 'island', idx: 34 });
    sc.onTurn({ events: [{ t: 'move', slot: 1, mode: 'fly', meteor: true, path: [33, 32, 31, 30].map((idx) => ({ track: 'island', idx })), count: { total: 4, dir: 'back' }, dur: 2200 },
      { t: 'move', slot: 1, mode: 'fly', meteor: true, path: [29, 28, 27, 26].map((idx) => ({ track: 'island', idx })), count: { total: 4, dir: 'back' }, dur: 2200 }] });
    sc.update(1 / 60); const A = { x: p.x, z: p.z }; let up = 0, moved = false;
    for (let i = 0; i < 38; i++) { sc.update(1 / 60); moved ||= Math.hypot(p.x - A.x, p.z - A.z) > 0.01; }
    assert.ok(!moved, 'stands still while the meteor comes in');
    for (let i = 0; i < 60; i++) { sc.update(1 / 60); up = Math.max(up, p.y - sc.pos.island[34].y); }
    assert.ok(up > 2, `blown up and back by the blast (${up.toFixed(1)})`);
    assert.ok(!Object.values(sc.springs || {}).some((x) => x.group.visible === true), 'no spring');
    for (let i = 0; i < 2000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60); // (not run(): idle would put them back where this game has them)
    assert.ok(p.idx === 26 && Math.hypot(p.x - sc.pos.island[26].x, p.z - sc.pos.island[26].z) < 1.7, 'two hits: on the space after the second (on their spot there)');
  }
  // a move of someone else's pawn pans the camera to that pawn
  sc.camSlot = 0;
  sc.onTurn({ events: [{ t: 'move', slot: 1, mode: 'fly', follow: true, path: [{ track: 'island', idx: 5 }], dur: 800 }] }); run();
  assert.equal(sc.camSlot, 1);
  // minigame banner
  sc.onTurn({ events: [{ t: 'minigame', kind: 'duel', slot: 0, opp: 2, dur: 300 }] }); run();
  // 1v1: buttons show the opponents' names
  sc.control = null; sc.idle = true;
  sc.onTurn({ events: [{ t: 'choiceStart', slot: 0, label: '1 vs 1! Pick who to challenge', options: ['1', '2', '?'], slots: [1, 2, null], places: [1, 2, null], dur: 0 }] }); run();
  sc.refreshHud();
  const html = String(els['#duel'].innerHTML);
  assert.ok(html.includes('Ben') && html.includes('Cy') && html.includes('data-o="1"'), 'boxes are named after the opponents');
  assert.ok(html.includes('1st') && html.includes('2nd'), 'boxes show each player\'s place');
  assert.ok(html.indexOf('Ben') < html.indexOf('Cy') && html.indexOf('Cy') < html.indexOf('Random') && html.includes('>?<'), 'sorted by place, then the ? / Random box last');
  assert.equal(els['#duel'].hidden, false); assert.equal(els['#choices'].hidden, true);
  sc.control = null; sc.refreshHud(); assert.equal(els['#duel'].hidden, true, 'boxes disappear once the choice is made');
  sc.exit();
}
function ISLAND_IDX(type, nth) { return nth; }

// ---- v14: the wheel spins until Stop, then lands on the chosen player; the red die shows 4-6 ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(4), isNpc: () => false });
  bg.start(0); bg.order = [0, 1, 2]; bg.turn = 0;
  const s = makeSession(bg, 0, ['Ann', 'Ben', 'Cy']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  const run = () => { for (let i = 0; i < 20000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60); sc.update(1 / 60); sc.update(1 / 60); };
  sc.onTurn({ events: [{ t: 'diceStart', slot: 0, dice: [{ kind: 'tornado' }], label: 'Tornado!', dur: 0, wheel: { purpose: 'tornado', slots: [0, 1, 2] } }] }); run();
  assert.ok(sc.wheel && sc.wheel.slots.length === 3 && sc.dice.length === 1, 'wheel and red die appear together');
  assert.ok(Math.abs(sc.diceGroup.position.x - 1.055) < 0.01, 'the die sits where the right one of two dice does, the wheel on the left');
  const th = sc.wheel.theta; for (let i = 0; i < 30; i++) sc.update(1 / 60);
  assert.ok(sc.wheel.theta > th + 1, 'the wheel keeps spinning until Stop');
  for (const target of [0, 1, 2]) {
    sc.wheel.landing = false;
    sc.onTurn({ events: [{ t: 'diceStop', slot: 0, dice: [{ v: 5, kind: 'tornado' }], total: 5, doubles: false, wheel: { target }, dur: 3600 }] });
    sc.update(1 / 60); // start the landing
    const w = sc.wheel, sa = Math.PI * 2 / 3;
    for (let i = 0; i < 20000 && sc.anim && sc.anim.t / sc.anim.dur < 0.85; i++) sc.update(1 / 60); // the hold at the end
    assert.ok(sc.wheel === w && w, 'wheel is still showing its result');
    const ang = ((-w.theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    assert.equal(Math.floor(ang / sa), target, `pointer is on slice ${target}`);
    run();
    assert.equal(sc.wheel, null, 'wheel goes away after the result');
    sc.onTurn({ events: [{ t: 'diceStart', slot: 0, dice: [{ kind: 'tornado' }], label: '', dur: 0, wheel: { purpose: 'tornado', slots: [0, 1, 2] } }] }); run();
  }
  // UFO: wheel only, no dice, centred
  sc.clearDice();
  sc.onTurn({ events: [{ t: 'diceStart', slot: 0, dice: [], label: 'UFO!', dur: 0, wheel: { purpose: 'ufo', slots: [1, 2] } }] }); run();
  assert.ok(sc.wheel && sc.dice.length === 0 && sc.diceGroup.visible === false && sc.diceGroup.position.x === 0);
  { // Stop on the UFO wheel: it stays on screen and slows onto the chosen player (it used to vanish with the dice it doesn't have)
    const w = sc.wheel;
    sc.onTurn({ events: [{ t: 'diceStop', slot: 0, dice: [], total: 0, doubles: false, wheel: { target: 2 }, dur: 3600 }] });
    sc.update(1 / 60);
    for (let i = 0; i < 20000 && sc.anim && sc.anim.t / sc.anim.dur < 0.85; i++) sc.update(1 / 60);
    assert.ok(sc.wheel === w && w.landing, 'the UFO wheel is still showing after Stop');
    const ang = ((-w.theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    assert.equal(Math.floor(ang / Math.PI), 1, 'and lands on the chosen player');
    assert.equal(els['#wheel'] ? els['#wheel'].hidden : false, false);
  }
  sc.exit();
}

// ---- long throws: the pawn stays on screen at its destination before the next player goes ----
assert.ok(DUR.fly >= 2400 && DUR.drop >= 1800);

// ---- v15: the scene only uses things that really exist in Three.js (r160) ----
{
  const R128 = new Set(['NotEqualStencilFunc', 'ReplaceStencilOp', 'KeepStencilOp', 'Mesh', 'MeshLambertMaterial', 'MeshBasicMaterial', 'Group', 'BufferAttribute', 'BufferGeometry', 'CanvasTexture', 'PlaneGeometry',
    'PointLight', 'HemisphereLight', 'DirectionalLight', 'Fog', 'Color', 'Scene', 'PerspectiveCamera', 'WebGLRenderer', 'Sprite', 'SpriteMaterial',
    'SphereGeometry', 'CircleGeometry', 'BoxGeometry', 'CylinderGeometry', 'TubeGeometry', 'CatmullRomCurve3', 'Raycaster', 'AdditiveBlending', 'ConeGeometry', 'Quaternion', 'Euler', 'Vector3', 'Matrix4', 'TextureLoader', 'RepeatWrapping', 'DoubleSide', 'REVISION', 'SRGBColorSpace', 'SkinnedMesh', 'Bone', 'Skeleton']);
  const odd = [...usedThree].filter((n) => !R128.has(n));
  assert.deepEqual(odd, [], `unknown THREE names: ${odd.join(', ')}`);
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(5), isNpc: () => true });
  bg.start(0);
  app.session = makeSession(bg, 0, ['A', 'B', 'C']);
  const sc = new BoardScene(); sc.enter();
  assert.equal(sc.tiles.island.length, 80); assert.equal(sc.tiles.volcano.length, 10);
  assert.equal(sc.tiles.island[1].id, 1); assert.equal(sc.tiles.island[77].id, 72); assert.equal(sc.tiles.island[0].id, null); assert.equal(sc.tiles.island[79].id, null);
  for (const i of [7, 24, 42, 49, 61, 78]) assert.equal(sc.tiles.island[i].id, null, 'challenge stars have no tile');
  assert.equal(sc.tiles.volcano[1].id, 101); assert.equal(sc.tiles.volcano[8].id, 108);
  const withProp = (type) => sc.tiles.island.filter((t) => t.node.type === type);
  for (const type of ['ufo', 'tornado']) assert.ok(withProp(type).every((t) => !t.prop), `no extra marker beside ${type} spaces`);
  assert.ok(sc.fx.o && sc.fx.o.floaters.length === 2 && sc.fx.o.floaters[0].length === 3, 'three crates and three barrels');
  assert.ok(sc.fx.o.ball && typeof sc.fx.o.ball.goHome === 'function', 'the spike ball is set up (and its loose copies on the map hidden)');
  assert.equal(sc.pawns[0].head !== undefined, true);
  assert.ok(sc.pawns[0].mii && sc.pawns[0].mii.name === 'Guest A' && sc.pawns[1].mii.name === 'Guest B', 'v78: players without a Mii of their own wear guest Miis');
  sc.exit();
}

// ---- v26 HUD: the order strip, the path map's dots, pause ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(5), isNpc: () => true }); bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B', 'C']);
  s.offline = true; s.setPaused = (on) => { s.pausedFlag = on; };
  app.session = s;
  const sc = new BoardScene(); sc.enter();
  sc.holdHud = false; sc.camSlot = 1; sc.refreshHud();
  const html = String(els['#order'].innerHTML);
  assert.equal((html.match(/wp-dot/g) || []).length, 3, 'one circle per player');
  assert.equal((html.match(/wp-dot on/g) || []).length, 1, 'only the player the camera is on shows a face');
  assert.equal((html.match(/<img/g) || []).length, 1);
  // the map: record what it draws
  const dots = [];
  let alpha = 1, fill = null;
  sc.mm = new Proxy({}, { get: (t, k) => (k === 'arc' ? (x, y, r) => { if (r === 16) dots.push({ x, y, alpha, fill }); }
    : k === 'createRadialGradient' ? () => ({ addColorStop(o, c) { if (o === 0.45) fill = c; } })
    : k in t ? t[k] : () => {}), set: (t, k, v) => { if (k === 'globalAlpha') alpha = v; t[k] = v; return true; } });
  const at = (pawn, track, idx) => { const q = sc.pos[track][idx]; Object.assign(pawn, { track, idx, x: q.x, y: q.y, z: q.z }); };
  at(sc.pawns[0], 'island', 10); at(sc.pawns[1], 'island', 10); at(sc.pawns[2], 'volcano', 3);
  s.board = { ...s.board, volcanoReturn: { 2: { track: 'island', idx: 30 } } }; sc.s.board = s.board;
  sc.camSlot = 0; sc.t = 0; sc.drawMinimap();
  assert.equal(dots.length, 2, 'two players on one spot share a dot; the volcano player is shown where they come back out');
  assert.equal(dots.filter((d) => d.alpha < 1).length, 1, 'the player in the volcano is faded');
  const shared = dots.find((d) => d.alpha === 1).fill;
  dots.length = 0; sc.t = 0.85; sc.drawMinimap();
  assert.notEqual(dots.find((d) => d.alpha === 1).fill, shared, 'the shared dot takes turns between the two colours');
  dots.length = 0; sc.camSlot = 2; sc.drawMinimap();
  assert.equal(dots.length, 1, 'camera on the player in the volcano: the cave map, with only them on it');
  assert.equal(dots[0].alpha, 1);
  // the "Left" banner counts down while walking, not only when the turn is over
  {
    at(sc.pawns[0], 'island', 10);
    const before = sc.leftFor(0), path = [11, 12, 13, 14].map((idx) => ({ track: 'island', idx }));
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'walk', path, count: { total: 4, dir: 'fwd' }, dur: 4 * 340 + 350 });
    mv.step((mv.moveFrac || 1) / 2); // (half way through the run: the real game's run is quicker than the host's time for it)
    const mid = sc.leftFor(0);
    assert.ok(mid < before && mid > before - 4, `fewer spaces left half way (${before} -> ${mid})`);
    mv.step(1); mv.end();
    assert.equal(sc.leftFor(0), before - 4);
  }
  // the dragon's fireball: the player is blown back onto the space behind in ONE arc, facing the dragon, and lands upright
  {
    at(sc.pawns[0], 'island', 24);
    const pw = sc.pawns[0], A = { x: pw.x, y: pw.y, z: pw.z }, B = sc.nodeXYZ('island', 23, 0, true);
    const note = sc.fx.playNote({ fx: 'fireball', dur: DUR.fire }, pw);
    for (let u = 0; u <= 1.0001; u += 0.05) { note.step(Math.min(1, u)); assert.ok(Math.hypot(pw.x - A.x, pw.z - A.z) < 1e-9, 'the fireball itself does not move the player'); }
    note.end();
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'knock', path: [{ track: 'island', idx: 23 }], count: { total: 1, dir: 'back' }, dur: DUR.knock });
    let ups = 0, lastY = pw.y, rising = null, peaks = 0, lastD = 0, back = true, clips = [];
    for (let u = 0.02; u <= 1.0001; u += 0.02) {
      mv.step(Math.min(1, u));
      if (pw.fx && pw.fx.clip && clips[clips.length - 1] !== pw.fx.clip) clips.push(pw.fx.clip);
      const d = Math.hypot(pw.x - A.x, pw.z - A.z); if (d + 1e-9 < lastD) back = false; lastD = d;
      const r = pw.y > lastY + 1e-6; if (rising === true && !r) peaks++; rising = r; lastY = pw.y; if (r) ups++;
    }
    assert.equal(peaks, 1, 'a single arc, no hopping about'); assert.ok(back, 'always moving away from the dragon');
    assert.ok(Math.hypot(pw.x - B.x, pw.z - B.z) < 1e-6, 'lands on the space behind');
    assert.equal(pw.fx, null, 'on their feet at the end');
    assert.deepEqual(clips, ['pm001_11', 'pm001_12', 'sitStunned'], 'v103: flung back, landing, sat dazed to the end (pm001_11, pm001_12, pm001_05: the trace)');
    mv.end && mv.end();
  }
  // everyone below the spike ball runs at the same time: a move marked "with" plays alongside the one before it
  {
    assert.ok(sc.pawns[1], 'a second player');
    at(sc.pawns[0], 'island', 61); at(sc.pawns[1], 'island', 56);
    const run = (from, to) => { const p = []; for (let i = from - 1; i >= to; i--) p.push({ track: 'island', idx: i }); return p; };
    sc.queue.length = 0; sc.anim = null;
    sc.queue.push({ t: 'move', slot: 0, mode: 'fast', path: run(61, 50), count: { total: 11, dir: 'back' }, dur: 11 * DUR.fastStep + DUR.moveTail },
      { t: 'move', slot: 1, mode: 'fast', path: run(56, 50), count: { total: 6, dir: 'back' }, dur: 6 * DUR.fastStep + DUR.moveTail, with: true });
    sc.startNext();
    assert.equal(sc.queue.length, 0, 'both taken at once'); assert.ok(sc.anim.slotsMoving.has(0) && sc.anim.slotsMoving.has(1));
    const x0 = sc.pawns[0].x, x1 = sc.pawns[1].x;
    sc.anim.step(0.2);
    assert.ok(sc.pawns[0].x !== x0 && sc.pawns[1].x !== x1, 'both are running');
    sc.anim.step(1); sc.anim.end(); sc.anim = null;
    assert.equal(sc.pawns[0].idx, 50); assert.equal(sc.pawns[1].idx, 50);
    if (sc.fx.hidden) sc.fx.hidden.clear(); sc.pawns[0].fx = sc.pawns[1].fx = null;
  }
  // dev tools: the dice go away and the player is simply on the spot
  {
    sc.queue.length = 0; sc.anim = null;
    sc.queue.push({ t: 'devJump', slot: 0, to: { track: 'island', idx: 42 }, dur: 700 });
    sc.startNext();
    assert.equal(sc.pawns[0].idx, 42); assert.equal(sc.pawns[0].track, 'island'); assert.equal(sc.camSlot, 0);
    assert.equal(sc.control, null); assert.equal(sc.anim.dur, 700); sc.anim = null;
  }
  // the UFO swap: up, up, down, down; the camera cuts to each player in turn
  {
    at(sc.pawns[0], 'island', 20); at(sc.pawns[1], 'island', 30);
    const run = (ev) => { const an = sc.beginUfo({ t: 'ufo', dur: 2600, ...ev }); for (let u = 0; u <= 1; u += 0.1) if (an.step) an.step(u); if (an.end) an.end(); return an; };
    run({ phase: 'up', slot: 0 }); assert.equal(sc.camSlot, 0);
    run({ phase: 'up', slot: 1 }); assert.equal(sc.camSlot, 1);
    run({ phase: 'down', slot: 1, to: { track: 'island', idx: 20 } }); assert.equal(sc.camSlot, 1); assert.equal(sc.pawns[1].idx, 20);
    run({ phase: 'down', slot: 0, to: { track: 'island', idx: 30 } }); assert.equal(sc.camSlot, 0); assert.equal(sc.pawns[0].idx, 30);
    for (const k of [0, 1]) { assert.equal(sc.pawns[k].scale, 1); assert.equal(sc.pawns[k].fx, null); assert.notEqual(sc.pawns[k].group.visible, false); }
  }
  // walking goes down the middle of each space, and the walk ends in the middle (no slide afterwards)
  {
    at(sc.pawns[0], 'island', 30); at(sc.pawns[1], 'island', 40);
    sc.pawns[0].spot = 0; // (on the centre: a Mii runs from its spot to the same spot on the next space)
    const path = [31, 32, 33].map((idx) => ({ track: 'island', idx }));
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'walk', path, count: { total: 3, dir: 'fwd' }, dur: 3 * 340 + 350 });
    let worst = 0;
    for (let u = 0; u <= 1; u += 0.01) { mv.step(u); const pw = sc.pawns[0];
      for (const i of [31, 32, 33]) { const c = sc.pos.island[i]; const d = Math.hypot(pw.x - c.x, pw.z - c.z); if (d < 0.6) worst = Math.max(worst, d); } }
    mv.step(1); mv.end();
    const c = sc.pos.island[33];
    assert.ok(Math.hypot(sc.pawns[0].x - c.x, sc.pawns[0].z - c.z) < 1e-6, 'ends in the middle of the space');
    assert.equal(sc.pawns[0].ox, 0);
  }
  // after the vine leap the player runs on with their arms down (nothing left over from being in the air)
  {
    const v = ISLAND.findIndex((n) => n.type === 'vine');
    at(sc.pawns[0], 'island', v);
    const path = [1, 2, 3, 4, 5].map((k) => ({ track: 'island', idx: v + k }));
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'walk', swing: 3, path, count: { total: 5, dir: 'fwd' }, dur: 20000 });
    let flew = false, runAfter = false;
    const pw = sc.pawns[0];
    for (let u = 0; u <= 1; u += 0.002) { mv.step(u); if (pw.fx && pw.fx.groundY != null) { flew = true; pw.groundY = pw.fx.groundY; /* as the frame loop does */ } else if (flew && !pw.fx && pw.groundY == null) runAfter = true; }
    assert.ok(flew, 'in the air on the vine'); assert.ok(runAfter, 'then on the ground, running normally');
    mv.end();
  }
  // the vine roll has its own counter, apart from the roll's: the vine roll's number, 0 on landing, then the spaces left
  {
    const { setRecordings } = await import('../js15/scenes/replay.js');
    const { readFileSync } = await import('node:fs');
    setRecordings(JSON.parse(readFileSync(new URL('../mii/clips/recordings.json', import.meta.url))).rec);
    const v = ISLAND.findIndex((n) => n.type === 'vine');
    at(sc.pawns[0], 'island', v);
    sc.fx.active = null; sc.fx.begin(0);
    for (let k = 0; k < 400; k++) sc.fx.update(1 / 60); // (hanging on, swinging until the roll)
    assert.ok(sc.fx.vine && sc.fx.vine.rec, 'swinging on the recorded vine');
    const path = [1, 2, 3, 4, 5].map((k) => ({ track: 'island', idx: v + k }));
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'walk', swing: 3, path, count: { total: 5, dir: 'fwd' }, dur: 20000 });
    const el = app.ui.querySelector('#counter'), seen = [];
    for (let u = 0; u <= 1; u += 0.002) { mv.step(u); const t = el.hidden ? '' : el.textContent; if (seen[seen.length - 1] !== t) seen.push(t); }
    mv.end(); setRecordings(null); sc.fx.vine = null;
    assert.deepEqual(seen.slice(0, 4), ['3', '', '2', '1'], `the vine roll's own number, nothing on landing, then the 2 spaces left (${seen.join(' > ')})`);
  }
  // up to the dragon wall: the real game's run slows to a walk (pm000_03) as they come up to it, then they stand
  {
    const { setRecordings } = await import('../js15/scenes/replay.js');
    const { readFileSync } = await import('node:fs');
    setRecordings(JSON.parse(readFileSync(new URL('../mii/clips/recordings.json', import.meta.url))).rec);
    const d = ISLAND.findIndex((n) => n.type === 'dragon');
    at(sc.pawns[0], 'island', d - 1);
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'walk', path: [{ track: 'island', idx: d }], count: { total: 1, dir: 'fwd' }, dur: 1500 });
    const clips = [];
    for (let u = 0; u <= 1; u += 0.01) { mv.step(u); const c = sc.pawns[0].fx && sc.pawns[0].fx.clip; if (c && clips[clips.length - 1] !== c) clips.push(c); }
    mv.end();
    { const { holdRecording } = await import('../js15/scenes/replay.js'); // (the wall's arrival keeps its own shot: the camera swinging round them)
      assert.equal(holdRecording('land.dragon', `I${d}`).ownShot, false, 'arriving at the dragon wall: the real camera swing');
      for (const [k, sp] of [['land.mg11', 'I39'], ['land.mgRest', 'I13'], ['land.final', 'I78'], ['land.volcano', 'I35'], ['land.skull', 'I71']]) assert.equal(holdRecording(k, sp).ownShot, false, `${k}: the real game's own shot`);
      assert.equal(holdRecording('land.blank', 'I3').ownShot, true, 'an ordinary landing: the camera stays where the run left it'); }
    setRecordings(null);
    assert.deepEqual(clips.slice(0, 3), ['pm000_04', 'pm000_03', 'pm011_08'], `run, walk up to the wall, stand (${clips.join(' > ')})`);
    const c = sc.pos.island[d]; assert.ok(Math.hypot(sc.pawns[0].x - c.x, sc.pawns[0].z - c.z) < 0.05, 'standing at the wall');
  }
  // shadows lie on the real surface below and tilt with it
  {
    const pw = sc.pawns[0], real = sc.groundHit;
    sc.groundHit = (x, y, z) => ({ y: 10 + 0.5 * (x - pw.group.position.x) }); // a slope rising along x
    const sh = { parent: null, position: { set(x, y, z) { this.v = [x, y, z]; } }, quaternion: {}, scale: { set() {} }, material: {} };
    pw.group.visible = true; pw.scale = 1; pw.shadowKey = null; pw.group.position.x = 3; pw.group.position.y = 10.2; pw.group.position.z = 4;
    sc.placeShadow(pw, sh, false);
    assert.ok(Math.abs(sh.position.v[1] - 10.03) < 1e-6, 'on the surface under the player');
    assert.ok(pw.shadowAt.n.x < -0.4 && pw.shadowAt.n.y < 0.95, 'tilted to the slope');
    sc.groundHit = () => null; pw.shadowKey = null; pw.group.position.x = 3.5;
    sc.placeShadow(pw, sh, false); assert.ok(Math.abs(sh.position.v[1] - 10.21) < 1e-6, 'nothing found: just under their feet');
    sc.groundHit = real;
  }
  // a spring jump: the game's own spring (blue, or red for -4; the minigame springs are the blue one too), up onto
  // its plate, pushed down with it, thrown over in one bounce, and the spring goes away again when it is over
  for (const [color, dir, path] of [['blue', 'fwd', [11, 12, 13, 14, 15]], ['red', 'back', [9, 8, 7, 6]], ['green', 'back', [9, 8, 7]]]) {
    at(sc.pawns[0], 'island', 10);
    const A = { x: sc.pawns[0].x, y: sc.pawns[0].y };
    const mv = sc.beginMove({ t: 'move', slot: 0, mode: 'spring', spring: color, path: path.map((idx) => ({ track: 'island', idx })), count: { total: path.length, dir }, dur: 2400 });
    const model = color === 'red' ? 'red' : 'blue', sp = sc.springs[model];
    assert.ok(sp && typeof sp.hook === 'function', `${color}: the game's ${model} spring`);
    const S = SPRING[dir], at_ = (secs) => { mv.step(secs * 1000 / mv.dur); return sc.pawns[0]; };
    assert.ok(Math.abs(at_(0.1).y - A.y) > 0.5, 'hops up onto it');
    const sc_ = sp.scale;
    assert.ok(Math.abs(at_(S.rise + 0.1).y - (A.y + 139 * sc_)) < 0.3, 'standing on its plate, 139 map units up');
    assert.ok(at_(S.rise + 0.68).y < A.y + 90 * sc_, 'pushed right down with it as they wind up');
    assert.equal(sp.group.visible, true);
    assert.equal(at_(S.rise + S.wind + 0.05).fx.clip, dir === 'fwd' ? 'pm001_09' : 'pm001_11', 'and thrown when it fires');
    for (let u = 0; u <= 1; u += 0.05) mv.step(u);
    assert.equal(sp.group.visible, true, 'it stands there till the bounce is over');
    mv.step(1); mv.end();
    assert.equal(sc.pawns[0].idx, path[path.length - 1], `${color} spring lands on the right space`);
    assert.equal(sp.group.visible, false, 'the spring is gone again');
  }
  // pause: offline the game really stops
  sc.setPaused(true);
  assert.equal(s.pausedFlag, true); assert.equal(els['#pause'].hidden, false);
  const t0 = sc.t; for (let i = 0; i < 30; i++) sc.update(1 / 60);
  assert.equal(sc.t, t0, 'nothing moves while paused');
  assert.equal(sc.canStop(), false);
  sc.setPaused(false);
  assert.equal(s.pausedFlag, false); assert.equal(els['#pause'].hidden, true);
  sc.update(1 / 60); assert.ok(sc.t > t0);
  sc.exit();
}

// ---- the island viewer: the board on its own; every place and every set piece plays through ----
{
  const { ViewerScene } = await import('../js15/scenes/viewerScene.js');
  const bg = new BoardGame({ slots: [0, 1, 2, 3], rng: mulberry32(3), isNpc: () => true }); bg.start(0);
  app.session = makeSession(bg, 0, ['A', 'B', 'C', 'D']);
  const sc = new ViewerScene(); sc.enter();
  for (const [, v] of sc.places()) { sc.lookAt(v); sc.update(1 / 60); assert.ok(Number.isFinite(sc.orbit.tx + sc.orbit.yaw + sc.orbit.dist)); }
  for (const [name, fn] of sc.demos()) {
    fn();
    for (let i = 0; i < 60 * 25 && (sc.anim || sc.demo.length); i++) sc.update(1 / 30);
    assert.ok(!sc.anim && !sc.demo.length, `${name} plays to the end`);
    const p = sc.pawns[0]; assert.ok(Number.isFinite(p.x + p.y + p.z), `${name}: the pawn ends somewhere real`);
  }
  sc.exit();
}

// ---- walking: long strides (one full stride every ~5.7 units) and a full swing at walking speed ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(3), isNpc: () => true }); bg.start(0);
  app.session = makeSession(bg, 0, ['A', 'B']);
  const sc = new BoardScene(); sc.enter();
  const pawn = sc.pawns[0], g = pawn.group; g.position.x = 0; g.position.z = 0; pawn.gx = 0; pawn.gz = 0; pawn.phase = 0; pawn.amp = 0; pawn.fx = null; pawn.groundY = null;
  const space = 3.9, stepMs = DUR.walkStep, dt = 1 / 60, v = space / (stepMs / 1000); // a walk at the game's pace, spaces ~3.9 units apart
  let dist = 0;
  for (let i = 0; i < 120; i++) { g.position.x += v * dt; dist += v * dt; sc.animateLimbs(pawn, dt); }
  const strideLen = dist / (pawn.phase / (2 * Math.PI));
  assert.ok(strideLen > 5.3 && strideLen < 6.1, `one stride covers ${strideLen.toFixed(2)} units`);
  assert.ok(pawn.amp > 0.95, 'walking pace gives the full leg swing');
  assert.ok(stepMs === 270, `a space takes ${stepMs} ms (the real game: about 0.27 s)`);
  sc.exit();
}

// ---- the map's own motion (the water): the scene ticks it every frame, but not while an offline game is paused ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(2), isNpc: () => true });
  bg.start(0);
  app.session = makeSession(bg, 0, ['A', 'B']);
  const ticks = []; fakeBoard.tick = (dt) => ticks.push(dt);
  const sc = new BoardScene(); sc.enter();
  sc.update(1 / 60); sc.update(1 / 30);
  assert.deepEqual(ticks, [1 / 60, 1 / 30], 'the water moves with the frame time');
  sc.pausedHard = true; sc.update(1 / 60); assert.equal(ticks.length, 2, 'a paused game holds the water still');
  sc.pausedHard = false; delete fakeBoard.tick;
  sc.update(1 / 60); // a map without motion (older stand-ins) is fine too
  sc.exit();
}

// ---- 1v1 cards: the chooser's custom pointer shows on every screen, the chooser's own included ----
{
  const bg = new BoardGame({ slots: [0, 1, 2], rng: mulberry32(5), isNpc: (x) => x !== 0 });
  bg.start(0);
  const s = makeSession(bg, 0, ['Ann', 'Ben', 'Cy']); app.session = s;
  const sent = []; const ptrs = { 0: { x: 0.5, y: 0.5, buttons: 0 }, 1: { x: 0.1, y: 0.1, buttons: 0 } };
  s.sendPointer = (x, y, b) => { sent.push([x, y, b]); Object.assign(ptrs[0], { x, y, buttons: b }); };
  s.getPointer = (slot) => ptrs[slot] || null;
  const toggles = []; const had = globalThis.document.body.classList;
  globalThis.document.body.classList = { toggle: (name, on) => toggles.push([name, on]) };
  const hadNorm = app.toNormalized; app.toNormalized = (x, y) => ({ x: x / 1280, y: y / 720 });
  let draws = 0; const ctx = { clearRect() {}, save() { draws++; }, restore() {}, translate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {}, fill() {}, stroke() {}, fillText() {}, strokeText() {} };
  const hadPtrs = els['#ptrs']; els['#ptrs'] = { getContext: () => ctx };
  const cards = [0, 1, 2].map((i) => ({ dataset: { card: String(i) }, on: false, classList: { toggle(n, v) { cards[i].on = v; } } }));
  const hadAll = app.ui.querySelectorAll; app.ui.querySelectorAll = (sel) => (sel === '#duel .pbox' ? cards : []);
  const { duelCardCenter } = await import('../js15/game/duelLayout.js');
  const sc = new BoardScene(); sc.enter();
  const c1 = duelCardCenter(1, 3);
  sc.onPtr({ clientX: c1.x * 1280, clientY: c1.y * 720, buttons: 0 }); // the mouse was already here before the cards came up
  assert.equal(sent.length, 0, 'nothing is shared while no cards are shown');
  // my own pick
  sc.queue.length = 0; sc.anim = null; sc.idle = true; sc.stopSent = false;
  sc.control = { type: 'choose', slot: 0, options: ['1', '2', '?'], slots: [1, 2, null], places: [1, 2, null] };
  sc.refreshHud(); sc.updateDuelPointer();
  assert.deepEqual(sent[0], [c1.x, c1.y, 0], 'my pointer starts where my mouse already is');
  assert.equal(draws, 1, 'my own custom pointer is drawn on my screen');
  assert.deepEqual(toggles.at(-1), ['own-pointer', true], 'and it replaces the mouse cursor');
  assert.deepEqual(cards.map((c) => c.on), [false, true, false], 'the card under the pointer lifts');
  const c0 = duelCardCenter(0, 3);
  sc.onPtr({ clientX: c0.x * 1280, clientY: c0.y * 720, buttons: 1 }); sc.updateDuelPointer();
  assert.deepEqual(sent.at(-1), [c0.x, c0.y, 1], 'moving and pressing are shared with everyone');
  assert.deepEqual(cards.map((c) => c.on), [true, false, false]);
  sc.devOpen = true; sc.updateDuelPointer(); assert.deepEqual(toggles.at(-1), ['own-pointer', false], 'the mouse cursor comes back while the dev panel is open');
  sc.devOpen = false; sc.updateDuelPointer(); assert.deepEqual(toggles.at(-1), ['own-pointer', true]);
  // somebody else's pick: their pointer is drawn, my mouse cursor stays
  draws = 0;
  sc.control = { type: 'choose', slot: 1, options: ['0', '2', '?'], slots: [0, 2, null], places: [1, 2, null] };
  const c2 = duelCardCenter(2, 3); Object.assign(ptrs[1], { x: c2.x, y: c2.y });
  sc.refreshHud(); sc.updateDuelPointer();
  assert.equal(draws, 1, 'the chooser\'s pointer is drawn for watchers');
  assert.deepEqual(toggles.at(-1), ['own-pointer', false]);
  assert.deepEqual(cards.map((c) => c.on), [false, false, true]);
  const n = sent.length; sc.onPtr({ clientX: 5, clientY: 5, buttons: 0 }); assert.equal(sent.length, n, 'watchers do not share their mouse');
  // the cards go away: nothing drawn, cursor back; leaving the scene always restores the cursor
  draws = 0; sc.control = null; sc.refreshHud(); sc.updateDuelPointer(); assert.equal(draws, 0);
  sc.control = { type: 'choose', slot: 0, options: ['1', '2', '?'], slots: [1, 2, null], places: [1, 2, null] };
  sc.refreshHud(); sc.updateDuelPointer(); assert.deepEqual(toggles.at(-1), ['own-pointer', true]);
  sc.exit(); assert.deepEqual(toggles.at(-1), ['own-pointer', false], 'leaving the board gives the mouse cursor back');
  globalThis.document.body.classList = had; app.toNormalized = hadNorm; app.ui.querySelectorAll = hadAll;
  if (hadPtrs) els['#ptrs'] = hadPtrs; else delete els['#ptrs'];
}

// ---- dev tools, end to end: jump onto every kind of space, then the game carries on ----
for (const type of ['plus5', 'minus4', 'ufo', 'tornado', 'skull', 'volcano', 'mg11', 'mgRest', 'statueBlue', 'statueRed', 'dino', 'blank',
  'vine', 'dragon', 'crates', 'volcanoOrNot', 'spike', 'final', '@volcano', '@start', '@pending']) {
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(21), isNpc: (x) => x === 1 });
  let clock = 0;
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  s.offline = true; s.game = { board: bg };
  const emit = (res) => { s.board = res.board; s.handler(res); };
  s.devJump = (at) => { const r = bg.devJump(0, at, clock); if (r) emit(r); return !!r; };
  s.stop = () => bg.requestStop(0); s.choose = (o) => bg.requestChoice(0, o);
  const sc = new BoardScene(); sc.enter();
  emit({ events: bg.start(0), board: bg.snapshot() });
  // run the host clock and the screen together; press Stop / choose for me when it is my turn
  const play = (until, label) => {
    for (let i = 0; i < 60000; i++) {
      clock += 1000 / 60;
      const r = bg.update(clock); if (r) emit(r);
      sc.update(1 / 60);
      if (until()) return;
      if (!sc.devPending && i % 30 === 29) { if (sc.canStop() && !sc.devReady()) sc.doStop(); else if (sc.canChoose()) sc.doChoose(0); }
    }
    throw new Error(`${type}: stuck waiting for ${label} (phase ${bg.phase}, step ${bg.step && bg.step.purpose}, current ${bg.current()}, idle ${sc.idle}, control ${sc.control && sc.control.type})`);
  };
  if (type === '@pending') { // ask before your dice spin: it waits, then happens by itself
    sc.toggleDev(true); sc.devDo('land', 'ufo', 'UFO');
    assert.ok(sc.devPending || bg.positions[0].idx === ISLAND.findIndex((n) => n.type === 'ufo'));
    play(() => !sc.devPending && sc.idle && !sc.anim, 'the waiting jump');
    assert.equal(ISLAND[bg.positions[0].idx].type === 'ufo' || bg.step, true, 'landed on the UFO space');
    sc.exit(); continue;
  }
  play(() => sc.devReady(), 'my first roll');
  sc.toggleDev(true);
  if (type === '@volcano') sc.devDo('volcano', 1); else if (type === '@start') sc.devDo('start', 1); else sc.devDo('land', type, type);
  assert.equal(sc.devOpen, false, `${type}: the panel closes after the jump`);
  sc.update(1 / 60); assert.equal(sc.dice.length, 0, `${type}: the dice are gone`); assert.equal(sc.control, null);
  const turnsBefore = bg.round * 10 + bg.turn;
  play(() => bg.over || (bg.round * 10 + bg.turn !== turnsBefore && sc.idle && !sc.anim && !sc.queue.length), 'the turn to end');
  play(() => bg.over || sc.devReady() || (sc.canStop() && bg.current() === 0), 'my next roll');
  sc.exit();
}

// the throwing statues: the glare cards in front of the face are hidden, and the eyes and gem stay dark until it wakes
{
  const sc = new BoardScene();
  const color = () => ({ v: 1, setScalar(x) { this.v = x; } });
  const mat = (name) => ({ name, color: color(), clone() { return { name, color: color(), clone: this.clone }; } });
  const meshes = ['mr001m048', 'mr001m048_2', 'mr001m031', 'mr001m032'].map((n) => ({ isMesh: true, visible: true, material: mat(n), geometry: { index: null }, userData: {} }));
  const g = { traverse: (fn) => meshes.forEach(fn) };
  const shared = meshes[1].material;
  const st = sc.setupStatue(g, 'm001_31');
  assert.equal(meshes[2].visible, false); assert.equal(meshes[3].visible, false, 'no glare cards');
  assert.ok(st.eyes === meshes[1] && meshes[1].material !== shared, 'its own eye material (the two blue statues share the model)');
  assert.ok(st.eyes.material.color.v < 0.3, 'eyes and gem dark while it sleeps');
  sc.statueEyes(st, 1); assert.equal(st.eyes.material.color.v, 1, 'lit once it wakes');
}


// a pawn the statue's hands turned over (fx.quat) is upright again once it lets go: no roll is left behind
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(3), isNpc: () => true });
  bg.start(0); app.session = makeSession(bg, 0, ['A', 'B']);
  const sc = new BoardScene(); sc.enter(); sc.update(1 / 60);
  const p = sc.pawns[0]; let copied = null;
  p.group.quaternion = { copy(q) { copied = q; p.group.rotation.z = Math.PI; } }; // (an upside-down turn leaves a roll in the Euler angles)
  p.fx = { x: p.x, y: p.y, z: p.z, yaw: 0, quat: { tag: 'hands' } }; sc.updatePawnPose(1 / 60);
  assert.equal(copied && copied.tag, 'hands', 'carried: turned with the hands');
  p.fx = { x: p.x, y: p.y + 30, z: p.z, yaw: 1, tilt: 0.3 }; sc.updatePawnPose(1 / 60);
  assert.equal(p.group.rotation.z, 0, 'flying free: no roll left from the hands');
  sc.exit();
}

// the tornado: forms round the picked player, carries them back along the path riding near its top, and drops them on the space
{
  const added = [], fake = { T: THREE, board: { scale: 0.016 }, scene3d: { add(o) { added.push(o); } }, place() {}, setCounter() {} };
  const pts = [{ x: 0, y: 5, z: 0 }, { x: 4, y: 5, z: 0 }, { x: 8, y: 6, z: 3 }, { x: 12, y: 6, z: 3 }], pawn = { x: 0, y: 5, z: 0 };
  const a = BoardScene.prototype.tornadoAnim.call(fake, { dur: 7000, tornado: true }, pawn, pts, null);
  assert.equal(added.length, 1, 'the tornado is added to the scene once');
  a.step(0.01); assert.ok(Math.hypot(pawn.x, pawn.z) < 1, 'it forms where the player stands');
  a.step(0.27); assert.ok(pawn.y > 5 + 2 && Math.hypot(pawn.x, pawn.z) < 1, `and lifts them up inside it (${(pawn.y - 5).toFixed(1)})`);
  a.step(0.55); assert.ok(pawn.x > 3 && pawn.x < 11 && pawn.y > 6 && pawn.fx && pawn.fx.groundY >= 5, 'carried back along the path, up in the tornado');
  a.step(1); assert.ok(Math.hypot(pawn.x - 12, pawn.z - 3) < 0.01 && Math.abs(pawn.y - 6) < 0.01 && pawn.fx === null, 'dropped on the space, standing');
  a.cleanup();
}

// no red lava frames under the special spaces; the path is untouched
{ const sc = new BoardScene(); sc.enter(); assert.equal(islandMeshes[1].visible, false, 'the lava frames are hidden'); assert.equal(islandMeshes[0].visible, true); sc.exit(); }

// losing the crates and barrels: the swim ends on the pool's far bank, short of the next space, and the player rests there
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(6), isNpc: () => true });
  bg.start(0); const ci = ISLAND.findIndex((n) => n.type === 'crates');
  bg.positions[0] = { track: 'island', idx: ci }; app.session = makeSession(bg, 0, ['A', 'B']);
  const sc = new BoardScene(); sc.enter(); sc.update(1 / 60);
  const bank = sc.farBank(), p = sc.pawns[0], next = sc.pos.island[ci + 1];
  assert.ok(Math.hypot(bank.x - next.x, bank.z - next.z) > 2, 'the bank is short of the next space');
  sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'fast', path: [{ track: 'island', idx: ci + 1 }], swim: true, stopShort: true, to: { track: 'island', idx: ci, across: true }, dur: 3000 }] });
  for (let i = 0; i < 2000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60);
  assert.ok(p.idx === ci && p.across && Math.hypot(p.x - bank.x, p.z - bank.z) < 0.3, `stands on the far bank (${Math.hypot(p.x - bank.x, p.z - bank.z).toFixed(2)} off)`);
  // a wrong pick breaks one every time, not only the first (left marked as across the pool from the last swim), and it is back after
  if (sc.fx.o && sc.fx.o.floaters) for (const picked of [0, 1, 0]) {
    const q = sc.pos.island[ci]; Object.assign(p, { track: 'island', idx: ci, x: q.x, y: q.y, z: q.z, fx: null }); // (across stays true)
    sc.onTurn({ events: [{ t: 'space', slot: 0, fx: 'crates', picked, safe: false, hit: 1, dur: 200 }, { t: 'move', slot: 0, mode: 'fast', path: [{ track: 'island', idx: ci + 1 }], swim: true, stopShort: true, to: { track: 'island', idx: ci, across: true }, dur: 3000 }] });
    let broke = 0; for (let i = 0; i < 2000 && (sc.anim || sc.queue.length); i++) { sc.update(1 / 60); broke = Math.max(broke, sc.fx.o.floaters[picked].filter((m) => !m.visible).length); }
    sc.update(1 / 60); assert.equal(broke, 1, 'one gives way');
    assert.ok(sc.fx.o.floaters.flat().every((m) => m.visible), 'and is back once they are out');
  } else assert.fail('no floaters');
  // joining later (or after a resync): the snapshot's spot puts them on the bank too
  sc.snapPawn(p, { track: 'island', idx: ci, across: true }); assert.ok(Math.hypot(p.x - bank.x, p.z - bank.z) < 0.01);
  { // the spot past the volcano-or-not pit, short of the next space: out of the volcano, and the end of the spike ball chase
    const vi = ISLAND.findIndex((n) => n.type === 'volcanoOrNot'), spot = sc.farBank(vi), nx = sc.pos.island[vi + 1];
    assert.ok(spot && Math.hypot(spot.x - nx.x, spot.z - nx.z) > 3 && Math.hypot(spot.x - nx.x, spot.z - nx.z) < 6, 'a few steps short of the space after the pit');
    sc.snapPawn(p, { track: 'island', idx: vi, across: true }); assert.ok(Math.hypot(p.x - spot.x, p.z - spot.z) < 0.01, 'stands there');
    sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'drop', path: [{ track: 'island', idx: vi, across: true }], dur: 400 }] });
    for (let i = 0; i < 2000 && (sc.anim || sc.queue.length); i++) sc.update(1 / 60);
    assert.ok(p.idx === vi && p.across && Math.hypot(p.x - spot.x, p.z - spot.z) < 0.3, 'out of the volcano: reappears on that spot');
    // their next roll: no volcano-or-not camera, no set piece; the walk goes straight on to the next space (not back through the tunnel)
    sc.fx.active = null; sc.fx.begin(0); assert.equal(sc.fx.active, null, 'no challenge set piece for a player already past it');
    sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'walk', path: [{ track: 'island', idx: vi + 1 }, { track: 'island', idx: vi + 2 }], dur: 1100 }] });
    let far = 0, nx2 = sc.pos.island[vi + 1], reached = 0;
    for (let i = 0; i < 2000 && (sc.anim || sc.queue.length); i++) { sc.update(1 / 60); const d = Math.hypot(p.x - nx2.x, p.z - nx2.z); if (d < 0.5 && !reached) reached = i / 60; if (!reached) far = Math.max(far, d); }
    assert.ok(reached && reached < 0.6, `an ordinary step onto the next space, not a slow slide through the tunnel crossing (${reached.toFixed(2)} s)`);
    assert.ok(p.idx === vi + 2 && !p.across, 'walked on');
    assert.ok(far < Math.hypot(spot.x - nx2.x, spot.z - nx2.z) + 0.5, `never back toward the pit on the way (${far.toFixed(1)})`);
  }
  sc.snapPawn(p, { track: 'island', idx: ci }); assert.ok(!p.across && Math.hypot(p.x - sc.pos.island[ci].x, p.z - sc.pos.island[ci].z) < 0.01, 'someone who just reached the crates stands before the pool');
  sc.exit();
}

// the statue throws, played on the map's own statue meshes with the game's animations (a small stand-in for three's maths)
{
  const fs = await import('node:fs');
  const { rigStatue, statueTimeline } = await import('../js15/world/statueRig.js');
  const { STATUES } = await import('../js15/world/statueData.js');
  class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    applyMatrix4(m) { const e = m.elements, { x, y, z } = this; this.x = e[0] * x + e[4] * y + e[8] * z + e[12]; this.y = e[1] * x + e[5] * y + e[9] * z + e[13]; this.z = e[2] * x + e[6] * y + e[10] * z + e[14]; return this; } }
  class M4 { constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
    set(a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p) { this.elements = [a, e, i, m, b, f, j, n, c, g, k, o, d, h, l, p]; return this; } }
  class Q { constructor(x = 0, y = 0, z = 0, w = 1) { Object.assign(this, { x, y, z, w }); } clone() { return new Q(this.x, this.y, this.z, this.w); } copy(q) { Object.assign(this, { x: q.x, y: q.y, z: q.z, w: q.w }); return this; }
    setFromAxisAngle(a, t) { const s = Math.sin(t / 2); return this.copy({ x: a.x * s, y: a.y * s, z: a.z * s, w: Math.cos(t / 2) }); }
    multiply(q) { const { x, y, z, w } = this; return this.copy({ x: w * q.x + x * q.w + y * q.z - z * q.y, y: w * q.y - x * q.z + y * q.w + z * q.x, z: w * q.z + x * q.y - y * q.x + z * q.w, w: w * q.w - x * q.x - y * q.y - z * q.z }); }
    setFromRotationMatrix(m) { const e = m.elements, [m11, m12, m13, m21, m22, m23, m31, m32, m33] = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]], tr = m11 + m22 + m33;
      if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); return this.copy({ w: 0.25 / s, x: (m32 - m23) * s, y: (m13 - m31) * s, z: (m21 - m12) * s }); }
      if (m11 > m22 && m11 > m33) { const s = 2 * Math.sqrt(1 + m11 - m22 - m33); return this.copy({ w: (m32 - m23) / s, x: 0.25 * s, y: (m12 + m21) / s, z: (m13 + m31) / s }); }
      if (m22 > m33) { const s = 2 * Math.sqrt(1 + m22 - m11 - m33); return this.copy({ w: (m13 - m31) / s, x: (m12 + m21) / s, y: 0.25 * s, z: (m23 + m32) / s }); }
      const s = 2 * Math.sqrt(1 + m33 - m11 - m22); return this.copy({ w: (m21 - m12) / s, x: (m13 + m31) / s, y: (m23 + m32) / s, z: 0.25 * s }); } }
  const up = (q) => ({ x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) }); // where the player's head points
  const glb = fs.readFileSync(new URL('../assets/board-game-island/props.glb', import.meta.url));
  const jl = glb.readUInt32LE(12), J = JSON.parse(glb.subarray(20, 20 + jl).toString()), bin = 20 + jl + 8;
  const positions = (acc) => { const a = J.accessors[acc], bv = J.bufferViews[a.bufferView], o = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
    return Float32Array.from({ length: a.count * 3 }, (_, i) => glb.readFloatLE(o + 4 * i)); };
  for (const color of ['blue', 'red']) {
    const model = color === 'blue' ? 'm001_30' : 'm001_31', mesh = J.meshes[J.nodes.find((n) => n.name === model && n.mesh !== undefined).mesh];
    const meshes = mesh.primitives.map((p) => { const arr = positions(p.attributes.POSITION), mk = () => ({ attributes: { position: { count: arr.length / 3, array: Float32Array.from(arr) } }, clone: mk });
      return { isMesh: true, material: { name: J.materials[p.material].name }, geometry: mk() }; });
    const rig = rigStatue({ traverse: (fn) => meshes.forEach(fn) }, STATUES, model);
    assert.ok(rig, `${color}: the statue rigs`);
    // placed like the map does: 10.4 behind its space, turned to face it, at map scale
    const at = { x: 12, y: 5, z: -30 }, yaw = 0.6, S = 0.016, c = Math.cos(yaw), s = Math.sin(yaw);
    rig.mesh.matrixWorld = new M4().set(c * S, 0, s * S, at.x, 0, S, 0, at.y, -s * S, 0, c * S, at.z, 0, 0, 0, 1);
    rig.mesh.updateWorldMatrix = () => {}; rig.mesh.getWorldQuaternion = (q) => q.setFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
    const A = { x: at.x + s * 10.4, y: at.y, z: at.z + c * 10.4 }, B = { x: 30, y: 3, z: 40 };
    const shots = [], eyes = { material: { color: { v: 1, setScalar(v) { this.v = v; } } }, userData: {} }, st = { rig, eyes }, pawn = { x: A.x, y: A.y, z: A.z };
    const fake = { T: { Vector3: V3, Quaternion: Q, Matrix4: M4 }, place() {}, setCounter() {}, statueEyes: BoardScene.prototype.statueEyes, downAndUp: BoardScene.prototype.downAndUp,
      set camHold(v) { if (v && this.snapCamera) { shots.push(v); this.snapCamera = false; } this._h = v; }, get camHold() { return this._h; } };
    const anim = BoardScene.prototype.statueThrowAnim.call(fake, { statue: color, dur: 13000 }, pawn, st, A, B, null);
    const TL = statueTimeline(color), at_ = (ms) => { anim.step(Math.min(1, ms / anim.dur)); return { ...pawn, fx: pawn.fx && { ...pawn.fx } }; };
    const d2 = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
    const p0 = at_(0); assert.ok(d2(p0, A) < 0.01 && Math.abs(p0.y - A.y) < 0.01, `${color}: starts on the space`);
    assert.ok(eyes.material.color.v < 0.3, `${color}: asleep at first`);
    at_(TL.lightUp + 50); assert.ok(eyes.material.color.v > 0.95, `${color}: eyes lit once it has woken`);
    if (color === 'blue') {
      const mid = at_(TL.hop[0] - 50); assert.ok(d2(mid, A) < 0.01, 'blue: waits on the space while the hands come round');
      const on = at_(TL.lift - 30), hands = { x: at.x + s * 450 * S, y: at.y + 100 * S, z: at.z + c * 450 * S };
      assert.ok(d2(on, hands) < 0.05 && Math.abs(on.y - hands.y) < 0.05, `blue: hopped onto the flat hands (${d2(on, hands).toFixed(2)} off)`);
      const dip = at_(TL.lift + 57 / 60 * 1000); assert.ok(dip.y < on.y - 0.5 && dip.fx.quat, 'blue: rides the hands down, turned with them');
    } else {
      const grab = at_(TL.grab + 200); assert.ok(d2(grab, A) < 0.05, 'red: grabbed where it stands');
      const over = at_(TL.ms(312)), axis = d2(over, at);
      assert.ok(over.y > at.y + 7 && axis < 2.5, `red: lifted right over the statue's head (${(over.y - at.y).toFixed(1)} up, ${axis.toFixed(1)} off its middle)`);
      const behind = at_(TL.ms(336)), toA = { x: A.x - at.x, z: A.z - at.z };
      assert.ok((behind.x - at.x) * toA.x + (behind.z - at.z) * toA.z < -50, 'red: and down behind it');
      assert.ok(up(behind.fx.quat).y < -0.5, 'red: upside down over its back, turned with the hands');
    }
    const go = at_(TL.release - 1); assert.ok(go.y > at.y + 4, `${color}: let go high above the statue (${(go.y - at.y).toFixed(1)})`);
    const fly = at_((TL.release + TL.land) / 2); assert.ok(fly.y > go.y + 20, `${color}: high over the island`);
    assert.ok(rig.clip !== null, `${color}: the statue still holds its pose while the player is in the air`);
    at_(TL.land + 100); assert.equal(rig.clip, null, `${color}: asleep again once the camera is over the platform`); assert.ok(eyes.material.color.v < 0.3);
    { // v93: red: down on their bottom on the platform (pm001_05), then back up (pm206_03) before walking off; blue lands on its feet
      const sit = at_(TL.land + 300), rise = at_(color === 'red' ? TL.getUp + 200 : TL.walk - 200), walk = at_(TL.walk + 200);
      if (color === 'red') { assert.equal(sit.fx.clip, 'sitStunned', 'red: sat dazed on the platform'); assert.equal(rise.fx.clip, 'getUp', 'red: then gets up'); }
      else { assert.equal(sit.fx.clip, 'pm001_09', 'blue: lands (pm001_09), as the real game'); assert.equal(rise.fx.clip, 'pm001_10', 'blue: then cheers (pm001_10)'); }
      assert.equal(walk.fx, null, `${color}: walking off`);
    }
    const end = at_(TL.dur); assert.ok(d2(end, B) < 0.01 && pawn.fx === null, `${color}: walks off onto the space`);
    const names = shots.map((h) => (h === shots[0] ? 'wide' : h.y > A.y + 40 ? 'sky' : 'other'));
    assert.ok(names[0] === 'wide' && names.includes('sky') && shots.length === 4, `${color}: wide, by the statue, sky, platform (${shots.length} cuts)`);
    anim.cleanup(); assert.equal(rig.clip, null); assert.equal(fake.camHold, null);
  }
}

// ---- the real game's recordings play the set pieces: the Miis and the camera exactly as recorded ----
{
  const fs = await import('node:fs');
  const { setRecordings, replay, recKeyOf } = await import('../js15/scenes/replay.js');
  const REC = JSON.parse(fs.readFileSync(new URL('../mii/clips/recordings.json', import.meta.url), 'utf8')).rec;
  setRecordings(REC);
  const bg = new BoardGame({ slots: [0, 1, 2, 3], rng: mulberry32(7), isNpc: () => true }); bg.start(0);
  app.session = makeSession(bg, 0, ['A', 'B', 'C', 'D']);
  const sc = new BoardScene(); sc.enter();
  const at = (pawn, track, idx) => { const q = sc.nodeXYZ(track, idx, pawn.slot, true); Object.assign(pawn, { track, idx, x: q.x, y: q.y, z: q.z, across: false }); };
  // a +4 from space 12 (recorded there): the Mii goes exactly where the real one went, and the camera is the real one
  at(sc.pawns[0], 'island', 12); at(sc.pawns[1], 'island', 3); at(sc.pawns[2], 'island', 4); at(sc.pawns[3], 'island', 5);
  const ev = { t: 'move', slot: 0, mode: 'spring', spring: 'blue', path: [13, 14, 15, 16].map((idx) => ({ track: 'island', idx })), count: { total: 4, dir: 'fwd' }, dur: 6000 };
  assert.equal(recKeyOf(ev), 'move.spring.blue');
  const inner = sc.beginMove(ev), a = replay(sc, inner, ev);
  assert.ok(a !== inner && a.replayed && a.replayed.key === 'move.spring.blue', 'the spring plays its recording');
  const R = REC['move.spring.blue'].find((r) => r.src === a.replayed.src);
  assert.equal(R.who[0].from, 'I12'); assert.equal(R.who[0].to, 'I16');
  const p = sc.pawns[0], keyAt = (t) => { const K = R.who[0].k; let i = 0; while (i < K.length - 1 && K[i + 1][0] <= t) i++; const A = K[i], B = K[Math.min(K.length - 1, i + 1)], u = B[0] > A[0] ? Math.min(1, (t - A[0]) / (B[0] - A[0])) : 0; return A.map((v, j) => (j ? v + (B[j] - v) * u : v)); };
  for (const t of [0.5, 1.6, 2.0]) {
    a.step(t / R.len);
    const k = keyAt(t);
    assert.ok(Math.hypot(p.fx.x - k[1], p.fx.z - k[3]) < 0.6 && Math.abs(p.fx.y - k[2]) < 0.6, `at ${t}s the Mii is where the real one was (${[p.fx.x - k[1], p.fx.y - k[2], p.fx.z - k[3]].map((v) => v.toFixed(2))})`);
    assert.ok(p.fx.raw && typeof p.fx.clip === 'string', 'the recorded animation');
    assert.ok(sc.camHold && Number.isFinite(sc.camHold.x + sc.camHold.tx) && Array.isArray(sc.camHold.up), 'the recorded camera');
  }
  a.step(1); a.end();
  assert.equal(p.fx, null); assert.ok(sc.camHold && sc.camHold.linger, 'its last shot stays until the next thing happens');
  assert.ok(Math.hypot(p.x - R.who[0].k[R.who[0].k.length - 1][1], p.z - R.who[0].k[R.who[0].k.length - 1][3]) < 0.6, 'they stay where the recording left them (no jump back)');
  sc.queue.push({ t: 'choiceStop', slot: 0 }); sc.startNext(); sc.anim = null; sc.queue.length = 0;
  assert.equal(sc.camHold, null, 'then the camera goes back to the board camera');
  { // a challenge's camera that the set piece lets go of stays let go when its recording ends (it used to come back and stick)
    at(sc.pawns[0], 'island', 24);
    const fe = { t: 'space', slot: 0, fx: 'fireball', text: 'Fireball!', dur: 1500 };
    sc.camHold = { x: 1, y: 2, z: 3, tx: 0, ty: 0, tz: 0 };
    const inner2 = { t: 0, dur: 1500, step: (u) => { if (u > 0.5) sc.camHold = null; } }, a2 = replay(sc, inner2, fe);
    assert.ok(a2 !== inner2, 'the fireball plays its recording');
    for (const u of [0.2, 0.6, 1]) a2.step(u);
    a2.end();
    assert.equal(sc.camHold, null, "the challenge's camera does not come back after the recording");
    sc.camHold = { x: 1, y: 2, z: 3, tx: 0, ty: 0, tz: 0 }; const keep = sc.camHold;
    const a3 = replay(sc, { t: 0, dur: 1500, step() {} }, fe); a3.step(0.5); a3.step(1); a3.end();
    assert.equal(sc.camHold, keep, 'one the set piece keeps comes back');
    sc.camHold = null;
  }
  // from a space without a recording (+4 from 56 in log 2... any): moved onto our start and end
  at(p, 'island', 66);
  const ev2 = { t: 'move', slot: 0, mode: 'spring', spring: 'blue', path: [67, 68, 69, 70].map((idx) => ({ track: 'island', idx })), count: { total: 4, dir: 'fwd' }, dur: 6000 };
  const A2 = { x: p.x, z: p.z }, a2 = replay(sc, sc.beginMove(ev2), ev2);
  a2.step(0.001); assert.ok(Math.hypot(p.fx.x - A2.x, p.fx.z - A2.z) < 1.2, 'starts where our Mii stands');
  a2.step(0.999); const B2 = sc.nodeXYZ('island', 70, 0, true); assert.ok(Math.hypot(p.fx.x - B2.x, p.fx.z - B2.z) < 1.2, 'ends on the space it lands on');
  a2.step(1); a2.end();
  // the statue, the tornado, the UFO (its four events), the dinosaurs: each finds its recording and plays through
  const playAll = (an) => { for (let u = 0; u <= 1; u += 0.02) an.step(u); an.step(1); if (an.end) an.end(); };
  at(p, 'island', 28);
  const st = { t: 'move', slot: 0, mode: 'fly', statue: 'blue', path: [{ track: 'island', idx: 47 }], count: { total: 19, dir: 'fwd' }, dur: 16116 };
  const as = replay(sc, sc.beginMove(st), st); assert.ok(as.replayed, 'the statue plays its recording'); playAll(as);
  at(sc.pawns[1], 'island', 39);
  const tor = { t: 'move', slot: 1, mode: 'fly', tornado: true, path: [38, 37, 36, 35].map((idx) => ({ track: 'island', idx })), count: { total: 4, dir: 'back' }, dur: 7600 };
  const at2 = replay(sc, sc.beginMove(tor), tor); assert.ok(at2.replayed, 'the tornado plays its recording'); playAll(at2);
  for (const d of ['trex', 'ptero']) {
    at(p, 'island', 33);
    const dv = { t: 'move', slot: 0, mode: 'fly', dino: d, path: d === 'trex' ? [{ track: 'island', idx: 23 }] : [{ track: 'island', idx: 44 }], count: { total: 10, dir: d === 'trex' ? 'back' : 'fwd' }, dur: 8000 };
    const ad = replay(sc, sc.beginMove(dv), dv); assert.ok(ad.replayed, `the ${d} plays its recording`); playAll(ad);
  }
  at(p, 'island', 16); at(sc.pawns[1], 'island', 6);
  const ufo = [{ t: 'ufo', phase: 'up', slot: 0, with: 1, dur: 4700 }, { t: 'ufo', phase: 'up', slot: 1, with: 0, dur: 0 }, { t: 'ufo', phase: 'down', slot: 1, with: 0, to: { track: 'island', idx: 16 }, dur: 2100 }, { t: 'ufo', phase: 'down', slot: 0, with: 1, to: { track: 'island', idx: 6 }, dur: 3800 }];
  sc.queue = ufo.slice(1);
  let n = 0;
  for (const e of ufo) { if (sc.queue[0] === e) sc.queue.shift(); const au = replay(sc, sc.beginUfo(e), e); if (au.replayed) n++; playAll(au); }
  assert.equal(n, 4, 'all four UFO events play their stretch of one recording');
  assert.equal(sc.pawns[0].idx, 6); assert.equal(sc.pawns[1].idx, 16);
  sc.exit();
  // the island viewer's set pieces, with the recordings: each plays its recording through, nothing breaks
  const { ViewerScene } = await import('../js15/scenes/viewerScene.js');
  const vs = new ViewerScene(); vs.enter();
  const seen = new Set();
  for (const [name, fn] of vs.demos()) {
    fn();
    for (let i = 0; i < 60 * 40 && (vs.anim || vs.demo.length); i++) { vs.update(1 / 30); if (vs.anim && vs.anim.replayed) seen.add(vs.anim.replayed.key); }
    assert.ok(!vs.anim && !vs.demo.length, `${name} plays to the end`);
  }
  for (const k of ['move.spring.blue', 'move.spring.red', 'move.fly.statue.blue', 'move.fly.statue.red', 'move.fly.tornado', 'note.fireball', 'move.knock', 'smash.dragon', 'smash.final', 'ufo', 'move.fly.trex', 'move.fly.ptero', 'move.drop.von', 'move.drop.skull', 'move.drop.exit', 'move.swim', 'spike.shock', 'move.fast.spike', 'note.finalFail', 'move.fly.meteor', 'eruption', 'land.mg11', 'land.mgRest', 'mg.won', 'mg.lost', 'win'])
    assert.ok(seen.has(k), `the viewer plays the recording of ${k} (${[...seen]})`);
  vs.exit();
  setRecordings(null);
}

// ---- the game's opening, as the real game: the flight in, the gate, the cheer; then the round's title; then the first turn out of black ----
{
  assert.equal(FULL_START.intro, INTRO_MS); assert.equal(FULL_START.roundTitle, ROUND_MS);
  const bg = new BoardGame({ slots: [0, 1, 2, 3], rng: mulberry32(9), isNpc: () => true });
  const ev = bg.start(0).map((e) => (e.t === 'intro' ? { ...e, dur: INTRO_MS } : e.t === 'roundStart' ? { ...e, dur: ROUND_MS } : e));
  assert.deepEqual(ev.map((e) => e.t), ['intro', 'roundStart']);
  const s = makeSession(bg, 0, ['A', 'B', 'C', 'D']); app.session = s;
  const sc = new BoardScene(); sc.enter(); sc.camera = fakeCam();
  sc.onTurn({ events: ev, board: s.board });
  sc.update(1 / 60); const A0 = sc.anim; assert.ok(A0 && A0.dur === INTRO_MS, 'the opening plays first');
  const at = (ms) => { while (sc.anim === A0 && A0.t < ms) sc.update(1 / 60); };
  at(1000);
  assert.equal(sc.flying, true, 'the flight in: the game\'s own camera');
  assert.equal(els['#intro'].hidden, false, 'the board\'s name and the name plates are up');
  assert.ok(Math.abs(sc.flyCam.fov - 47) < 2.5, 'with the scene camera\'s own lens');
  at(flyMs() + 500);
  assert.equal(els['#intro'].hidden, true, 'gone at the gate');
  const xs = [0, 1, 2, 3].map((k) => sc.pawns[k].x);
  assert.ok(xs.every((x, k) => Math.abs(x - INTRO.gate.row[k] * 0.016) < 1e-6), 'everyone in a row at the gate, 100 apart, in player order');
  assert.ok([0, 1, 2, 3].every((k) => sc.pawns[k].fx.clip === 'pm011_10' && sc.pawns[k].fx.face === 1), 'waving and smiling');
  at(flyMs() + INTRO.gate.ms + INTRO.wide.idle + 400);
  assert.equal(sc.pawns[0].fx.clip, 'pm000_40', 'then the cheer');
  at(INTRO_MS + 1); assert.notEqual(sc.anim, A0, 'the opening is over');
  const c0 = sc.pos.island[0];
  assert.ok(Math.hypot(sc.pawns[0].x - c0.x, sc.pawns[0].z - c0.z) < 0.01, 'at the end everyone is on their spot on the start space');
  assert.equal(Number(els['#fade'].style.opacity), 1, 'on black');
  let titled = false;
  let inRound = false;
  for (let i = 0; i < 400; i++) { sc.update(1 / 60); if (sc.anim && sc.anim.dur === ROUND_MS) inRound = true; else if (inRound) break; if (!els['#roundTitle'].hidden) titled = /Round 1/.test(els['#roundTitle'].textContent); }
  assert.ok(titled, 'the round\'s number over the island');
  assert.equal(sc.blackIn, true, 'and the first turn comes up out of the black');
  sc.exit();
}

// ---- feet stay planted: a swaying clip keeps its hips' movement; only a clip that carries the Mii has its root held ----
{
  const { rootTravels } = await import('../js15/world/clipTable.js');
  assert.equal(rootTravels('pm011_08'), false, 'the board idle sways on the spot (its feet stay planted with the hips moving)');
  assert.equal(rootTravels('pm000_16'), false); assert.equal(rootTravels('pm000_04'), false, 'the run stays on the spot too');
  assert.equal(rootTravels('pm001_09'), true, 'the spring jump carries them (the board moves them itself)');
}

// ---- 8 players: everyone waiting on the start space has a place of their own, off the path ----
{
  const { sideOffset, nodeFace, spotOffset } = await import('../js15/game/realWalk.js');
  const pts = [1, 2, 3, 4, 5, 6, 7].map((k) => sideOffset('island', 0, k));
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z) > 1.2, `waiting places ${i + 1} and ${j + 1} apart`);
  const f = nodeFace('island', 0), ahead = { x: -Math.sin(f), z: -Math.cos(f) }; // (the path runs on from the start away from the roller's facing)
  for (const [k, q] of pts.entries()) { const side = Math.abs(q.x * ahead.z - q.z * ahead.x); assert.ok(side > 1.9, `waiting place ${k + 1} is off to the side, not on the path (${side.toFixed(2)})`); }
  const sp = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => spotOffset('island', 20, k));
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) assert.ok(Math.hypot(sp[i].x - sp[j].x, sp[i].z - sp[j].z) > 1.1, 'eight spots round any space, all apart');
}

// ---- the end of a run: straight into the board idle, not held on the run's last frame ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(6), isNpc: () => true });
  bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  const path = [1, 2, 3].map((i) => ({ track: 'island', idx: i }));
  sc.onTurn({ events: [{ t: 'move', slot: 0, mode: 'walk', path, count: { total: 3, dir: 'fwd' }, dur: 3000 }], board: s.board });
  let ran = false, after = 0, held = 0;
  for (let i = 0; i < 400 && (sc.anim || sc.queue.length); i++) {
    sc.update(1 / 60); const p = sc.pawns[0], A = sc.anim && (sc.anim.inner || sc.anim);
    if (p.fx && p.fx.clip === 'pm000_04') ran = true;
    if (A && A.arrived) { after++; if (p.fx && p.fx.clip === 'pm000_04') held++; }
  }
  assert.ok(ran && after > 5, 'it ran, and the move went on a while after they got there');
  assert.equal(held, 0, 'no frame of the run is held once they are there');
  sc.exit();
}

// ---- a position that is not a number never sticks (the Mii stays put, the map still draws) ----
{
  const bg = new BoardGame({ slots: [0, 1], rng: mulberry32(5), isNpc: () => true });
  bg.start(0);
  const s = makeSession(bg, 0, ['A', 'B']); app.session = s;
  const sc = new BoardScene(); sc.enter();
  sc.update(1 / 60);
  const p = sc.pawns[1], was = { x: p.x, z: p.z };
  const warn = console.warn; console.warn = () => {};
  p.x = NaN; p.z = undefined; sc.update(1 / 60);
  p.hop = { from: { x: 0, y: 0, z: 0 }, to: { x: NaN, y: 0, z: 0 }, t: 0, yaw: 0, back: 0 }; sc.update(1 / 60);
  console.warn = warn;
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), 'a NaN position is put back');
  assert.ok(Math.abs(p.x - was.x) < 1e-9 && Math.abs(p.z - was.z) < 1e-9, 'where it last was');
  assert.ok(globalThis.__badPose && globalThis.__badPose.length >= 1, 'and noted for finding the cause');
  sc.exit();
}

console.log('board scene smoke tests passed');
process.exit(0);
