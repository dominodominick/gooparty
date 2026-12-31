// Turns of the real game, copied from their recording frame by frame (assets/board-game-island/turns/, made by
// tools/trace/take.py and turn.py; turns/index.json lists them): where every Mii is and how each bone stands, the camera, the dice, the dragon wall, the rope
// bridge, and when each thing on the screen comes and goes. Nothing here works anything out: it shows frame i.
// Ours: the Miis' faces and colours, the pictures on the spaces, and the look and words of what is written on the screen.
import { loadModels, makeModel, warmPictures, rawTexture, addModels, setLamps } from './wiiModel.js';
import { diceLook } from './diceLook.js';
import { useMiiClips, miiClips, miiPoser } from './miiPose.js';
import { app } from '../app.js';
import { PLAYER_COLORS } from '../config.js';
import { MII_NECK } from '../world/miis.js';
import { WP_NECK } from '../world/wpMii.js';
import { FxDraw, unpackFx } from './fxDraw.js';
import { Crowd } from './crowd.js';
import { gameGround, gameWater } from './ground.js';
import { gameMiis } from './miiLook.js';
import { VOLCANO, LABELS } from '../game/boardData.js';

const U = 0.016;                                        // the game's units -> the scene's
const f32 = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); };
const unzip = (buf) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')));
let shared = null, index = null; const packs = {};
const bytes = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
const inside = (n) => (globalThis.__TURN_ASSETS || {})[n];                       // (the one-file game has them all in itself: tools/bundle.mjs)
// (a host that wants few files: a handful of big ones, and where each of ours lies in them; tools/pack_page.mjs)
const crates = {}, packed = (base, n) => { const w = (globalThis.__TURN_PACKS || {})[n]; return w ? (crates[w[0]] ||= fetch(base + w[0]).then((r) => { if (!r.ok) throw new Error(`${w[0]} ${r.status}`); return r.arrayBuffer(); }).catch((e) => { delete crates[w[0]]; throw e; })).then((b) => b.slice(w[1], w[2])).then((b) => (/\.gz\./.test(n) ? b : JSON.parse(new TextDecoder().decode(b)))) : null; };
const get = (base, n) => packed(base, n) || (inside(n) ? Promise.resolve(/\.gz\./.test(n) ? bytes(inside(n)) : JSON.parse(inside(n))) : fetch(base + n).then((r) => { if (!r.ok) throw new Error(`${n} ${r.status}`); return /\.gz\./.test(n) ? r.arrayBuffer() : r.json(); }));
/** A turn as it lies on the server, still packed (small enough to have them all at hand): the turn, and its effects. */
export const fetchTurn = (id, base = 'assets/board-game-island/') => (packs[id] ||= Promise.all([get(base, `turns/${id}.json.gz.bin`), get(base, `turns/${id}.fx.gz.bin`)]).catch((e) => { delete packs[id]; throw e; }));
/** The copied turns there are: [{ id, title }]. */
export const listRealTurns = (base = 'assets/board-game-island/') => get(base, 'turns/index.json');
/** One turn, and (the first time) what they all share: the Mii's animations, the models, the ground, the Mii who cheers. */
/** What every turn shares, fetched once. */
export function loadShared(base = 'assets/board-game-island/') {
  return (shared ||= Promise.all([get(base, 'mii-clips.json'), get(base, 'ground.json'), get(base, 'crowd.json'), (globalThis.__TURN_PACKS ? packed(base, 'models.json').then((d) => loadModels(base, null, d)) : loadModels(base, inside('models.json'))).then(warmPictures)]).then(([clips, ground, crowd]) => { useMiiClips(clips); addModels(crowd); return { ground }; })).catch((e) => { shared = null; throw e; });
}
export async function loadRealTurn(id, base = 'assets/board-game-island/') {
  const all = loadShared(base);
  const [S, [zip, fx], list] = await Promise.all([all, fetchTurn(id, base), (index ||= listRealTurns(base))]);
  const [turn, q] = await Promise.all([unzip(zip).json(), unzip(fx).arrayBuffer()]); if (turn.fx) turn.fx.q = unpackFx(new Uint8Array(q));
  const e = list.find((t) => t.id === id) || {}; turn.ground = S.ground; turn.say = e.say || []; turn.ask = e.ask || [];
  if (!turn.turnOf.length) turn.turnOf = [[0, e.me || 0]];
  if (e.me !== undefined && turn.turnOf[0][1] !== e.me) turn.turnOf = [[0, e.me], [turn.orders.length ? turn.orders[0][0] : turn.n, turn.turnOf[0][1]], ...turn.turnOf.slice(1)];   // (whose turn it still is before the strip shows)
  return turn;
}
const PANEL = [['#1f7fe0', '#58b4f7', '#0d4a90'], ['#d92b2e', '#f57a72', '#8c1418'], ['#23a13a', '#6fd47a', '#0f6121'], ['#f98f0c', '#ffb52e', '#9a5406']];   // (the panel and its ink take the colour of whoever's turn it is)
const TITLES = { 'b78c13e8': 'Challenge!', 'a74fbce9': 'Doubles!', '1217f961': 'Surprise!', '79da5c04': 'Final challenge!', '0e24a320': 'Victory!' };             // (ours, for the game's picture of that name)

/**
 * `o` (in a real game, js15/trace/stage.js; the viewer has none): only one moment of the turn is wanted, for our own players, on our own board.
 *   map: { recorded player: ours }, use: which of the game's things to show (names), die: { recorded: ours } (what the dice show),
 *   num: (recorded number, frame) => ours, crossAt: [track, space], hud: false (the board has its own strip, map and count).
 */
const FACES = [[2, 1], [1, -1], [0, 1], [0, -1], [1, 1], [2, -1]];             // (1 to 6: which way each looks on the game's die)
/** The turn that puts face `want` where face `was` is. */
function turnTo(T, want, was) {
  const v = ([j, g]) => new T.Vector3(j === 0 ? g : 0, j === 1 ? g : 0, j === 2 ? g : 0), a = v(FACES[want - 1]), b = v(FACES[was - 1]);
  return want + was === 7 ? new T.Quaternion().setFromAxisAngle(v([(FACES[was - 1][0] + 1) % 3, 1]), Math.PI) : new T.Quaternion().setFromUnitVectors(a, b);
}

/** The same for the tornado's red die: -6 looks along x, -5 along y, -4 along z (both ways); [how the number stands, where it reads to]. */
const RED = { 3: [[0, 1, 0], [0, 0, -1]], 4: [[0, 1, 0], [0, 0, 1]], 5: [[0, 0, -1], [1, 0, 0]], 2: [[0, 0, 1], [1, 0, 0]], 1: [[0, 1, 0], [1, 0, 0]], 6: [[0, 1, 0], [-1, 0, 0]] }, RED_AT = { 6: [3, 4], 5: [5, 2], 4: [1, 6] };
function turnRed(T, want, was, out) {
  const now = +Object.keys(RED_AT).find((k) => RED_AT[k].includes(was)); if (now === want || !RED_AT[want]) return null;
  const base = (f) => { const u = new T.Vector3(...RED[f][0]), r = new T.Vector3(...RED[f][1]); return new T.Matrix4().makeBasis(r, u, r.clone().cross(u)); };
  return out.copy(base(was)).multiply(base(RED_AT[want][0]).transpose());
}

