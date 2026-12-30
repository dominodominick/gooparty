import { app } from '../app.js';
import { PLAYER_COLORS, VIRTUAL, BUILD } from '../config.js';
import { ISLAND, VOLCANO, LABELS, TILE_COLORS, EXIT_POS } from '../game/boardData.js';
import { islandPositions, volcanoPositions, legVia, VOLCANO_OFFSET, SPACE_IDS } from '../game/boardLayout.js';
import { PAWN_SCALE, HAIR, SKINS } from '../world/miis.js';
import { makeFigure, fitFFLHead } from '../world/miiPawn.js';
import { shadeLikeFace, WP_NECK } from '../world/wpMii.js';
import { MII_NECK } from '../world/miis.js';
import { makeShadowCaster } from '../world/miiShadow.js';
import { parseMii, GUEST_MIIS } from '../world/miic.js';
import { loadMiiRenderer, miiFace } from '../world/miiHead.js';
import { tileCanvas } from '../world/tileArt.js';
import { loadMoreClips, CLIP_TABLE } from '../world/clipTable.js';
import { spacesToGo, TURN, ROLL, LAND, VINE_SWING, stopName } from '../game/boardGame.js';
import { spotOffset, sideOffset, waitsAside, nodeFace } from '../game/realWalk.js';
import { esc } from '../util/dom.js';
import { drawPointer } from '../draw.js';
import { DUEL_CARD, duelCardCenter, duelCardAt } from '../game/duelLayout.js';
import { loadModels, makeModel, modelsReady, warmPictures } from './wiiModel.js';
import { loadFilms, films, Film, U, stopAt, rollCam, orbit, deorbit, makeRun, lerpRow, inside, at } from './film.js';
import { DiceBox } from './dice.js';

// The board, as the real game plays it. What the host decides arrives as events; this scene plays each one from the real
// game's own recording of it (film.js: films.json, made by tools/trace from full recordings of the game), its models and
// their clips (wiiModel.js, from the game's files) and its running camera (makeRun). It decides nothing and times nothing
// itself: every length is a count of the game's frames (game/boardGame.js TURN, ROLL; board/filmIndex.js).
// Ours: the start line-up, the look of the boxes and numbers, the words, and the guide (Pip).

