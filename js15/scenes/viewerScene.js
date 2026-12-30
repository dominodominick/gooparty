// Island viewer: the board exactly as the game draws it (same scene, same props, same tiles), with no game running.
// Drag to turn, scroll to zoom, right-drag (or shift-drag) to slide. Buttons jump to each place and play the set pieces.
import { app } from '../app.js';
import { BoardScene } from '../board/boardScene.js';
import { FILMS } from '../board/filmIndex.js';
import { rootTravels } from '../world/clipTable.js';
import { ISLAND } from '../game/boardData.js';
import { ms, stepFrames, LAND } from '../game/boardGame.js';
import { stopOfSpace, VOLCANO_OFFSET, terrainHeight } from '../game/boardLayout.js';
import { makeFigure, fitFFLHead } from '../world/miiPawn.js';
import { shadeLikeFace } from '../world/wpMii.js';
import { WP_MII } from '../world/wpMiiData.js';
import { ALL_CLIPS } from '../world/wpMiiAllClips.js';
import { LOADERS, SHARED } from '../world/wpClipLoaders.js';

/**
 * The gallery's dropdown: every board, mode and minigame of Wii Party with the clips its program module loads, the list
 * every module shares, and the clips no module names. { value, label, group, clips } ('all': every clip).
 */
export function galleryFilters(allNames = []) {
  const named = new Set(SHARED); for (const L of LOADERS) for (const c of L.clips) named.add(c);
  const out = [{ value: 'all', label: `All animations${allNames.length ? ` (${allNames.length})` : ''}`, group: null, clips: null }];
  const groups = [['board', 'Boards and modes'], ['minigame', 'Minigames'], ['other', 'Menus and screens']];
  for (const [g, title] of groups) {
    const ls = LOADERS.filter((L) => L.group === g).sort((a, b) => (a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1));
    for (const L of ls) out.push({ value: L.id, label: `${L.name} (${L.id}) · ${L.clips.length || 'none named'}`, group: title, clips: L.clips });
  }
  out.push({ value: 'shared', label: `In every module's shared code (${SHARED.length})`, group: 'Other lists', clips: SHARED });
  const never = allNames.filter((n) => !named.has(n));
  out.push({ value: 'unnamed', label: `Not named by any module${allNames.length ? ` (${never.length})` : ''}`, group: 'Other lists', clips: never, unnamed: true });
  return out;
}
/** Which boards, modes and minigames load a clip: their names. */
export function clipLoadedBy(name) {
  return LOADERS.filter((L) => L.clips.includes(name)).map((L) => L.name);
}

// The rest of Wii Party's Mii clips (other boards' and the minigames': pm002 and up), loaded when the gallery opens:
// mii/clips/more-clips.json, made by tools/extract_wp_mii.py --more (too big to go in the page).
let moreClips = null;
export function loadMoreClips() {
  if (!moreClips) moreClips = typeof fetch !== 'function' ? Promise.resolve(null)
    : fetch(`${MII_BASE}clips/more-clips.json`).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.clips) || null).catch(() => null);
  return moreClips;
}
/**
 * Wii Party's Mii faces: the seven its scripts name (Emo.Normal ... Emo.OpenMouth, in mr011.rel and mr083.rel), in the
 * order of the Wii's own Mii faces, which is FFL's 0-6. `uses`: what the game's one surviving script
 * (scripts/mr011/player.cnut) sets each one with: setEmo(Emo.X) beside the motion it plays.
 */
export const FACES = [
  { n: 0, name: 'Normal', uses: 'Idling: pm000_01 and the other idle clips.' },
  { n: 1, name: 'Smile', uses: 'The fist pump ("guts"): pm000_07.' },
  { n: 2, name: 'Anger', uses: 'The fighting pose: pm011_06, pm011_12. Also half the time with pm001_07 (frustrated).' },
  { n: 3, name: 'Sorrow', uses: 'Hanging their head: pm011_13, pm011_14, pm000_08, pm000_15. Also half the time with pm001_07.' },
  { n: 4, name: 'Surprise', uses: 'Startled ("bikkuri"): pm001_03, pm011_08.' },
  { n: 5, name: 'Blink', uses: 'Eyes shut. Named, but the script never sets it.' },
  { n: 6, name: 'Open mouth', uses: 'Named, but the script never sets it.' },
];

/** The gallery's order: Board Game Island's own clips (pm001) first, then the shared ones (pm000), then the rest. */
export function galleryOrder(names) {
  const g = (n) => (n.startsWith('pm001') ? 0 : n.startsWith('pm000') ? 1 : 2);
  return [...names].sort((a, b) => g(a) - g(b) || (a < b ? -1 : a > b ? 1 : 0));
}
import { makeShadowCaster } from '../world/miiShadow.js';
import { parseMii } from '../world/miic.js';
import { PAWN_SCALE } from '../world/miis.js';
import { loadMiiRenderer, MII_BASE } from '../world/miiHead.js';

/** Which of the game's moments plays each clip (from WP_MII.source: the game's name -> Wii Party's clip). */
export function clipUses(source = WP_MII.source || {}) {
  const used = {};
  for (const [k, v] of Object.entries(source)) (used[v] ||= []).push(k);
  return used;
}

const stopOf = (type) => ISLAND.findIndex((n) => n.type === type);