export class RealTurn {
  constructor(scene, data, o = null) {
    const T = scene.T; this.o = o; this.s = scene; this.T = T; this.d = data; this.i = 0; this.n = data.n; this.cam = f32(data.cam);
    this.m4 = new T.Matrix4(); this.k = new T.Matrix4().makeScale(U, U, U); this.p = new T.Vector3(); this.q = new T.Quaternion(); this.z = new T.Vector3();
    this.map = (slot) => (o ? (o.map[slot] ?? null) : Number(slot));
    this.who = Object.entries(data.who).filter(([slot]) => this.map(slot) != null).map(([rec, w]) => { const slot = this.map(rec), pawn = scene.pawns[slot]; return { rec: Number(rec), slot: Number(slot), pawn, w, m: f32(w.m), pose: miiPoser(T, pawn.group.userData.wp.bones) }; });
    // the board's own moving pieces step aside for the game's
    this.hidden = []; const hide = (o) => { if (o.visible) { o.visible = false; this.hidden.push(o); } };
    const keep = new Set([scene.board.island, scene.board.sky, scene.camera, ...this.who.map((w) => w.pawn.group)]);
    if (!o) for (const c of scene.scene3d.children) if (!keep.has(c) && !c.isLight) hide(c);
    this.world = new T.Group(); this.world.scale.setScalar(U); scene.scene3d.add(this.world);
    this.flat = new T.Scene(); this.flat.add(new T.HemisphereLight(0xffffff, 0xb0b0b0, 1.0 * scene.LK), this.sun = new T.DirectionalLight(0xffffff, 0.7 * scene.LK)); this.sun.position.set(-250, 1000, 750); // (the game's own lamp for the dice)
    this.flatCam = new T.OrthographicCamera(-426.667, 426.667, 240, -240, 100, 10000); this.flatCam.position.set(0, 1850, 1000); this.flatCam.lookAt(0, 100, 0);
    this.things = []; const own = new Set();
    const inMap = new Set(); scene.board.island.traverse((o) => { if (/^m001_/.test(o.name)) inMap.add(o.name); });
    this.loops = o ? [] : [['m001_08', scene.board.birds], ['m001_09', scene.board.watasy]].map(([m, move]) => ({ move, t: data.things.find((t) => t.m === m) })).filter((l) => l.move);   // (the birds and the swimmer in the pool)
    for (const t of data.things) {
      if (o && !o.use.test(t.m)) continue;
      if (inMap.has(t.m) && !t.c && !/m001_36|m001_43|m001_41/.test(t.m) && !(o && o.use.test(t.m))) continue;                    // (part of the island already)
      const as = o && /^op001_dice0([123])$/.exec(t.m), m = makeModel(T, as ? 'op001_dice00' : t.m); if (!m) continue;
      if (/^op001_dice2/.test(t.m)) this.faceDie(m, (data.sides || []).find((q) => q.on[0] <= t.on[0][0] && q.on[1] >= t.on[0][1]));
      if (/^op001_dice0/.test(t.m)) diceLook(T, m, (n) => rawTexture(T, n, /[^b]a$/.test(n) ? [2, 2] : [1, 1]), as && as[1].padStart(2, '0'));
      const lava = t.m === 'm001_10' && data.ground ? gameWater(T, m.root, data.ground) : null;
      if (t.m === 'm001_78') m.root.traverse((o) => { const k = o.isMesh && /^ms_mat10(\d)$/.exec(o.material.name), N = k && VOLCANO[+k[1]]; if (N) o.material = new T.MeshBasicMaterial({ name: o.material.name, map: this.onRock(scene.tileTex(N.type, N.label || LABELS[N.type] || '', false)) }); });   // (our own pictures on the spaces)
      if (t.m === 'm001_41') { const tex = scene.tileTex('minus4', '-4', true).clone(); tex.center.set(0.5, 0.5); tex.rotation = Math.PI; tex.flipY = false; tex.needsUpdate = true; for (const o of m.meshes) { o.material = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }); o.renderOrder = 1; } }   // (an eruption's -4 spaces: our picture, coming up as recorded)
      if (t.color) for (const o of m.meshes) if (o.material.name === 'jump_mat1') { o.material = o.material.clone(); o.material.color.set(`rgb(${t.color})`); }
      own.add(t.m); m.root.matrixAutoUpdate = false; (t.flat ? this.flat : this.world).add(m.root);
      this.things.push({ ...t, model: m, mats: f32(t.m12), lava });
    }
    if (o) { for (const c of scene.scene3d.children) if (c !== this.world && c !== scene.camera) c.traverse((q) => { if (own.has(q.name)) hide(q); }); }
    else scene.board.island.traverse((o) => { if (own.has(o.name) || (o.isMesh && o.parent && own.has(o.parent.name))) hide(o); });
    const land = data.ground && !scene.look;            // (in a game the island already looks as it should: gameLook.js)
    this.ground = land ? gameGround(T, scene.board.island, data.ground) : null; this.water = land ? gameWater(T, scene.board.island, data.ground) : null;
    this.fx = data.fx ? new FxDraw(T, data.fx) : null; if (this.fx) { scene.scene3d.add(this.fx.near); this.flat.add(this.fx.flat); }
    this.crowd = data.crowd && data.crowd.length && !(o && o.flat) ? new Crowd(scene, data.crowd) : null;
    this.clouds = []; if (data.clouds && !scene.look) scene.board.sky.traverse((o) => { if (!o.isMesh || !/^mr001m010/.test(o.material.name)) return; const was = o.material, m = o.material = was.clone(); m.map = m.map.clone(); m.map.needsUpdate = true; m.map.matrixAutoUpdate = false; this.clouds.push({ o, was, map: m.map, order: o.renderOrder }); if (/_2/.test(was.name)) o.renderOrder = 55; /* (the lower layer of clouds is laid over everything below it) */ });
    this.panels5 = []; if (data.panel && (!o || o.panel)) scene.board.island.traverse((o) => { const k = o.isMesh && /^mr001m086_([2-5])$/.exec(o.material.name || ''); if (k && !this.panels5.some((p) => p.o === o)) { const was = o.material, m = o.material = was.clone(); m.transparent = true; m.polygonOffset = true; m.polygonOffsetFactor = -1; this.panels5.push({ o, was, vis: o.visible, k: k[1] }); } });
    // spaces crossed out: a grey frame and a bar over the space's picture, our drawing, as strong as recorded
    this.crosses = []; for (const [track, idx, from, a, full, to] of data.crossed || []) {
      let m0 = null; const tr = o && o.crossAt ? o.crossAt[0] : track, ix = o && o.crossAt ? o.crossAt[1] : idx;
      if (tr === 'island' || o) { const t = scene.tiles[tr][ix]; m0 = t && scene.board.spaceMeshes[tr].get(t.id); } else for (const t of this.things) if (t.m === 'm001_78') t.model.root.traverse((q) => { if (q.isMesh && q.material.name === `ms_mat10${idx}`) m0 = q; });
      if (!m0) continue;
      const m = new T.Mesh(m0.geometry, m0.material.clone()); m.name = 'cross'; Object.assign(m.material, { map: this.crossTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }); m.material.needsUpdate = true; m.renderOrder = 0.5; m.visible = false; m0.add(m); this.crosses.push({ m, o: m0, from, a, full, to });
    }
    this.miis = scene.look ? { dispose() {} } : gameMiis(T, this.who.map((w) => w.pawn));
    this.canvas = document.createElement('canvas'); this.canvas.width = 1280; this.canvas.height = 720; this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:' + (o ? 4 : 6); app.ui.appendChild(this.canvas);
    this.fovWas = [scene.camera.fov, scene.camera.near, scene.camera.far, scene.scene3d.fog.near, scene.scene3d.fog.far, scene.scene3d.fog.color.getHex()];
    this.sunWas = scene.sun.position.clone(); if (!scene.look) scene.sun.position.set(-250, 1000, 750); // (the game's first lamp, scene s001_00: the shadows measured in four places of the recording fall exactly along it)
    this.skyWas = scene.board.sky.scale.x; if (!scene.look) scene.board.sky.scale.setScalar(scene.board.scale);            // (the sky at the game's own size)
    scene.camera.fov = 50; scene.camera.near = 0.112; scene.camera.far = 6000; scene.camera.updateProjectionMatrix();
    scene.scene3d.fog.near = 80; scene.scene3d.fog.far = 960; scene.scene3d.fog.color.set(0x96cdff);   // (the game's own haze)
  }

  dispose() {
    for (const t of this.rocks || []) t.dispose(); for (const x of this.crosses) { x.o.remove(x.m); x.m.material.dispose(); } if (this.crossT) this.crossT.dispose();
    this.clearWay(null);
    const s = this.s; s.camera.up.set(0, 1, 0); s.board.sky.traverse((q) => { if (q.name === 'm001_42') q.visible = !!(s.look && s.look.angry); if (q.name === 'm001_05') q.visible = !(s.look && s.look.angry); }); s.board.sky.scale.setScalar(this.skyWas); this.miis.dispose(); for (const p of this.panels5) { p.o.material.dispose(); p.o.material = p.was; p.o.visible = p.vis; p.o.renderOrder = 0; } s.board.island.visible = true; for (const { move } of this.loops) move.show(true); s.sun.position.copy(this.sunWas); for (const o of this.hidden) o.visible = true; s.scene3d.remove(this.world); if (this.fx) { s.scene3d.remove(this.fx.near); this.fx.dispose(); } if (this.crowd) this.crowd.dispose(); if (this.ground) this.ground.dispose(); if (this.water) this.water.dispose(); for (const c of this.clouds) { c.map.dispose(); c.o.material.dispose(); c.o.material = c.was; c.o.renderOrder = c.order; } for (const t of this.things) t.model.dispose(); this.canvas.remove();
    for (const w of this.who) { if (w.head0) { w.pawn.head.position.copy(w.head0.p); w.pawn.head.quaternion.identity(); w.pawn.head.scale.copy(w.head0.s); } w.pawn.group.visible = true; w.pawn.group.matrixAutoUpdate = true; w.pawn.group.rotation.order = 'XYZ'; if (w.pawn.fx) w.pawn.fx = null; }
    [s.camera.fov, s.camera.near, s.camera.far, s.scene3d.fog.near, s.scene3d.fog.far] = this.fovWas; s.scene3d.fog.color.setHex(this.fovWas[5]); s.camera.updateProjectionMatrix();
  }

  /** One cut's last picture, for the frames on which the game lets it fade away over the next shot. */
  before(k) {
    this.shots ||= {}; if (this.shots[k]) return this.shots[k];
    const r = this.s.renderer, c = document.createElement('canvas'); this.pose(k); this.s.lightMiis(); this.render(r);
    c.width = r.domElement.width; c.height = r.domElement.height; c.getContext('2d').drawImage(r.domElement, 0, 0); return (this.shots[k] = c);
  }
  /** Show frame i of the recording. */
  /** (`j`: a moment later or earlier for the dice and all that is written on the picture: the vine swings on while the die flies.) */
  show(i, j = null) {
    this.flatAt = j == null ? null : Math.max(0, Math.min(this.n - 1, Math.floor(j))); const whole = Math.max(0, Math.min(this.n - 1, i)); i = Math.floor(whole + 1e-6); this.on = this.cutAfter(i) ? 0 : Math.max(0, whole - i); this.onFlat = j == null ? this.on : Math.max(0, Math.min(1, j - this.flatAt)); const x = this.d.mix[i], old = x && this.before(x[0]);
    this.pose(i, this.on < 0.01 ? 0 : this.on);
    // (what is written changes from one recorded frame to the next, not in between: on a fast screen it need not be drawn again)
    const f = this.flatAt ?? i, o = this.o, live = !o || o.read || o.cards, as = o && `${o.rolled}|${o.left}|${o.total}|${o.landed}`; if (!live && this.drawn === f && this.drawnAs === as) return; this.drawn = f; this.drawnAs = live ? null : as; this.drawOver(f, old, x && x[1]);
  }
  /** The next frame is another shot (or there is none): nothing lies between the two. */
  cutAfter(i) {
    if (i >= this.n - 1) return true; const c = this.cam, o = i * 9; for (let k = 0; k < 3; k++) if (Math.abs(c[o + 9 + k] - c[o + k]) > 250) return true; return false;
  }
  /** Frame `i`, or a little on from it (`on`, 0 to 1: a screen does not show its pictures exactly when the game did): between it and the next one. */
  pose(i, on = 0) {
    if (this.flatAt == null) this.onFlat = on; const mid = (a, o, k, len, n = 12) => { const M = this.midM ||= new Float32Array(12); let far = false; for (let q = 0; q < n; q++) { M[q] = a[o + q] + (a[k + q] - a[o + q]) * on; if (n === 12 && (q & 3) === 3 && Math.abs(a[k + q] - a[o + q]) > len) far = true; } return far ? null : M; };
    const clip = (c, d) => c.map((q, j) => { const e = d && d.length === c.length && d[j][0] === q[0] && d[j][1] >= q[1] && d[j][1] - q[1] < 6 ? d[j] : null; return e && on ? [q[0], q[1] + (e[1] - q[1]) * on, q[2] + (e[2] - q[2]) * on] : q; });
    const s = this.s, T = this.T; this.i = i; const o_ = this.o, X = o_ && o_.at ? o_.at(i) : null;          // (a moment set down somewhere else: Miis, camera and things together)
    if (o_) { this.world.matrixAutoUpdate = false; this.world.matrix.makeScale(U, U, U); if (X) this.world.matrix.premultiply(X); this.world.matrixWorldNeedsUpdate = true; }
    for (const w of this.who) {
      if (w.hold && i < w.hold) continue;                                                      // (a runner further on: still standing there, until the others come past)
      const g = w.pawn.group, a = w.m, o = i * 12; if (o_ && o_.flat) { w.pose(clip(w.w.c[i], w.w.c[i + 1]).map((c) => [this.d.clips[c[0]], this.stay ? this.onward(this.d.clips[c[0]], c[1], w) : c[1], c[2]])); this.look(w, i, on); this.face(w.pawn, w.w.face[i]); continue; }
      g.visible = true; const M = on && mid(a, o, o + 12, 250), e = M || a, v = M ? 0 : o;
      this.m4.set(e[v] * U, e[v + 1] * U, e[v + 2] * U, e[v + 3] * U, e[v + 4] * U, e[v + 5] * U, e[v + 6] * U, e[v + 7] * U, e[v + 8] * U, e[v + 9] * U, e[v + 10] * U, e[v + 11] * U, 0, 0, 0, 1);
      if (X) this.m4.premultiply(X);
      this.m4.decompose(this.p, this.q, this.z); g.position.copy(this.p); g.quaternion.copy(this.q); g.scale.copy(this.z).multiplyScalar(WP_NECK / MII_NECK);
      Object.assign(w.pawn, { x: this.p.x, y: this.p.y, z: this.p.z });
      w.pose(clip(w.w.c[i], w.w.c[i + 1]).map((c) => [this.d.clips[c[0]], this.stay && this.flatAt == null ? this.onward(this.d.clips[c[0]], c[1], w) : c[1], c[2]])); this.look(w, i, on);
      this.face(w.pawn, w.w.face[i]); g.visible = !(w.w.away || []).some(([a, b]) => i >= a && i < b);          // (off the picture, or not where the island is)
    }
    const here = i, along = on; for (const t of this.things) {
      const i = t.flat && this.flatAt != null ? this.flatAt : here, more = t.flat ? this.onFlat : along; let on = false, last_ = false, k = 0, last = -1; for (const [a, b] of t.on) { if (i >= a && i < b) { on = true; last_ = i === b - 1; k += i - a; break; } if (i >= b) last = k + b - a - 1; else break; k += b - a; }
      // (off the picture the game leaves a piece out; a hole of a few frames is only a moment that could not be read)
      t.model.root.visible = on || (last >= 0 && i - t.on.filter(([, b]) => b <= i).at(-1)[1] < 4 && i < t.on.at(-1)[1]);
      if (!on) k = Math.max(0, last);
      let a = t.mats, o = a.length > 12 ? k * 12 : 0; const go = on && !last_ && more > 0.01 ? more : 0, kc = go && t.c && k + 1 < t.c.length && t.c[k + 1][0] === t.c[k][0] && t.c[k + 1][1] >= t.c[k][1] && t.c[k + 1][1] - t.c[k][1] < 6 ? t.c[k][1] + (t.c[k + 1][1] - t.c[k][1]) * go : t.c && t.c[k][1];
      if (go && a.length > 12 && o + 24 <= a.length && Math.abs(a[o + 15] - a[o + 3]) + Math.abs(a[o + 19] - a[o + 7]) + Math.abs(a[o + 23] - a[o + 11]) < 400) { const M = this.midT ||= new Float32Array(12); this.between(a, o, go, M); a = M; o = 0; }
      t.model.root.matrix.set(a[o], a[o + 1], a[o + 2], a[o + 3], a[o + 4], a[o + 5], a[o + 6], a[o + 7], a[o + 8], a[o + 9], a[o + 10], a[o + 11], 0, 0, 0, 1); t.model.root.matrixWorldNeedsUpdate = true;
      if (t.c) t.model.pose(t.c[k][0], kc); else t.model.pose(null, 0); if (t.lava && t.c) t.lava.at(kc);
      this.dieAt(t, i);
      const R = this.d.rig; if (R && R.m === t.m && i >= R.on[0] && i < R.on[1]) { const r = this.rig ||= f32(R.m12), w = R.bones.length * 12, at = (i - R.on[0]) * w; if (more > 0.01 && i + 1 < R.on[1]) { const M = this.midR ||= new Float32Array(w); for (let q = 0; q < w; q++) M[q] = r[at + q] + (r[at + w + q] - r[at + q]) * more; t.model.bend(R.bones, M, 0); } else t.model.bend(R.bones, r, at); }   // (bones the game moved itself)
    }
    if (o_ && o_.flat) { if (this.fx) this.fx.show(i, s.camera, this.flatCam, U); return; }                      // (only the dice, over the board as it is)
    let c = this.cam, o = i * 9; const v = s.camera, fov = this.d.fov ? this.d.fov[i] + (on && i + 1 < this.n ? (this.d.fov[i + 1] - this.d.fov[i]) * on : 0) : 50; this.eye(X, i);
    if (on) { // (which way it looks, not how far: that number jumps about in the recording)
      const M = this.midC ||= new Float32Array(9), far = (k) => Math.hypot(c[k + 3] - c[k], c[k + 4] - c[k + 1], c[k + 5] - c[k + 2]) || 1, A = far(o), B = far(o + 9); for (let k = 0; k < 9; k++) M[k] = c[o + k] + (c[o + 9 + k] - c[o + k]) * on;
      for (let k = 0; k < 3; k++) M[3 + k] = M[k] + A * ((c[o + 3 + k] - c[o + k]) / A * (1 - on) + (c[o + 12 + k] - c[o + 9 + k]) / B * on); c = M; o = 0;
    } if (v.fov !== fov) { v.fov = fov; v.updateProjectionMatrix(); } v.up.set(c[o + 6], c[o + 7], c[o + 8]); v.position.set(c[o] * U, c[o + 1] * U, c[o + 2] * U); const aim = this.p.set(c[o + 3] * U, c[o + 4] * U, c[o + 5] * U); if (X) { v.position.applyMatrix4(X); aim.applyMatrix4(X); v.up.transformDirection(X); } this.aim = { x: aim.x, y: aim.y, z: aim.z }; v.lookAt(aim); v.updateMatrixWorld();
    for (const t of this.things) if (!t.flat) t.model.face(v);
    if (X || this.shot) this.clearWay(X ? i : null);
    if (this.d.rays) for (const t of this.things) for (const m of t.model.meshes || []) if (m.material.name === 'mr001m059' && m.material.userData.strength) m.material.userData.strength.value = this.d.rays[i] / 255;   // (the light rays swell and fade)
    if (o_) { const at_ = o_.inside(i) ? 'volcano' : 'island'; if (s.ambience !== at_) s.setAmbience(at_); } else { const inside = this.things.some((t) => t.m === 'm001_10' && t.model.root.visible); s.board.island.visible = !inside; setLamps(inside ? 'volcano' : 'island'); if (inside) s.sun.position.set(-375, 874, -308); else s.sun.position.set(-250, 1000, 750); }   // (inside the volcano the island is not there)
    for (const x of this.crosses) { const on = i >= x.from && i < x.to; x.m.visible = on; if (on) x.m.material.opacity = i >= x.full ? 1 : (x.a + (255 - x.a) * (i - x.from) / Math.max(1, x.full - x.from)) / 255; }
    for (const { move, t } of this.loops) { let at = null, k = 0; for (const [a, b] of t ? t.on : []) { if (i >= a - 3 && i < b) { at = t.c[Math.min(t.c.length - 1, k + Math.max(0, i - a))][1]; break; } k += b - a; } move.show(at !== null); if (at !== null) move.at(at); }
    { const T5 = this.d.things.find((t) => t.m === 'm001_42'), red = !!T5 && T5.on.some(([a, b]) => i >= a - 3 && i < b), grey = !o_ || o_.sky ? red : !!s.look.angry; s.board.sky.traverse((q) => { if (q.name === 'm001_42') q.visible = grey; if (q.name === 'm001_05') q.visible = !grey; }); }      // (the sky while the volcano has erupted)
    { const R = o_ && o_.read, at = this.d.fx && this.d.fx.at, n = 90; let f = i; if (R && this.fx && at[i + 1] > at[i] && i > n) f = i - n + Math.floor(R.waited) % n;       // (sparkles go on while a text box waits)
      if (this.fx) this.fx.show(f, this.eyeAt, this.flatCam, U, this.flatAt ?? i); }
    if (this.crowd) this.crowd.show(i, on);
    const at = (L) => (L.filter(([f]) => f <= i).at(-1) || L[0])[1];
    if (this.d.panel) { const v = at(this.d.panel); for (const p of this.panels5) { const a = (v[p.k] || 0) / 255; p.o.visible = a > 0; p.o.material.opacity = a; p.o.renderOrder = a < 1 ? 1 + p.k / 10 : 0; } }     // (the number by the spike statue: the old one fades into the new)
    if (this.d.lava) for (const t of this.things) if (t.m === 'm001_41') for (const m of t.model.meshes) m.material.opacity = at(this.d.lava) / 255;
    if (!o_ || o_.sky) { s.scene3d.fog.color.set(this.d.haze ? at(this.d.haze) : 0x96cdff); this.tint = this.d.tint ? at(this.d.tint) : 0; }
    if (this.d.smoke) { const w = this.d.smoke.filter(([f]) => f <= i).at(-1) || this.d.smoke[0]; for (const t of this.things) if (t.m === 'm001_43') for (const m of t.model.meshes) m.material.map.offset.y = (w[1] + (i + on - w[0]) / 450) % 1; }   // (the volcano's smoke rises)
    if (this.water) { const w = (this.d.sea || []).filter(([f]) => f <= i).at(-1) || (this.d.sea || [])[0] || [0, 0]; this.water.at(w[1] + i + on - w[0]); }
    if (this.clouds.length) this.turnClouds(i + on);
    void T;
  }

  /** The die that picks a player: on each side the Mii the recording has there, on their colour. */
  /** Waiting (for a roll, for the next thing to happen): the animation goes on by itself, round and round if it is one that does. */
  onward(name, f, w) {
    const c = miiClips()[name]; let more = this.stay;
    if (this.stood) { // (it stood still for a text box: what goes round and round goes on from where it was by then, until something else begins)
      const R = this.o && this.o.read;
      if (w.late !== name) { if (!R) { w.late = null; return f; } w.late = name; w.lateBy = R.base; } more -= w.lateBy;
    }
    f += more; return c && c.loop ? ((f % c.n) + c.n) % c.n : this.stood && c ? Math.max(0, Math.min(c.n, f)) : f; }
  /** A die: while it waits it spins on the way it was spinning; and it comes to rest on what was rolled here, not what was rolled there. */
  dieAt(t, i) {
    if (!t.flat || !/dice/.test(t.m) || !this.o) return; const T = this.T, M = t.model.root.matrix, D = (this.dieTmp ||= { a: new T.Matrix4(), q: new T.Quaternion(), p: new T.Vector3(), s: new T.Vector3(), v: new T.Vector3(), b: new T.Quaternion() });
    t.throws ||= this.throwsOf(t); const th = t.throws.find((q) => i >= q.from && i < q.to); if (!th || !t.model.root.visible) return;
    if (this.spin && i > th.from && i < th.up) { // (as far round as it turns in one frame, once for every frame waited)
      const a = t.mats, k = (i - th.from) + th.k0, read = (o, q) => { D.a.set(a[o], a[o + 1], a[o + 2], 0, a[o + 4], a[o + 5], a[o + 6], 0, a[o + 8], a[o + 9], a[o + 10], 0, 0, 0, 0, 1); D.a.decompose(D.p, q, D.s); };
      read((k - 1) * 12, D.b); read(k * 12, D.q); const one = D.b.invert().multiply(D.q); if (one.w < 0) one.set(-one.x, -one.y, -one.z, -one.w); const ang = 2 * Math.acos(Math.min(1, one.w)), l = Math.hypot(one.x, one.y, one.z);
      if (l > 1e-5) { D.q.setFromAxisAngle(D.v.set(one.x / l, one.y / l, one.z / l), ang * this.spin); M.multiply(D.a.makeRotationFromQuaternion(D.q)); }
    }
    const want = this.o.die && /dice0/.test(t.m) ? this.o.die(th.x, th.n) : null; if (want) M.multiply(D.a.makeRotationFromQuaternion(turnTo(T, want, th.v)));
    const red = this.o.die && t.m === 'op001_dice21' ? this.o.die(th.x, th.n) : null, R = red && turnRed(T, red, th.v, D.a); if (R) M.multiply(R);
    t.model.root.matrixWorldNeedsUpdate = true;
  }
  /** Each throw of a die in the turn: from when to when, when it leaves its place, on which side it lies, what came up. */
  throwsOf(t) {
    const F = t.on.flatMap(([a, b]) => Array.from({ length: b - a }, (_, k) => a + k)), a = t.mats, R = []; let s = 0;
    for (let k = 1; k <= F.length; k++) {
      if (k < F.length && F[k] - F[k - 1] <= 15) continue; const e = (k - 1) * 12, away = [0, 0.8682, 0.4961];               // (the way to the eye)
      const c = [0, 1, 2].map((j) => a[e + j] * away[0] + a[e + 4 + j] * away[1] + a[e + 8 + j] * away[2]), j = c.map(Math.abs).indexOf(Math.max(...c.map(Math.abs)));
      let up = s; while (up < k && a[up * 12 + 7] <= a[s * 12 + 7] + 1) up++;
      R.push({ from: F[s], to: F[k - 1] + 1, k0: s, up: F[Math.min(up, k - 1)], n: R.length, x: Math.abs(a[s * 12 + 3]) < 20 ? 0 : Math.sign(a[s * 12 + 3]), v: FACES.findIndex(([q, g]) => q === j && g === Math.sign(c[j])) + 1 }); s = k;
    }
    return R;
  }
  faceDie(m, d) {
    if (!d) return; const T = this.T;
    for (const o of m.meshes) {
      const k = /mr001m220b(\d)/.exec(o.material.name); if (!k) continue; const slot = this.o ? (this.map(d.who[k[1] - 1]) ?? this.o.others[(k[1] - 1) % this.o.others.length]) : d.who[k[1] - 1], c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128;
      g.fillStyle = PLAYER_COLORS[slot].hex; g.fillRect(0, 0, 128, 128); const f = this.faceOf(slot); if (f) g.drawImage(f, 10, 10, 108, 108);
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.flipY = false; o.material = o.material.clone(); o.material.map = t;
    }
  }
  /** The clouds: two layers of one picture, both turning slowly about its middle (a straight line between the angles read here and there). */
  turnClouds(i) {
    const K = this.d.clouds; if (K.length < 2) return; let k = 0; while (k < K.length - 2 && K[k + 1][0] <= i) k++;
    const a = (K[k][1] + (K[k + 1][1] - K[k][1]) * (i - K[k][0]) / (K[k + 1][0] - K[k][0])) * Math.PI / 180, c = Math.cos(a), n = Math.sin(a);
    for (const { map } of this.clouds) map.matrix.set(c, -n, 0.5 - 0.5 * (c - n), n, c, 0.5 - 0.5 * (n + c), 0, 0, 1);
  }

  /** A shot set down on another space than its own can lead right through a statue or a rock that did not stand in its way there: whatever is
   *  in the way at some time is left out for as long as the shot lasts (it does not come and go). */
  clearWay(i) {
    const T = this.T; if (i != null && this.shot && i >= this.shot[0] && i < this.shot[1]) return;
    for (const o of this.gone || []) o.visible = true; this.gone = []; this.shot = null; if (i == null) return;
    const L = this.s.stage ? (this.s.stage.nearList ||= []) : []; if (!L.length) { // (every piece of the island small enough to stand in the way, and the room it takes; a statue is one piece)
      const boxes = new Map(), size = new T.Vector3(), whole = new Set(Object.values(this.s.statues || {}).map((q) => q && (q.root || q.group || (q.isObject3D ? q : null))).filter(Boolean));
      const not = new Set([this.world, this.s.camera, this.s.board.sky, this.s.diceGroup, ...Object.values(this.s.pawns).map((q) => q.group)]);
      for (const c of this.s.scene3d.children) if (!not.has(c) && !(this.fx && c === this.fx.near)) c.traverse((o) => { if (!o.isMesh || !o.geometry || !o.geometry.attributes.position || /^space_/.test(o.name)) return; let p = o, k = o; while (p) { if (whole.has(p) || /^m001_3[01]$/.test(p.name)) k = p; p = p.parent; } const b = new T.Box3().setFromObject(o); if (boxes.has(k)) boxes.get(k).union(b); else boxes.set(k, b); });
      for (const [o, box] of boxes) { box.getSize(size); if (Math.max(size.x, size.y, size.z) < 16) L.push({ o, box, wide: box.clone().expandByScalar(1.5) }); }
    }
    let f = i, g = i; while (f > 0 && !this.cutAfter(f - 1)) f--; while (!this.cutAfter(g)) g++; this.shot = [f, g + 1];
    const c = this.cam, eye = new T.Vector3(), aim = new T.Vector3(), ray = new T.Ray(), hit = new T.Vector3(), out = new Set();
    for (let k = f; k <= g; k += 3) {
      const X = this.o.at(k); if (!X) continue; const o = k * 9; eye.set(c[o] * U, c[o + 1] * U, c[o + 2] * U).applyMatrix4(X); aim.set(c[o + 3] * U, c[o + 4] * U, c[o + 5] * U).applyMatrix4(X); const far = eye.distanceTo(aim); ray.origin.copy(eye); ray.direction.copy(aim).sub(eye).normalize();
      for (const n of L) if (!out.has(n.o) && (n.wide.containsPoint(eye) || (ray.intersectBox(n.box, hit) && hit.distanceTo(eye) < far * 0.6))) out.add(n.o);
    }
    for (const o of out) if (o.visible) { o.visible = false; this.gone.push(o); }
  }
  /** The camera of frame `i` itself: the effects' squares are measured from it, so that is where they lie. */
  eye(X, i) {
    const T = this.T, c = this.cam, o = i * 9, E = this.eyeAt ||= new T.Object3D(); E.isCamera = true; E.up.set(c[o + 6], c[o + 7], c[o + 8]); E.position.set(c[o] * U, c[o + 1] * U, c[o + 2] * U); const aim = (this.eyeTo ||= new T.Vector3()).set(c[o + 3] * U, c[o + 4] * U, c[o + 5] * U);
    if (X) { E.position.applyMatrix4(X); aim.applyMatrix4(X); E.up.transformDirection(X); } E.lookAt(aim); E.updateMatrixWorld(true);
  }
  /** A piece between two frames: its place along the way, its turn the short way round (the dice spin fast). */
  between(a, o, u, out) {
    const T = this.T, D = (this.btw ||= { a: new T.Matrix4(), p: new T.Vector3(), q: new T.Quaternion(), s: new T.Vector3(), p2: new T.Vector3(), q2: new T.Quaternion(), s2: new T.Vector3() }), get = (o, p, q, s) => D.a.set(a[o], a[o + 1], a[o + 2], a[o + 3], a[o + 4], a[o + 5], a[o + 6], a[o + 7], a[o + 8], a[o + 9], a[o + 10], a[o + 11], 0, 0, 0, 1).decompose(p, q, s);
    get(o, D.p, D.q, D.s); get(o + 12, D.p2, D.q2, D.s2); D.a.compose(D.p.lerp(D.p2, u), D.q.slerp(D.q2, u), D.s.lerp(D.s2, u)); const e = D.a.elements; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[r * 4 + c] = e[c * 4 + r];
  }
  /** Where the head is turned to on top of the animation (at the camera, at whoever's turn it is): about the head's own bone, as recorded. */
  look(w, i, on = 0) {
    const h = w.pawn.head; if (!h) return; const T = this.T;
    if (!w.head0) w.head0 = { p: h.position.clone(), s: h.scale.clone(), hook: h.parent, a: w.w.look ? f32(w.w.look) : null, ax: new T.Vector3(), q: new T.Quaternion(), R: new T.Matrix4(), M: new T.Matrix4(), L: new T.Matrix4() };
    const o = w.head0, L = (k) => (o.a ? o.a[i * 3 + k] + (on && i + 1 < this.n ? (o.a[i * 3 + 3 + k] - o.a[i * 3 + k]) * on : 0) : 0), x = L(0), y = L(1), z = L(2), ang = Math.hypot(x, y, z);
    h.position.copy(o.p); h.quaternion.identity(); h.scale.copy(o.s); if (ang < 0.005) return;
    o.q.setFromAxisAngle(o.ax.set(x / ang, y / ang, z / ang), ang); o.R.makeRotationFromQuaternion(o.q);
    if (o.hook.name === 'head') o.M.identity(); else { o.hook.updateMatrix(); o.M.copy(o.hook.matrix); }     // (from the hook the head hangs on to its bone)
    o.L.compose(o.p, h.quaternion, o.s); o.L.premultiply(o.M).premultiply(o.R).premultiply(o.M.clone().invert()); o.L.decompose(h.position, h.quaternion, h.scale);
  }

  face(p, n) { const cm = p.fflHead && p.fflHead.userData && p.fflHead.userData.charModel; if (!cm || (p.face || 0) === n) return; try { cm.setExpression(n); p.face = n; } catch (e) { /* a head without that face */ } }

  render(renderer) {
    const s = this.s;
    for (const w of this.who) { const g = w.pawn.group; g.updateMatrixWorld(true); if (g.userData.badge) g.userData.badge.visible = false; if (g.userData.shadow) { s.placeShadow(w.pawn, g.userData.shadow, false); if (g.userData.caster) g.userData.caster.material.opacity = 0.445; if (!g.visible) g.userData.shadow.visible = false; } } // (as dark as in the recording: 0.555 of the grass)
    renderer.autoClear = true; this.scenePass(renderer); renderer.autoClear = false;
    const tint = this.o && !this.o.sky ? s.ambience !== 'volcano' && s.look.tint : this.tint;
    if (tint) { // (one colour over the island)
      const T = s.T; this.wash ||= (() => { const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { c: { value: new T.Vector4() } }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform vec4 c; void main() { gl_FragColor = c; }', transparent: true, depthTest: false, depthWrite: false })); m.frustumCulled = false; const q = new T.Scene(); q.add(m); q.m = m; return q; })();
      const [r, g, b, a] = tint; this.wash.m.material.uniforms.c.value.set(r / 255, g / 255, b / 255, a); renderer.render(this.wash, s.camera);
    } renderer.clearDepth(); renderer.render(this.flat, this.flatCam); if (this.crowd && this.crowd.on) { renderer.clearDepth(); renderer.render(this.crowd.scene, this.crowd.cam); } renderer.autoClear = true;
  }

  /** The island and everybody on it. A player who stands in the way is see-through: he is drawn last, then the picture without him is laid over again, half strong. */
  scenePass(renderer) {
    const s = this.s, T = this.T, i = Math.floor(this.i), G = this.who.filter((w) => w.pawn.group.visible && (w.w.ghost || []).some(([a, b]) => i >= a && i < b));
    if (!G.length) return renderer.render(s.scene3d, s.camera);
    const much = (this.d.seen.filter(([f]) => f <= i).at(-1) || [0, 0.5])[1], size = renderer.getDrawingBufferSize(new T.Vector2()), parts = [];
    for (const w of G) w.pawn.group.traverse((o) => { if (o.isMesh && !o.userData.shadowTwin) { parts.push(o); o.layers.set(5); } });
    s.scene3d.traverse((o) => { if (o.isLight) o.layers.enable(5); });
    renderer.render(s.scene3d, s.camera);
    if (!this.aside || this.aside.image.width !== size.x || this.aside.image.height !== size.y) {
      if (this.aside) this.aside.dispose(); this.aside = new T.FramebufferTexture(size.x, size.y);
      this.over ||= (() => { const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { pic: { value: null }, much: { value: 0.5 } }, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D pic; uniform float much; varying vec2 v; void main() { gl_FragColor = vec4(texture2D(pic, v).rgb, much); }', transparent: true, depthTest: false, depthWrite: false })); m.frustumCulled = false; const q = new T.Scene(); q.add(m); q.m = m; return q; })();
      this.over.m.material.uniforms.pic.value = this.aside;
    }
    if (+T.REVISION >= 165) renderer.copyFramebufferToTexture(this.aside); else renderer.copyFramebufferToTexture(new T.Vector2(), this.aside);
    renderer.autoClear = false; const back = s.scene3d.background; s.scene3d.background = null; s.camera.layers.set(5); renderer.render(s.scene3d, s.camera); s.camera.layers.set(0); s.scene3d.background = back;
    this.over.m.material.uniforms.much.value = 1 - much; renderer.render(this.over, s.camera);
    for (const o of parts) o.layers.set(0);
  }

  /** A title goes away by itself, 99 frames after it came, whether or not the text box under it has been read. */
  titleAt(i) {
    const T = this.d.ui.title; let a = i; const K = this.titled ||= Object.keys(T).map(Number).sort((p, q) => p - q); a = K.filter((k, j) => k <= i && (!j || k - K[j - 1] > 4)).at(-1); if (a == null) return null;
    const h = (this.o.holds || [])[0], age = i - a + (h && h[0] >= a ? this.stay : 0); if (age < 0 || age >= 99) return null; const t = T[a + Math.min(Math.floor(age), 20)] || T[i]; return t && [...t.slice(0, 4), age > 81 ? 255 * (99 - age) / 18 : t[4], t[5]];
  }

  /** The text boxes and what a button does: where and when the game shows them, how strong, how its little sign beats; our words, our drawing. */
  boxes(g, i, font, whose) {
    const u = this.d.ui, X = (x) => x * 2, Y = (y) => y * 1.5, runs = (L, gap) => { const K = Object.keys(L || {}).map(Number).sort((a, b) => a - b), R = []; for (const k of K) if (R.length && k - R.at(-1)[1] <= gap) R.at(-1)[1] = k; else R.push([k, k]); return R; };
    this.said ||= runs(u.box, 6); this.asked ||= runs(Object.fromEntries(Object.entries(u.prompt || {}).filter(([, L]) => L.some((q) => q[5] === 0))), 40);
    const c = PLAYER_COLORS[whose(i)].hex, at = (L, k) => L.findIndex(([a, b]) => k >= a && k <= b), near = (L) => (L && (L[i] || L[i - 1] || L[i - 2])) || null, round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
    this.lines ||= [...this.said.map(([a]) => a), ...(this.d.next || [])].sort((a, b) => a - b);   // (when each sentence comes: with its box, or in the one already there)
    const b = at(this.said, i) >= 0 && near(u.box), page = this.lines.filter((a) => a <= i).length - 1, R = this.o && this.o.read, own = this.o && this.o.words, W = own ? own[page] : [this.d.say[page]], words = W && W[W.length < 2 ? 0 : R ? Math.min(W.length - 1, R.k) : (this.o.holds || []).some((h) => h[3] === page && h[1] <= i) ? W.length - 1 : 0];
    if (b && words) {
      const x = X(b[0]), y = Y(b[1]), w = X(b[2]) - x, h = Y(b[3]) - y; g.save(); g.globalAlpha = b[4] / 255;
      g.shadowColor = 'rgba(10,30,60,0.45)'; g.shadowBlur = 14; g.shadowOffsetY = 5; g.fillStyle = 'rgba(224,226,230,0.95)'; round(x, y, w, h, 34); g.fill(); g.shadowColor = 'transparent'; g.lineWidth = 6; g.strokeStyle = '#a3a8b0'; round(x + 3, y + 3, w - 6, h - 6, 31); g.stroke();
      const lines = words.replace(/\{me\}/g, this.s.nameOf(whose(i))).replace(/\{([0-3])\}/g, (_, k) => this.s.nameOf(this.map(k) ?? +k)).split('\n'), size = 38, step = 50; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `800 ${size}px ${font}`;
      const wide = Math.max(...lines.map((l) => g.measureText(l.replace(/\*/g, '')).width)), k = Math.min(1, (w - 90) / wide); g.font = `800 ${size * k}px ${font}`;
      lines.forEach((l, j) => { let tx = x + 45; const ty = y + h / 2 + (j - (lines.length - 1) / 2) * step * k; l.split('*').forEach((part, q) => { g.fillStyle = q % 2 ? '#d6336c' : '#23364d'; g.fillText(part, tx, ty); tx += g.measureText(part).width; }); });
      g.restore();
      const o = R ? [509.8, 399, 536.8, 435, 255] : u.ok && u.ok[i]; if (o) { const cx = X(o[0] + o[2]) / 2, cy = Y(o[1] + o[3]) / 2, r = (X(o[2]) - X(o[0])) * (R ? 0.62 + (R.mine ? 0.05 * Math.sin(R.waited / 7) : 0) : 0.5); g.save(); g.globalAlpha = o[4] / 255; g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx - r * 0.32, cy - r * 0.5); g.lineTo(cx + r * 0.55, cy); g.lineTo(cx - r * 0.32, cy + r * 0.5); g.fill(); g.restore(); }
    }
    const p = ((near(u.prompt) || []).find((q) => q[5] === 0)); if (p) { if (p.length < 7) p.push(p[0] - 5.2, p[1] + 2, p[0] + 126.8, p[1] + 34);
      const x = X(p[6]), y = Y(p[7]), w = X(p[8]) - x, h = Y(p[9]) - y, cy = y + h / 2, r = h * 0.62; g.save(); g.globalAlpha = p[4] / 255; g.fillStyle = 'rgba(18,34,56,0.72)'; round(x, y, w, h, h / 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x + r * 0.6, cy, r, 0, 7); g.fill(); g.fillStyle = c; g.beginPath(); g.arc(x + r * 0.6, cy, r * 0.72, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = `800 ${h * 0.72}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.d.ask[at(this.asked, i)] || 'Roll', x + r * 0.6 + (w - r * 0.6) / 2 + r * 0.3, cy + h * 0.04); g.restore();
    }
  }

  /** The minigame to come: its name on a pale band, the cards to pick from (whose, which place they are in), the two who meet. */
  cards(g, i, font, only = false) {
    const u = this.d.ui, X = (x) => x * 2, Y = (y) => y * 1.5, near = (L) => (L && (L[i] || L[i - 1] || L[i - 2])) || null, mid = (r) => [X(r[0] + r[2]) / 2, Y(r[1] + r[3]) / 2];
    const band = near(u.band); if (band) { const G = g.createLinearGradient(0, Y(180), 0, Y(300)); for (const [q, a] of [[0, 0], [0.5, 0.8 * band[4] / 255], [1, 0]]) G.addColorStop(q, `rgba(255,255,255,${a})`); g.fillStyle = G; g.fillRect(0, Y(180), 1280, Y(120)); }
    const line = (s, x, y, h, fill, edge, a) => { g.save(); g.globalAlpha = a / 255; g.font = `900 ${h}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = h * 0.22; g.strokeStyle = edge; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y); g.restore(); };
    const big = near(u.big); if (big) { const [x, y] = mid(big), h = Y(big[3] - big[1]); line(big[5] === 2 ? '1 vs 1' : big[5] === 3 ? '1 vs Rest' : 'Who goes first?', x, y - h * 0.16, h * 0.52, '#e8408f', '#fff', big[4]); if (big[5] < 4) line('MINIGAME', x, y + h * 0.27, h * 0.25, '#e8408f', '#fff', big[4]); }
    const live = this.o && this.o.cards && this.o.cards(), C = live || (!only && near(u.card)) || [], pick = C.length === 2 && C[0][5] === C[1][5]; for (const c of C) {        // (two of one colour: the crates or the barrels)
      const x = X(c[0]), y = Y(c[1]), w = X(c[2]) - x, h = Y(c[3]) - y, own = live ? c[5] : c[5] >= 0 ? this.map(c[5]) ?? c[5] : -1, col = pick ? '#ff7fb6' : own >= 0 ? PLAYER_COLORS[own].hex : '#8a8f96', G = g.createLinearGradient(0, y, 0, y + h); g.save(); g.globalAlpha = c[4] / 255; G.addColorStop(0, '#fff'); G.addColorStop(0.25, col); G.addColorStop(1, col);
      g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 10; g.shadowOffsetY = 4; g.fillStyle = col; g.beginPath(); g.roundRect(x, y, w, h, w * 0.17); g.fill(); g.shadowColor = 'transparent'; g.globalAlpha *= 0.55; g.fillStyle = G; g.beginPath(); g.roundRect(x + 5, y + 5, w - 10, h - 10, w * 0.14); g.fill(); g.globalAlpha = c[4] / 255; g.lineWidth = 5; g.strokeStyle = '#fff'; g.beginPath(); g.roundRect(x + 2, y + 2, w - 4, h - 4, w * 0.16); g.stroke();
      if (pick) { this.floater(g, x + w / 2, y + h / 2, w * 0.27, c === C[1]); g.restore(); continue; }
      const place = live ? c[6] && [0, 0, 0, 0, 255, c[6]] : (near(u.place) || []).find((q) => q[0] > c[0] && q[2] < c[2]), f = own >= 0 && this.faceOf(own), k = w * (place ? 0.6 : 0.72); if (f) g.drawImage(f, x + (w - k) / 2, y + h * (place ? 0.12 : 0.5) - (place ? 0 : k / 2), k, k);
      if (c[5] < 0) { line('?', x + w / 2, y + h * 0.42, h * 0.55, '#fff', 'rgba(0,0,0,0.25)', c[4]); line('Random', x + w / 2, y + h * 0.83, h * 0.15, '#fff', 'rgba(0,0,0,0.45)', c[4]); }
      if (place) line(['1st', '2nd', '3rd'][place[5] - 1] || `${place[5]}th`, x + w / 2, y + h * 0.83, h * 0.19, '#fff', 'rgba(0,0,0,0.5)', place[4]);
      g.restore();
    }
    const vs = near(u.vs); if (vs) { const [x, y] = mid(vs); line('VS', x, y, Y(vs[3] - vs[1]) * 0.8, '#f0762a', '#fff', vs[4]); }
  }

  /** A little crate or barrel, ours. */
  floater(g, x, y, r, barrel) {
    g.lineJoin = 'round'; g.lineWidth = r * 0.12; g.strokeStyle = '#4a2f17';
    if (barrel) {
      const G = g.createLinearGradient(x - r, 0, x + r, 0); G.addColorStop(0, '#6d4526'); G.addColorStop(0.45, '#c08a54'); G.addColorStop(1, '#6d4526'); g.fillStyle = G;
      g.beginPath(); g.moveTo(x - r * 0.7, y - r); g.quadraticCurveTo(x - r * 1.15, y, x - r * 0.7, y + r); g.quadraticCurveTo(x, y + r * 1.25, x + r * 0.7, y + r); g.quadraticCurveTo(x + r * 1.15, y, x + r * 0.7, y - r); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(x, y - r, r * 0.7, r * 0.22, 0, 0, 7); g.fillStyle = '#a87442'; g.fill(); g.stroke(); for (const q of [-0.45, 0.45]) { g.beginPath(); g.moveTo(x - r * 0.9, y + r * q); g.quadraticCurveTo(x, y + r * (q + 0.25), x + r * 0.9, y + r * q); g.stroke(); }
    } else {
      const side = (c, L) => { g.fillStyle = c; g.beginPath(); L.forEach(([a, b], k) => (k ? g.lineTo(x + a * r, y + b * r) : g.moveTo(x + a * r, y + b * r))); g.closePath(); g.fill(); g.stroke(); };
      side('#f0cf82', [[0, -1.05], [1, -0.6], [0, -0.15], [-1, -0.6]]); side('#d9ab55', [[-1, -0.6], [0, -0.15], [0, 1.05], [-1, 0.55]]); side('#b98435', [[1, -0.6], [0, -0.15], [0, 1.05], [1, 0.55]]); g.beginPath(); g.moveTo(x - r, y - r * 0.6); g.lineTo(x, y + r * 1.05); g.moveTo(x + r, y - r * 0.6); g.lineTo(x, y + r * 1.05); g.stroke();
    }
  }

  /** A tick, or a cross: the game draws the cross from its top left corner, the tick from further down. */
  crossSign(i) { const u = this.d.ui.sign; let a = i; while (u[a - 1] || u[a - 2]) a -= u[a - 1] ? 1 : 2; return (this.signFrom = a, u[a][1] < 180); }
  /** The cross: one stroke, then the other fourteen frames later, both growing as the game's first one does. */
  drawCross(g, i, S) {
    const u = this.d.ui.sign, a = this.signFrom, grown = (k) => { const q = k < a ? null : u[k] || u[k - 1] || S; return q ? Math.min(1, Math.max(0, (Math.min(q[3], 321.7) - 210.4) / 111)) : 0; }, one = grown(i), two = grown(i - 16);
    g.save(); g.globalAlpha = S[4] / 255; g.lineCap = 'round'; const A = [[553, 273], [730, 450]], B = [[730, 273], [553, 450]];
    for (const [w, c] of [[62, '#fff'], [44, '#d90d0d']]) for (const [[p, q], k] of [[A, one], [B, two]]) if (k > 0) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(...p); g.lineTo(p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k); g.stroke(); }
    g.restore();
  }

  /** What is written on the picture: the game's places, sizes, times and see-through; our lettering. (640 x 480 there, 1280 x 720 here.) */
  drawOver(i, old = null, howMuch = 0) {
    const g = this.canvas.getContext('2d'), X = (x) => x * 2, Y = (y) => y * 1.5, u = this.d.ui, font = '"M PLUS Rounded 1c","Arial Rounded MT Bold","Trebuchet MS",sans-serif'; g.clearRect(0, 0, 1280, 720); if (old) { g.globalAlpha = howMuch; g.drawImage(old, 0, 0, 1280, 720); g.globalAlpha = 1; }
    const black = this.d.black && this.d.black[i], hud = !this.o || this.o.hud; 
    const text = (s, x0, y0, x1, y1, a, edge, fill = '#fff', size = 1) => { const h = (Y(y1) - Y(y0)) * size; g.save(); g.globalAlpha = a / 255; g.font = `900 ${h}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.translate((X(x0) + X(x1)) / 2, (Y(y0) + Y(y1)) / 2 + h * 0.05); g.lineWidth = h * 0.24; g.strokeStyle = edge; g.strokeText(s, 0, 0); g.fillStyle = fill; g.fillText(s, 0, 0); g.restore(); };
    if (hud && (u.left[i] || u.order[i] || u.map[i])) this.panels(g, { left: u.left[i], order: u.order[i], map: u.map[i] }, i, font);
    const whose = (at) => (this.o ? this.o.me : (this.d.turnOf.filter(([f]) => f <= at).at(-1) || [0, 0])[1]);
    const nm = (hud || this.o.title) && u.name[i]; if (nm) { const slot = this.o ? this.o.me : nm[5] ?? whose(i), y = Y(nm[1]), h = Y(nm[3]) - y, w = X(nm[2]) - X(nm[0]), G = g.createLinearGradient(X(nm[0]), 0, X(nm[2]), 0), c = PLAYER_COLORS[slot].hex; G.addColorStop(0, c + '00'); G.addColorStop(0.2, c); G.addColorStop(0.8, c); G.addColorStop(1, c + '00'); g.fillStyle = G; g.fillRect(X(nm[0]), y, w, h); if (h > 40) { g.fillStyle = '#fff'; g.font = `800 ${h * 0.6}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.s.nameOf ? this.s.nameOf(slot) : `Player ${slot + 1}`, 640, y + h / 2); } }
    if (!this.o || !this.o.noCards) this.cards(g, i, font); else this.cards(g, i, font, true); this.boxes(g, i, font, whose);
    const strip = this.o && this.o.title && u.strip && u.strip[i]; if (strip) this.playOrder(g, strip, (this.s.s.board && this.s.s.board.order) || []);
    let t = u.title[i]; if (this.stood && this.o) t = this.titleAt(i);
    if (t && TITLES[t[5]]) text(TITLES[t[5]], ...t.slice(0, 5), t[5] === '1217f961' || t[5] === '79da5c04' ? '#c9402b' : t[5] === '0e24a320' ? '#c98a00' : '#2b63c9', '#fff', 0.62);
    const N = u.num[i]; if (N && N.length > 1 && this.o && this.o.join && this.o.join(i)) { const v = this.o.num(null, 0, 2, i); if (v != null) text(String(v), Math.min(...N.map((r) => r[0])), N[0][1], Math.max(...N.map((r) => r[2])), N[0][3], N[0][4], '#2b63c9'); }
    else if (N) N.forEach((r, k) => { const v = this.o && this.o.num ? this.o.num(r[5], k, N.length, i) : r[5]; if (v != null) text(String(v), ...r.slice(0, 5), r[6] === 2 ? '#2f9a3c' : r[6] === 8 ? '#d23434' : '#2b63c9'); });
    // the tick: ours, uncovered as far as the game had drawn its own
    const S = u.sign[i]; if (S && this.crossSign(i)) this.drawCross(g, i, S);
    else if (S) { g.save(); g.beginPath(); g.rect(X(S[0]) - 4, Y(S[1]) - 4, X(S[2]) - X(S[0]) + 8, Y(S[3]) - Y(S[1]) + 8); g.clip(); g.globalAlpha = S[4] / 255; g.lineCap = g.lineJoin = 'round'; for (const [w, c] of [[52, '#fff'], [34, '#26b832']]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); [[566, 356], [628, 414], [768, 280]].forEach((q, j) => (j ? g.lineTo(...q) : g.moveTo(...q))); g.stroke(); } g.restore(); }
    if (black) { g.fillStyle = `rgba(${black[1]},${black[2]},${black[3]},${black[0]})`; g.fillRect(0, 0, 1280, 720); }
  }

  /** The order of play in the middle of the picture, before the first turn: the game's place and size, opening from a line; our drawing. */
  playOrder(g, r, order) {
    const k = (r[3] - r[1]) / 128, n = order.length; if (k < 0.01 || !n) return; const x0 = r[0] * 2, w = (r[2] - r[0]) * 2, h = 192; g.save(); g.translate(0, 180 * 1.5); g.scale(1, k); g.globalAlpha = r[4] / 255;
    g.fillStyle = 'rgba(30,30,34,0.45)'; g.beginPath(); g.roundRect(x0 + 8, -h / 2 + 8, w - 16, h - 16, h / 2); g.fill(); g.lineWidth = 9; g.strokeStyle = '#f2f4f6'; g.stroke();
    const step = (w - 70) / n, R = Math.min(56, step * 0.42);
    order.forEach((slot, j) => { const x = x0 + 35 + step * (j + 0.5), f = this.faceOf(slot); g.fillStyle = PLAYER_COLORS[slot].hex; g.beginPath(); g.arc(x, 0, R, 0, 7); g.fill(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); if (f) g.drawImage(f, x - R * 0.85, -R * 0.85, R * 1.7, R * 1.7); if (j) { g.fillStyle = '#fff'; g.beginPath(); const a = x - step / 2; g.moveTo(a - 4, -8); g.lineTo(a + 5, 0); g.lineTo(a - 4, 8); g.fill(); } });
    g.restore();
  }
  /** Round the edge: spaces left, whose turn, the map. The game's places, sizes and moments (each opens from a line and closes to one); our drawing. */
  panels(g, P, i, font) {
    const X = (x) => x * 2, Y = (y) => y * 1.5, open = (r, full, draw) => { const k = (r[3] - r[1]) / full; if (k < 0.01) return; g.save(); g.translate(0, Y(63.2)); g.scale(1, k); draw(); g.restore(); };
    if (P.left) open(P.left, 54.4, () => {
      const c = P.left[5] ? ['rgba(60,60,60,0.5)', 'rgba(60,60,60,0.5)', '#7d6a62'] : PANEL[(this.d.turnOf.filter(([f]) => f <= i).at(-1) || [0, 0])[1]], G = g.createLinearGradient(0, 0, X(204), 0); G.addColorStop(0, c[0]); G.addColorStop(0.55, c[1]); G.addColorStop(1, P.left[5] ? 'rgba(60,60,60,0)' : c[1] + '00');
      g.fillStyle = G; g.fillRect(0, Y(-20), X(204), Y(40)); g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(0, Y(-20), X(160), 3); g.fillRect(0, Y(20) - 3, X(160), 3);
      const n = (this.d.left.filter(([f]) => f <= i).at(-1) || [0, ''])[1], w = (s, x, h, wide) => { g.font = `900 ${h}px ${font}`; g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = h * 0.24; g.strokeStyle = '#fff'; g.strokeText(s, X(x), h * 0.05, wide); g.fillStyle = c[2]; g.fillText(s, X(x), h * 0.05, wide); };
      w('Left', 80, 38, 84); w(String(n), 131, 74, 100);
    });
    if (P.order) open(P.order, 64, () => {
      const r = Y(26), pill = () => { g.beginPath(); g.roundRect(X(463), -r, X(140), 2 * r, r); };
      g.fillStyle = 'rgba(30,30,34,0.45)'; pill(); g.fill(); g.lineWidth = 6; g.strokeStyle = '#f2f4f6'; g.stroke();
      const now = this.d.turnOf.filter(([f]) => f <= i).at(-1)[1], at = [486.2, 517.7, 549.25, 580.7];
      (this.d.orders.filter(([f]) => f <= i).at(-1) || this.d.orders[0])[1].forEach((slot, k) => { const on = slot === now, c = PLAYER_COLORS[slot].hex, R = on ? 31.5 : 21; g.fillStyle = c; g.beginPath(); g.ellipse(X(at[k]), 0, R, R, 0, 0, 7); g.fill(); if (!on) { g.fillStyle = 'rgba(0,0,0,0.5)'; g.fill(); } else { const f = this.faceOf(slot); if (f) g.drawImage(f, X(at[k]) - 25, -25, 50, 50); } });
      g.fillStyle = '#fff'; for (const x of [502, 533.5, 565]) { g.beginPath(); g.moveTo(X(x) - 3, -6); g.lineTo(X(x) + 4, 0); g.lineTo(X(x) - 3, 6); g.fill(); }
    });
    if (P.map) this.map(g, P.map);
  }
  crossTex() {
    if (this.crossT) return this.crossT; const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.strokeStyle = '#77777a'; g.lineJoin = 'round';
    g.beginPath(); g.roundRect(6, 6, 244, 244, 46); g.clip(); g.lineWidth = 60; g.beginPath(); g.roundRect(6, 6, 244, 244, 46); g.stroke(); g.lineWidth = 34; g.beginPath(); g.moveTo(236, 20); g.lineTo(20, 236); g.stroke();
    const t = this.crossT = new this.T.CanvasTexture(c); t.flipY = false; t.colorSpace = this.T.SRGBColorSpace; return t;
  }
  /** A space's picture with rock behind its round corners (in the volcano nothing lies under a space). */
  onRock(t) {
    const c = document.createElement('canvas'), i = t.image; if (!i) return t; c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.fillStyle = '#5b4640'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0);
    const k = t.clone(); k.image = c; k.source = new this.T.Source(c); k.needsUpdate = true; (this.rocks ||= []).push(k); return k;
  }
  faceOf(slot) { return (this.s.miiFaceImg || {})[slot]; }
  map(g, r) {
    const geo = this.s.mapShape('island'), k = X2(r) / 360; g.save(); g.globalAlpha = r[4] / 255; g.translate(r[0] * 2, r[1] * 1.5); g.scale(k, (r[3] - r[1]) * 1.5 / 360); g.translate(19.6, 19.4); g.scale(0.831, 0.831); g.lineJoin = g.lineCap = 'round';
    for (const [w, c] of [[13, 'rgba(255,255,255,0.75)']]) { g.beginPath(); geo.line.forEach((q, j) => (j ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); }
    g.restore(); g.save();
    const w = X2(r) / 360, h = (r[3] - r[1]) * 1.5 / 360;
    for (const [x, y, slot] of this.d.ui.marks[this.i] || []) { // (which dots are there, as recorded; each on our line, unless the game shows it somewhere else)
      const q = geo.to(this.s.pawns[slot]), a = [r[0] * 2 + (q.x * 0.831 + 19.6) * w, r[1] * 1.5 + (q.y * 0.831 + 19.4) * h], on = Math.hypot(a[0] - x * 2, a[1] - y * 1.5) < 30 ? a : [x * 2, y * 1.5];
      g.fillStyle = PLAYER_COLORS[slot].hex; g.beginPath(); g.arc(...on, 11, 0, 7); g.fill();
    }
    g.restore();
  }
}
const X2 = (r) => (r[2] - r[0]) * 2;