const FRAME = 60 / 1000;                       // frames a millisecond
const FIG = MII_NECK / WP_NECK;                // the figure's own scale: the game's units -> the pawn's
const PAWN_K = PAWN_SCALE;                    // (a Mii is 0.836 of the size its model says, in the game as here: measured on the recordings)
const AIDS = 'pm000_16', LOOK = 'pm000_03', READY = 'pm011_10', RUN = 'pm405_04';
const lerp = (a, b, t) => a + (b - a) * t;
const ramp = (f, a, b) => clamp01((f - a) / (b - a));
const LAVA_TYPES = new Set(['blank', 'start', 'volcano', 'vine', 'dragon', 'crates', 'volcanoOrNot', 'spike', 'final', 'finish']); // same list as the host's LAVA_SAFE
const clamp01 = (v) => Math.min(1, Math.max(0, v));
function shadeHex(hex, k) {
  const n = parseInt(String(hex).slice(1), 16), ch = (v) => Math.max(0, Math.min(255, Math.round(k > 1 ? v + (255 - v) * (k - 1) : v * k)));
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('');
}
function canvasTex(T, c) { const t = new T.CanvasTexture(c); if (T.SRGBColorSpace) t.colorSpace = T.SRGBColorSpace; return t; }
const lightK = (T) => (parseInt(T.REVISION, 10) >= 155 ? Math.PI : 1);
function labelTexture(T, text, { bg = null, fg = '#16324f', border = '#16324f', size = 128 } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg; g.beginPath(); g.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2); g.fill();
    g.lineWidth = size * 0.06; g.strokeStyle = border; g.stroke();
  }
  if (text) {
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${text.length > 4 ? size * 0.25 : text.length > 2 ? size * 0.36 : size * 0.52}px ${FONT}`;
    g.fillText(text, size / 2, size / 2 + size * 0.03);
  }
  return canvasTex(T, c);
}
function makePawn(T, slot, mii = null) {
  const c = PLAYER_COLORS[slot];
  const f = makeFigure(T, slot, mii), g = f.group;
  g.userData.wp = f.body; // Wii Party's Mii body: plays Wii Party's Mii animations (see animateWp)
  g.userData.head = f.head; // tips up to look at the camera while rolling; pivots at the neck
  // the shadow: a soft dark disc; it is laid on whatever is under the player each frame (see placeShadow)
  const sg = new T.CircleGeometry(0.95, 18); if (sg.rotateX) sg.rotateX(-Math.PI / 2);
  const shadow = new T.Mesh(sg, new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }));
  shadow.position.y = -0.02; shadow.renderOrder = 2;
  g.add(shadow);
  g.userData.shadow = shadow; // (where the shadow falls; the shadow drawn is the Mii's own shape, below, where it can be)
  try { g.userData.caster = makeShadowCaster(T, f.body.root, slot + 1); } catch (e) { g.userData.caster = null; /* the round shadow then */ }
  const tex = labelTexture(T, String(slot + 1), { bg: c.hex, fg: c.ink, border: '#16324f' });
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(1.8 / PAWN_SCALE, 1.8 / PAWN_SCALE, 1); // (the player's number keeps its size; the pawn group is scaled)
  sprite.position.set(0, 4.75, 0);
  g.add(sprite);
  g.userData.badge = sprite; // hidden while the dice are on screen so it never draws over them
  return g;
}
const PTR_EVENTS = ['pointermove', 'pointerdown', 'pointerup', 'pointercancel']; // what moves (and presses) your custom pointer
const FONT = '"Trebuchet MS", sans-serif';

const actorsOf = (F) => F.f.who.me;
export class BoardScene {
  constructor() { this.is3d = true; this.fixedStage = true; } // fixedStage: always the same 16:9 view for everyone

  // ===================================================================== lifecycle
  enter() {
    const T = window.THREE;
    this.s = app.session;
    app.ui.className = 'ui-hud';
    if (!T) { // CDN blocked or offline
      this.broken = true;
      app.ui.innerHTML = `<section class="panel"><h2>The 3D board could not load</h2>
        <p>The 3D library (Three.js) didn't load. Check your internet connection and reload.</p>
        <button class="btn" data-act="leave">Leave room</button></section>`;
      app.ui.onclick = (e) => { if (e.target.closest('[data-act="leave"]')) app.leave(); };
      return;
    }
    this.T = T; this.left = false;
    this.queue = []; this.anim = null; this.idle = true; this.film = null; this.hold = null;
    this.control = null; this.stopSent = false; this.camSlot = null;
    this.tiles = { island: [], volcano: [] }; this.t = 0; this.texCache = {}; this.spinners = [];
    this.pos = { island: islandPositions(), volcano: volcanoPositions() };
    this.view = null; this.gone = new Set(); this.props = []; this.statics = [];

    this.buildHud();
    this.buildRenderer();
    this.dicebox = new DiceBox(T);
    this.buildWorld();
    this.buildPawns();
    loadMoreClips();
    const E = app.boardFiles || {};
    Promise.all([loadModels(E.base || 'assets/board-game-island/', E.embedded && E.embedded['models.json']), loadFilms(E.base || 'assets/board-game-island/', E.embedded)])
      .then(() => warmPictures()).then(() => { this.warm = true; if (!this.left) this.ready3d(); }).catch((e) => { this.loadError = String((e && e.message) || e); });

    this.onKey = (e) => {
      if ((e.code === 'Backquote' || e.code === 'F2') && !e.repeat && this.s.offline) { e.preventDefault(); this.toggleDev(); return; }
      if (e.code === 'Escape' && !e.repeat) { e.preventDefault(); if (this.devOpen) this.toggleDev(false); else this.setPaused(!this.paused); return; }
      if (this.paused) return;
      if (e.code === 'Space' && !e.repeat && this.canStop()) { e.preventDefault(); this.doStop(); }
    };
    addEventListener('keydown', this.onKey);

    const b0 = this.s.board;
    this.camSlot = b0.control?.slot ?? b0.current ?? b0.winner ?? Number(Object.keys(b0.positions)[0]);
    this.shownTurn = b0.control?.slot ?? b0.current ?? null; // whose turn the SCREEN is showing; moves on only when that turn starts here
    for (const wall of Object.keys(b0.broken || {})) this.gone.add(wall);
    if (b0.eruptions) this.setEruption(b0.eruptions); // joined mid-eruption
    this.pendingControl = b0.control || null;         // someone who (re)joins in the middle of a roll catches up from the snapshot
    this.s.setTurnHandler((m) => this.onTurn(m));     // also flushes any turn that arrived early
    this.refreshHud();
  }

  exit() {
    if (this.broken) { app.ui.onclick = null; return; }
    this.left = true; this.headToken = null;
    if (this.miiRenderer && this.pawns) for (const p of Object.values(this.pawns)) if (p.fflHead) this.miiRenderer.dispose(p.fflHead);
    removeEventListener('keydown', this.onKey);
    this.unhookPointer();
    this.s?.setTurnHandler(null);
    app.canvas3d.style.display = 'none';
    app.ui.onclick = null;
  }

  // ===================================================================== setup
  buildRenderer() {
    const T = this.T;
    if (!app.renderer) app.renderer = new T.WebGLRenderer({ canvas: app.canvas3d, antialias: true, stencil: true }); // (stencil: one even shadow per Mii, see miiShadow.js)
    this.renderer = app.renderer; app.canvas3d.style.display = 'block';
    this.scene3d = new T.Scene(); this.scene3d.background = new T.Color(0x96cdff); this.scene3d.fog = new T.Fog(0x96cdff, 80, 960); // (the game's own haze: 5000 to 60000 units)
    const LK = this.LK = lightK(T);
    // The map is drawn with its own baked lighting; these lights are only for the pawns, the creatures and the springs.
    this.hemi = new T.HemisphereLight(0xffffff, 0x9aa890, 1.0 * LK); this.scene3d.add(this.hemi);
    this.sun = new T.DirectionalLight(0xffffff, 0.7 * LK); this.sun.position.set(60, 100, 40); this.scene3d.add(this.sun);
    this.ambience = 'island';
    this.camera = new T.PerspectiveCamera(50, VIRTUAL.w / VIRTUAL.h, 0.112, 960); // (the game's: 50 degrees, 7 to 60000 units)
    this.scene3d.add(this.camera);
    this.resize();
  }

  /** The map has loaded: put it in the scene and paint the spaces. */
  attachBoard(board) {
    const T = this.T, sc = this.scene3d;
    this.board = board;
    sc.add(board.sky); sc.add(board.island);
    board.volcano.position.set(VOLCANO_OFFSET.x, VOLCANO_OFFSET.y, VOLCANO_OFFSET.z); sc.add(board.volcano);
    this.paintTiles();
    // what the game shows only at its moment, or moves: ours are the game's own models, put in by ready3d
    const MOVED = /^m001_(25|36|40|41|44|50|61)\b/;
    board.island.traverse((o) => {
      const nm = o.name || '', pn = (o.parent && o.parent.name) || '', mat = o.material && o.material.name;
      if (MOVED.test(nm) || (o.isMesh && MOVED.test(pn))) o.visible = false;
      if (o.isMesh && (mat === 'tms_mat' || mat === 'mr001m059' || /^mr001m109/.test(mat || ''))) o.visible = false;
    });
    board.volcano.traverse((o) => { if (o.isMesh && o.material && /^(mr001m015_[23]|tms_mat)$/.test(o.material.name)) o.visible = false; });
    board.sky.scale.setScalar(board.scale * 4); // (set, not multiplied: the board is attached again after a return to the lobby)
    board.sky.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) m.fog = false; });
    board.sky.traverse((o) => { if (o.name === 'm001_42') o.visible = false; if (o.name === 'm001_05') o.visible = true; }); // (two skies on one dome: the blue one)
    this.camera.far = 6000; this.camera.updateProjectionMatrix();
    this.showArea(this.ambience || 'island');
    this.ready3d();
  }

  /** Map, models and recordings are all in: put the things that can move where the game keeps them. */
  ready3d() {
    if (!this.board || !films() || !modelsReady() || !this.warm || this.readyAll) return;
    this.readyAll = true; const T = this.T;
    this.world3 = new T.Group(); this.world3.scale.setScalar(U); this.scene3d.add(this.world3);  // (the island, in the game's units)
    this.cave3 = new T.Group(); this.cave3.scale.setScalar(U); this.cave3.position.x = VOLCANO_OFFSET.x; this.scene3d.add(this.cave3);
    const idle = { m001_40: 'm001_40_1', m001_50: 'm001_50_1', m001_30: 'm001_30_1', m001_31: 'm001_31_1' };
    for (const [name, t] of films().statics) {
      const m = makeModel(T, name); if (!m) continue;
      m.root.position.set(t[0], t[1], t[2]); m.root.quaternion.set(t[3], t[4], t[5], t[6]); m.root.scale.set(t[7], t[8] ?? t[7], t[9] ?? t[7]);
      this.world3.add(m.root); m.home = { p: [t[0], t[1], t[2]] }; m.idle = idle[name] || null; if (/^m001_3[01]$/.test(name)) m.still = 0; if (m.idle) m.pose(m.idle, 0); else m.pose(null, 0);
      this.statics.push(m);
    }
    this.lavaFlow = makeModel(T, 'm001_41'); if (this.lavaFlow) { this.world3.add(this.lavaFlow.root); this.lavaFlow.root.visible = !!this.eruptionCount; }
    this.applyGone(); this.redIsland();
    this.dicebox.load(films().throws, (i) => this.faceUrl(i));
    for (const p of Object.values(this.pawns)) this.settle(p);
    if (this.pendingControl) { const c = this.pendingControl; this.pendingControl = null; this.applyControl(c); this.camAt(this.pawns[c.slot]); }
    this.refreshHud();
  }

  /** The sign beside the spike statue: the map keeps a 5, a 4, a 3 and a 2 in one place; the right one shows, none once it is broken. */
  showNeeds(n) {
    this.needs = n; if (!this.board) return;
    const on = this.gone.has('spike') ? 0 : n;
    this.board.island.traverse((m) => {
      const k = m.isMesh && m.material && /^mr001m086_([2-5])$/.exec(m.material.name || ''); if (!k) return;
      m.visible = Number(k[1]) === on; if (!m.userData.front) { m.userData.front = true; m.material = m.material.clone(); m.material.polygonOffset = true; m.material.polygonOffsetFactor = -4; m.material.polygonOffsetUnits = -400;  m.renderOrder = 1; }
    });
  }

  /** What has been broken for good is not there any more. */
  applyGone() {
    this.showNeeds(this.needs || this.s.board.spikeNeeds || 5);
    for (const m of this.statics) {
      const p = m.home.p, wall = m.name === 'm001_35l' || (m.name === 'm001_70' && p[2] < -3000);
      if (wall) m.root.visible = !this.gone.has('dragon');
      if (m.name === 'm001_50') { m.idle = this.gone.has('spike') ? 'm001_50_2' : 'm001_50_1'; m.still = this.gone.has('spike') ? 60 : 0; }
      if (m.name === 'm001_52') m.root.visible = this.gone.has('spike'); // (the sign's blank face: seen only once the number is gone)
      if (m.name === 'm001_62') m.root.visible = !this.gone.has('final');
    }
  }

  buildPawns() {
    const T = this.T, b = this.s.board;
    this.pawns = {}; const spots = {};
    for (const key of Object.keys(b.positions)) {
      const slot = Number(key), at = b.positions[slot], mii = parseMii(this.miiDataOf(slot)), group = makePawn(T, slot, mii);
      this.scene3d.add(group);
      const here = `${at.track}${at.idx}`, spot = (spots[here] = (spots[here] ?? -1) + 1);
      const pawn = { slot, group, head: group.userData.head, badge: group.userData.badge, track: at.track, idx: at.idx, across: !!at.across, x: 0, y: 0, z: 0, scale: 1, mii, spot, clip: AIDS, clipAt: slot * 23, clips: null };
      this.pawns[slot] = pawn; pawn.badge.visible = false;
      this.settle(pawn);
    }
    this.loadMiiHeads();
  }

  // ===================================================================== where everyone stands
  /** A player's place while they wait: on their stop, or beside it when someone is on it already; at the start, in their line. */
  settle(p) {
    const o = waitsAside(p.track, p.idx, p.spot) ? sideOffset(p.track, p.idx, p.spot) : spotOffset(p.track, p.idx, p.spot);
    let x, y, z;
    if (films()) { const s = stopAt(p); x = s.x * U; y = s.y * U; z = s.z * U; } else { const q = this.pos[p.track][p.idx]; x = q.x; y = q.y; z = q.z; }
    if (films() && p.track === 'volcano') x += VOLCANO_OFFSET.x;
    p.x = x + o.x; p.y = y; p.z = z + o.z; p.scale = 1;
    p.yaw = waitsAside(p.track, p.idx, p.spot) ? o.yaw : nodeFace(p.track, p.idx) + Math.PI;
    if (films() && (p.spot === 0)) p.yaw = rollCam(p)[0] * Math.PI / 180;
    p.clips = null; p.q = null;
    this.put(p);
  }

  put(p) {
    p.group.position.set(p.x, p.y, p.z); p.group.scale.setScalar(PAWN_K * p.scale);
    if (p.q) p.group.quaternion.set(p.q[0], p.q[1], p.q[2], p.q[3]); else p.group.rotation.set(0, p.yaw, 0);
  }

  play(p, clip) { if (p.clip !== clip) { p.from = [p.clip, p.clipAt]; p.fade = 0; p.clip = clip; p.clipAt = 0; } }

  /** Everyone on a stop: the one whose turn it is in the middle, the others round them. */
  arrange(slot) {
    const used = {};
    for (const p of Object.values(this.pawns).sort((a, b) => (a.slot === slot ? -1 : b.slot === slot ? 1 : a.spot - b.spot || a.slot - b.slot))) {
      const k = stopName(p) + p.track; used[k] = (used[k] ?? -1) + 1; const was = p.spot; p.spot = used[k]; if (was !== p.spot || p.q || p.slot === slot || p.clips) this.settle(p);
    }
  }

  // ===================================================================== events (host -> everyone)
  onTurn(m) { this.queue.push(...m.events); this.idle = false; }

  startNext() {
    const ev = this.queue.shift(); this.lastEv = ev;
    const len = ev.dur || 0;
    if (!['diceStart', 'choiceStart', 'choiceStop', 'space'].includes(ev.t) && !(ev.t === 'film' && ev.from)) this.dropHold();
    switch (ev.t) {
      case 'intro': this.beginIntro(ev); break;
      case 'roundStart': this.beginRound(ev); break;
      case 'turnStart': this.beginTurn(ev); break;
      case 'diceStart':
        this.applyControl({ type: 'roll', slot: ev.slot, dice: ev.dice, label: ev.label, landed: ev.landed, wheel: ev.wheel }); break;
      case 'choiceStart':
        this.applyControl({ type: 'choose', slot: ev.slot, label: ev.label, options: ev.options, slots: ev.slots, places: ev.places }); break;
      case 'choiceStop': this.control = null; this.stopSent = false; this.clearBanner(); this.refreshHud(); break;
      case 'diceStop': this.beginLand(ev); break;
      case 'move': this.beginRun(ev); break;
      case 'film': this.beginFilm(ev); break;
      case 'eruption': this.setEruption(ev.active); break;
      case 'space': this.setBanner(this.fillNames(ev.text)); break;
      case 'minigame': {
        this.say(ev.kind === 'duel' ? `${this.nameOf(ev.slot)} vs ${this.nameOf(ev.opp)}! (Minigames are not built yet: a random result for now.)` : `${this.nameOf(ev.slot)} against everyone else! (Minigames are not built yet: a random result for now.)`);
        this.anim = { t: 0, dur: len, end: () => this.say(null) }; break;
      }
      case 'win': this.camSlot = ev.slot; this.setBanner(`${esc(this.nameOf(ev.slot))} wins!`); break;
      case 'devJump': {
        this.control = null; this.dicebox.clear(); const p = this.pawns[ev.slot];
        if (p) { Object.assign(p, { track: ev.to.track, idx: ev.to.idx, across: !!ev.to.across, spot: 0 }); this.settle(p); this.camSlot = ev.slot; this.camAt(p); }
        this.anim = { t: 0, dur: len }; break;
      }
      default: break;
    }
  }

  update(dt) {
    if (this.broken) return;
    if (this.pausedHard) { this.draw(); return; } // offline pause: everything stands still
    this.t += dt;
    this.tickAnim(dt);
    this.tickHold(dt);
    this.tickPawns(dt);
    this.tickWorld(dt);
    this.dicebox.update(dt * 60);
    this.applyView();
    for (const p of Object.values(this.pawns)) this.placeShadow(p, p.group.userData.shadow, p.air);
    this.updateDuelPointer();
    this.drawMinimap(); this.updateHudLive();
    if (this.devOpen || this.devPending) this.devTick();
    this.lightMiis();
    this.draw();
  }

  draw() { this.renderer.autoClear = true; this.renderer.render(this.scene3d, this.camera); this.dicebox.render(this.renderer); }

  tickAnim(dt) {
    if (!this.anim && this.queue.length && !this.readyAll && !this.loadError && (this.wait3d = (this.wait3d || 0) + dt) < 30) return; // (nothing plays before the island and the recordings are in)
    let left = dt * 1000;
    for (let guard = 0; guard < 60 && left >= 0; guard++) {
      if (!this.anim) { while (!this.anim && this.queue.length) this.startNext(); if (!this.anim) { if (!this.idle) this.syncIdle(); return; } }
      const a = this.anim, use = Math.min(left, Math.max(0, a.dur - a.t)); a.t += use; left -= use;
      if (a.step) a.step(a.t * FRAME);
      if (a.t < a.dur - 1e-6) return;
      if (this.anim === a) this.anim = null; if (a.end) a.end();     // (what is left of this frame goes to the next event: no gaps)
      if (left <= 0 && !this.queue.length) return;
      if (left <= 0) left = 0;
      if (left === 0 && this.anim === null && !this.queue.length) return;
      if (left === 0) { while (!this.anim && this.queue.length) this.startNext(); if (this.anim && this.anim.step) this.anim.step(0); return; }
    }
  }

  /** Nothing left to play: make sure what's on screen matches the host's truth, then show the HUD. */
  syncIdle() {
    this.idle = true;
    const b = this.s.board;
    for (const key of Object.keys(b.positions)) {
      const p = this.pawns[key], at = b.positions[key];
      if (p && !this.hold && (p.track !== at.track || p.idx !== at.idx || !!p.across !== !!at.across) && !b.over) { Object.assign(p, { track: at.track, idx: at.idx, across: !!at.across }); this.settle(p); }
    }
    this.refreshHud();
  }

  // ===================================================================== the camera
  /** Look: { eye, tgt, up } in the game's units; cave: inside the volcano. */
  look(v) { this.view = v; }
  camAt(p) { const s = stopAt(p); this.camState = [...rollCam(p), s.x, s.y + 150, s.z]; this.look({ ...orbit([s.x, s.y + 150, s.z], ...rollCam(p)), cave: p.track === 'volcano' }); }
  applyView() {
    if (!this.view) { if (films() && this.pawns[this.camSlot]) this.camAt(this.pawns[this.camSlot]); else return; }
    const v = this.view, ox = v.cave ? VOLCANO_OFFSET.x : 0, c = this.camera;
    c.up.set(v.up[0], v.up[1], v.up[2]); c.position.set(v.eye[0] * U + ox, v.eye[1] * U, v.eye[2] * U); c.lookAt(v.tgt[0] * U + ox, v.tgt[1] * U, v.tgt[2] * U); c.updateMatrixWorld();
    this.setAmbience(v.cave ? 'volcano' : 'island');
  }

  // ===================================================================== the parts of a turn
  black(k) { const f = app.ui.querySelector('#fade'); if (f) f.style.opacity = String(clamp01(k)); this.blackNow = k; }

  /** The turn before goes black, the camera is on the next player, their name opens and closes (TURN). */
  beginTurn(ev) {
    const p = this.pawns[ev.slot]; let cut = false;
    const bar = app.ui.querySelector('#nameBar'); this.hideHud(true);
    this.anim = { t: 0, dur: ev.dur, step: (f) => {
      const skip = this.blackNow === 1 && f < TURN.black; // (coming from black already)
      if (!cut && (f >= TURN.black || skip)) {
        cut = true; this.shownTurn = this.camSlot = ev.slot; this.arrange(ev.slot);
        for (const o of Object.values(this.pawns)) { o.clips = null; this.play(o, o === p ? LOOK : AIDS); }
        this.camAt(p); this.hideHud(true);
      }
      this.black(f < TURN.black ? Math.max(this.blackNow === 1 && f < 2 ? 1 : 0, ramp(f, TURN.out, TURN.black)) : 1 - ramp(f, TURN.light, TURN.lit));
      const open = Math.min(ramp(f, TURN.name, TURN.nameOpen), 1 - ramp(f, TURN.nameClose, TURN.nameGone));
      bar.hidden = open <= 0; bar.style.setProperty('--k', open.toFixed(3)); bar.style.setProperty('--c', PLAYER_COLORS[ev.slot].hex); bar.firstChild.textContent = this.nameOf(ev.slot);
    }, end: () => { this.black(0); bar.hidden = true; this.play(p, READY); this.hideHud(false); this.refreshHud(); } };
  }

  /** The panels round the edge slide in with the dice, and are away in between. */
  hideHud(on) { app.ui.classList.toggle('hud-away', !!on); }

  applyControl(c) {
    this.control = c; this.stopSent = false;
    if (this.camSlot == null) this.camSlot = c.slot;
    this.setBanner(this.controlBanner(c));
    if (c.type === 'roll' && films()) {
      this.hideHud(false);
      this.dicebox.spin(c.dice, { slots: c.wheel && c.wheel.slots, landed: c.landed });
      if (!this.hold) this.play(this.pawns[c.slot], READY);
    }
    if (c.type === 'choose' && c.slots) this.say(null);
    this.refreshHud();
  }

  /** The dice are stopped: they fall, lie still, turn into their numbers; two join into one; it rises and they set off (ROLL). */
  beginLand(ev) {
    this.control = null; this.stopSent = false; this.clearBanner(); this.refreshHud();
    const box = app.ui.querySelector('#nums'), sum = ev.total, vals = ev.dice.map((d) => d.v), nEnd = ev.dur * FRAME;
    const joined = ev.dice.length > 1 || ev.add; let shown = '';
    this.dicebox.land(ev.dice, ev.throw);
    const show = (html, y, k = 1) => { if (shown !== html) { box.innerHTML = html; shown = html; } box.hidden = !html; box.style.setProperty('--y', y.toFixed(3)); box.style.setProperty('--k', k.toFixed(3)); };
    const ns = (a) => a.map((v) => `<b>${v}</b>`).join('');
    const S = ev.still + ROLL.still, prev = this.partial;
    this.anim = { t: 0, dur: ev.dur, step: (f) => {
      if (f < S) { if (prev && ev.add) show(ns([prev]), 0.56); return; }
      this.dicebox.clear();
      const g = f - S, run = nEnd - S;
      if (joined && g < ROLL.join) { show(ns(ev.add ? [prev || sum - vals[0], ...vals] : vals), 0.56, 1); return; }
      const up = ramp(g, run - 27, run - 3);                 // (the last 27 frames before the run: it rises to the top)
      show(ns([sum]), lerp(0.56, 0.075, up));
    }, end: () => { this.dicebox.clear(); if (ev.partial) this.partial = sum; else { this.partial = 0; this.count = sum; show(ns([sum]), 0.075); this.countShown = true; } } };
    if (ev.partial) this.partial = sum;
  }
  /** A short title over the picture, where the real game has its own. */
  title(t, k = 1) { const el = app.ui.querySelector('#roundTitle'); if (!el || (!t && !this.titled)) return; this.titled = !!t; el.hidden = !t; el.className = `wp-round over ${this.film && /^final/.test(this.film.ev.name) ? 'last' : /^S/.test(t || '') ? 'sur' : 'chal'}`; if (t) { el.style.opacity = k; if (el.dataset.t !== t) { el.dataset.t = t; el.innerHTML = `<b>${t}</b>`; } } else el.dataset.t = ''; }
  showCount(n, back = false) { app.ui.querySelector('#nums').className = `nums ${back === true ? 'back' : back || ''}`; const box = app.ui.querySelector('#nums'); box.hidden = n == null || n <= 0; if (n > 0) { box.innerHTML = `<b>${n}</b>`; box.style.setProperty('--y', '0.075'); } }

  /** A run along the path (film.js makeRun): the game's own route, speed and camera. */
  beginRun(ev) {
    const p = this.pawns[ev.slot], cam = this.view ? this.view : null;
    this.camSlot = ev.slot; this.say(null);
    const c0 = cam ? deorbit(cam) : rollCam(ev.start), R = makeRun({ ...ev, camT: cam ? cam.tgt : null }, c0, 40);
    let clip = null, next = 0; if (R.bridge) this.bridge = { dir: R.bridge[0], f: -R.bridge[1] }; const cave = ev.start.track === 'volcano'; let left = this.count != null ? this.count : null;
    const aside = {};
    this.anim = { t: 0, dur: ev.dur, step: (f) => {
      const g = Math.min(f, R.total - 1), q = lerpRow(R.pos, g), y = lerpRow(R.yaw, g), c = lerpRow(R.cam, g), ox = cave ? VOLCANO_OFFSET.x : 0;
      Object.assign(p, { x: q[0] * U + ox, y: q[1] * U, z: q[2] * U, yaw: y * Math.PI / 180, q: null, clips: null, air: false }); this.put(p);
      const want = f < R.n + 8 ? R.clip[Math.floor(g)] : AIDS; if (want !== clip) { clip = want; this.play(p, want); }
      this.look({ ...orbit([c[3], c[4], c[5]], c[0], c[1], c[2]), cave });
      while (next < R.passes.length && f >= R.passes[next][0]) {
        const to = R.passes[next++][1]; Object.assign(p, { track: to.track, idx: to.idx, across: !!to.across });
        const type = to.track === 'island' ? ISLAND[to.idx].type : ''; if (left != null && !['vine', 'dragon', 'crates', 'volcanoOrNot', 'spike'].includes(type)) { left--; this.showCount(left); }
      }
      for (const o of Object.values(this.pawns)) if (o !== p && !aside[o.slot] && !o.spot) { // someone on a stop they are about to run over steps aside: 6 frames
        const k = R.passes.findIndex(([fr, to]) => to.idx === o.idx && to.track === o.track && !!to.across === !!o.across && f >= fr - 11 && f < fr);
        if (k >= 0) aside[o.slot] = { f, x: o.x, z: o.z, o };
      }
      for (const a of Object.values(aside)) if (!a.done) {
        const off = spotOffset(a.o.track, a.o.idx, Math.max(1, Object.values(this.pawns).filter((r) => r !== a.o && r !== p && r.track === a.o.track && r.idx === a.o.idx && r.spot > 0).length + 1)), k = clamp01((f - a.f) / 6);
        a.o.x = a.x + off.x * k; a.o.z = a.z + off.z * k; this.put(a.o); this.play(a.o, k < 1 ? RUN : AIDS); if (k >= 1) { a.done = true; a.o.spot = 1; }
      }
    }, end: () => { if (left != null) this.count = left > 0 ? left : null; this.showCount(this.count); const c = lerpRow(R.cam, R.total - 1); p.spot = 0; if (clip !== AIDS && this.queue.length === 0) this.play(p, AIDS); void c; } };
  }

  // ===================================================================== the recorded moments
  beginFilm(ev) {
    const F = new Film(ev), wait = ev.wait || 0, self = this, was = this.hold; this.dropHold(true);
    this.film = F; this.camSlot = ev.slot; this.hideHud(false); this.control = null; this.showCount(null); this.count = null;
    const text = ev.text ? this.fillNames(ev.text) : '', boxes = F.f.box || [];
    const actors = F.actors.map((a) => ({ ...a, p: this.pawns[a.slot] })).filter((a) => a.p);
    const props = this.takeProps(F, ev);
    if (ev.dice) this.dicebox.land(ev.dice.map((d) => (d.kind === 'who' ? { ...d, pool: d.pool } : d)), 0);
    if (ev.broke === 'spike') { /* the ball itself is one of the props */ }
    F.title = ev.name === 'spike.shatter' ? null : /^(vine|dragon|volcano|spike|final)/.test(ev.name) ? (/^final/.test(ev.name) ? 'The last gate!' : 'Challenge!') : /^(dino|tornado|ufo|eruption)/.test(ev.name) ? 'Surprise!' : null;
    F.fadeIn = ev.name === 'duel.back' ? 37 : 4;
    let steps = null;
    if (ev.count && !/^tornado/.test(ev.name)) { const a = stopAt(ev.starts[ev.slot]), b = stopAt(ev.ends[ev.slot]), ox = b && ev.ends[ev.slot].track === 'volcano' ? VOLCANO_OFFSET.x : 0; steps = { n: Math.abs(ev.count), end: [b.x * U + ox, 0, b.z * U], len: Math.hypot(a.x - b.x, a.z - b.z) * U || 1 }; }
    const erupted = ev.erupts ? new Set() : null;
    const show = (f) => { // f: the recording's own frame
      const c = F.camera(f); this.look(c); this.nowFilm = f;
      for (const a of actors) {
        const q = F.pose(a.w.at, f), ox = inside(...q.p) && c.cave ? VOLCANO_OFFSET.x : 0;
        Object.assign(a.p, { x: q.p[0] * U + ox, y: q.p[1] * U, z: q.p[2] * U, q: q.q, scale: q.s[1], clips: Film.clips(a.w.clips, f), air: true });
        a.p.group.visible = Film.on(a.w.on, f) || a.slot !== ev.slot; this.put(a.p);
        if (a.w.face) { let e = 0; for (const [k, x] of a.w.face) if (k <= f) e = x; this.faceOn(a.p, e); }
      }
      for (const x of props) {
        const on = Film.on(x.d.on, f); x.m.root.visible = on; if (!on) continue;
        const q = F.pose(x.d.at, f); if (!x.fixed) { x.m.root.position.set(...q.p); x.m.root.quaternion.set(...q.q); x.m.root.scale.set(...q.s); (c.cave ? this.cave3 : this.world3).add(x.m.root); }
        const cl = Film.clip(x.d.clips, f); if (cl) x.m.pose(cl[0], cl[1]); else x.m.pose(x.m.idle || null, 0);
      }
      if (/^vine/.test(ev.name)) { const c0 = (actors[0].p.clips || []).slice(-1)[0]; this.holder = c0 && /pm405_01|pm434_02/.test(c0[0]) ? actors[0].p : null; }
      this.title(F.title && ev.from < 26 && f > 26 && f < 104 ? F.title : null, Math.min(ramp(f, 26, 36), 1 - ramp(f, 96, 104)));
      if (steps) { const q = actors[0].p, d = Math.hypot(q.x - steps.end[0], q.z - steps.end[2]) / steps.len; if (f < 24) this.showCount(null); else this.showCount(Math.max(0, Math.ceil(Math.min(1, d) * steps.n - 0.15)), ev.count < 0); }
      const b = text && boxes.find((r) => f >= r[0] && f <= r[1]); this.say(b ? text : null, b ? Math.min(ramp(f, b[0], b[0] + 5), 1 - ramp(f, b[1] - 5, b[1])) : 0);
      if (erupted) { // it is out from the cut to the first burning rocks; a space they fall on turns red as the rock lands
        const S = F.f.shots, cut = S.length > 3 ? S[3][0] : 330, red = S.length > 4 ? S[4][0] : cut; this.notYetRed = f < red;
        if (f >= red && erupted.size === 1) { erupted.add(2); this.redIsland(); }
        if (f >= cut && !erupted.size) { erupted.add(1); this.lavaPending = new Set(F.rocks().map((r) => r[1])); this.setEruption(1); }
        if (this.lavaPending && this.lavaPending.size) { let hit = false; for (const [at, i] of F.rocks()) if (f >= at && this.lavaPending.delete(i)) hit = true; if (hit) this.paintTiles(); }
      }
    };
    const loop = (k) => (/^vine/.test(ev.name) ? was && was.now != null ? was.now + k : null : null);
    this.anim = { t: 0, dur: ev.dur, step: (f) => {
      if (f < wait) { const g = loop(f); if (g != null && was) { was.show(was.at(g)); return; } show(ev.from); return; }
      const g = Math.min(ev.to - 0.001, ev.from + f - wait); show(g);
      if (/^(rest|duel.back)/.test(ev.name)) this.black(1 - ramp(g, F.fadeIn, F.fadeIn + 18)); // (back from the minigame)
      if (ev.dice) this.rolled(ev, F, f, g);
    }, end: () => {
      this.dicebox.clear();
      if (ev.hold) { // it stands still (or swings on) here until Stop is pressed, or a path is picked
        const vine = /^vine/.test(ev.name), last = ev.hold - 1;
        const at = (g) => (vine ? (g < ev.hold ? g : ev.hold - VINE_SWING + ((g - ev.hold) % VINE_SWING)) : Math.min(last, g));
        this.hold = { ev, F, show, at, now: ev.to, props, actors, still: 0, done: (keepProps) => { for (const x of props) this.giveBack(x, null); void keepProps; } };
        if (text && !boxes.some((r) => r[1] < ev.to)) this.say(text, 1);
        return;
      }
      this.say(null); this.title(null); this.showCount(null); this.mark(null); this.holder = null; this.film = null;
      if (erupted) { this.lavaPending = null; this.notYetRed = false; this.paintTiles(); this.redIsland(); }
      if (ev.needs) this.needs = ev.needs;
      if (ev.broke) this.gone.add(ev.broke);
      for (const x of props) this.giveBack(x, ev);
      this.applyGone();
      for (const a of actors) {
        const to = ev.ends && ev.ends[a.slot]; this.faceOn(a.p, 0); a.p.group.visible = true;
        if (to) Object.assign(a.p, { track: to.track, idx: to.idx, across: !!to.across });
        const cl = a.p.clips && a.p.clips[a.p.clips.length - 1]; if (cl) { a.p.clip = cl[0]; a.p.clipAt = cl[1]; a.p.from = null; } a.p.clips = null; a.p.air = false; a.p.scale = 1;
        if (ev.to >= F.n && !this.s.board.over) a.p.spot = 0;
      }
      if (ev.count) this.hudKey = null;
      void self;
    } };
  }

  /** What the game puts over the picture once a moment's dice are still: the number, and a tick or a cross (when: the recordings). */
  rolled(ev, F, f, g) {
    const S = ev.still || 120, quick = /^volcano/.test(ev.name), M = F.f.mark, vals = ev.dice.map((d) => d.v), sum = vals.every(Number.isFinite) ? (ev.sum || vals.reduce((a, b) => a + b, 0)) : 0;
    if (f > S + (quick ? 10 : ROLL.still)) this.dicebox.clear();
    this.mark(M && g >= M[0] && g <= M[1] ? M[2] : null, M ? g - M[0] : 0);
    if (!sum || ev.count) return;
    let n = null, y = 0.1, kind = '';
    if (/^dragon/.test(ev.name)) { if (f >= S + 29 && M && g < M[1] + 32) n = sum; kind = 'go'; }
    else if (/^vine/.test(ev.name)) { const off = actorsOf(F).clips.find((c) => c[0] > ev.from + S && !/pm405_01|pm434_02/.test(c[1])), end = (off ? off[0] : ev.to) + 16; if (f >= S + 20 && g < end) n = Math.max(1, Math.min(sum, 1 + Math.ceil((end - 30 - g) / VINE_SWING))); kind = 'go'; }
    else if (/^final/.test(ev.name)) {
      if (f >= S + 28) { n = sum; y = lerp(0.42, 0.1, ramp(f, S + 76, S + 86)); }
      if (ev.name === 'final.win') { const hits = [535, 560, 592, 625, 660, 692].filter((q) => g >= q).length; n = n && Math.round(sum * (1 - hits / 6)); }
    }
    this.showCount(n || null, kind); if (n) app.ui.querySelector('#nums').style.setProperty('--y', y.toFixed(3));
  }
  /** Ours to look at: a tick or a cross, drawn stroke by stroke. */
  mark(kind, f = 0) {
    const el = app.ui.querySelector('#mark'); if (!el) return;
    if (!kind) { if (!el.hidden) el.hidden = true; return; }
    el.hidden = false; if (el.dataset.k !== kind) { el.dataset.k = kind; const d = kind === 'yes' ? ['M14 52 L40 78 L88 22'] : ['M20 20 L80 80', 'M80 20 L20 80']; el.innerHTML = `<svg viewBox="0 0 100 100">${['edge', 'ink'].map((c) => d.map((q, i) => `<path class="${c}" data-i="${i}" pathLength="100" d="${q}"/>`).join('')).join('')}</svg>`; }
    const n = kind === 'yes' ? 1 : 2; el.querySelectorAll('path').forEach((q) => { const k = clamp01((f - 4 - q.dataset.i * 9) / (n > 1 ? 9 : 16)); q.style.strokeDashoffset = 100 - 100 * k; q.style.opacity = k > 0 ? 1 : 0; });
  }

  /** The frame a moment waits on: things go on moving while the player makes up their mind. */
  tickHold(dt) {
    const h = this.hold; if (!h || this.anim) return;
    h.now += dt * 60; const f = h.at(h.now); h.show(f);
    if (f >= h.ev.hold - 1.001 && !/^vine/.test(h.ev.name)) { h.still += dt * 60; for (const a of h.actors) for (const c of a.p.clips || []) c[1] += h.still; }
  }
  dropHold(toFilm) { const h = this.hold; if (!h) return; this.hold = null; h.done(toFilm); }

  /** The pieces a moment moves: the board's own where it keeps them, else brought in for it. */
  takeProps(F, ev) {
    const out = [], swap = ev.swap || {};
    for (const d of F.f.props || []) {
      if (d.c) continue; // (drawn over the picture, with the dice: not part of the board)
      const v = d.at.map((t) => (typeof t === 'number' ? t : t[1][0])), name = swap[d.m] || d.m;
      const own = this.statics.find((s) => s.name === name && !s.taken && Math.abs(s.home.p[0] - v[0]) < 40 && Math.abs(s.home.p[2] - v[2]) < 40 && Math.abs(s.home.p[1] - v[1]) < 60);
      if (own) { own.taken = true; out.push({ m: own, d, own: true }); continue; }
      const m = makeModel(this.T, name); if (!m) continue;
      this.world3.add(m.root); m.root.visible = false; out.push({ m, d: swap[d.m] && d.clips ? { ...d, clips: d.clips.map((c) => [c[0], c[1] && c[1].replace(d.m, name), c[2], c[3]]) } : d });
    }
    const has = (n) => out.some((x) => x.m.name === n);
    this.hidden = this.statics.filter((s) => (s.name === 'm001_35l' && has('m001_35')) || (s.name === 'm001_62' && has('m001_60')));
    for (const s of this.hidden) s.root.visible = false;
    return out;
  }
  giveBack(x, ev) {
    if (x.own) { const m = x.m; m.taken = false; m.root.visible = true; m.root.position.set(...m.home.p); this.world3.add(m.root); m.pose(m.idle, m.still || 0); } else x.m.dispose();
    for (const s of this.hidden || []) s.root.visible = true; this.hidden = null; void ev; this.applyGone();
  }

  faceOn(p, n) {
    const cm = p && p.fflHead && p.fflHead.userData && p.fflHead.userData.charModel;
    if (!cm || (p.face || 0) === n) return;
    try { cm.setExpression(n); p.face = n; } catch (e) { /* this head was made without that face */ }
  }

  // ===================================================================== the start and the rounds
  /** Ours: everyone in their line at the start, a pan along them, the title, and the guide's welcome. */
  beginIntro(ev) {
    const c = stopAt({ track: 'island', idx: 0 }), n = ev.dur * FRAME, intro = app.ui.querySelector('#intro'), plates = app.ui.querySelector('#plates');
    this.hideHud(true); this.black(1); this.camSlot = ev.order[0]; this.arrange(ev.order[0]);
    plates.innerHTML = ev.order.map((i) => `<div class="wp-plate" style="--c:${PLAYER_COLORS[i].hex}"><img src="${this.faceUrl(i)}" alt=""><span>${esc(this.nameOf(i))}</span></div>`).join('');
    for (const p of Object.values(this.pawns)) this.play(p, 'pm000_15');
    this.anim = { t: 0, dur: ev.dur, step: (f) => {
      this.black(Math.max(1 - ramp(f, 2, 20), ramp(f, n - 20, n - 2)));
      const base = rollCam({ track: 'island', idx: 0 }); this.look({ ...orbit([c.x, c.y + 150, c.z], base[0], base[1], base[2]), cave: false });
      intro.hidden = !(f > 20 && f < n * 0.55); this.say(f > n * 0.58 && f < n - 24 ? 'Welcome to Party Island! First to the summit wins. Roll the dice and off you go!' : null, 1);
      if (f > n * 0.5) for (const p of Object.values(this.pawns)) if (p.clip === 'pm000_15') this.play(p, AIDS);
    }, end: () => { intro.hidden = true; this.say(null); this.black(1); } };
  }

  /** The round's title over the whole island, as the game shows it (its recording: `round`), then black and the first player. */
  beginRound(ev) {
    const F = new Film({ name: 'round', slot: ev.order[0], starts: {}, ends: {} }), el = app.ui.querySelector('#roundTitle'), n = ev.dur * FRAME, start = F.f.shots[1] ? F.f.shots[1][0] : 24, dark = this.blackNow === 1; this.hideHud(true); this.showCount(null); this.count = null;
    this.anim = { t: 0, dur: ev.dur, step: (f) => {
      const g = dark ? f + start : f; this.look(F.camera(Math.min(F.n - 1, Math.max(g < start ? 0 : start, g))));
      if (g < start && !dark) this.look(this.view);
      this.black(Math.max(g < start ? ramp(g, start - 21, start - 3) : 1 - ramp(g, start, start + 18), ramp(f, n - 20, n - 2)));
      const a = Math.min(ramp(g, start + 24, start + 32), 1 - ramp(f, n - 30, n - 22)); el.hidden = a <= 0; el.style.opacity = a; el.className = 'wp-round'; el.innerHTML = `<b>Round ${ev.round}</b>`;
    }, end: () => { el.hidden = true; this.black(1); this.hudKey = null; } };
  }

  // ===================================================================== every frame
  tickPawns(dt) {
    const d = dt * 60;
    for (const p of Object.values(this.pawns)) {
      const wp = p.group.userData.wp; if (!wp) continue;
      if (wp.rest) wp.rest();
      if (p.clips) { p.clips.forEach((c, i) => wp.pose(this.clipName(c[0]), c[1], i ? c[2] : 1)); continue; }
      p.clipAt += d; p.fade = Math.min(15, (p.fade ?? 15) + d);
      const C = CLIP_TABLE[p.clip];
      if (C && !C.loop && p.clipAt >= C.frames && p.clip !== RUN) this.play(p, p.clip === AIDS ? 'pm000_17' : AIDS);
      else if (C && C.loop && p.clipAt >= C.frames * 2 && (p.clip === AIDS || p.clip === 'pm000_17')) this.play(p, p.clip === AIDS ? 'pm000_17' : AIDS); // (they shift about: the game's two idles, in turn)
      if (p.from && p.fade < 15) { p.from[1] += d; wp.pose(this.clipName(p.from[0]), p.from[1]); wp.pose(this.clipName(p.clip), p.clipAt, p.fade / 15); } else wp.pose(this.clipName(p.clip), p.clipAt);
    }
  }
  clipName(c) { return CLIP_TABLE[c] ? c : AIDS in CLIP_TABLE ? AIDS : 'idle'; }

  /** The vine: its rope hangs from the tree, and runs straight to the hand of whoever holds it. */
  aimRope() {
    const r = this.statics.find((m) => m.name === 'm001_20'); if (!r) return;
    const T = this.T, h = this.holder, v = (this.ropeV ||= { a: new T.Vector3(), b: new T.Vector3(), d: new T.Vector3(0, -1, 0) }), now = v.now ||= new T.Vector3(0, -1, 0);
    let want = v.b.set(0, -1, 0);
    if (h) { h.group.updateWorldMatrix(true, true); const b = h.group.userData.wp.bones; b.hook_L_hand.getWorldPosition(v.a); b.hook_R_hand.getWorldPosition(want); want.add(v.a).multiplyScalar(0.5 / U).sub(v.a.set(...r.home.p)); want.normalize(); now.copy(want); } else now.lerp(want, 0.08).normalize();
    r.root.quaternion.setFromUnitVectors(v.d, now);
  }

  /** The rope bridge gives under whoever crosses it, and swings on for a second: its boards as recorded. */
  swayBridge(dt) {
    const b = this.bridge; if (!b || !films()) return;
    const [, len, T] = films().runs.bridge[b.dir]; b.f += dt * 60;
    const boards = (this.boards ||= this.statics.filter((m) => m.name === 'm001_22').map((m) => ({ m, q: m.root.quaternion.clone(), i: T.reduce((k, t, j) => (Math.abs(at(t[2], 0) - m.home.p[2]) < Math.abs(at(T[k][2], 0) - m.home.p[2]) ? j : k), 0) })));
    for (const { m, i, q } of boards) {
      if (b.f < 0 || b.f >= len) { m.root.position.set(...m.home.p); m.root.quaternion.copy(q); continue; }
      const v = T[i].map((t) => at(t, b.f)); m.root.position.set(v[0], v[1], v[2]); m.root.quaternion.set(v[3], v[4], v[5], v[6]).normalize();
    }
    if (b.f >= len) this.bridge = null;
  }

  tickWorld(dt) {
    this.aimRope(); this.swayBridge(dt);
    if (this.board && this.board.tick) this.board.tick(dt); // the map's own motion: the water runs (see world/water.js)
    for (const m of this.statics) if (!m.taken && m.idle && m.still == null) m.pose(m.idle, this.t * 60);
    for (const m of this.statics) if (!m.taken && m.still != null) m.pose(m.idle, m.still);
    if (this.lavaFlow && this.lavaFlow.root.visible) this.lavaFlow.pose('m001_41_2', this.t * 60);
    if (this.camera) { for (const m of this.statics) m.face(this.camera); }
    const el = app.ui.querySelector('#loadnote');
    if (el && !this.debugNote) { const msg = this.loadError ? 'The island could not load: ' + this.loadError : !this.readyAll ? 'Loading the island\u2026' : ''; if (el.textContent !== msg) { el.textContent = msg; el.style.display = msg ? 'block' : 'none'; } }
  }

  /** The guide's box: ours, open when (and for as long as) the real game's is. */
  say(text, k = 1) {
    const b = app.ui.querySelector('#say'); if (!b) return;
    if (!text) { if (!b.hidden) b.hidden = true; return; }
    b.hidden = false; b.style.opacity = k; const p = b.querySelector('#sayText'); if (p.dataset.t !== text) { p.dataset.t = text; p.innerHTML = text; }
  }

  // ===================================================================== HUD, map, dev tools (as before)
  onRoster() { if (!this.broken && this.idle) this.refreshHud(); }

  /** The 3D canvas is exactly the 16:9 stage; main.js centers it and letterboxes the rest. */
  resize() {
    if (this.broken) return;
    const w = Math.max(1, Math.round(VIRTUAL.w * app.view.scale)), h = Math.max(1, Math.round(VIRTUAL.h * app.view.scale));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = VIRTUAL.w / VIRTUAL.h;
    this.camera.updateProjectionMatrix();
  }

  onResize() { this.resize(); }

  tex(text, opts) {
    const key = text + JSON.stringify(opts || {});
    return (this.texCache[key] ||= labelTexture(this.T, text, opts));
  }

  /** The spaces are part of the map model; here we only remember what each one is. The model itself arrives a moment later. */
  buildWorld() {
    this.tileTexCache = {}; this.spinners = [];
    for (const [track, nodes] of [['island', ISLAND], ['volcano', VOLCANO]]) {
      nodes.forEach((node, i) => {
        const real = i > 0 && i < nodes.length - 1; // the first and last stop of each track are places, not space tiles
        // island: the map's own number for the tile at this stop (the challenge stars have none)
        this.tiles[track][i] = { node, label: LABELS[node.type], id: track === 'island' ? SPACE_IDS[i] : real ? 100 + i : null };
      });
    }
    if (!app.loadBoard) return;
    this.loading = true;
    app.loadBoard().then((board) => { this.loading = false; if (!this.left) this.attachBoard(board); })
      .catch((e) => { this.loading = false; this.loadError = String(e && e.message || e); });
  }

  /** Draws each space's icon onto its tile in the map model (plain spaces keep the map's own blank tile). */
  paintTiles() {
    if (!this.board) return;
    const n = this.eruptionCount || 0;
    for (const track of ['island', 'volcano']) {
      this.tiles[track].forEach((t, i) => {
        if (!t || t.id == null || t.node.type === 'blank') return;
        const k = track === 'island' && this.lavaPending && this.lavaPending.has(i) ? n - 1 : n; // (during the eruption: red once a meteor has hit it)
        const lava = k > 0 && track === 'island' && !LAVA_TYPES.has(t.node.type) ? k : 0;
        const key = `${t.node.type}|${lava}|${t.dim ? 1 : 0}`;
        if (t.painted === key) return;
        t.painted = key;
        const tex = this.tileTex(t.node.type, lava ? `-${4 * lava}` : t.label, !!lava);
        this.board.setSpaceTexture(track, t.id, tex);
        // the map draws its two volcano-teleport tiles (on spaces 27 and 66) as one extra mesh, space 121, over those spaces
        const warp = track === 'island' && t.node.type === 'skull' && this.board.spaceMeshes && this.board.spaceMeshes.island.get(121);
        if (warp) { this.board.setSpaceTexture('island', 121, tex); const own = this.board.spaceMeshes.island.get(t.id); if (own) own.visible = false; }
      });
    }
  }

  /** Cached glossy tile art for a space. */
  tileTex(type, text, erupt) {
    const key = `${type}|${text}|${erupt ? 1 : 0}`;
    if (!this.tileTexCache[key]) {
      const t = canvasTex(this.T, tileCanvas(type, text || '', TILE_COLORS[type] || '#f4efe0', erupt));
      try { t.anisotropy = 4; } catch (e) { /* older GPUs */ }
      this.tileTexCache[key] = t;
    }
    return this.tileTexCache[key];
  }

  /** A player's Mii data (base64): theirs from the lobby, or a guest Mii (computer players, or no Mii made yet). */
  miiDataOf(slot) { return (this.s && this.s.roster && this.s.roster.players && this.s.roster.players[slot] && this.s.roster.players[slot].mii) || GUEST_MIIS[slot % GUEST_MIIS.length]; }

  /**
   * The Miis (head and body, drawn in FFL's shader) lit from the island's sun: FFL's light is given in the camera's view,
   * so it is worked out each frame from where the sun is; half of it stays FFL's own light (from over the camera's
   * shoulder), so a face is never left in shadow.
   */
  lightMiis() {
    if (!this.miiRenderer || !this.pawns || !this.sun) return;
    const T = this.T, L = (this._miiLight ||= { sun: new T.Vector3(), ffl: new T.Vector3(-0.4531539381, 0.4226179123, 0.7848858833), dir: new T.Vector3() });
    L.sun.copy(this.sun.position).normalize().transformDirection(this.camera.matrixWorldInverse);
    L.dir.copy(L.sun).multiplyScalar(0.6).addScaledVector(L.ffl, 0.4).normalize();
    for (const p of Object.values(this.pawns)) {
      if (!p || !p.group) continue;
      if (!p.fflMats || p.fflMatsN !== p.group.children.length) { p.fflMats = []; p.group.traverse((o) => { if (o.material && o.material.uniforms && o.material.uniforms.u_light_dir) p.fflMats.push(o.material); }); p.fflMatsN = p.group.children.length; }
      for (const m of p.fflMats) m.uniforms.u_light_dir.value.copy(L.dir);
    }
  }

  /** The real Mii heads (FFL), once the Mii renderer has loaded; until then (or without it) the stand-in heads stay. */
  loadMiiHeads() {
    const token = (this.headToken = {});
    loadMiiRenderer().then((F) => {
      if (!F || this.headToken !== token || this.left || !this.pawns || !this.renderer) return;
      this.miiRenderer = F;
      for (const p of Object.values(this.pawns)) {
        try { if (p.group.userData.wp) shadeLikeFace(this.T, p.group.userData.wp, F); } catch (e) { /* the body keeps its plain materials */ }
        if (!p.mii) continue;
        try { p.fflHead = fitFFLHead(p.head, F.head(p.mii.ffl, this.renderer, [0, 1, 2, 3, 4, 5, 6])); p.face = 0; } catch (e) { /* this Mii keeps the stand-in head */ } // (with Wii Party's seven faces, for the sequences)
        p.fflMats = null; // (lightMiis finds the new materials)
        try { const c = p.group.userData.caster; if (c) c.rebuild(); } catch (e) { /* the shadow keeps the old head's shape */ }
        const slot = p.slot; // and their face in the turn-order strip
        miiFace(this.miiDataOf(slot), parseMii).then((url) => {
          if (!url || this.headToken !== token || typeof Image === 'undefined') return;
          const im = new Image();
          im.onload = () => { (this.miiFaceImg ||= {})[slot] = im; if (this.faces) delete this.faces[slot]; this.hudKey = null; };
          im.src = url;
        });
      }
    });
  }

  /** Host messages may name players as {slot}; fill in their names here. */
  fillNames(text) { return esc(text).replace(/\{(\d+)\}/g, (m, d) => esc(this.nameOf(Number(d)))); }

  nameOf(slot) { return this.s.roster?.players[slot]?.name || `Player ${slot + 1}`; }

  /** Volcano eruptions: every non-blank space on the island turns into a red lava -4 (-8, -12... when they stack). */
  setEruption(n) {
    this.eruptionCount = n;
    this.paintTiles(); this.redIsland();
  }
  /** While the volcano is out: the game's red sky, the lava on its sides, and the whole island in a red shade. */
  redIsland() {
    const on = !!this.eruptionCount && !this.notYetRed, f = this.scene3d && this.scene3d.fog; if (!this.board || !f) return;
    this.board.sky.traverse((o) => { if (o.name === 'm001_42') o.visible = on; if (o.name === 'm001_05') o.visible = !on; });
    if (this.lavaFlow) this.lavaFlow.root.visible = on;
    { // (how much redder: measured on the recordings, the same frame with and without)
      const day = (this.dayColor ||= new WeakMap()), seen = new Set();
      for (const g of [this.board.island, ...this.statics.map((m) => m.root)]) g.traverse((o) => { for (const m of o.isMesh ? [].concat(o.material) : []) if (m.color && !seen.has(m)) { seen.add(m); if (!day.has(m)) { const c = m.color.clone(); if (m.userData.red) c.setRGB(c.r / 1.1, c.g / 0.75, c.b / 0.64); day.set(m, c); } const c = day.get(m); m.userData.red = on; m.color.setRGB(c.r * (on ? 1.1 : 1), c.g * (on ? 0.75 : 1), c.b * (on ? 0.64 : 1)); } });
    }
    if (on && this.ambience !== 'volcano') { f.color.setRGB(1, 0.15, 0.1); f.near = -1150; f.far = 8850; }
    else if (this.ambience !== 'volcano') { f.color.set(0x96cdff); f.near = 80; f.far = 960; }
  }

  controlBanner(c) {
    const who = esc(this.nameOf(c.slot));
    return c.type === 'choose' ? `${who}<small>${esc(c.label || 'Pick a path')}</small>`
      : `${who} is rolling${c.label ? `<small>${esc(c.label)}</small>` : ''}`;
  }

  /** Only the place the camera is in is drawn: the volcano's inside would otherwise show on the island's horizon. */
  showArea(track) {
    if (!this.board) return;
    const cave = track === 'volcano';
    this.board.island.visible = !cave; this.board.sky.visible = !cave; this.board.volcano.visible = cave;
    if (this.world3) { this.world3.visible = !cave; this.cave3.visible = cave; }
  }

  /**
   * Lay a player's shadow on whatever is really under them (a space, a slope, a step, a statue's platform), tilted to
   * match it: five short rays straight down find the surface and its slope. In the sky it stays down there, smaller
   * and fainter. The shadow lives in the scene itself (not in the player), so the player's lean does not tilt it.
   */
  placeShadow(pawn, sh, flying) {
    const T = this.T, g = pawn.group;
    if (sh.parent === g && this.scene3d) { g.remove(sh); this.scene3d.add(sh); }
    sh.visible = g.visible !== false && pawn.scale > 0.05;
    if (!sh.visible) return;
    const x = g.position.x, y = g.position.y, z = g.position.z;
    const key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)},${pawn.groundY}`;
    if (pawn.shadowKey !== key) {
      pawn.shadowKey = key;
      const from = flying ? y : y + 1.2, far = flying ? Math.max(4, y - (pawn.groundY ?? y) + 6) : 3.2;
      const hit = (dx, dz) => this.groundHit(x + dx, from, z + dz, far);
      const c = hit(0, 0);
      let gy = c ? c.y : (flying ? pawn.groundY : y - 0.02), n = { x: 0, y: 1, z: 0 };
      if (c) {
        const R = 0.55, ax = hit(R, 0), bx = hit(-R, 0), az = hit(0, R), bz = hit(0, -R);
        const sx = ax && bx && Math.abs(ax.y - bx.y) < 1.4 ? (ax.y - bx.y) / (2 * R) : 0;      // a step edge is not a slope
        const sz = az && bz && Math.abs(az.y - bz.y) < 1.4 ? (az.y - bz.y) / (2 * R) : 0;
        const l = Math.hypot(sx, 1, sz); n = { x: -sx / l, y: 1 / l, z: -sz / l };
      }
      pawn.shadowAt = { y: gy, n };
    }
    const at = pawn.shadowAt, h = Math.max(0, y - at.y), k = 1 / (1 + h * 0.06);
    sh.position.set(x, at.y + 0.03, z);
    this.upAxis ||= new T.Vector3(0, 1, 0); this.tmpN ||= new T.Vector3();
    if (sh.quaternion.setFromUnitVectors) sh.quaternion.setFromUnitVectors(this.upAxis, this.tmpN.set(at.n.x, at.n.y, at.n.z));
    const s = (g.scale.x || 1) * k; sh.scale.set(s, s, s);
    sh.material.opacity = 0.28 * k;
    const caster = g.userData && g.userData.caster;
    if (caster && caster.twins.length) { // the Mii's own shape, laid along the sun's light on the same ground
      sh.visible = false;
      const L = this.sun ? this.sun.position : { x: 60, y: 100, z: 40 }, l = Math.hypot(L.x, L.y, L.z) || 1;
      caster.set({ x, y: at.y + 0.03, z }, at.n, { x: -L.x / l, y: -L.y / l, z: -L.z / l }, 0.3 * k);
    }
  }

  /** The first solid, visible surface straight below a point (the island or the volcano's inside), or null. */
  groundHit(x, y, z, far) {
    const T = this.T, b = this.board;
    if (!b || !T.Raycaster) return null;
    this.ray ||= new T.Raycaster(); this.down ||= new T.Vector3(0, -1, 0); this.rayFrom ||= new T.Vector3();
    this.ray.set(this.rayFrom.set(x, y, z), this.down); this.ray.far = far;
    const hits = this.ray.intersectObject(b.volcano && b.volcano.visible ? b.volcano : b.island, true);
    if (!Array.isArray(hits)) return null;
    for (const h of hits) {
      const m = h.object, mat = m.material;
      if (!mat || mat.blending === T.AdditiveBlending || (mat.transparent && mat.opacity < 0.5) || (mat.name || '').startsWith('tms')) continue;
      let o = m, seen = true; while (o) { if (o.visible === false) { seen = false; break; } o = o.parent; }
      if (seen) return { y: h.point.y };
    }
    return null;
  }

  buildHud() {
    app.ui.innerHTML = `
      <div class="wp-left" id="left" hidden><span class="wp-left-label">Left:</span><span class="wp-left-n" id="leftn"></span></div>
      <div class="wp-order" id="order" aria-label="Turn order"></div>
      <div class="wp-map"><canvas id="mm" width="360" height="360" aria-label="Map of every player's position"></canvas></div>
      <button class="wp-pause" data-act="pause" aria-label="Pause"><span></span><span></span></button>
      <div id="banner" class="banner"></div>
      <div id="intro" class="wp-intro" hidden><div class="wp-intro-head">Party Island</div><div class="wp-plates" id="plates"></div></div>
      <div id="roundTitle" class="wp-round" hidden></div>
      <div id="loadnote" style="display:none;position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);background:rgba(16,40,60,.85);color:#fff;font:bold 22px sans-serif;padding:14px 22px;border-radius:14px"></div>
      <div id="nameBar" class="nb" hidden><span></span></div>
      <div id="nums" class="nums" hidden></div>
      <div id="mark" class="mark" hidden></div>
      <div id="say" class="say" hidden><b id="sayBy">Pip</b><p id="sayText"></p></div>
      <div id="duel" class="duel" hidden></div>
      <canvas id="ptrs" class="ptrs" width="1280" height="720" aria-hidden="true"></canvas>
      <div id="counter" class="counter" hidden aria-live="polite"></div>
      <div class="hud-bottom">
        <div id="turnmsg" class="turnmsg"></div><br>
        <button id="stop" class="btn big" data-act="stop" hidden>Stop</button>
        <span id="choices" class="row" hidden></span>
      </div>
      <div id="pause" class="pause" hidden>
        <div class="pause-card" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <div class="pause-sub" id="pauseSub"></div>
          <div class="standings" id="standings"></div>
          <div class="pause-btns">
            <button class="btn big" data-act="resume">Resume</button>
            ${this.s.role === 'host' ? '<button class="btn" data-act="lobby">Back to lobby</button>' : ''}
            <button class="btn ghost" data-act="leave">Leave game</button>
            ${this.s.offline ? '<button class="btn ghost" data-act="dev">Dev tools (` key)</button>' : ''}
          </div>
          <div class="pause-build">build ${BUILD}</div>
        </div>
      </div>
      <div id="dev" class="dev" hidden></div>
      <div id="fade" class="fade"><div id="fadeName" class="fade-name"></div></div>`;
    this.mm = app.ui.querySelector('#mm').getContext('2d');
    // while you are picking a 1v1 opponent, your mouse drives your custom pointer (the one from the pointer test), and everyone sees it
    this.unhookPointer();
    this.onPtr = (e) => {
      if (!app.toNormalized) return;
      const p = app.toNormalized(e.clientX, e.clientY);
      this.mouse = { x: p.x, y: p.y }; // always remembered, so the pointer starts where your mouse already is
      const c = this.duelShown;
      if (c && c.slot === this.s.mySlot) this.s.sendPointer(p.x, p.y, e.buttons);
    };
    for (const ev of PTR_EVENTS) addEventListener(ev, this.onPtr);
    this.hudKey = null; this.paused = false; this.pausedHard = false;
    app.ui.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'dev') { this.setPaused(false); this.toggleDev(true); return; }
      if (act === 'devclose') { this.toggleDev(false); return; }
      if (act && act.startsWith('dev:')) { const d = e.target.closest('[data-v]')?.dataset; this.devDo(act.slice(4), d?.v, d?.l); return; }
      if (act === 'pause') this.setPaused(true);
      else if (act === 'resume') this.setPaused(false);
      else if (this.paused && act !== 'lobby' && act !== 'leave') return;
      else if (act === 'stop') this.doStop();
      else if (act === 'choose') this.doChoose(Number(e.target.closest('[data-o]').dataset.o));
      else if (act === 'lobby') { this.setPaused(false); this.s.backToLobby(); }
      else if (act === 'leave') { this.setPaused(false); app.leave(); }
    };
  }

  /** A quick panel for trying things out: set the next roll, or put yourself right before any kind of space. */
  toggleDev(on = !this.devOpen) {
    if (!this.s.offline) return;
    this.devOpen = !!on;
    const el = app.ui.querySelector('#dev');
    if (!el) return;
    el.hidden = !this.devOpen;
    if (this.devOpen) this.fillDev();
  }

  fillDev(msg = '') {
    const el = app.ui.querySelector('#dev'), b = this.s.game && this.s.game.board;
    if (!el || !b) return;
    const yours = this.devReady(), p = this.devPending;
    this.devShownReady = yours;
    const btn = (act, v, label) => `<button class="btn small${p && p.act === act && p.v === String(v) ? ' on' : ''}" data-act="dev:${act}" data-v="${v}" data-l="${esc(String(label))}">${label}</button>`;
    const spaces = [['plus5', '+ space'], ['minus4', '- space'], ['ufo', 'UFO'], ['tornado', 'Tornado'], ['skull', 'Skull'], ['volcano', 'Volcano erupts'],
      ['mg11', '1 vs 1'], ['mgRest', '1 vs Rest'], ['statueBlue', 'Blue statue'], ['statueRed', 'Red statue'], ['dino', 'Dino'], ['blank', 'Blank']];
    const challenges = [['vine', 'Vine'], ['dragon', 'Dragon wall'], ['crates', 'Crates'], ['volcanoOrNot', 'Volcano or not'], ['spike', 'Spike ball'], ['final', 'Summit']];
    el.innerHTML = `<div class="dev-card" role="dialog" aria-label="Dev tools">
      <div class="dev-head"><strong>Dev tools</strong><span class="dev-sub">${p ? `Waiting for your dice: you go to <b>${esc(p.label)}</b> as soon as they spin. <button class="btn small ghost" data-act="dev:cancel" data-v="0">Cancel</button>` : yours ? 'Pick a spot: your dice go away and you land there.' : 'Pick a spot: you go there as soon as your dice spin on your turn.'}</span>
        <button class="btn small ghost" data-act="devclose">Close (\`)</button></div>
      ${msg ? `<div class="dev-msg">${esc(msg)}</div>` : ''}
      <div class="dev-sec">Land on a space <small>(the next one of that kind ahead of you)</small></div>
      <div class="dev-row">${spaces.map(([t, l]) => btn('land', t, l)).join('')}</div>
      <div class="dev-sec">Challenges <small>(you land on its star and it starts)</small></div>
      <div class="dev-row">${challenges.map(([t, l]) => btn('land', t, l)).join('')}</div>
      <div class="dev-sec">Other</div>
      <div class="dev-row">${btn('volcano', 1, 'Into the volcano')}${btn('start', 1, 'Back to the start')}</div>
      <div class="dev-sec">Set the next roll <small>(the next dice anyone stops${b.rigNext != null ? `; now set to ${b.rigNext}` : ''})</small></div>
      <div class="dev-row">${Array.from({ length: 12 }, (_, i) => btn('roll', i + 1, i + 1)).join('')}${btn('roll', 0, 'Random')}</div>
    </div>`;
  }

  /** Your own dice are spinning on a normal roll: a dev jump can happen right now. */
  devReady() {
    const b = this.s.game && this.s.game.board;
    return !!b && this.canStop() && !(this.control && this.control.wheel) && !b.step;
  }

  devTarget(act, v) {
    const b = this.s.game && this.s.game.board, cur = b.positions[this.s.mySlot];
    if (act === 'land') {
      const from = cur.track === 'island' ? cur.idx : 0;
      let idx = ISLAND.findIndex((n, i) => i > from && n.type === v);
      if (idx < 0) idx = ISLAND.findIndex((n) => n.type === v);
      return idx > 0 ? { track: 'island', idx } : null;
    }
    if (act === 'volcano') return { track: 'volcano', idx: 0 };
    if (act === 'start') return { track: 'island', idx: 0 };
    return null;
  }

  devDo(act, v, label = v) {
    const b = this.s.game && this.s.game.board;
    if (!b) return;
    if (act === 'roll') { b.rigNext = Number(v) || null; this.fillDev(Number(v) ? `Next roll: ${v}` : 'Next roll: random'); return; }
    if (act === 'cancel') { this.devPending = null; this.fillDev(); return; }
    if (!this.devTarget(act, v)) { this.fillDev('There is no space like that.'); return; }
    this.devPending = { act, v: String(v), label: String(label) };
    if (this.devReady()) this.devTick();
    else this.fillDev(); // not your dice yet: it happens by itself as soon as they spin
  }

  /** Every frame: carry out a waiting dev jump once your dice spin, and keep the panel's text current. */
  devTick() {
    if (this.devPending && this.devReady()) {
      const p = this.devPending, at = this.devTarget(p.act, p.v);
      this.devPending = null;
      if (at && this.s.devJump(at)) { this.toggleDev(false); return; }
      if (this.devOpen) this.fillDev('That did not work. Try again while your dice spin.');
      return;
    }
    if (this.devOpen && this.devShownReady !== this.devReady()) this.fillDev();
  }

  /** The pause menu. Offline (only CPU players) the game really stops; online it keeps going for everyone else. */
  setPaused(on) {
    on = !!on;
    if (on === this.paused) return;
    this.paused = on;
    const hard = on && !!this.s.offline && this.s.role === 'host';
    this.pausedHard = hard;
    if (this.s.setPaused) this.s.setPaused(hard);
    const el = app.ui.querySelector('#pause');
    if (el) el.hidden = !on;
    if (on) this.fillPause();
    this.refreshHud();
  }

  fillPause() {
    const b = this.s.board;
    if (!b) return;
    const hold = !!this.holdHud, round = hold ? Math.max(1, b.round - 1) : b.round;
    app.ui.querySelector('#pauseSub').textContent = `Round ${round}` + (this.pausedHard ? '' : ' \u00b7 the game keeps going for everyone else');
    const rows = Object.keys(b.positions).map(Number).map((i) => ({ i, left: this.leftFor(i) })).sort((x, y) => x.left - y.left);
    app.ui.querySelector('#standings').innerHTML = rows.map(({ i, left }) => {
      const c = PLAYER_COLORS[i], tier = !hold && b.tiers && b.tiers[i];
      const inV = this.pawns[i] && this.pawns[i].track === 'volcano';
      return `<div class="st-row" style="--c:${c.hex};--ink-on:${c.ink}"><img class="st-face" alt="" src="${this.faceUrl(i)}">
        <span class="st-name">${esc(this.nameOf(i))}</span><span class="st-meta">${inV ? 'in the volcano \u00b7 ' : ''}${left} left</span>
        ${tier ? `<span class="pill tier-${tier}">${tier[0].toUpperCase()}${tier.slice(1)} die</span>` : ''}</div>`;
    }).join('');
  }

  setBanner(html) { this.bannerText = html; app.ui.querySelector('#banner').innerHTML = ''; } // (no captions for now: the final text boxes come later. The text is kept for the test scripts)
  clearBanner() { app.ui.querySelector('#banner').innerHTML = ''; }

  canStop() {
    const c = this.control;
    return !!c && c.type === 'roll' && c.slot === this.s.mySlot && this.idle && !this.stopSent && !this.paused;
  }

  clearBanner() { app.ui.querySelector('#banner').innerHTML = ''; }

  canStop() {
    const c = this.control;
    return !!c && c.type === 'roll' && c.slot === this.s.mySlot && this.idle && !this.stopSent && !this.paused;
  }

  canChoose() {
    const c = this.control;
    return !!c && c.type === 'choose' && c.slot === this.s.mySlot && this.idle && !this.stopSent && !this.paused;
  }

  doStop() {
    if (!this.canStop()) return;
    this.stopSent = true;
    this.s.stop();
    this.refreshHud();
  }

  doChoose(option) {
    if (!this.canChoose()) return;
    this.stopSent = true;
    this.s.choose(option);
    this.refreshHud();
  }

  refreshHud() {
    const b = this.s.board, r = this.s.roster;
    if (!b || !r) return;
    const hold = !!this.holdHud; // hold: between rounds, nothing about the next round yet
    this.hudKey = null; // the order strip and the "Left" banner are redrawn on the next frame
    this.updateHudLive();
    if (this.paused) this.fillPause();
    const c = this.control, mine = this.shownTurn === this.s.mySlot;
    app.ui.querySelector('#turnmsg').hidden = true; // (no captions for now: the final text boxes come later)
    app.ui.querySelector('#turnmsg').textContent = hold ? '' : b.over ? `${this.nameOf(b.winner)} won!`
      : c && c.slot === this.s.mySlot ? (c.type === 'roll' ? 'Your turn! Press Stop (or Space)' : 'Your turn! Pick a path')
      : mine ? 'Your turn!' : (this.shownTurn == null ? '' : `${this.nameOf(this.shownTurn)}'s turn`);
    app.ui.querySelector('#stop').hidden = !this.canStop();
    const choices = app.ui.querySelector('#choices'), duel = app.ui.querySelector('#duel');
    // the 1v1 cards: everyone sees them (and the chooser's pointer); only the chooser can pick
    const showDuel = !!c && c.type === 'choose' && !!c.slots && this.idle && !this.paused && !(c.slot === this.s.mySlot && this.stopSent);
    const duelKey = showDuel ? `${c.slot}|${c.slots.join(',')}|${this.canChoose()}` : '';
    duel.hidden = !showDuel;
    if (duelKey !== this.duelKey) { this.duelKey = duelKey; duel.innerHTML = showDuel ? this.duelHtml(c) : ''; }
    this.duelShown = showDuel ? c : null;
    choices.hidden = !this.canChoose() || showDuel;
    if (choices.hidden) choices.innerHTML = '';
    else choices.innerHTML = c.options.map((o, i) => `<button class="btn big" data-act="choose" data-o="${i}">${esc(c.slots ? this.nameOf(c.slots[i]) : o)}</button>`).join('');
  }

  /** 1v1: one box per possible opponent, sorted by place, and a last "?" box that lets the game pick. */
  duelHtml(c) {
    const ord = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;
    const mine = this.canChoose(), n = c.slots.length;
    const pos = (i) => { const q = duelCardCenter(i, n); return `left:${q.x * 1280 - DUEL_CARD.w / 2}px;top:${q.y * 720 - DUEL_CARD.h / 2}px`; };
    const boxes = c.slots.map((slot, i) => {
      const attrs = mine ? `data-act="choose" data-o="${i}"` : 'tabindex="-1" aria-disabled="true"';
      if (slot == null) return `<button class="pbox random" ${attrs} data-card="${i}" style="${pos(i)}"><span class="pbox-place">&nbsp;</span><span class="pbox-q">?</span><span class="pbox-name">Random</span></button>`;
      const col = PLAYER_COLORS[slot];
      return `<button class="pbox" ${attrs} data-card="${i}" style="${pos(i)};--c:${col.hex};--ink-on:${col.ink}"><span class="pbox-place">${ord(c.places[i])}</span><span class="badge">${slot + 1}</span><span class="pbox-name">${esc(this.nameOf(slot))}</span></button>`;
    }).join('');
    const title = mine ? (c.label || 'Pick who to challenge') : `${this.nameOf(c.slot)} is picking who to challenge`;
    return `<div class="duel-title" style="top:${(DUEL_CARD.y - DUEL_CARD.h / 2 - 64)}px">${esc(title)}</div><div class="duel-row ${mine ? 'mine' : 'watching'}">${boxes}</div>`;
  }

  /**
   * Every frame while the 1v1 cards are up: the chooser's own mouse is sent to everyone (they see their normal mouse
   * pointer, not the custom one); everyone else sees the chooser's pointer, in the chooser's colour, and the card it
   * is over lifts up for them too.
   */
  unhookPointer() {
    if (this.onPtr) for (const ev of PTR_EVENTS) removeEventListener(ev, this.onPtr);
    this.onPtr = null;
    this.hideCursor(false);
  }

  /** Your own 1v1 pick: the custom pointer replaces the mouse cursor (as on the pointer test screen). */
  hideCursor(on) {
    if (!!on === !!this.cursorHidden) return;
    this.cursorHidden = !!on;
    if (typeof document !== 'undefined' && document.body && document.body.classList) document.body.classList.toggle('own-pointer', !!on);
  }

  updateDuelPointer() {
    const cv = app.ui.querySelector('#ptrs'), g = cv && cv.getContext ? cv.getContext('2d') : null, c = this.duelShown;
    if (g && g.clearRect) g.clearRect(0, 0, 1280, 720);
    const mineChoice = !!c && c.slot === this.s.mySlot;
    this.hideCursor(mineChoice && !this.devOpen); // the dev panel sits above the pointer layer, so the mouse cursor stays while it is open
    if (mineChoice && !this.duelMine && this.mouse && this.s.sendPointer) this.s.sendPointer(this.mouse.x, this.mouse.y, 0); // start where the mouse is
    this.duelMine = mineChoice;
    if (!c) { if (this.duelHover != null) this.duelHover = null; return; }
    const n = c.slots.length;
    let hover = -1;
    // the chooser's pointer, on every screen: the chooser's own included
    const p = this.s.getPointer ? this.s.getPointer(c.slot) : null;
    if (p) {
      if (g && g.save) {
        const col = PLAYER_COLORS[c.slot] || PLAYER_COLORS[0];
        drawPointer(g, p.x * 1280, p.y * 720, { color: col.hex, ink: col.ink, number: c.slot + 1, buttons: p.buttons, label: this.nameOf(c.slot) });
      }
      hover = duelCardAt(p.x, p.y, n);
    }
    if (hover !== this.duelHover) {
      this.duelHover = hover;
      const els = app.ui.querySelectorAll ? app.ui.querySelectorAll('#duel .pbox') : [];
      for (const el of els) if (el.classList) el.classList.toggle('hover', Number(el.dataset.card) === hover);
    }
  }

  /** Spaces left for a player (from the spot they will come out at, if they are in the volcano). */
  leftFor(i) {
    const b = this.s.board, pawn = this.pawns[i];
    const at = pawn ? (pawn.liveAt || { track: pawn.track, idx: pawn.idx }) : b.positions[i];
    return spacesToGo(at, b.volcanoReturn && b.volcanoReturn[i]);
  }

  /** Whose game the screen is showing right now: the player the camera is on. */
  focusSlot() {
    if (this.holdHud) return null;
    const f = this.camSlot ?? this.shownTurn;
    return f != null && this.pawns[f] ? f : null;
  }

  /** A little round portrait of a player's Mii on their colour, as an image URL: their real face once the Mii renderer has drawn it, a simple drawn one until then. Cached. */
  faceUrl(i) {
    this.faces ||= {};
    if (this.faces[i]) return this.faces[i];
    const cv = document.createElement('canvas'); cv.width = cv.height = 96;
    const g = cv.getContext('2d'), col = PLAYER_COLORS[i].hex, hair = HAIR[i] || HAIR[0], skin = SKINS[i] || SKINS[0];
    const bg = g.createRadialGradient(36, 30, 6, 48, 48, 48); bg.addColorStop(0, shadeHex(col, 1.35)); bg.addColorStop(0.7, col); bg.addColorStop(1, shadeHex(col, 0.7));
    g.fillStyle = bg; g.beginPath(); g.arc(48, 48, 47, 0, Math.PI * 2); g.fill();
    const real = this.miiFaceImg && this.miiFaceImg[i];
    if (real) { // the Mii Maker's own face picture, inside the circle
      g.save(); g.beginPath(); g.arc(48, 48, 45, 0, Math.PI * 2); g.clip(); g.drawImage(real, 0, 2, 96, 96); g.restore();
      return (this.faces[i] = cv.toDataURL());
    }
    const ell = (x, y, rx, ry, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); };
    if (hair.style === 'long') { g.fillStyle = hair.c; g.beginPath(); g.ellipse(48, 56, 31, 32, 0, Math.PI, 0); g.lineTo(79, 82); g.lineTo(17, 82); g.fill(); }
    if (hair.style === 'bun') ell(48, 16, 11, 10, hair.c);
    ell(48, 56, 25, 27, skin);                                   // face
    ell(23, 58, 4, 6, shadeHex(skin, 0.9)); ell(73, 58, 4, 6, shadeHex(skin, 0.9)); // ears
    g.save(); g.beginPath(); g.ellipse(48, 52, 29, 32, 0, 0, Math.PI * 2); g.clip();   // hair over the top of the head
    g.fillStyle = hair.c; g.beginPath(); g.ellipse(48, 34, 30, 19, 0, 0, Math.PI * 2); g.fill();
    if (hair.style === 'short') { g.beginPath(); g.ellipse(58, 42, 16, 7, -0.3, 0, Math.PI * 2); g.fill(); }
    g.restore();
    if (hair.style === 'spiky') { g.fillStyle = hair.c; for (let k = 0; k < 5; k++) { const x = 26 + k * 11; g.beginPath(); g.moveTo(x - 7, 30); g.lineTo(x, 12 + (k % 2) * 5); g.lineTo(x + 7, 30); g.fill(); } }
    const ink = '#2a1d17';
    ell(39, 58, 3.2, 5, ink); ell(57, 58, 3.2, 5, ink);          // eyes
    g.strokeStyle = shadeHex(hair.c, 0.8); g.lineWidth = 2.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(34, 49); g.lineTo(43, 48); g.moveTo(53, 48); g.lineTo(62, 49); g.stroke(); // brows
    ell(48, 65, 2.6, 2, shadeHex(skin, 0.82));                  // nose
    g.strokeStyle = '#a2463a'; g.lineWidth = 2.2; g.beginPath(); g.arc(48, 70, 6, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); // smile
    const gl = g.createLinearGradient(0, 0, 0, 50); gl.addColorStop(0, 'rgba(255,255,255,0.45)'); gl.addColorStop(1, 'rgba(255,255,255,0)'); // glass shine
    g.fillStyle = gl; g.beginPath(); g.ellipse(48, 24, 34, 20, 0, 0, Math.PI * 2); g.fill();
    return (this.faces[i] = cv.toDataURL());
  }

  /** Every frame: the "Left" banner and the turn-order strip. */
  updateHudLive() {
    const b = this.s.board;
    if (!b) return;
    const f = this.focusSlot(), order = (b.order && b.order.length ? b.order : Object.keys(b.positions).map(Number));
    const left = f == null ? null : this.leftFor(f);
    const key = `${f}|${left}|${order.join(',')}`;
    if (key !== this.hudKey) {
      this.hudKey = key;
      const lb = app.ui.querySelector('#left');
      lb.hidden = f == null;
      if (f != null) { const c = PLAYER_COLORS[f]; lb.style.setProperty('--c', c.hex); lb.style.setProperty('--cd', shadeHex(c.hex, 0.55)); app.ui.querySelector('#leftn').textContent = String(left); }
      app.ui.querySelector('#order').innerHTML = order.map((i, k) => {
        const c = PLAYER_COLORS[i], on = i === f;
        return `${k ? '<span class="wp-arrow">\u203a</span>' : ''}<span class="wp-dot${on ? ' on' : ''}" style="--c:${c.hex};--cl:${shadeHex(c.hex, 1.4)};--cd:${shadeHex(c.hex, 0.62)}" title="${esc(this.nameOf(i))}">${on ? `<img alt="${esc(this.nameOf(i))}" src="${this.faceUrl(i)}">` : ''}</span>`;
      }).join('');
    }
  }

  /** The course as a line seen from above, start at the bottom, fitted to the map's square. Worked out once per track. */
  mapShape(track) {
    this.mapGeo ||= {};
    if (this.mapGeo[track]) return this.mapGeo[track];
    const P = this.pos[track], raw = [];
    P.forEach((p, i) => { raw.push(p); if (i < P.length - 1) for (const q of legVia(track, i, i + 1)) raw.push(q); });
    let cx = 0, cz = 0; for (const p of raw) { cx += p.x; cz += p.z; } cx /= raw.length; cz /= raw.length;
    const a = Math.PI / 2 - Math.atan2(P[0].z - cz, P[0].x - cx), ca = Math.cos(a), sa = Math.sin(a); // turn so the start is at the bottom
    const rot = (p) => ({ x: (p.x - cx) * ca - (p.z - cz) * sa, y: (p.x - cx) * sa + (p.z - cz) * ca });
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of raw) { const q = rot(p); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    const k = 310 / Math.max(x1 - x0, y1 - y0, 1), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const to = (p) => { const q = rot(p); return { x: 180 + (q.x - mx) * k, y: 180 + (q.y - my) * k }; };
    return (this.mapGeo[track] = { to, line: raw.map(to) });
  }

  drawMinimap() {
    const g = this.mm, b = this.s.board;
    if (!g || !b) return;
    g.clearRect(0, 0, 360, 360);
    const f = this.focusSlot(), fp = f != null ? this.pawns[f] : null;
    const track = fp && fp.track === 'volcano' ? 'volcano' : 'island'; // the cave's map only while the camera is on someone in there
    const geo = this.mapShape(track), L = geo.line;
    // the path: a thick pale line with a darker rim, a round cap at the start
    g.lineJoin = 'round'; g.lineCap = 'round';
    const stroke = (w, c) => { g.beginPath(); L.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    stroke(21, 'rgba(60,70,80,0.55)'); stroke(14, '#e9ecef');
    const s0 = L[0];
    g.fillStyle = 'rgba(60,70,80,0.55)'; g.beginPath(); g.arc(s0.x, s0.y, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e9ecef'; g.beginPath(); g.arc(s0.x, s0.y, 10.5, 0, Math.PI * 2); g.fill();
    // the players: on the island map, players in the volcano stay where they will come back out, faded
    const dots = [];
    for (const key of Object.keys(b.positions)) {
      const i = Number(key), pawn = this.pawns[i];
      if (!pawn) continue;
      if (track === 'volcano') { if (pawn.track === 'volcano') dots.push({ i, p: geo.to(pawn), faded: false }); continue; }
      if (pawn.track === 'island') dots.push({ i, p: geo.to(pawn), faded: false });
      else { const back = (b.volcanoReturn && b.volcanoReturn[i]) || EXIT_POS; dots.push({ i, p: geo.to(this.pos.island[back.idx]), faded: true }); }
    }
    // players on the same spot share one dot, whose colour takes turns between them
    const groups = [];
    for (const d of dots) {
      if (!Number.isFinite(d.p.x) || !Number.isFinite(d.p.y)) continue; // (never a broken dot: see keepFinite)
      const gr = groups.find((q) => q.faded === d.faded && Math.hypot(q.p.x - d.p.x, q.p.y - d.p.y) < 11);
      if (gr) gr.who.push(d.i); else groups.push({ p: d.p, faded: d.faded, who: [d.i] });
    }
    groups.sort((x, y) => Number(y.faded) - Number(x.faded)); // faded ones underneath
    for (const gr of groups) {
      gr.who.sort((x, y) => x - y);
      const tick = Math.max(0, Math.floor((Number(this.t) || 0) / 0.8)), i = gr.who[tick % gr.who.length], col = (PLAYER_COLORS[i] || PLAYER_COLORS[0]).hex, { x, y } = gr.p;
      g.globalAlpha = gr.faded ? 0.38 : 1;
      const gd = g.createRadialGradient(x - 5, y - 6, 2, x, y, 16);
      gd.addColorStop(0, shadeHex(col, 1.55)); gd.addColorStop(0.45, col); gd.addColorStop(1, shadeHex(col, 0.62));
      g.fillStyle = gd; g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }

  /** The island is bright and open; the lava cave is dark and red. Switched behind the black fade. */
  setAmbience(track) {
    if (this.ambience === track) return;
    this.ambience = track;
    const cave = track === 'volcano', bg = cave ? 0x1a0a08 : 0x96cdff, LK = this.LK || 1;
    this.scene3d.background.set(bg); this.scene3d.fog.color.set(bg);
    this.scene3d.fog.near = cave ? 120 : 80; this.scene3d.fog.far = cave ? 600 : 960; this.redIsland();
    this.hemi.intensity = (cave ? 0.75 : 1.0) * LK; this.hemi.color.set(cave ? 0xffb08a : 0xffffff); this.hemi.groundColor.set(cave ? 0x6a2a1a : 0x9aa890);
    this.sun.intensity = (cave ? 0.2 : 0.7) * LK;
    this.showArea(track);
  }

  place(pawn) {
    pawn.group.position.set(pawn.x, pawn.y, pawn.z);
    pawn.group.scale.setScalar(pawn.scale * PAWN_SCALE);
  }

  /** The players, in seat order: they all wait side by side on the start plaza until it is their turn. */
  startSlots() { return Object.keys(this.s.board.positions).map(Number).sort((a, b) => a - b); }
}