export class ViewerScene extends BoardScene {
  enter() {
    super.enter();
    if (this.broken) return;
    this.viewer = true;
    for (const p of Object.values(this.pawns)) p.group.visible = false;
    this.orbit = { tx: 0, ty: 20, tz: 0, yaw: 0.35, pitch: 0.62, dist: 230 };
    this.demo = [];
    this.buildViewerUi();
    this.bindOrbit();
    // a link can open straight at a place: #spike-statue, #rope-bridge ...
    const want = (typeof window !== 'undefined' && window.__VIEW_AT) || ((typeof location !== 'undefined' && location.hash) || '').slice(1), slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const hit = want && this.places().find(([label]) => slug(label) === want);
    if (hit) this.lookAt(hit[1]);
    // ... or open the animation gallery: #animation-gallery, #animation-gallery-pm001_10
    if (want && want.startsWith('animation-gallery')) this.wantGallery = want.slice('animation-gallery-'.length) || true; // (opened once the board is in)
    // ... or play one of the set pieces over and over: #play-tornado-back-5, #play-red-statue-throw ...
    this.loopDemo = want && want.startsWith('play-') ? want.slice(5) : null; this.loopWait = 4;
  }

  exit() {
    if (this.gallery) this.closeGallery(true);
    for (const [t, f] of this.orbitHandlers || []) removeEventListener(t, f, true);
    super.exit();
  }

  // ---------------------------------------------------------------- what to look at
  places() {
    const P = this.pos.island, S = (id) => P[stopOfSpace(id)], V = this.pos.volcano;
    const at = (p, dist = 30, pitch = 0.5, yaw = null) => ({ p, dist, pitch, yaw });
    return [
      ['Whole island', { p: { x: 0, y: 20, z: 0 }, dist: 230, pitch: 0.62 }],
      ['Start', at(P[0], 26, 0.45)],
      ['Vine', at(P[stopOf('vine')], 34, 0.42)],
      ['Rope bridge', at(S(15), 30, 0.5)],
      ['Dragon wall', at(P[stopOf('dragon')], 26, 0.4)],
      ['Blue statues', at(S(27), 30, 0.55)],
      ['Volcano space', at(S(33), 24, 0.6)],
      ['Crates & barrels', at(P[stopOf('crates')], 30, 0.62)],
      ['Red statue', at(S(42), 28, 0.55)],
      ['Volcano or not', at(P[stopOf('volcanoOrNot')], 24, 0.5)],
      ['UFO space', at(P[stopOf('ufo')], 26, 0.5)],
      ['Spike ball', at(P[stopOf('spike')], 30, 0.42)],
      ['Spike statue', { p: { x: -1400 * 0.016, y: 2300 * 0.016, z: 0 }, dist: 13, pitch: 0.22, yaw: Math.atan2(-561, 392), exact: true }], // straight at its open mouth, from the path
      ['Summit gate', at(P[stopOf('final')], 34, 0.45)],
      ['Inside the volcano', { p: { x: V[4].x, y: V[4].y, z: V[4].z }, dist: 60, pitch: 0.7 }],
    ];
  }

  lookAt(v) {
    const o = this.orbit;
    o.tx = v.p.x; o.ty = v.p.y + 1.5; o.tz = v.p.z; o.dist = v.dist; o.pitch = v.pitch;
    if (v.yaw != null) o.yaw = v.yaw;
    else { // look at it from the side the path comes from, a little off to one side
      const i = this.pos.island.findIndex((q) => q === v.p);
      const d = i >= 0 ? this.pos.island[i].dir : null;
      if (d) o.yaw = Math.atan2(-d.x, -d.z) + 0.5;
    }
    if (o.tx > VOLCANO_OFFSET.x / 2 || v.exact) return;
    // turn round (and if need be tilt up) until nothing of the island is between the camera and the spot
    const blocked = (yaw, pitch) => {
      const cp = Math.cos(pitch), cx = o.tx + Math.sin(yaw) * cp * o.dist, cy = o.ty + Math.sin(pitch) * o.dist, cz = o.tz + Math.cos(yaw) * cp * o.dist;
      let worst = -Infinity;
      for (let k = 1; k <= 12; k++) { const f = k / 12; worst = Math.max(worst, terrainHeight(o.tx + (cx - o.tx) * f, o.tz + (cz - o.tz) * f) + 0.5 - (o.ty + (cy - o.ty) * f)); }
      return worst;
    };
    let best = null;
    for (const dp of [0, 0.15, 0.3, 0.45, 0.6]) for (let k = 0; k < 24; k++) {
      const yaw = o.yaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12), pitch = Math.min(1.45, o.pitch + dp), b = blocked(yaw, pitch);
      if (!best || b < best.b) best = { yaw, pitch, b };
      if (b <= 0) { o.yaw = yaw; o.pitch = pitch; return; }
    }
    o.yaw = best.yaw; o.pitch = best.pitch;
  }

  /** Every recorded moment of the game, by itself: [label, play]. Each plays on the space it was recorded on. */
  demos() {
    const stop = (idx, across) => ({ track: 'island', idx, ...(across ? { across: true } : {}) }), V = (idx) => ({ track: 'volcano', idx });
    const L = [];
    const film = (label, name, start, end, opts = {}) => L.push([label, () => this.run([{ t: 'film', name, slot: 0, from: 0, to: FILMS[name].n, dur: ms(FILMS[name].n), cast: opts.cast ? [1] : [], starts: { 0: start, ...(opts.cast ? { 1: opts.cast[0] } : {}) }, ends: { 0: end || start, ...(opts.cast ? { 1: opts.cast[1] } : {}) }, text: opts.text || '', ...(opts.erupts ? { erupts: true } : {}) }])]);
    L.push(['Run round the start', () => { const path = [1, 2, 3, 4, 5, 6].map((i) => stop(i)); let at = stop(0); const steps = path.map((q) => { const n = stepFrames(at, q); at = q; return n; }); this.run([{ t: 'move', slot: 0, start: stop(0), path, steps, dur: ms(steps.reduce((x, y) => x + y, 0) + LAND) }]); }]);
    L.push(['Rope bridge', () => { const path = [17, 18].map((i) => stop(i)); let at = stop(16); const steps = path.map((q) => { const n = stepFrames(at, q); at = q; return n; }); this.run([{ t: 'move', slot: 0, start: stop(16), path, steps, dur: ms(steps.reduce((x, y) => x + y, 0) + LAND) }]); }]);
    for (let n = 1; n <= 6; n++) film(`Vine: a ${n}`, `vine.${n}`, stop(7), stop(7 + n));
    film('Spring +4', 'spring.12', stop(12), stop(16)); film('Spring +5', 'spring.1', stop(1), stop(6)); film('Spring +6', 'spring.10', stop(10), stop(16)); film('Spring -4', 'spring.22', stop(22), stop(18));
    film('Dragon wall breaks', 'dragon.smash', stop(24), stop(24)); film('Dragon fireball', 'dragon.fire', stop(24), stop(23));
    film('Blue statue', 'statue.28', stop(28), stop(47)); film('Red statue', 'statue.45', stop(45), stop(26));
    film('Pterodactyl', 'dino.good.33', stop(33), stop(44)); film('T-Rex', 'dino.bad.33', stop(33), stop(23));
    film('Tornado', 'tornado.36.5', stop(36), stop(36), { cast: [stop(35), stop(30)] }); film('UFO', 'ufo.16', stop(16), stop(23), { cast: [stop(23), stop(16)] });
    film('Skull', 'skull.29', stop(29), V(0)); film('Out of the volcano', 'inside.exit', V(8), stop(29)); film('! in the volcano', 'inside.shout', V(4), stop(29));
    film('Volcano erupts', 'eruption.35', stop(35), stop(35), { erupts: true }); film('Meteor -4', 'lava.35', stop(35), stop(31));
    film('Crates: across', 'crates.made', stop(42), stop(42, true)); for (const k of [1, 2, 3]) film(`Crates: crate ${k} breaks`, `crates.break${k}`, stop(42), stop(42, true));
    film('Barrels: across', 'barrels.made', stop(42), stop(42, true)); for (const k of [1, 2, 3]) film(`Barrels: barrel ${k} breaks`, `barrels.break${k}`, stop(42), stop(42, true));
    film('Volcano or not: dodged', 'volcano.dodge', stop(49), stop(49)); film('Volcano or not: fell in', 'volcano.fall', stop(49), V(0));
    film('Spike ball: past it', 'spike.pass', stop(61), stop(61)); film('Spike ball: chased', 'spike.chase', stop(61), stop(49, true), { cast: [stop(59), stop(49, true)] }); film('Spike ball shatters', 'spike.shatter', stop(68), stop(68));
    film('1 vs 1', 'duel.pick', stop(39), stop(39)); film('1 vs Rest: won', 'rest.win', stop(27), stop(37));
    film('Gate: not a 6', 'final.miss', stop(78), stop(78)); film('Gate opens: the win', 'final.win', stop(78), stop(79));
    return L;
  }

  /** Play some events by themselves. */
  run(events) {
    if (!this.readyAll) return;
    const p = this.pawns[0], q = events[0]; for (const o of Object.values(this.pawns)) o.group.visible = false;
    const at = q.start || q.starts[0]; Object.assign(p, { track: at.track, idx: at.idx, across: !!at.across, spot: 0 }); this.settle(p); p.group.visible = true;
    if (q.cast && q.cast.length) { const o = this.pawns[1], a = q.starts[1]; Object.assign(o, { track: a.track, idx: a.idx, across: !!a.across, spot: 0 }); this.settle(o); o.group.visible = true; }
    this.gone.clear(); if (this.eruptionCount) this.setEruption(0); this.applyGone(); this.camAt(p); this.queue.push(...events); this.idle = false; this.watching = true;
  }

  // never follow the host: nothing is running
  onTurn() {}
  syncIdle() { this.idle = true; }

  tickAnim(dt) {
    if (this.wantGallery && this.board && this.pawns && this.pawns[0]) { const c = this.wantGallery; this.wantGallery = null; this.openGallery(c === true ? null : c); }
    if (this.gallery) { this.stepGallery(dt); return; }
    if (this.loopDemo && !this.anim && !this.queue.length && this.readyAll && (this.loopWait -= dt) <= 0) {
      const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), all = this.demos();
      const d = this.loopDemo === 'all' ? all[(this.loopIdx = ((this.loopIdx ?? -1) + 1) % all.length)] : all.find(([n]) => slug(n) === this.loopDemo); // ('all': each in turn)
      if (d) { d[1](); this.loopTag ||= app.ui.appendChild(Object.assign(document.createElement('div'), { style: 'position:absolute;left:8px;top:8px;z-index:99;background:#000a;color:#fff;font:bold 18px sans-serif;padding:6px 12px;border-radius:8px' })); this.loopTag.textContent = d[0]; } else this.loopDemo = null;
      this.loopWait = 1.5;
    }
    super.tickAnim(dt * (this.slow || 1));
  }
  hideHud() {}

  // ---------------------------------------------------------------- camera
  applyView() {
    const o = this.orbit;
    if (this.anim && this.view && !this.freeCam && !this.gallery) { // a moment plays with the game's own camera; it stays where that ends
      super.applyView(); const v = this.view, ox = v.cave ? VOLCANO_OFFSET.x : 0, K = 0.016;
      o.tx = v.tgt[0] * K + ox; o.ty = v.tgt[1] * K; o.tz = v.tgt[2] * K; const dx = (v.eye[0] - v.tgt[0]) * K, dy = (v.eye[1] - v.tgt[1]) * K, dz = (v.eye[2] - v.tgt[2]) * K; o.dist = Math.hypot(dx, dy, dz); o.yaw = Math.atan2(dx, dz); o.pitch = Math.asin(dy / (o.dist || 1)); return;
    }
    if (!this.gallery) this.setAmbience(o.tx > VOLCANO_OFFSET.x / 2 ? 'volcano' : 'island');
    const cp = Math.cos(o.pitch); this.camera.up.set(0, 1, 0);
    this.camera.position.set(o.tx + Math.sin(o.yaw) * cp * o.dist, o.ty + Math.sin(o.pitch) * o.dist, o.tz + Math.cos(o.yaw) * cp * o.dist); this.camera.lookAt(o.tx, o.ty, o.tz); this.camera.updateMatrixWorld();
  }

  bindOrbit() {
    let drag = null;
    const onUi = (e) => e.target.closest && e.target.closest('.viewer-panel');
    const down = (e) => { if (onUi(e)) return; drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; };
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, o = this.orbit; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) { const k = o.dist * 0.0016, cx = Math.cos(o.yaw), sx = Math.sin(o.yaw); o.tx += (-dx * cx - dy * sx) * k; o.tz += (dx * sx - dy * cx) * k; }
      else { o.yaw -= dx * 0.006; o.pitch = Math.max(0.05, Math.min(1.5, o.pitch + dy * 0.005)); }
    };
    const up = () => { drag = null; };
    const wheel = (e) => { if (onUi(e)) return; e.preventDefault(); this.orbit.dist = Math.max(4, Math.min(600, this.orbit.dist * Math.exp(e.deltaY * 0.0012))); };
    this.orbitHandlers = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['wheel', wheel]];
    for (const [t, f] of this.orbitHandlers) addEventListener(t, f, t === 'wheel' ? { capture: true, passive: false } : true);
  }

  buildViewerUi() {
    const panel = document.createElement('div');
    panel.className = 'viewer-panel';
    panel.style.cssText = 'position:absolute;right:12px;top:12px;bottom:12px;width:200px;overflow:auto;background:rgba(16,32,48,.86);color:#fff;border-radius:14px;padding:10px;font:13px sans-serif;pointer-events:auto;display:flex;flex-direction:column;gap:5px';
    const btn = (label, fn, bg = '#2a5a86') => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = `background:${bg};color:#fff;border:0;border-radius:8px;padding:6px 8px;text-align:left;font:13px sans-serif;cursor:pointer`; b.onclick = fn; panel.appendChild(b); return b; };
    const head = (t) => { const h = document.createElement('div'); h.textContent = t; h.style.cssText = 'font-weight:bold;margin-top:6px;opacity:.8'; panel.appendChild(h); };
    head('Go to');
    for (const [label, v] of this.places()) btn(label, () => { if (this.gallery) this.closeGallery(true); this.follow = false; this.lookAt(v); });
    head('Mii animations');
    btn('Animation gallery', () => this.openGallery(), '#8a4a9a');
    head('Play');
    for (const [label, fn] of this.demos()) btn(label, () => { if (!this.anim && !this.gallery) fn(); }, '#3c7a4a');
    const gc = btn('Free camera: off', () => { this.freeCam = !this.freeCam; gc.textContent = `Free camera: ${this.freeCam ? 'on' : 'off'}`; }, '#4a4a7a'); // (off: the game's own camera)
    const slow = btn('Slow motion: off', () => { this.slow = this.slow === 0.15 ? 0.04 : this.slow === 0.04 ? 1 : 0.15; slow.textContent = `Slow motion: ${this.slow === 0.04 ? 'very slow' : this.slow < 1 ? 'on' : 'off'}`; }, '#4a4a7a'); // off -> on -> very slow -> off
    head('');
    btn('Reset everything', () => app.go('viewer'), '#7a5a2a');
    btn('Back to menu', () => { app.session = null; app.go('menu'); }, '#7a2a3a');
    const tip = document.createElement('div'); tip.style.cssText = 'opacity:.7;font-size:11px;margin-top:6px';
    tip.textContent = 'Drag to turn, scroll to zoom, right-drag or shift-drag to slide.'; panel.appendChild(tip);
    app.ui.appendChild(panel);
    for (const id of ['.wp-left', '.wp-order', '.wp-map', '.wp-pause', '.hud-bottom', '#turnmsg', '#counter', '#banner']) { const el = app.ui.querySelector(id); if (el && el.style) el.style.display = 'none'; }
  }

  // ---------------------------------------------------------------- the animation gallery
  // A separate stage (the island is hidden; only the sky stays) with one Mii, the first player's, and every Mii animation
  // Wii Party has for the boards (pm000_xx, shared) and for Board Game Island (pm001_xx): pick one to watch it, slow it
  // down, pause it and scrub it frame by frame. Each clip says which of the game's moments plays it now, if any.

  /** Open the gallery (on `clip`, or the first). */
  openGallery(clip = null) {
    if (this.gallery || !this.board || typeof document === 'undefined') return;
    if (this.anim) { this.anim = null; this.queue = []; }
    const T = this.T, root = new T.Group(), G = { root, f: 0, speed: 1, playing: true, repeat: true, lock: true, hold: 0, clips: { ...ALL_CLIPS }, more: 'loading', mode: 'animations', face: 0 };
    this.gallery = G;
    // the stage: a round of grass with a sandy edge, like a spot on the island
    const disc = new T.Mesh(new T.CylinderGeometry(4.2, 4.6, 0.6, 48), [new T.MeshLambertMaterial({ color: 0xc9b07a }), new T.MeshLambertMaterial({ color: 0x6cbf3f }), new T.MeshLambertMaterial({ color: 0xa88f5c })]);
    disc.position.y = -0.3; root.add(disc);
    const mark = new T.Mesh(new T.RingGeometry(0.9, 1.0, 40), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    mark.rotation.x = -Math.PI / 2; mark.position.y = 0.01; root.add(mark);
    const mii = parseMii(this.miiDataOf(0));
    const fig = makeFigure(T, 0, mii, { ...WP_MII, clips: G.clips }); // (G.clips fills up when the rest arrive)
    fig.group.scale.setScalar(PAWN_SCALE); root.add(fig.group);
    G.fig = fig; G.mii = mii;
    try { G.caster = makeShadowCaster(T, fig.body.root, 9); } catch (e) { G.caster = null; }
    // everything else in the scene is hidden while the gallery is open (the sky and the lights stay)
    const keep = new Set([this.board.sky, this.camera, this.hemi, this.sun]);
    G.hidden = this.scene3d.children.filter((o) => o.visible && !keep.has(o));
    for (const o of G.hidden) o.visible = false;
    this.board.sky.visible = true;
    this.scene3d.add(root);
    this.follow = false;
    Object.assign(this.orbit, { tx: 0, ty: 1.3, tz: 0, dist: 5.5, pitch: 0.2, yaw: 0 });
    // the real head and the face's shading, once the Mii renderer is there
    loadMiiRenderer().then((F) => {
      if (this.gallery === G) { G.ffl = F || null; if (G.ui) G.ui.update(true); }
      if (!F || this.gallery !== G || !this.renderer) return;
      try { shadeLikeFace(T, fig.body, F); } catch (e) { /* plain lighting */ }
      try { G.ffl = F; G.face3d = fitFFLHead(fig.head, F.head(mii.ffl, this.renderer, FACES.map((x) => x.n))); } catch (e) { G.face3d = null; /* the stand-in head */ }
      if (G.face3d) { const cm = G.face3d.userData.charModel, have = (cm && cm.expressions) || []; G.faceErr = have.length >= FACES.length ? null : `This head was made with ${have.length} face${have.length === 1 ? '' : 's'} (${have.join(', ') || 'none'}): the page is using an old copy of mii/ffl/game-ffl.js. Reload the page (Ctrl+Shift+R / Cmd+Shift+R).`; this.setFace(G.face || 0); }
      if (G.ui) G.ui.update(true);
      try { if (G.caster) G.caster.rebuild(); } catch (e) { /* */ }
      G.fflMats = null;
    }).catch(() => { if (this.gallery === G) { G.ffl = null; if (G.ui) G.ui.update(true); } });
    this.buildGalleryUi();
    this.playClip(clip && G.clips[clip] ? clip : galleryOrder(Object.keys(G.clips))[0]);
    if (clip === 'expressions') this.galleryMode('expressions'); // (#animation-gallery-expressions)
    // the rest of the clips: in the list once they are here (and played, if the link asked for one of them)
    loadMoreClips().then((more) => {
      if (this.gallery !== G) return;
      G.more = more ? 'in' : 'failed';
      if (more) Object.assign(G.clips, more);
      G.ui.list();
      if (more && clip && more[clip] && G.clip !== clip) this.playClip(clip);
    });
  }

  /** Back to the island. */
  closeGallery(quiet = false) {
    const G = this.gallery; if (!G) return;
    this.gallery = null;
    if (G.root.parent) G.root.parent.remove(G.root);
    for (const o of G.hidden) o.visible = true;
    if (G.panel && G.panel.parentNode) G.panel.parentNode.removeChild(G.panel);
    if (G.keys) removeEventListener('keydown', G.keys, true);
    const main = app.ui && app.ui.querySelector('.viewer-panel'); if (main) main.style.display = '';
    if (!quiet) this.lookAt(this.places()[0][1]);
  }

  /** Show one of the faces (FACES' n) on the gallery's Mii. */
  setFace(n) {
    const G = this.gallery; if (!G) return;
    G.face = n;
    if (G.face3d) { // (straight on FFL's model: works whichever copy of game-ffl.js the page has)
      const cm = G.face3d.userData.charModel;
      try { cm.setExpression(n); G.faceFail = null; } catch (e) { G.faceFail = `Face ${n} could not be shown: ${e && e.message ? e.message : e}`; }
    }
    if (G.ui) G.ui.update(true);
  }

  /** Animations (every clip) or expressions (the faces, on the clip it was looping, or idle). */
  galleryMode(mode) {
    const G = this.gallery; if (!G || G.mode === mode) return;
    G.mode = mode;
    if (mode === 'expressions') { const C = G.clips[G.clip]; if (!C || !C.loop) this.playClip('pm000_01'); else { G.playing = true; G.hold = 0; } }
    else this.setFace(0); // (back to the animations as they were: the normal face)
    if (G.ui) G.ui.mode();
  }

  playClip(name) {
    const G = this.gallery; if (!G || !G.clips[name]) return;
    G.clip = name; G.f = 0; G.hold = 0; G.playing = true;
    if (G.ui) G.ui.update(true);
  }

  stepGallery(dt) {
    const G = this.gallery, C = G && G.clips[G.clip]; if (!C) return;
    const last = C.frames - 1;
    if (G.playing) {
      if (C.loop) G.f = (G.f + dt * 60 * G.speed) % C.frames;
      else if (G.f < last) G.f = Math.min(last, G.f + dt * 60 * G.speed);
      else if (G.repeat && (G.hold += dt) > 1) { G.f = 0; G.hold = 0; } // (a clip that plays once: hold its end a second, then again)
    }
    const b = G.fig.body; b.rest(); b.pose(G.clip, G.f);
    if (G.lock && b.bones.ske_root && rootTravels(G.clip, G.clips && G.clips[G.clip])) { const r = b.bones.ske_root; r.position.x = 0; r.position.z = 0; } // (in place, as the game plays them: only a clip that carries the Mii somewhere; a sway keeps its hips' movement so the feet stay planted)
    if (G.caster && this.sun) { const L = this.sun.position, l = Math.hypot(L.x, L.y, L.z) || 1; G.caster.set({ x: 0, y: 0.03, z: 0 }, { x: 0, y: 1, z: 0 }, { x: -L.x / l, y: -L.y / l, z: -L.z / l }, 0.3); }
    if (G.ui) G.ui.update(false);
  }

  lightMiis() {
    super.lightMiis();
    const G = this.gallery; if (!G || !this.sun || !this.camera) return;
    const T = this.T, L = (this._galleryLight ||= { sun: new T.Vector3(), ffl: new T.Vector3(-0.4531539381, 0.4226179123, 0.7848858833), dir: new T.Vector3() });
    L.sun.copy(this.sun.position).normalize().transformDirection(this.camera.matrixWorldInverse);
    L.dir.copy(L.sun).multiplyScalar(0.6).addScaledVector(L.ffl, 0.4).normalize();
    if (!G.fflMats) { G.fflMats = []; G.fig.group.traverse((o) => { if (o.material && o.material.uniforms && o.material.uniforms.u_light_dir) G.fflMats.push(o.material); }); if (!G.fflMats.length) G.fflMats = null; }
    for (const m of G.fflMats || []) m.uniforms.u_light_dir.value.copy(L.dir);
  }

  buildGalleryUi() {
    const G = this.gallery, used = clipUses(); let names = [];
    const main = app.ui.querySelector('.viewer-panel'); if (main) main.style.display = 'none';
    const panel = document.createElement('div');
    panel.className = 'viewer-panel gallery-panel';
    panel.style.cssText = 'position:absolute;right:12px;top:12px;bottom:12px;width:280px;display:flex;flex-direction:column;gap:6px;background:rgba(16,32,48,.9);color:#fff;border-radius:14px;padding:10px;font:13px sans-serif;pointer-events:auto';
    const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
    const button = (label, fn, bg = '#2a5a86') => { const b = el('button', `background:${bg};color:#fff;border:0;border-radius:8px;padding:6px 8px;font:13px sans-serif;cursor:pointer`, label); b.onclick = fn; return b; };
    panel.appendChild(el('div', 'font-weight:bold;font-size:15px', 'Animation gallery'));
    const modePick = el('select', 'width:100%;box-sizing:border-box;border:0;border-radius:8px;padding:6px 8px;font:bold 13px sans-serif');
    for (const [v, t] of [['animations', 'Animations'], ['expressions', 'Expressions (faces)']]) { const o = el('option', null, t); o.value = v; modePick.appendChild(o); }
    modePick.addEventListener('keydown', (e) => e.stopPropagation());
    modePick.onchange = () => this.galleryMode(modePick.value);
    panel.appendChild(modePick);
    const now = el('div', 'background:#0006;border-radius:8px;padding:6px 8px;line-height:1.4'); panel.appendChild(now);
    const row = el('div', 'display:flex;gap:5px;flex-wrap:wrap'); panel.appendChild(row);
    const play = button('Pause', () => { G.playing = !G.playing; G.hold = 0; G.ui.update(true); });
    const speeds = [1, 0.5, 0.25, 0.1];
    const speed = button('Speed 1x', () => { G.speed = speeds[(speeds.indexOf(G.speed) + 1) % speeds.length]; G.ui.update(true); }, '#4a4a7a');
    const restart = button('Restart', () => { G.f = 0; G.hold = 0; G.playing = true; G.ui.update(true); }, '#4a4a7a');
    const lock = button('In place: on', () => { G.lock = !G.lock; G.ui.update(true); }, '#4a4a7a');
    row.append(play, speed, restart, lock);
    const scrub = el('input'); scrub.type = 'range'; scrub.min = 0; scrub.step = 1; scrub.style.cssText = 'width:100%';
    scrub.oninput = () => { G.playing = false; G.f = +scrub.value; G.hold = 0; G.ui.update(true); };
    panel.appendChild(scrub);
    const step = el('div', 'display:flex;gap:5px');
    step.append(button('< frame', () => { G.playing = false; G.f = Math.max(0, Math.round(G.f) - 1); G.ui.update(true); }, '#4a4a7a'), button('frame >', () => { G.playing = false; G.f = Math.min(G.clips[G.clip].frames - 1, Math.round(G.f) + 1); G.ui.update(true); }, '#4a4a7a'));
    panel.appendChild(step);
    const help = el('div', 'opacity:.75;font-size:11px', 'Pick a board, mode or minigame to see the clips Wii Party loads for it. Purple = Party Island plays it now (as the name after it). Up/down arrows: next clip; space: pause.');
    panel.appendChild(help);
    // which game's clips to show: every board, mode and minigame (from the disc: tools/extract_clip_loaders.py)
    const pick = el('select', 'width:100%;box-sizing:border-box;border:0;border-radius:8px;padding:6px 8px;font:13px sans-serif');
    pick.addEventListener('keydown', (e) => e.stopPropagation()); // (the arrow keys pick in the dropdown here)
    let filters = [];
    const fillPick = () => {
      const keep = pick.value || G.filter || 'all';
      filters = galleryFilters(Object.keys(G.clips)); pick.textContent = ''; let og = null, cur = null;
      for (const f of filters) {
        if (f.group !== cur) { cur = f.group; og = f.group ? el('optgroup') : null; if (og) { og.label = f.group; pick.appendChild(og); } }
        const o = el('option', null, f.label); o.value = f.value; if (f.clips && !f.clips.length) o.disabled = true;
        (og || pick).appendChild(o);
      }
      pick.value = filters.some((f) => f.value === keep) ? keep : 'all';
    };
    pick.onchange = () => { G.filter = pick.value; G.ui.list(); };
    panel.appendChild(pick);
    const search = el('input'); search.type = 'search'; search.placeholder = 'Find a clip (e.g. pm206 or 206_03)';
    search.style.cssText = 'width:100%;box-sizing:border-box;border:0;border-radius:8px;padding:6px 8px;font:13px sans-serif';
    search.addEventListener('keydown', (e) => e.stopPropagation()); // (typing here is not the arrow keys or space)
    search.oninput = () => G.ui.list();
    panel.appendChild(search);
    const status = el('div', 'font-size:11px;opacity:.85'); panel.appendChild(status);
    const list = el('div', 'flex:1;overflow:auto;display:flex;flex-direction:column;gap:3px;min-height:80px'); panel.appendChild(list);
    let items = {};
    // the faces (Expressions): the Mii keeps looping its clip
    const faceHelp = el('div', 'opacity:.75;font-size:11px', 'Wii Party\'s seven Mii faces. The Mii keeps looping the clip it was on (or idle). Up/down arrows: next face; space: pause.');
    const faceList = el('div', 'flex:1;overflow:auto;display:flex;flex-direction:column;gap:4px;min-height:80px');
    const faceItems = FACES.map((x) => {
      const b = button('', () => this.setFace(x.n), '#2a4a66'); b.style.textAlign = 'left'; b.style.padding = '6px 8px'; b.style.width = '100%';
      b.innerHTML = `<b>${x.name}</b><span style="float:right;opacity:.7">${x.n}</span><br><span style="opacity:.8;font-size:11px">${x.uses}</span>`;
      faceList.appendChild(b); return b;
    });
    panel.append(faceHelp, faceList);
    const animOnly = [help, pick, search, status, list], faceOnly = [faceHelp, faceList];
    panel.appendChild(button('Back to the island', () => this.closeGallery(), '#7a2a3a'));
    app.ui.appendChild(panel);
    G.panel = panel;
    G.keys = (e) => {
      if (!this.gallery) return;
      const i = names.indexOf(G.clip);
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && G.mode === 'expressions') { e.preventDefault(); const k = FACES.findIndex((x) => x.n === G.face); this.setFace(FACES[(k + (e.key === 'ArrowDown' ? 1 : -1) + FACES.length) % FACES.length].n); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.playClip(names[(i + (e.key === 'ArrowDown' ? 1 : -1) + names.length) % names.length]); }
      else if (e.key === ' ') { e.preventDefault(); G.playing = !G.playing; G.ui.update(true); }
    };
    addEventListener('keydown', G.keys, true);
    let shown = null;
    const loadedBy = (n) => { // which of Wii Party's games load it (on the disc)
      const sel = LOADERS.find((L) => L.id === pick.value), shared = SHARED.includes(n);
      const by = clipLoadedBy(n).sort((a, b) => (sel ? (b === sel.name) - (a === sel.name) : 0)); // (the game picked first)
      if (!by.length) return `<span style="opacity:.75">Wii Party: ${shared ? 'only in every module\'s shared code' : 'not named by any game'}</span>`;
      const show = by.length > 4 ? `${by.slice(0, 4).join(', ')} and ${by.length - 4} more` : by.join(', ');
      return `<span style="opacity:.9">Wii Party loads it in: ${show}${shared ? ' (and in every module\'s shared code)' : ''}</span>`;
    };
    G.ui = {
      /** (Re)build the list: every clip there is so far that matches the search. */
      list: () => {
        const q = search.value.trim().toLowerCase();
        fillPick();
        const f = filters.find((x) => x.value === pick.value), only = f && f.clips ? new Set(f.clips) : null;
        names = galleryOrder(Object.keys(G.clips)).filter((n) => (!only || only.has(n)) && (!q || n.includes(q) || (used[n] || []).some((u) => u.toLowerCase().includes(q))));
        list.textContent = ''; items = {};
        let group = null;
        for (const n of names) {
          const gname = n.startsWith('pm001') ? 'Board Game Island (pm001)' : n.startsWith('pm000') ? 'Shared by every board (pm000)' : 'Other boards and minigames';
          if (gname !== group) { group = gname; list.appendChild(el('div', 'font-weight:bold;font-size:12px;margin:6px 0 2px;opacity:.9', gname)); }
          const C = G.clips[n], u = used[n];
          const b = button('', () => this.playClip(n), u ? '#6a3a7a' : '#2a4a66');
          b.style.textAlign = 'left'; b.style.padding = '4px 8px';
          b.innerHTML = `<b>${n}</b>${u ? ` &middot; ${u.join(', ')}` : ''}<span style="float:right;opacity:.7">${C.frames}f ${C.loop ? 'loop' : 'once'}</span>`;
          list.appendChild(b); items[n] = b;
        }
        const total = Object.keys(G.clips).length;
        status.textContent = G.more === 'loading' ? `${total} clips; loading the other boards' and minigames' clips...`
          : G.more === 'failed' ? `${total} clips (the other boards' and minigames' clips could not be loaded: they need mii/clips/ next to the page)`
          : (only ? `${names.length} of ${total} clips` + (f.value !== 'shared' && !f.unnamed && G.more !== 'in' ? ' so far' : '') : `${total} clips` + (q ? `, ${names.length} found` : ''));
        shown = null; G.ui.update(true);
      },
      /** Show the animations' controls or the faces'. */
      mode: () => {
        modePick.value = G.mode;
        for (const e of animOnly) e.style.display = G.mode === 'animations' ? '' : 'none';
        for (const e of faceOnly) e.style.display = G.mode === 'expressions' ? '' : 'none';
        G.ui.update(true);
      },
      update(full) {
        const C = G.clips[G.clip]; if (!C) return;
        if (full) FACES.forEach((x, i) => { faceItems[i].style.outline = x.n === G.face ? '2px solid #ffd84a' : ''; faceItems[i].style.background = x.n === G.face ? '#6a3a7a' : '#2a4a66'; });
        if (full || shown !== G.clip) {
          if (shown && items[shown]) items[shown].style.outline = '';
          if (items[G.clip]) { items[G.clip].style.outline = '2px solid #ffd84a'; if (shown !== G.clip && items[G.clip].scrollIntoView) items[G.clip].scrollIntoView({ block: 'nearest' }); }
          shown = G.clip; scrub.max = C.frames - 1;
          play.textContent = G.playing ? 'Pause' : 'Play'; speed.textContent = `Speed ${G.speed}x`; lock.textContent = `In place: ${G.lock ? 'on' : 'off'}`;
        }
        scrub.value = Math.round(G.f);
        const u = used[G.clip];
        if (G.mode === 'expressions') {
          const x = FACES.find((y) => y.n === G.face);
          now.innerHTML = `<b style="font-size:15px">${x ? x.name : G.face}</b><br>Body: ${G.clip} (${C.loop ? 'loops' : 'plays once'}) &middot; frame ${Math.round(G.f)} / ${C.frames - 1}`
            + (G.face3d && (G.faceErr || G.faceFail) ? `<br><span style="color:#ffd27a">${G.faceErr || G.faceFail}</span>` : '')
            + (G.face3d ? '' : `<br><span style="color:#ffd27a">${G.ffl === undefined ? 'The Mii\'s real head is loading...' : 'Faces need the real Mii head, which comes from the mii/ folder next to the page (on the website or the zip); this page has the stand-in head.'}</span>`);
          return;
        }
        now.innerHTML = `<b style="font-size:15px">${G.clip}</b><br>${u ? `Party Island plays it as: <b>${u.join(', ')}</b>` : 'Not used by Party Island now'}<br>${loadedBy(G.clip)}<br>Frame ${Math.round(G.f)} / ${C.frames - 1} &middot; ${C.loop ? 'loops' : 'plays once'} &middot; ${(C.frames / 60).toFixed(2)} s`;
      },
    };
    G.ui.list();
    G.ui.mode();
  }
}
