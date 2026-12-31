import { direct, setPawnFace } from './director.js';
import { SPRING, springSecs, REACT_CAM, FIREBALL, STATUE_FLIGHT } from '../game/realTimings.js';
import { presetAt, shotAround, placeOnPath, GAME_UNIT, TARGET_UP, runShot, turnShot, startOver } from '../game/boardCamera.js';
import { spotOffset, nodeFace, STEP_ASIDE_MS, RUN_CLIP, waitsAside, sideOffset } from '../game/realWalk.js';
import { app } from '../app.js';
import { PLAYER_COLORS, VIRTUAL, BUILD } from '../config.js';
import { ISLAND, VOLCANO, LABELS, TILE_COLORS, isChallenge, EXIT_POS } from '../game/boardData.js';
import { islandPositions, volcanoPositions, legVia, islandWorld, VOLCANO_CENTER, VOLCANO_OFFSET, SPACE_IDS, stopOfSpace, terrainHeight, nearestPath, MAP_SCALE } from '../game/boardLayout.js';
import { builderMesh } from '../world/worldBuild.js';
import { PAWN_SCALE, HAIR, SKINS } from '../world/miis.js';
import { makeFigure, fitFFLHead } from '../world/miiPawn.js';
import { shadeLikeFace } from '../world/wpMii.js';
import { makeShadowCaster } from '../world/miiShadow.js';
import { parseMii, GUEST_MIIS } from '../world/miic.js';
import { loadMiiRenderer, miiFace } from '../world/miiHead.js';
import { tileCanvas } from '../world/tileArt.js';
import { ChallengeFX } from './challengeFx.js';
import { spacesToGo, DROP, ERUPTION_STRETCHES, TURN_END } from '../game/boardGame.js';
import { ERUPTION } from '../world/eruptionData.js';
import { ERUPTION_FPS, METEOR_LAND, METEOR_SIZE, clipFrame, setMat, burstCanvas, smokeCanvas, eruptionSchedule } from '../world/eruption.js';
import { esc } from '../util/dom.js';
import { drawPointer } from '../draw.js';
import { duelCard, DUEL_Y, duelCardCenter, duelCardAt } from '../game/duelLayout.js';
import { rigStatue, statueTimeline, STATUE_DUR } from '../world/statueRig.js';
import { STATUES } from '../world/statueData.js';
import { makeTornado, TORNADO_FPS } from '../world/tornado.js';
import { TORNADO } from '../world/tornadoData.js';
import { makeSpring, springFrame, springHoldFor, SPRING_LAUNCH } from '../world/spring.js';
import { SCENE_CAMS } from '../world/sceneCams.js';
import { rootTravels, loadMoreClips, clipLength } from '../world/clipTable.js';
import { makeRopeBridge } from '../game/ropeBridge.js';
import { INTRO, flyMs, ROUND } from '../game/startTimings.js';
import { warmCrowd } from '../trace/crowd.js';
import { Stage } from '../trace/stage.js';
import { replay, loadRecordings, recordingsLoaded, recordingsPending, fitLegs, holdRecording, hasRecording, posePawn, moveSample, moveCam } from './replay.js';

// The 3D board. Everything the host decides arrives as "events" (roll, move, space, win...)
// and this scene just plays them back. It never decides anything itself.
// Three.js (r160, an ES module) is put on window.THREE by the page before this code runs.
// The island itself is the real Board Game Island map, loaded by app.loadBoard() (see world/islandLoader.js).

const hexNum = (s) => parseInt(s.slice(1), 16);
const FONT = '"Trebuchet MS", sans-serif';

// The rank die's look, by minigame placement (doc: 1st gold, 2nd platinum, 3rd silver, 4th copper, 5th wood).
const TIER_STYLE = {
  base:     { face: '#ffffff', pip: '#16324f', name: '' },
  gold:     { face: '#f6c90e', pip: '#4a3500', name: 'Gold' },
  platinum: { face: '#dfe9f2', pip: '#27506f', name: 'Platinum' },
  silver:   { face: '#aab1b9', pip: '#1c252e', name: 'Silver' },
  copper:   { face: '#c8763a', pip: '#2b1204', name: 'Copper' },
  wood:     { face: '#a57a4a', pip: '#2a1808', name: 'Wood' },
  tornado:  { face: '#d92b2b', pip: '#ffffff', name: '', fourToSix: true }, // the tornado's red die: 4, 5, 6, 4, 5, 6 in pips
};
const PIPS = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
  6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]],
};
// BoxGeometry face order is +x, -x, +y, -y, +z, -z. Opposite faces add up to 7, like a real die.
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
// Rotation that turns the face showing value v toward the camera (+z).
const FACE_EULER = {
  2: [0, 0, 0], 5: [0, Math.PI, 0], 3: [0, -Math.PI / 2, 0], 4: [0, Math.PI / 2, 0], 1: [Math.PI / 2, 0, 0], 6: [-Math.PI / 2, 0, 0],
};
// Where the dice sit while they roll, measured against the roller in the real game (the user's recording of Board Game
// Island, 1920 x 1080, the turn shot), and set the same against ours (ours is drawn smaller: 255 px tall to the real
// one's 295, standing in the same place): the die's middle 0.47 of the Mii's height over the top of their head, the die
// 0.59 of their height across; two dice side by side, 1.2 of the Mii's height apart from middle to middle. The dice
// hang in front of the camera, 8 away (an unscaled die there is 180 px across: 1.3 units, turned 0.3 rad, 144.8 px a unit).
const DICE_AT = { y: 0.65, z: -8 }, DICE_SCALE = 0.83;
const DICE_SPACING = 2.11 / DICE_SCALE; // (in the dice group's own, scaled units)
const diceX = (i, n) => (i - (n - 1) / 2) * DICE_SPACING;

// Natural dice jump. p runs 0..1. Real parabolas (slow at the top, fast near the floor), a crouch before
// take-off, a squash on every landing and a stretch while flying. The first jump is big on purpose.
const JUMPS = [{ a: 0.08, b: 0.50, h: 7.5, hit: 1.0 }, { a: 0.50, b: 0.74, h: 2.4, hit: 0.55 }, { a: 0.74, b: 0.90, h: 0.7, hit: 0.3 }];
export function diceBounce(p) {
  p = Math.min(1, Math.max(0, p));
  let y = 0, squash = 0, stretch = 0;
  if (p < JUMPS[0].a) squash = 0.22 * Math.sin(Math.PI * (p / JUMPS[0].a)); // crouch before the jump
  for (const j of JUMPS) {
    if (p >= j.a && p < j.b) {
      const t = (p - j.a) / (j.b - j.a);
      y = 4 * j.h * t * (1 - t);
      stretch = 0.16 * Math.abs(1 - 2 * t) * Math.sqrt(j.h / 7.5);
    }
    if (p >= j.b && p < j.b + 0.06) squash = Math.max(squash, 0.3 * j.hit * Math.sin(Math.PI * ((p - j.b) / 0.06))); // landing squash
  }
  const sy = 1 - squash + stretch;
  return { y, sy, sxz: 1 / Math.sqrt(sy) };
}
function bounceY(p) { return diceBounce(p).y; }
// The statues' landing platforms (blue and red patterned stone in the map: materials mr001m039 and mr001m049):
// the middle of the top, and roughly how far it is to the edge. Wii units x 0.016.
const STATUE_PLATFORMS = {
  blue: { x: 2456 * 0.016, y: 1420 * 0.016, z: 1675 * 0.016, r: 3.2 },
  red: { x: -890 * 0.016, y: 950 * 0.016, z: -4246 * 0.016, r: 2.6 },
};
const hop = (a, b, t, h) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + Math.sin(Math.PI * t) * h, z: a.z + (b.z - a.z) * t });
const lerp3v = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const KNOCK_FRAMES = 26, GETUP_FRAMES = 36, GETUP_MS = 600; // pm001_04 (knocked down), pm206_03 (getting up): frames, and how long getting up takes
const WIND_FRAMES = 41; // pm001_08, standing on the spring as it winds up (frames)
const TORNADO_SIZE = 2; // the game's tornado, twice the map's own scale: a funnel well taller than the player riding its top
const ease01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const CRATES_IDX = ISLAND.findIndex((n) => n.type === 'crates'); // the crates and barrels stop
const VON_IDX = ISLAND.findIndex((n) => n.type === 'volcanoOrNot'); // the volcano-or-not stop
const LAVA_TYPES = new Set(['blank', 'start', 'volcano', 'vine', 'dragon', 'crates', 'volcanoOrNot', 'spike', 'final', 'finish']); // same list as the host's LAVA_SAFE
const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** A texture drawn on a canvas holds ordinary (sRGB) colours. */
/** A colour made lighter (k > 1) or darker (k < 1). */
function shadeHex(hex, k) {
  const n = parseInt(String(hex).slice(1), 16), ch = (v) => Math.max(0, Math.min(255, Math.round(k > 1 ? v + (255 - v) * (k - 1) : v * k)));
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('');
}
function canvasTex(T, c) { const t = new T.CanvasTexture(c); if (T.SRGBColorSpace) t.colorSpace = T.SRGBColorSpace; return t; }
/** Newer three.js measures light differently: the same numbers come out about 3x darker. */
const lightK = (T) => (parseInt(T.REVISION, 10) >= 155 ? Math.PI : 1);

// ---------- small Three.js helpers ----------
function mat(T, color, opts = {}) { return new T.MeshLambertMaterial({ color, flatShading: true, ...opts }); }
function part(T, geo, color, x = 0, y = 0, z = 0, opts) {
  const m = new T.Mesh(geo, mat(T, color, opts));
  m.position.set(x, y, z);
  return m;
}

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

function dieFaceTexture(T, value, style) {
  const size = 128, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = style.face; g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 8; g.strokeRect(4, 4, size - 8, size - 8);
  g.fillStyle = style.pip;
  const shown = style.fourToSix ? 4 + (value - 1) % 3 : value; // the tornado die's faces read 4, 5, 6, 4, 5, 6
  for (const [x, y] of PIPS[shown]) { g.beginPath(); g.arc(x * size, y * size, 12, 0, Math.PI * 2); g.fill(); }
  return canvasTex(T, c);
}

/** A player's pawn: their Mii (world/miiPawn.js), with a shadow and their number over their head. `mii` is a parsed Mii. */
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

const BOARD_IDLES = ['pm011_08', 'pm000_16', 'pm000_17']; // the board's idles (the real game's: see boardIdle)
const PTR_EVENTS = ['pointermove', 'pointerdown', 'pointerup', 'pointercancel']; // what moves (and presses) your custom pointer

// Where a Mii stands past a challenge without being on a space, as recorded: out of the pool on the far side; and past the volcano-or-not
// pit, where the spike ball chases them to (`y`: the ground there).
const BANKS = { [CRATES_IDX]: { x: 43.04, y: 19.42, z: 0.76 }, [VON_IDX]: { x: 8.38, y: 24.16, z: 26.69 } };

export class BoardScene {
  // [turn round the pawn (radians), distance x, extra height]: tried in this order
  static CAM_OPTIONS = [[0, 1, 0], [0.55, 1, 0], [-0.55, 1, 0], [0, 0.85, 5], [1.1, 1, 1], [-1.1, 1, 1], [0.55, 0.85, 6], [-0.55, 0.85, 6], [0, 0.65, 11], [1.7, 1, 2], [-1.7, 1, 2], [Math.PI, 1, 2], [1.1, 0.7, 10], [-1.1, 0.7, 10], [0, 0.4, 17]];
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
    this.T = T;
    this.queue = []; this.anim = null; this.idle = true;
    this.control = null; this.stopSent = false; this.camSlot = null; this.snapCamera = false; this.cam = null; this.camTrack = null;
    this.tiles = { island: [], volcano: [] };
    this.floaters = []; this.t = 0; this.texCache = {}; this.dieTex = {}; this.dice = [];
    this.pos = { island: islandPositions(), volcano: volcanoPositions() };

    this.buildHud();
    this.buildRenderer();
    this.fx = new ChallengeFX(this);
    loadRecordings(); // (the real game's set pieces, recorded: they play once they are in)
    this.buildWorld();
    this.buildPawns();

    this.onKey = (e) => {
      if ((e.code === 'Backquote' || e.code === 'F2') && !e.repeat && this.s.offline) { e.preventDefault(); this.toggleDev(); return; }
      if (e.code === 'Escape' && !e.repeat) { e.preventDefault(); if (this.devOpen) this.toggleDev(false); else this.setPaused(!this.paused); return; }
      if (this.paused) return;
      if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && this.canNext()) { e.preventDefault(); this.doNext(); return; }
      if (e.code === 'Space' && !e.repeat && this.canStop()) { e.preventDefault(); this.doStop(); }
      // Offline games only (handy for trying things out): while it is your roll, keys 1-6 put you right before the
      // vine, the guardian, the pool, the cave, the boulder and the summit.
      if (e.code === 'Digit0' && this.s.offline && !e.repeat) { // offline only: look at each challenge spot in turn (0 again for the next; ends back at the game)
        const P = this.pos, top = P.island[79], v = P.volcano[4], S = (id) => P.island[stopOfSpace(id)];
        const views = ['vine', 'dragon', 'crates', 'spike'].map((k) => this.fx.holdFor(k)).concat([
          { x: top.x + 26, y: top.y + 16, z: top.z + 34, tx: top.x, ty: top.y - 3, tz: top.z + 6 },
          { x: S(45).x + 10, y: S(45).y + 9, z: S(45).z - 12, tx: S(45).x, ty: S(45).y + 1, tz: S(45).z + 6 },
          { x: v.x + 26, y: v.y + 24, z: v.z + 30, tx: v.x, ty: v.y, tz: v.z },
          { x: S(27).x + 4, y: S(27).y + 10, z: S(27).z + 16, tx: S(27).x, ty: S(27).y + 2, tz: S(27).z - 8 },
          { x: S(15).x + 14, y: S(15).y + 8, z: S(15).z - 4, tx: (S(15).x + S(16).x) / 2, ty: S(15).y - 1, tz: (S(15).z + S(16).z) / 2 },
          { x: S(41).x + 6, y: S(41).y + 9, z: S(41).z + 14, tx: S(42).x + 4, ty: S(42).y + 2, tz: S(42).z + 4 },
          { x: top.x + 4, y: top.y + 9, z: top.z + 22, tx: top.x, ty: top.y + 2, tz: top.z + 6 },
          { x: 0, y: 70, z: 150, tx: 0, ty: 20, tz: 0 }, null]);
        this.debugView = ((this.debugView == null ? -1 : this.debugView) + 1) % views.length;
        this.camHold = views[this.debugView]; this.snapCamera = true;
      }
      const jump = { Digit1: 6, Digit2: 23, Digit3: 41, Digit4: 48, Digit5: 60, Digit6: 76 }[e.code];
      if (jump != null && this.s.offline && this.canStop() && this.s.game && this.s.game.board) {
        this.s.game.board.positions[this.s.mySlot] = { track: 'island', idx: jump };
        this.s._push(); this.s.board = this.s.game.board.snapshot();
        const pawn = this.pawns[this.s.mySlot], q = this.nodeXYZ('island', jump, this.s.mySlot);
        if (pawn) { pawn.track = 'island'; pawn.idx = jump; pawn.x = q.x; pawn.y = q.y; pawn.z = q.z; this.place(pawn); this.snapCamera = true; }
      }
    };
    addEventListener('keydown', this.onKey);

    // The camera follows ONE explicit player. It only changes behind the black fade between turns
    // (never because the host's "current player" moved on while this screen is still playing a turn).
    const b0 = this.s.board;
    this.camSlot = b0.control?.slot ?? b0.current ?? b0.winner ?? Number(Object.keys(b0.positions)[0]);
    this.shownTurn = b0.control?.slot ?? b0.current ?? null; // whose turn the SCREEN is showing; moves on only when that turn's intro plays
    for (const wall of Object.keys(b0.broken || {})) { this.markBroken(wall); this.fx.setBroken(wall); }
    if (b0.eruptions) this.setEruption(b0.eruptions); // joined mid-eruption

    // A player who (re)joins in the middle of a roll or a choice catches up from the snapshot.
    const c = b0.control;
    if (c) {
      this.applyControl(c);
      this.setBanner(this.controlBanner(c));
      if (c.type === 'roll' || c.type === 'choose') this.fx.begin(c.slot);
    }
    this.s.setTurnHandler((m) => this.onTurn(m)); // also flushes any turn that arrived early
    this.refreshHud();
  }

  exit() {
    if (this.broken) { app.ui.onclick = null; return; }
    this.left = true; this.headToken = null;
    if (this.stage) { this.stage.dispose(); this.stage = null; }
    if (this.miiRenderer && this.pawns) for (const p of Object.values(this.pawns)) if (p.fflHead) this.miiRenderer.dispose(p.fflHead);
    removeEventListener('keydown', this.onKey);
    this.unhookPointer();
    this.s?.setTurnHandler(null);
    app.canvas3d.style.display = 'none';
    app.ui.onclick = null;
  }

  onRoster() { if (!this.broken && this.idle) this.refreshHud(); }

  // ===================================================================== setup
  buildRenderer() {
    const T = this.T;
    if (!app.renderer) app.renderer = new T.WebGLRenderer({ canvas: app.canvas3d, antialias: true, stencil: true }); // (stencil: one even shadow per Mii, see miiShadow.js)
    this.renderer = app.renderer;
    app.canvas3d.style.display = 'block';
    this.scene3d = new T.Scene();
    this.scene3d.background = new T.Color(0x8fd0f2);
    this.scene3d.fog = new T.Fog(0x8fd0f2, 500, 2600);
    const LK = this.LK = lightK(T);
    // The map is drawn with its own baked lighting; these lights are only for the pawns, the dice and the effects.
    this.hemi = new T.HemisphereLight(0xffffff, 0x9aa890, 1.0 * LK);
    this.scene3d.add(this.hemi);
    this.sun = new T.DirectionalLight(0xffffff, 0.7 * LK);
    this.sun.position.set(60, 100, 40);
    this.scene3d.add(this.sun);
    this.ambience = 'island';
    // Same vertical field of view and the same 16:9 shape for every player, whatever their window size.
    this.camera = new T.PerspectiveCamera(50, VIRTUAL.w / VIRTUAL.h, 0.3, 7000);
    this.scene3d.add(this.camera);
    // The dice live in front of the camera so they are always on screen, big and in 3D.
    this.diceGroup = new T.Group();
    this.diceGroup.position.set(0, DICE_AT.y, DICE_AT.z); this.diceGroup.scale.setScalar(DICE_SCALE);
    this.diceGroup.visible = false;
    this.camera.add(this.diceGroup);
    this.resize();
  }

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

  /** The map has loaded: put it in the scene, paint the spaces, and hand the props to the challenges. */
  attachBoard(board) {
    const T = this.T, sc = this.scene3d;
    this.board = board; this.groundMeshes = null; this.groundCache = null; // (the ground is in: look again where everyone stands)
    sc.add(board.sky); sc.add(board.island);
    board.volcano.position.set(VOLCANO_OFFSET.x, VOLCANO_OFFSET.y, VOLCANO_OFFSET.z); sc.add(board.volcano);
    this.world = { sky: board.sky };
    this.paintTiles();
    const S = board.scale, place = (name, p, yaw = 0, k = 1) => { // a prop of the map, put at a world position
      const tpl = board.props.get(name); if (!tpl) return null;
      const h = new T.Group(); h.add(tpl.clone(true)); h.scale.setScalar(S * k); h.position.set(p.x, p.y, p.z); h.rotation.y = yaw; sc.add(h); return h;
    };
    const faceTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
    const W = islandWorld(), H = W.hooks;
    // the challenge stops are the map's small stars; the dragon wall and the spike ball have none in the map, so add them
    for (const type of ['dragon', 'spike']) { const p = this.pos.island[ISLAND.findIndex((n) => n.type === type)]; place('m001_70', { ...p, y: p.y + 0.03 }); }
    // the glowing rays over the summit and the volcano's way-out glow are effects the game turns on at a moment; keep them off
    this.rays = [];
    board.island.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'mr001m059') { o.visible = false; this.rays.push(o); } });
    this.exitGlow = [];
    board.volcano.traverse((o) => { if (o.isMesh && o.material && /^mr001m015_[23]$/.test(o.material.name)) { o.visible = false; this.exitGlow.push(o); } });
    // the summit gate shows the 6 you need to win; it stands in front of the final star, facing it
    { const fin = this.pos.island[ISLAND.findIndex((n) => n.type === 'final')]; this.gate = place('m001_60', H.gate, faceTo(H.gate, fin)); }
    // the white path markers are the game's own route points: never shown in the game
    board.island.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'tms_mat') o.visible = false; });
    // the red lava frames under every special space (m001_41, material mr001m109) are the game's eruption overlay, only shown
    // while the volcano erupts in the Wii game; the eruption here paints the spaces themselves, so they are never shown
    board.island.traverse((o) => { if (o.isMesh && o.material && /^mr001m109/.test(o.material.name || '')) o.visible = false; });
    // the eruption's pieces: the crater on the summit (m001_40) heaves when it blows; the meteor (m001_44) the map keeps
    // waiting in the air over the summit is never shown as it is, only copies of it, falling
    this.crater = null; this.meteorTpl = null;
    board.island.traverse((o) => {
      if (!o.isMesh) return;
      const nm = o.name || (o.parent && o.parent.name) || '';
      if (/^m001_40\b/.test(nm) && !this.crater) this.crater = o;
      if (/^m001_44\b/.test(nm) && !this.meteorTpl) { this.meteorTpl = o; o.visible = false; }
    });
    // the statues by their spaces: blue ones send you forward, the red one back
    const sp = (id) => this.pos.island[stopOfSpace(id)];
    this.statues = {};
    const statue = (name, at, spaceId, back = 0) => {
      const a = faceTo(at, sp(spaceId)), g = place(name, { x: at.x - Math.sin(a) * back, y: at.y, z: at.z - Math.cos(a) * back }, a);
      if (g) this.statues[stopOfSpace(spaceId)] = this.setupStatue(g, name);
    };
    statue('m001_30', H.iwao_b1, 26);
    statue('m001_30', H.iwao_b2, 28);
    statue('m001_31', H.iwao_r1, 42); // where the map puts it: over its own shadow, by the track
    // the rope bridge's planks
    // (the real game's rope bridge: its own curve, boards and spring, ropeBridge.js; it bows under whoever walks it)
    this.bridge = makeRopeBridge();
    this.planks = this.bridge.boards().map((b) => { const g = place('m001_22', b, b.yaw); if (g) { g.rotation.order = 'YXZ'; g.rotation.x = b.pitch; } return g; });
    // the clouds sit well away from the island, so they never come between the camera and the board
    board.sky.scale.setScalar(board.scale * 4); // (set, not multiplied: the board is attached again after a return to the lobby)
    board.sky.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) m.fog = false; });
    // The map has two skies on the same dome: the blue one (m001_05) and a grey, overcast one (m001_42), with the same
    // clouds. Both were drawn, and the grey one, drawn last, hid the blue sky: only clouds on grey showed. The blue sky.
    board.sky.traverse((o) => { if (o.name === 'm001_42') o.visible = false; if (o.name === 'm001_05') o.visible = true; });
    this.fx.attach(board);
    if (!this.stage && !this.noTrace && !(globalThis.__PARTY_TEST && globalThis.__PARTY_TEST.board)) { this.stage = new Stage(this); this.stage.begin().catch((e) => { console.warn('Party Island: no copied moments', e); }); }
    this.showArea(this.ambience || 'island');
    if (this.s.board && this.s.board.over) this.openSummit();
    if (this.eruptionCount) this.setEruption(this.eruptionCount);
    for (const p of Object.values(this.pawns || {})) if (p && !p.fx && !p.hop && !p.across && this.pos[p.track] && this.pos[p.track][p.idx]) { const q = this.nodeXYZ(p.track, p.idx, p.slot); if (Math.hypot(q.x - p.x, q.z - p.z) < 0.05) { p.y = q.y; this.place(p); } } // (standing on their spot from before the ground was in: down onto it)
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

  buildPawns() {
    const T = this.T, b = this.s.board;
    this.pawns = {}; const spots = {};
    for (const key of Object.keys(b.positions)) {
      const slot = Number(key), at = b.positions[slot];
      const mii = parseMii(this.miiDataOf(slot));
      const group = makePawn(T, slot, mii);
      this.scene3d.add(group);
      const here = `${at.track}${at.idx}`, spot = (spots[here] = (spots[here] ?? -1) + 1); // (the real game: the first on a space at its centre, the others round it)
      const pawn = { slot, group, head: group.userData.head, yaw: 0, pitch: 0, badge: group.userData.badge, track: at.track, idx: at.idx, x: 0, y: 0, z: 0, scale: 1, mii, spot };
      this.pawns[slot] = pawn;
      this.snapPawn(pawn, at);
      pawn.yaw = pawn.faceYaw = waitsAside(at.track, at.idx, pawn.spot) ? sideOffset(at.track, at.idx, pawn.spot).yaw : nodeFace(at.track, at.idx) + Math.PI; // (facing the way the game sets them down: the space's way, turned round; to the side on the start space, facing its centre)
    }
    this.loadMiiHeads();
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
      setTimeout(() => warmCrowd(this), 200);                                    // (the cheering guests' faces, before anybody needs them)
      for (const p of Object.values(this.pawns)) {
        try { if (p.group.userData.wp) shadeLikeFace(this.T, p.group.userData.wp, F); } catch (e) { /* the body keeps its plain materials */ }
        if (!p.mii) continue;
        try { p.fflHead = fitFFLHead(p.head, F.head(p.mii.ffl, this.renderer, [0, 1, 2, 3, 4, 5, 6])); p.face = 0; } catch (e) { /* this Mii keeps the stand-in head */ } // (with Wii Party's seven faces, for the sequences)
        p.fflMats = null; if (this.look) this.look.dress(); // (lightMiis finds the new materials)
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

  // ===================================================================== positions
  /** The players, in seat order: they all wait side by side on the start plaza until it is their turn. */
  startSlots() { return Object.keys(this.s.board.positions).map(Number).sort((a, b) => a - b); }

  /** Where a player stands on a space: their spot there (realWalk.js: the centre, or one of the spots round it). */
  nodeXYZ(track, idx, slot, centre = false) {
    const own = this.pawns && this.pawns[slot];
    if (track === 'island' && own && own.across && own.idx === idx && this.farBank(idx)) { const q = this.farBank(idx), o = this.bankOffset(own); return { x: q.x + o.x, y: q.y + 0.05, z: q.z + o.z }; }
    const k = own ? own.spot || 0 : 0, p = this.pos[track][idx], o = waitsAside(track, idx, k) ? sideOffset(track, idx, k) : spotOffset(track, idx, k);
    const x = p.x + o.x, z = p.z + o.z;
    return { x, y: this.footY(x, z, p.y), z }; // (the start space: the others wait to the side, sideOffset; everyone's soles on the ground there)
  }

  place(pawn) {
    pawn.group.position.set(pawn.x, pawn.y, pawn.z);
    pawn.group.scale.setScalar(pawn.scale * PAWN_SCALE);
  }

  /**
   * The spots past a challenge that are not spaces (players stand there, but the way on counts the next space first):
   * the far bank of the crates-and-barrels pool, where a player who picked wrong swims to; and the way past the
   * volcano-or-not pit (the map's path point just short of the next space), where players come back out of the volcano
   * and where everyone chased by the spike ball ends up.
   */
  farBank(idx = CRATES_IDX) {
    return BANKS[idx] || null;
  }

  /** Several of them on such a spot: apart from each other, as the three the recording has there after the spike ball. */
  bankOffset(p) {
    const taken = new Set(Object.values(this.pawns).filter((q) => q !== p && q.across && q.idx === p.idx && q.bank != null).map((q) => q.bank));
    if (p.bank == null || p.bankIdx !== p.idx || taken.has(p.bank)) { p.bank = 0; while (taken.has(p.bank)) p.bank++; p.bankIdx = p.idx; }
    const k = p.bank; if (!k) return { x: 0, z: 0 }; if (p.idx === VON_IDX && k < 3) return { x: [-1.23, 0.97][k - 1], z: [-0.92, -1.44][k - 1] };
    return spotOffset('island', p.idx + 1, k);
  }

  /** The middle of where a pawn rests: its space's centre, or the spot past a challenge it stands on. */
  restCentre(pawn) { return pawn.across && pawn.track === 'island' && this.farBank(pawn.idx) ? this.farBank(pawn.idx) : this.pos[pawn.track][pawn.idx]; }

  snapPawn(pawn, at) {
    pawn.across = !!at.across; pawn.idx = at.idx; pawn.track = at.track; if (!pawn.across) pawn.bank = null;
    const p = this.nodeXYZ(at.track, at.idx, pawn.slot);
    pawn.track = at.track; pawn.idx = at.idx; pawn.x = p.x; pawn.y = p.y; pawn.z = p.z; pawn.scale = 1;
    this.place(pawn);
  }

  // ===================================================================== events (host -> everyone)
  onTurn(m) {
    this.queue.push(...m.events); if (this.stage) this.stage.soon(m.events);
    this.idle = false;
  }

  /** Host messages may name players as {slot}; fill in their names here. */
  fillNames(text) { return esc(text).replace(/\{(\d+)\}/g, (m, d) => esc(this.nameOf(Number(d)))); }

  nameOf(slot) { return this.s.roster?.players[slot]?.name || `Player ${slot + 1}`; }

  startNext() {
    const ev = this.queue.shift();
    this.lastEv = ev; // (what is playing: for the test scripts)
    const plainNote = ev.t === 'space' && !ev.fx && !ev.land && !ev.recKey; // (a line of text: the roll's shot stays on it)
    if (!['diceStart', 'diceStop', 'choiceStart', 'choiceStop'].includes(ev.t) && !plainNote && this.recHold) { // (the roll's recorded pose and camera: until something else happens)
      if (this.camHold && this.camHold === this.recHold.cam) { this.rcFrom = this.camHold; this.rcFromSlot = this.camSlot; this.camHold = null; } // (its camera goes with it: the board camera blends on from it)
      this.recHold = null;
    }
    if (this.camHold && (this.camHold.linger || this.camHold.legCam) && !plainNote) { this.rcFrom = this.camHold; this.rcFromSlot = this.camSlot; this.camHold = null; } // (a recording's last shot, kept until the next thing happens)
    if (ev.t !== 'diceStart' && ev.t !== 'diceStop' && ev.t !== 'choiceStart') for (const p of Object.values(this.pawns || {})) if (p) p.rollClip = null; // (the die has done its work)
    if (['turnStart', 'roundStart', 'intro'].includes(ev.t) && this.fx && this.fx.reviveFloaters) this.fx.reviveFloaters(); // (a crate or barrel that gave way is back by the next turn)
    if (['turnStart', 'roundStart', 'intro'].includes(ev.t)) this.rcFrom = null; // (someone else's turn: a cut to them, as the real game; never a pan over from the last one's shot)
    if (['turnStart', 'roundStart', 'intro', 'move', 'diceStart'].includes(ev.t)) this.camStop = null; // (the stopped camera after a run: until the next thing that moves it)
    if (this.stage) { const tr = this.stage.take(ev); if (tr) { this.anim = tr; return; } } // (a moment copied from the real game: js15/trace/stage.js)
    switch (ev.t) {
      case 'intro': this.anim = this.beginIntro(ev); break;
      case 'roundStart': this.anim = this.beginRoundIntro(ev); break;
      case 'turnEnd': { // the turn is over on a plain space: they stand there, then to black, as the game goes from one player to the next
        const f = app.ui.querySelector('#fade'); this.anim = { t: 0, dur: ev.dur, step: (u) => { if (f) f.style.opacity = String(clamp01((u * TURN_END.all - TURN_END.stand) / TURN_END.fade)); }, end: () => { if (f) f.style.opacity = '1'; this.blackIn = true; } }; break;
      }
      case 'turnStart': this.shownRound = this.s.board && this.s.board.round; for (const p of Object.values(this.pawns || {})) p.wonder = false; this.arrangeForTurn(ev.slot); this.anim = this.beginTurnStart(ev); break;
      case 'eruption': {
        if (ev.dur && ev.stretches && this.board) { this.anim = this.eruptionCutscene(ev); break; }
        this.setEruption(ev.active);
        if (ev.dur) { this.shake = ev.dur; this.setBanner('The volcano erupts!<small>Lava turns every special space into a -4 for three turns.</small>'); }
        this.anim = { t: 0, dur: ev.dur, end: () => { this.shake = 0; if (ev.dur) this.clearBanner(); } };
        break;
      }
      case 'minigame': {
        this.setBanner(ev.kind === 'duel' ? `${esc(this.nameOf(ev.slot))} vs ${esc(this.nameOf(ev.opp))}<small>Minigames are not built yet: random result for now.</small>`
          : `${esc(this.nameOf(ev.slot))} vs the rest<small>Minigames are not built yet: random result for now.</small>`);
        this.anim = { t: 0, dur: ev.dur, end: () => this.clearBanner() };
        break;
      }
      case 'choiceStop': // the choice is made: take the Crates/Barrels buttons away right now
        this.control = null; this.stopSent = false;
        this.clearBanner();
        this.refreshHud();
        break;
      case 'broken': {
        const pawn = this.pawns[ev.slot ?? this.camSlot], show = pawn && this.fx ? this.fx.brokenAnim(ev, pawn) : null; // the smash itself (it used to be skipped: the event did not say who)
        this.setBanner(ev.challenge === 'final' ? `${esc(this.nameOf(ev.slot))} opens the summit!`
          : `${ev.challenge === 'dragon' ? 'The dragon wall' : 'The spike ball statue'} is smashed!<small>Everyone can pass it now.</small>`);
        if (ev.challenge !== 'spike' || !ev.later) this.clearBanner(); // (the smash itself speaks for itself; the statue gets a caption)
        this.anim = show || { t: 0, dur: ev.dur };
        const end = this.anim.end;
        this.anim.end = () => { if (end) end(); this.markBroken(ev.challenge); this.clearBanner(); };
        break;
      }
      case 'diceStart': {
        this.applyControl({ type: 'roll', slot: ev.slot, dice: ev.dice, label: ev.label, landed: ev.landed, wheel: ev.wheel });
        this.setBanner(this.controlBanner(this.control));
        this.fx.begin(ev.slot); // a challenge space: the camera stays put and the vine swings
        this.holdRoll(ev.slot, ev.wheel ? 'land' : 'roll'); // (the UFO's and the tornado's wheel: they stand as on arriving there)
        this.anim = { t: 0, dur: 0 };
        break;
      }
      case 'choiceStart': {
        this.applyControl({ type: 'choose', slot: ev.slot, label: ev.label, options: ev.options, slots: ev.slots, places: ev.places });
        this.setBanner(this.controlBanner(this.control));
        this.fx.begin(ev.slot);
        if (this.pawns[ev.slot] && this.pawns[ev.slot].track === 'island' && this.pawns[ev.slot].idx === CRATES_IDX) this.holdRoll(ev.slot); // (at the crates: standing as the real game had them while they pick)
        this.anim = { t: 0, dur: 0 };
        break;
      }
      case 'diceStop': this.anim = this.beginLand(ev); break;
      case 'space': {
        if (ev.fx === 'crates') this.cratePick = `${ev.picked ? 'B' : 'C'}${(ev.hit | 0) + 1}`; // (crates or barrels, and which one gives way: its recording)
        this.setBanner(this.fillNames(ev.text));
        if (!recordingsLoaded()) for (const w of ev.wonder || []) if (this.pawns[w]) this.pawns[w].wonder = true; // (they look around until it happens to them: only without the recordings, which have the real look round)
        const show = ev.fx ? this.fx.playNote(ev, this.pawns[ev.slot]) : null; // fireball, pit, crates
        this.anim = show || { t: 0, dur: ev.dur };
        const end = this.anim.end;
        this.anim.end = () => { if (end) end(); this.clearBanner(); };
        break;
      }
      case 'win': {
        this.camSlot = ev.slot;
        const wp = this.pawns[ev.slot]; if (wp) wp.cheer = 'pm000_11'; // (they celebrate from now on: the real game's pm000_11)
        for (const [k, o] of Object.entries(this.pawns || {})) if (o && Number(k) !== ev.slot) { o.cheer = 'pm000_15'; setPawnFace(o, 3); } // (the others: heads hung, Sorrow, as the real game)
        this.openSummit();
        this.setBanner(`${esc(this.nameOf(ev.slot))} wins!`);
        this.anim = { t: 0, dur: ev.dur };
        break;
      }
      case 'move': {
        this.stopWondering(ev.slot);
        for (const q of this.queue) if (q.t === 'move' && q.with) this.stopWondering(q.slot);
        const main = this.wrapMove(ev, this.beginMove(ev)), side = [];
        while (this.queue.length && this.queue[0].t === 'move' && this.queue[0].with) side.push(this.queue.shift()); // run at the same time
        this.anim = side.length ? this.together(ev, main, side) : main;
        if (side.length) this.anim.otherSlots = side.map((e) => e.slot); // (the sequence editor's 'others')
        break;
      }
      case 'ufo': this.stopWondering(ev.slot); this.anim = this.beginUfo(ev); break;
      case 'spikeShock': this.anim = (this.fx && this.fx.shockAnim(ev)) || { t: 0, dur: ev.dur }; break; // everyone on the stretch jumps, in one shot
      case 'devJump': { // dev tools: the dice go away and the player is simply there
        this.control = null; this.stopSent = false; this.clearDice(); this.clearBanner();
        const pawn = this.pawns[ev.slot];
        if (pawn) { pawn.across = false; const q = this.nodeXYZ(ev.to.track, ev.to.idx, ev.slot, true); Object.assign(pawn, { track: ev.to.track, idx: ev.to.idx, x: q.x, y: q.y, z: q.z, liveAt: null, fx: null, scale: 1 }); pawn.group.visible = true; this.place(pawn); }
        this.camSlot = ev.slot; this.snapCamera = true; this.refreshHud();
        this.anim = { t: 0, dur: ev.dur };
        break;
      }
      default: break;
    }
    if (this.anim && !(ev.t === 'turnStart' && this.stage && this.stage.cur)) { // the real game's recording of this moment, if there is one (replay.js); otherwise its sequence (director.js); a turn's start copied whole (stage.js: card) needs neither
      const r = replay(this, this.anim, ev);
      if (r !== this.anim) this.anim = r;
      else if (this.anim.dur > 0 && !this.anim.moment && (!recordingsLoaded() || this.seqEdit || this.seqRecord)) this.anim = direct(this, this.anim, ev); // (the old sequences only without the recordings)
    }
  }

  /** Stop looking around (something is happening to them now). */
  stopWondering(slot) { const p = this.pawns && this.pawns[slot]; if (p) p.wonder = false; }

  /** Between turns: fade to black, show whose turn it is, fade back in. The camera cuts while it's black. */
  /**
   * While the dice spin: the roller as the real game recorded them rolling on that space (pm011_07; eager at the dragon
   * wall and the summit, nervous at the volcano-or-not), where they stood, and its camera. One made on another space is
   * set down on theirs, turned along the board. The vine has its own (the swing).
   */
  holdRoll(slot, kind = 'roll') {
    const p = this.pawns && this.pawns[slot];
    if (!p) return;
    if (this.recHold && this.recHold.slot === slot) return; // (more dice after doubles: the same roll goes on)
    const nodes = p.track === 'volcano' ? VOLCANO : ISLAND, type = nodes[p.idx] && nodes[p.idx].type;
    if (p.track === 'island' && type === 'vine' && !p.across) return;
    const from = `${p.track === 'volcano' ? 'V' : 'I'}${p.idx}`, h = holdRecording(kind === 'land' ? `land.${type}` : 'roll', from);
    if (!h) return;
    this.recHold = { slot, h, t: 0, xf: this.holdXf(h, p) };
    if (this.fx) this.fx.walkTo = null; // (they stand where the real one stood: nothing of ours walks them there)
  }

  /** Doubles: the real game's fist pump and smile (recorded), then standing while the bonus die spins. */
  holdDoubles(slot) {
    const r = this.recHold, p = this.pawns && this.pawns[slot];
    if (!r || r.slot !== slot || !p) return false;
    const h = holdRecording('doubles', `${p.track === 'volcano' ? 'V' : 'I'}${p.idx}`);
    if (!h) return false;
    this.recHold = { slot, h, t: 0, xf: this.holdXf(h, p), cut: true }; // (then they stand as recorded while the bonus die spins)
    return true;
  }

  /** A held recording made on another space: set down on this one, turned the way the board goes here. */
  holdXf(h, p) {
    if (h.same || !h.from) return null;
    const tr = h.from[0] === 'V' ? 'volcano' : 'island', ri = Number(h.from.slice(1)), P = this.pos[tr], Q = this.pos[p.track];
    const o = P && P[ri], o2 = P && (P[ri + 1] || P[ri - 1]), to = Q && Q[p.idx], to2 = Q && (Q[p.idx + 1] || Q[p.idx - 1]);
    const sg = P && P[ri + 1] ? 1 : -1, sg2 = Q && Q[p.idx + 1] ? 1 : -1;
    if (!o || !o2 || !to || !to2) return null;
    return { o, to, rot: Math.atan2(sg2 * (to2.x - to.x), sg2 * (to2.z - to.z)) - Math.atan2(sg * (o2.x - o.x), sg * (o2.z - o.z)) };
  }

  tickRecHold(dt) {
    let r = this.recHold;
    if (!r) return;
    r.t += dt;

    const p = this.pawns && this.pawns[r.slot];
    if (p) {
      if (r.p0 === undefined) r.p0 = p.fx && p.fx.x != null ? { x: p.fx.x, y: p.fx.y, z: p.fx.z } : { x: p.x, y: p.y, z: p.z };
      if (r.h.still) { // (standing: on their own real spot, only the recording's clips, faces, turning and hops: standsStill)
        if (!r.at) r.at = { ...r.p0 };
        const smp = moveSample(r.h.sample(r.t), r.xf);
        if (!('yaw' in r.at)) r.at.yaw = p.yaw; // (facing as the real arrangement left them; the recording only adds its own turning)
        const raw = r.h.sample(r.t);
        if (smp && raw) posePawn(this, p, { ...smp, x: r.at.x, y: r.at.y + (raw.y - r.h.y0), z: r.at.z, ry: r.at.yaw * 180 / Math.PI + (raw.ry - r.h.ry0) });
        r.p0 = null;
      } else posePawn(this, p, moveSample(r.h.sample(r.t), r.xf));
      // (the turn's recording left them a step from where the roll's own run starts: they go over, not jump)
      if (r.p0 && r.t < 0.5 && Math.hypot(p.x - r.p0.x, p.z - r.p0.z) < 5) {
        const u = r.t / 0.5, w = u * u * (3 - 2 * u);
        for (const k of ['x', 'y', 'z']) { p[k] = r.p0[k] + (p[k] - r.p0[k]) * w; p.fx[k] = p[k]; }
        if (this.place) this.place(p);
      } else if (r.t >= 0.5) r.p0 = null;
    }
    const c = moveCam(r.h.cam(r.t), r.xf);
    if (c) {
      if (!r.cut) { // (from the last shot of the turn's own recording, a different run: eased over, not a jump)
        r.cut = true; this.snapCamera = true; const h = this.camHold || this.rcFrom;
        r.ease = !!(h && h.linger && Math.hypot(h.x - c.x, h.y - c.y, h.z - c.z) < 8);
      }
      this.camHold = r.ease ? { ...c, ease: 0.5 } : c; r.cam = this.camHold;
    }
  }

  beginTurnStart(ev) {
    const fade = app.ui.querySelector('#fade'), nm = app.ui.querySelector('#fadeName');
    const c = PLAYER_COLORS[ev.slot];
    nm.innerHTML = ''; // (no name card: the final text boxes come later)
    this.clearBanner();
    if (this.fx) this.fx.reset();
    const blackIn = this.blackIn; this.blackIn = false; // coming straight from the black round screen: no fade-in
    const copied = !!(this.stage && this.stage.cur), real = copied || hasRecording('turn.start'); // (the real game simply cuts to the roller: its recording plays the camera and them)
    const a = { t: 0, dur: ev.dur, cut: false };
    a.step = (u) => {
      const o = real ? (blackIn ? Math.max(0, 1 - u / 0.15) : 0) : blackIn ? (u < 0.675 ? 1 : 1 - (u - 0.675) / 0.325) : u < 0.175 ? u / 0.175 : u < 0.675 ? 1 : 1 - (u - 0.675) / 0.325;
      if (!copied) { fade.style.opacity = String(clamp01(o)); nm.style.opacity = String(clamp01(o)); }   // (a copied start comes out of the black by itself: stage.js, card)
      if (!a.cut && (u >= 0.2 || real)) { a.cut = true; this.camSlot = ev.slot; this.snapCamera = true; this.clearDice(); this.staged = true; this.shownTurn = ev.slot; this.refreshHud(); }
    };
    a.end = () => { fade.style.opacity = '0'; nm.style.opacity = '0'; this.camSlot = ev.slot; };
    return a;
  }

  /**
   * The ground under a point, where a standing Mii's soles go: the island's visible surface there (a space's tile, the
   * path, the grass), found by looking straight down from a little above the ground, once per point. A Mii's model has
   * its soles at its origin. Before the island is in: the height map, or `fallback`.
   */
  footY(x, z, fallback = null) {
    const key = `${Math.round(x * 50)},${Math.round(z * 50)}`, C = (this.groundCache ||= new Map());
    if (C.has(key)) return C.get(key);
    const guess = fallback != null ? fallback : terrainHeight(x, z);
    if (!this.board || !this.T || !this.T.Raycaster) return guess;
    if (!this.groundMeshes) { this.groundMeshes = []; for (const root of [this.board.island, this.board.volcano]) if (root && root.updateMatrixWorld) root.updateMatrixWorld(true); for (const root of [this.board.island, this.board.volcano]) if (root) root.traverse((o) => { if (o.isMesh && o.visible && !o.isSkinnedMesh) this.groundMeshes.push(o); }); }
    const top = Math.max(guess, fallback != null ? fallback : -Infinity) + 0.6;
    const rc = (this.groundRay ||= new this.T.Raycaster()); rc.set(new this.T.Vector3(x, top, z), new this.T.Vector3(0, -1, 0)); rc.far = 2;
    let y = guess;
    try { const hits = rc.intersectObjects(this.groundMeshes, false); const hit = Array.isArray(hits) && hits.find((h) => h && h.object && h.object.visible && h.point && Number.isFinite(h.point.y)); if (hit && hit.point.y > guess - 1 && hit.point.y < top) y = hit.point.y; } catch { /* (no ground to look at: the guess) */ }
    C.set(key, y);
    return y;
  }

  /** Which of its space's spots (0 the centre, 1.. around it: realWalk.spotOffset) a Mii now stands nearest, taken as its own. */
  adoptSpot(p) {
    if (!p || !this.pos[p.track] || !this.pos[p.track][p.idx] || p.across) return;
    const c = this.pos[p.track][p.idx]; let best = 0, bd = Infinity;
    for (let k = 0; k <= 8; k++) { const o = spotOffset(p.track, p.idx, k), d = Math.hypot(p.x - (c.x + o.x), p.z - (c.z + o.z)); if (d < bd) { bd = d; best = k; } }
    if (bd < 0.8) p.spot = best;
  }

  /** The game's own scenes (the opening, a round's title) show none of the board's HUD: no order, map or number markers. */
  cinema(on) {
    this.cine = on;
    if (app.ui && app.ui.classList) app.ui.classList.toggle('wp-cine', on);
    if (on) this.setBadges(false); else if (!this.diceGroup || !this.diceGroup.visible) this.setBadges(true);
  }

  /** A frame of one of the game's scene cameras (sceneCams.js) at game frame f: { x, y, z, tx, ty, tz, fov }. */
  sceneCam(name, f) {
    const C = SCENE_CAMS[name], F = C.frames, k = Math.max(0, Math.min(F.length - 1.001, f - C.first)), i = Math.floor(k), u = k - i, a = F[i], b = F[i + 1] || a;
    const v = a.map((x, n) => x + (b[n] - x) * u);
    return { x: v[0], y: v[1], z: v[2], tx: v[3], ty: v[4], tz: v[5], fov: v[6] };
  }

  /**
   * The game's opening, as the real game (startTimings.js INTRO): the flight in over the start with the board's name and
   * everyone's name plates, everyone waving at the start gate as a low camera slides along them, then a wider shot of
   * them cheering. It ends on black, with everyone on their spots on the start space.
   */
  beginIntro(ev) {
    const fade = app.ui.querySelector('#fade'), box = app.ui.querySelector('#intro'), plates = app.ui.querySelector('#plates');
    const order = (ev.order || Object.keys(this.pawns).map(Number)).filter((s) => this.pawns[s]);
    const I = INTRO, F = flyMs(), G = F + I.gate.ms, W = I.wide, S = MAP_SCALE;
    this.clearBanner(); this.clearDice(); this.setCounter(null);
    this.holdHud = true; this.shownTurn = null; this.refreshHud();
    if (plates) plates.classList && plates.classList.toggle('wide', order.length > 4); // (more than four: four plates a row)
    if (plates) plates.innerHTML = order.map((i) => { const c = PLAYER_COLORS[i]; return `<div class="wp-plate" style="--c:${c.hex};--cl:${shadeHex(c.hex, 1.35)};--cd:${shadeHex(c.hex, 0.7)}"><img alt="" src="${this.faceUrl(i)}"><span>${esc(this.nameOf(i))}</span></div>`; }).join('');
    loadMoreClips(); // (the wave, pm011_10, is in the second clip file: ask for it now, the flight in gives it time)
    const n = order.length, gx = (k) => -1500 + (k - (n - 1) / 2) * 100; // (in a row 100 apart, centred on the start, as the real game's four: any number)
    const start = this.pos.island[0], row = order.map((slot, k) => ({ slot, x: gx(k) * S, z: I.gate.z * S, y: this.footY(gx(k) * S, I.gate.z * S), wave0: (k * 53 + 17) % 240 }));
    const slide = [gx(0) + (I.gate.x0 + 1650), gx(n - 1) + (I.gate.x1 + 1350)]; // (the slide runs past the row's ends as far as it does for four)
    const far = Math.max(1, (n + 1) / 5); // (the wide shot backs off to fit more than four)
    const cheerAt = [0, 3, 1, 2]; // (who cheers when: the real game goes 1st, 4th, 2nd, 3rd along the row, 55 ms apart)
    const idleOf = (k) => (k % 4 === 1 ? 'pm011_08' : 'pm000_16');
    this.flying = true;
    const a = { t: 0, dur: ev.dur };
    const pose = (r, clip, face) => { const p = this.pawns[r.slot]; if (!p) return; r.y = this.footY(r.x, r.z); p.group.visible = true; p.x = r.x; p.y = r.y; p.z = r.z; p.hop = null; p.fx = { x: r.x, y: r.y, z: r.z, yaw: 0, snapYaw: true, clip, face }; };
    a.step = (u) => {
      const t = u * ev.dur;
      this.cinema(true);
      if (t < F) { // 1. the flight in
        this.flyCam = this.sceneCam('op01', I.fly.from + (t / 1000) * 60 * I.fly.speed);
        fade.style.opacity = String(clamp01(1 - t / I.fly.fadeIn));
        if (box) box.hidden = false;
        for (const r of row) { const p = this.pawns[r.slot]; if (p) p.group.visible = false; } // (not shown until the gate)
        return;
      }
      if (box && !box.hidden) box.hidden = true;
      fade.style.opacity = '0';
      if (t < G) { // 2. at the gate: waving, the camera sliding along the row
        const v = (t - F) / I.gate.ms, x = (slide[0] + (slide[1] - slide[0]) * v) * S;
        this.flyCam = { x, y: I.gate.eye[0] * S, z: I.gate.eye[1] * S, tx: x, ty: I.gate.aim[0] * S, tz: I.gate.aim[1] * S, fov: 50 };
        for (const r of row) { pose(r, 'pm011_10', 1); const p = this.pawns[r.slot]; if (p && p.fx) p.fx.clipF = (r.wave0 + ((t - F) / 1000) * 60) % 240; } // (all waving, each at its own point in the wave)
        return;
      }
      // 3. the wider shot: standing, then the cheer, then the board idle; black at the end
      const w = t - G;
      this.flyCam = { x: W.eye[0] * S, y: (W.aim[1] + (W.eye[1] - W.aim[1]) * far) * S, z: (W.aim[2] + (W.eye[2] - W.aim[2]) * far) * S, tx: W.aim[0] * S, ty: W.aim[1] * S, tz: W.aim[2] * S, fov: 50 };
      row.forEach((r, k) => {
        const c = w - W.idle - (k < 4 ? cheerAt[k] : k) * W.cheerGap;
        if (c < 0) pose(r, idleOf(k), 0);
        else if (c < W.cheer2) pose(r, 'pm000_40', 1);
        else if (w < W.idle + W.cheerEnd) pose(r, 'pm000_41', 1);
        else pose(r, 'pm011_08', 0);
      });
      const left = ev.dur - t;
      fade.style.opacity = String(clamp01(1 - left / W.fadeOut));
    };
    a.end = () => {
      this.flying = false; this.flyCam = null; this.snapCamera = true; this.blackIn = true; this.cinema(false);
      fade.style.opacity = '1'; if (box) box.hidden = true;
      for (const r of row) { const p = this.pawns[r.slot]; if (!p) continue; p.fx = null; p.group.visible = true; const q = this.nodeXYZ(p.track, p.idx, r.slot); p.x = q.x; p.y = q.y; p.z = q.z; p.yaw = waitsAside(p.track, p.idx, p.spot) ? sideOffset(p.track, p.idx, p.spot).yaw : nodeFace(p.track, p.idx) + Math.PI; this.place(p); }
    };
    return a;
  }

  /**
   * A round's start, as the real game (startTimings.js ROUND): a moment of black, the slow circle high over the island
   * with the round's number across it, then black again. (The real game's minigame for the order of play comes next;
   * until Party Island has minigames, the first player's turn comes up out of the black.)
   */
  beginRoundIntro(ev) {
    const fade = app.ui.querySelector('#fade'), title = app.ui.querySelector('#roundTitle'), R = ROUND;
    this.clearBanner(); this.clearDice(); this.setCounter(null);
    this.setBanner(`Round ${ev.round}`); // (kept for the test scripts: nothing is shown by it)
    this.holdHud = true; this.shownTurn = null; this.refreshHud();
    if (title) { title.textContent = `Round ${ev.round}`; title.hidden = true; }
    this.flying = true;
    const a = { t: 0, dur: ev.dur };
    a.step = (u) => {
      const t = u * ev.dur;
      this.cinema(true);
      this.flyCam = this.sceneCam('in1', R.from + (Math.max(0, t - R.black) / 1000) * 60 * R.speed);
      const o = t < R.black ? 1 : t < R.black + R.fadeIn ? 1 - (t - R.black) / R.fadeIn : t < R.fadeOut[0] ? 0 : (t - R.fadeOut[0]) / (R.fadeOut[1] - R.fadeOut[0]);
      fade.style.opacity = String(clamp01(o));
      if (title) { const on = t >= R.title[0] && t < R.title[1]; title.hidden = !on; }
    };
    a.end = () => {
      this.flying = false; this.flyCam = null; this.snapCamera = true; this.blackIn = true;
      fade.style.opacity = '1'; if (title) title.hidden = true; this.cinema(false);
      this.holdHud = false; // (the first turn's start cuts to its player behind this black)
    };
    return a;
  }

  /** Volcano eruptions: every non-blank space on the island turns into a red lava -4 (-8, -12... when they stack). */
  setEruption(n) {
    this.eruptionCount = n; if (this.look && !!this.look.angry !== n > 0) this.look.erupt(n > 0);
    this.paintTiles();
  }

  /** A challenge that has been beaten for good (the guardian, the boulder): its set piece is gone for everybody. */
  markBroken(challenge) { if (this.fx) this.fx.setBroken(challenge); }

  // ===================================================================== 3D dice
  controlBanner(c) {
    const who = esc(this.nameOf(c.slot));
    return c.type === 'choose' ? `${who}<small>${esc(c.label || 'Pick a path')}</small>`
      : `${who} is rolling${c.label ? `<small>${esc(c.label)}</small>` : ''}`;
  }

  /** The host asked someone to stop the dice (or choose). Show it; every screen sees the same thing. */
  applyControl(c) {
    this.control = c;
    this.stopSent = false;
    if (this.camSlot == null) this.camSlot = c.slot;
    if (c.type === 'roll') { this.startSpinning(c.dice, c.landed); if (c.wheel) this.startWheel(c.wheel); }
  }

  dieMesh(tier) {
    const T = this.T, style = TIER_STYLE[tier] || TIER_STYLE.base;
    const mats = FACE_VALUES.map((v) => {
      const key = `${tier}:${v}`;
      const map = (this.dieTex[key] ||= dieFaceTexture(T, v, style));
      return new T.MeshLambertMaterial({ map });
    });
    mats.forEach((m) => { m.depthTest = false; m.depthWrite = false; m.transparent = true; }); // transparent list = drawn after the space labels, which are transparent too // dice always draw over the map and the pawns
    const mesh = new T.Mesh(new T.BoxGeometry(1.3, 1.3, 1.3), mats);
    mesh.renderOrder = 1000;
    return mesh;
  }

  addDie(tier, x, y = 0) {
    const T = this.T;
    const holder = new T.Group();
    holder.position.set(x, y, 0);
    holder.rotation.set(0.45, 0.3, 0); // a slight tilt so you always see the die's depth
    const mesh = this.dieMesh(tier);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    const squash = new T.Group(); // squashed and stretched without skewing the tumbling cube
    squash.add(mesh);
    holder.add(squash);
    this.diceGroup.add(holder);
    const dir = () => (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5);
    const die = { holder, squash, mesh, x, tx: x, shift: false, sx: dir(), sy: dir(), sz: dir(), landing: false,
      drift: (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.5), axis: new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), spin: 9 + Math.random() * 6 };
    this.dice.push(die);
    return die;
  }

  // ---- the tornado / UFO wheel: a slice per player, spinning until Stop ----
  startWheel(info) {
    this.wheel = { slots: [...info.slots], purpose: info.purpose, theta: Math.random() * 6.28, landing: false };
    const el = this.wheelEl = app.ui.querySelector('#wheel');
    el.hidden = false; el.classList.toggle('left', info.purpose === 'tornado'); // the red die takes the right half
    this.wheelCtx = el.getContext('2d');
    this.diceGroup.position.x = info.purpose === 'tornado' ? DICE_SPACING * DICE_SCALE / 2 : 0; // (the red die where the right one of two dice sits; the wheel takes the left one's place)
  }

  hideWheel() {
    this.wheel = null;
    if (this.diceGroup) this.diceGroup.position.x = 0;
    const el = app.ui?.querySelector('#wheel');
    if (el) el.hidden = true;
  }

  /** Rotation that puts slice `k` under the pointer at the top (slices run clockwise from the top). */
  wheelTarget(from, k, n) {
    const sa = Math.PI * 2 / n, off = (((k * 37) % 7) - 3) * 0.07 * sa; // lands off-centre in its slice, same on every screen
    let to = -(k + 0.5) * sa + off;
    while (to < from + Math.PI * 6) to += Math.PI * 2; // at least three more turns
    return to;
  }

  drawWheel() {
    const w = this.wheel, g = this.wheelCtx;
    if (!w || !g) return;
    const S = this.wheelEl.width, R = S * 0.45, n = w.slots.length, sa = Math.PI * 2 / n;
    g.clearRect(0, 0, S, S);
    g.save(); g.translate(S / 2, S / 2); g.rotate(w.theta);
    w.slots.forEach((slot, k) => {
      const c = PLAYER_COLORS[slot], a0 = -Math.PI / 2 + k * sa;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a0, a0 + sa); g.closePath();
      g.fillStyle = c.hex; g.fill(); g.lineWidth = S * 0.012; g.strokeStyle = '#fff'; g.stroke();
      g.save(); g.rotate(a0 + sa / 2);
      g.fillStyle = c.ink; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.font = `bold ${S * (n > 4 ? 0.06 : 0.075)}px ${FONT}`;
      const name = this.nameOf(slot);
      g.fillText(name.length > 9 ? `${name.slice(0, 8)}\u2026` : name, R * 0.93, 0);
      g.restore();
    });
    g.beginPath(); g.arc(0, 0, S * 0.06, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
    g.restore();
    g.lineWidth = S * 0.014; g.strokeStyle = '#16324f'; g.beginPath(); g.arc(S / 2, S / 2, R, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(S / 2 - S * 0.045, S * 0.015); g.lineTo(S / 2 + S * 0.045, S * 0.015); g.lineTo(S / 2, S * 0.1); g.closePath(); // the pointer
    g.fillStyle = '#ffd84a'; g.fill(); g.strokeStyle = '#16324f'; g.stroke();
  }

  setBadges(on) { // the pawns' number markers would draw on top of the dice
    if (this.look) on = false;   // (the real game has none; coming and going between its copied moments they only blink)
    for (const k of Object.keys(this.pawns || {})) if (this.pawns[k].badge) this.pawns[k].badge.visible = on;
  }

  clearDice() {
    this.staged = false;
    this.hideWheel();
    for (const d of this.dice) this.diceGroup.remove(d.holder);
    this.dice = [];
    this.diceGroup.visible = false;
    this.setBadges(true);
  }

  /**
   * Dice start spinning. `landed` = dice that already settled this turn (doubles): they stay put, face up,
   * and the new die spins next to them until its own Stop.
   */
  startSpinning(kinds, landed) {
    const T = this.T, keep = landed ? landed.length : 0;
    const total = keep + kinds.length;
    if (keep && this.dice.length === keep) {
      this.dice.forEach((d, i) => { d.tx = diceX(i, total); d.shift = true; }); // make room: slide over
    } else {
      this.clearDice();
      (landed || []).forEach((d, i) => { // (re)build the landed dice showing their result
        const die = this.addDie(d.kind === 'bonus' ? d.tier : d.kind === 'tornado' ? 'tornado' : 'base', diceX(i, total));
        const e = FACE_EULER[d.v];
        die.mesh.quaternion.setFromEuler(new T.Euler(e[0], e[1], e[2]));
        die.landing = true;
      });
    }
    kinds.forEach((k, i) => {
      const die = this.addDie(k.kind === 'bonus' ? k.tier : k.kind === 'tornado' ? 'tornado' : 'base', diceX(keep + i, total));
      die.tx = die.x;
    });
    this.diceGroup.visible = this.dice.length > 0; // the UFO has a wheel but no dice
    this.setBadges(!this.diceGroup.visible && !this.closeUp && !this.cine); // (closeUp: a close shot of a set piece, as the game frames it; cine: the game's opening or a round's title)
  }

  /** Each die turns to look straight at the eye, so the face it lands on is seen square-on (no top or side showing). */
  faceDiceToEye() {
    if (!this.dice || !this.dice.length || !this.diceGroup.visible) return;
    const T = this.T, eye = new T.Vector3(-this.diceGroup.position.x, -this.diceGroup.position.y, -this.diceGroup.position.z); // the camera, seen from the dice table
    this.zAxis ||= new T.Vector3(0, 0, 1);
    for (const die of this.dice) {
      if (!die.holder) continue;
      const d = eye.clone().sub(die.holder.position).normalize();
      die.holder.quaternion.setFromUnitVectors(this.zAxis, d);
    }
  }

  /** Stop pressed: the dice bounce way up, tumble into place and settle on the result. */
  beginLand(ev) {
    const T = this.T;
    this.control = null; this.stopSent = false;
    this.clearBanner();
    this.refreshHud(); // the Stop button and "Press Stop" go as soon as the dice land, however the roll was stopped
    // (no dice spinning: build them now. The UFO has only its wheel: building none would clear the wheel away with them)
    if (!this.dice.length && ev.dice.length) this.startSpinning(ev.dice.map((d) => ({ kind: d.kind, tier: d.tier })));
    const n = this.dice.length, off = Math.max(0, n - ev.dice.length); // doubles: only the newest die lands now
    ev.dice.forEach((d, i) => {
      const die = this.dice[off + i], e = FACE_EULER[d.v];
      die.landing = true; die.shift = false;
      die.fromX = die.holder.position.x; die.toX = diceX(off + i, n);
      die.startQ = die.mesh.quaternion.clone();
      die.endQ = new T.Quaternion().setFromEuler(new T.Euler(e[0], e[1], e[2]));
    });

    const wheel = ev.wheel && this.wheel, k = wheel ? Math.max(0, wheel.slots.indexOf(ev.wheel.target)) : 0;
    const w0 = wheel ? wheel.theta : 0, w1 = wheel ? this.wheelTarget(w0, k, wheel.slots.length) : 0;
    if (wheel) wheel.landing = true;
    const a = { t: 0, dur: ev.dur, shown: false };
    a.step = (u) => {
      if (wheel) { const f = clamp01(u / 0.75); wheel.theta = w0 + (w1 - w0) * (1 - Math.pow(1 - f, 3)); } // the wheel slows to a stop on its slice
      ev.dice.forEach((d, i) => {
        const die = this.dice[off + i];
        const p = clamp01((u - 0.05 * i) / 0.68);           // jump progress for this die
        const settle = clamp01(p / 0.9);                      // it finishes turning just before it stops bouncing
        const b = diceBounce(p);
        die.holder.position.x = die.fromX + (die.toX - die.fromX) * clamp01(u / 0.25) + die.drift * Math.sin(Math.PI * settle) * (1 - p);
        die.holder.position.y = b.y - 0.65 * (1 - b.sy);      // squashing keeps the bottom on the floor
        die.squash.scale.set(b.sxz, b.sy, b.sxz);
        const ease = 1 - Math.pow(1 - settle, 3);
        die.mesh.quaternion.copy(die.startQ).slerp(die.endQ, ease);
        this.tmpQ = this.tmpQ || new T.Quaternion();
        die.mesh.quaternion.premultiply(this.tmpQ.setFromAxisAngle(die.axis, die.spin * 6.75 * settle * Math.pow(1 - settle, 2))); // tumble that dies away
      });
      if (!a.shown && u > 0.6) {
        a.shown = true;
        const roller = this.pawns && this.pawns[ev.slot];
        if (ev.partial && roller && !this.holdDoubles(ev.slot)) roller.after = { clip: 'pm000_07', face: 1, left: 1.05 }; // doubles: a fist pump and a smile (pm000_07, as the real game: its recording)
        if (ev.wheel) this.setBanner(`${esc(this.nameOf(ev.wheel.target))}<small>${ev.total ? `Back ${ev.total} spaces!` : 'is picked!'}</small>`);
        else this.setBanner(ev.partial
          ? `${esc(this.nameOf(ev.slot))} rolled ${ev.total}<small>Doubles! One more die to stop.</small>`
          : `${esc(this.nameOf(ev.slot))} rolled ${ev.total}${ev.doubles ? '<small>Doubles!</small>' : ''}`);
      }
    };
    // With doubles the two landed dice stay on the table: the bonus die joins them next.
    a.end = () => { if (!ev.partial) { this.clearDice(); this.clearBanner(); } };
    return a;
  }

  /** Dice that haven't been stopped yet keep tumbling. */
  updateDice(dt) {
    if (!this.dice.length) return;
    this.dice.forEach((d, i) => {
      if (d.shift) d.holder.position.x += (d.tx - d.holder.position.x) * (1 - Math.exp(-dt * 8)); // slide over for a new die
      if (d.landing) return;
      d.mesh.rotation.x += d.sx * dt; d.mesh.rotation.y += d.sy * dt; d.mesh.rotation.z += d.sz * dt;
      d.holder.position.y = Math.sin(this.t * 5 + i * 1.3) * 0.25;
    });
  }

  /** The rope bridge's boards where its spring has them now. */
  poseBridge() {
    const B = this.bridge.boards();
    (this.planks || []).forEach((g, i) => { const b = B[i]; if (!g || !b) return; g.position.set(b.x, b.y, b.z); g.rotation.y = b.yaw; g.rotation.x = b.pitch; });
  }

  setCounter(count, remaining) {
    const el = app.ui.querySelector('#counter');
    if (!count || remaining <= 0) { el.hidden = true; return; }                // (nothing left: no number, as in the game)
    el.hidden = false;
    el.className = `counter${count.dir === 'back' ? ' back' : ''}`;
    el.textContent = `${count.dir === 'back' ? '-' : ''}${Math.max(0, remaining)}`;
  }

  /** The UFO swap, one step at a time: the camera cuts to the player, the UFO beams them up (or drops them off). */
  beginUfo(ev) {
    this.stopWondering(ev.slot);
    const pawn = this.pawns[ev.slot];
    if (!pawn) return { t: 0, dur: 1 };
    this.clearDice();
    if (ev.phase === 'down') { // they arrive at their new spot: put them there (out of sight), and look there
      const to = ev.to; pawn.track = to.track; pawn.idx = to.idx; pawn.across = !!to.across; // (swapped with someone on the pool's far bank: lands there)
      const q = this.nodeXYZ(to.track, to.idx, ev.slot);
      pawn.x = q.x; pawn.y = q.y; pawn.z = q.z; pawn.liveAt = null;
    }
    if (this.camSlot !== ev.slot || ev.phase === 'down') this.snapCamera = true; // a cut
    this.camSlot = ev.slot;
    const anim = this.fx.ufoAnim(ev.phase, pawn, ev.dur);
    return anim || { t: 0, dur: ev.dur };
  }

  /** No black over the screen (a recorded drop into or out of the volcano shows it all, as the real game does). */
  hideFade() { const f = app.ui.querySelector('#fade'), n = app.ui.querySelector('#fadeName'); if (f) f.style.opacity = '0'; if (n) n.style.opacity = '0'; }

  /**
   * A model of a recorded moment (replay.js), placed where the real game had it: the UFO and its beam, the tornado (and
   * which of its clips plays, at which frame). `at` null: the moment is over (the set piece's own end hides them).
   */
  recModel(name, at, clip = null) {
    const o = this.fx && this.fx.o;
    if (name === 'm001_82' && o && o.ufo) { if (at) { o.ufo.visible = true; o.ufo.position.set(at.x, at.y, at.z); o.ufo.rotation.y = at.ry; } }
    else if (name === 'm001_83' && o && o.beam) { if (at) o.beam.position.set(at.x, at.y, at.z); }
    else if (name === 'op001_tornado') {
      if (!at) return;
      if (!this.tornado) { this.tornado = makeTornado(this.T, TORNADO); this.scene3d.add(this.tornado.group); }
      const g = this.tornado.group, S = (this.board && this.board.scale) || MAP_SCALE; // (the real one is the map's own size: the Mii rides 190 units over its foot)
      g.scale.setScalar(S); g.position.set(at.x, at.y, at.z); g.rotation.y = at.ry; g.visible = true;
      const cl = clip && /_(\d)$/.exec(clip.clip), which = cl ? ['form', 'spin', 'fade'][Number(cl[1]) - 1] : null;
      if (which) { const F = TORNADO.clips[which].frames; this.tornado.pose(which, which === 'spin' ? clip.f % (F - 1) : Math.min(F - 1, clip.f)); }
    }
  }

  /**
   * The big spring (one per colour, made once): the game's own model and animation (world/spring.js): the blue one
   * (op001_jump1) for every bounce but the -4 spaces', which have the red one (op001_jump2). The trace of the real game:
   * the blue one for the springs after a minigame too, forward and back.
   */
  springFor(color) {
    const model = color === 'red' ? 'red' : 'blue';
    this.springs ||= {};
    if (this.springs[model]) return this.springs[model];
    const sp = makeSpring(this.T, model);
    sp.scale = (this.board && this.board.scale) || MAP_SCALE; // (the game's units: the map's own scale)
    sp.group.visible = false; sp.group.scale.setScalar(sp.scale);
    this.scene3d.add(sp.group);
    return (this.springs[model] = sp);
  }

  beginMove(ev) {
    this.stopWondering(ev.slot);
    const pawn = this.pawns[ev.slot];
    if (!pawn || !ev.path.length) return null;
    if (this.fx) this.fx.unhide(pawn); // out of the hiding place (the camera has been elsewhere) before moving on
    // start from where they are shown (they may have stepped aside) and walk down the middle of every space
    const shownX = pawn.x + (pawn.ox || 0), shownZ = pawn.z + (pawn.oz || 0);
    pawn.x = shownX; pawn.z = shownZ; pawn.ox = 0; pawn.oz = 0;
    const bankXYZ = (idx) => { const q = this.farBank(idx); return { x: q.x, y: q.y + 0.05, z: q.z }; };
    const pts = [{ x: pawn.x, y: pawn.y, z: pawn.z }, ...ev.path.map((n) => (n.across && this.farBank(n.idx) ? bankXYZ(n.idx) : this.nodeXYZ(n.track, n.idx, ev.slot, true)))];
    if (ev.stopShort && ev.to && this.farBank(ev.to.idx)) pts[pts.length - 1] = bankXYZ(ev.to.idx); // ends on a spot past a challenge, short of the space: stops there
    const last = ev.stopShort && ev.to ? ev.to : ev.path[ev.path.length - 1], B = pts[pts.length - 1], A = pts[0];
    const a = { t: 0, dur: ev.dur, slotMoving: ev.slot };
    const count = ev.count;
    if (ev.follow) { this.camSlot = ev.slot; a.fast = true; } // someone else's pawn is flying: the camera pans over to it

    if (ev.mode === 'walk' || ev.mode === 'fast') {
      const n = pts.length - 1, stepMs = ev.mode === 'walk' ? 270 : 190; // (walk: the real game runs about a space every 0.27 s)
      // cum[k] = how many of the first k steps count as spaces (challenge spaces are free)
      const cum = [0];
      ev.path.forEach((nd, k) => {
        const type = (nd.track === 'island' ? ISLAND : VOLCANO)[nd.idx].type;
        cum[k + 1] = cum[k] + (isChallenge(type) || type === 'exit' ? 0 : 1);
      });
      // the move is cut into legs: ordinary steps, jumps over gaps, the vine swing, the crates on the river
      if (ev.swim) pawn.across = false; // (a swim always starts on the near side)
      this.idxBefore = pawn.track === ev.path[0].track && !pawn.across ? pawn.idx : null; // (from a spot past a challenge: already across, just walk on to the space)
      const legs = this.fx.buildLegs(ev, pts, stepMs, pawn);
      const hideLeg = this.fx.hideLegFor(ev, B); // running from the spike ball: the run ends ducked into the tunnel mouth
      if (hideLeg) legs.push(hideLeg);
      fitLegs(this, ev, legs); // (the vine and the crates, as long as the real game's recordings of them: replay.js plays them)
      { let t0 = 0; for (const lg of legs) { lg.t0 = t0; t0 += lg.ms; } } // (the run clip's frame goes on from leg to leg)
      a.legs = legs;
      const total = legs.reduce((x, l) => x + l.ms, 0);
      if (total > a.dur && total < a.dur * 1.5) a.dur = total; // (a little over the host's estimate: the real game's timings are kept, the next event waits; far over, it is hurried)
      const moveFrac = Math.min(1, total / Math.max(1, a.dur));
      a.moveFrac = moveFrac; a.legsTotal = total; // (replay.js plays the recorded legs on the same clock)
      if (count) this.setCounter(count, count.total);
      if (count && count.dir === 'back' && !this.camHold && !ev.side) { // running backwards: cut to a camera in front of the pawn and let it run towards it; nothing spins
        const dx = B.x - A.x, dz = B.z - A.z, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
        const cx0 = A.x - ux * 8.5 - uz * 3, cz0 = A.z - uz * 8.5 + ux * 3;
        this.camHold = { x: cx0, y: Math.max(A.y, B.y) + 7.5, z: cz0, tx: (A.x + B.x) / 2, ty: (A.y + B.y) / 2 + 1.6, tz: (A.z + B.z) / 2 };
        this.runHold = true;
        pawn.faceYaw = Math.atan2(pts[1].x - A.x, pts[1].z - A.z); pawn.yaw = pawn.faceYaw; // turn round instantly, not in a spin
      }
      a.step = (u) => {
        if (u >= moveFrac && !a.arrived && ev.mode === 'walk') { a.arrived = true; { const L = ev.path[ev.path.length - 1]; if (L && L.track === 'island' && !L.across && ISLAND[L.idx] && ISLAND[L.idx].type === 'vine' && this.fx) { pawn.track = L.track; pawn.idx = L.idx; pawn.across = false; this.fx.begin(ev.slot); a.vined = !!this.fx.vine; } } /* (run straight onto the vine's star and up onto the vine, as the real game: nobody stands on it; they swing there until the roll) */ if (this.cam && this.cam.tx != null) this.camStop = { x: this.cam.x, y: this.cam.y, z: this.cam.z, tx: this.cam.tx, ty: this.cam.ty, tz: this.cam.tz }; pawn.idleCycle = { clip: 'pm011_08', left: 15 + Math.random() * 5, f0: 0 }; } // (there: the board idle, as the real game's run ends)
        let ms = clamp01(u / moveFrac) * total, done = 0, leg = legs[legs.length - 1], l = 1;
        for (const lg of legs) { if (ms <= lg.ms) { leg = lg; l = lg.ms ? ms / lg.ms : 1; break; } ms -= lg.ms; done += lg.steps; }
        if (leg !== a.lastLeg) { a.lastLeg = leg; const tgt = leg.steps > 0 ? ev.path[Math.min(ev.path.length - 1, done + leg.steps - 1)] : null; if (tgt) this.stepAside(ev.slot, tgt.track, tgt.idx); } // (the others on the space ahead make room, as the real game)
        if (a.vined) return; // (on the vine now: it carries them, swinging until the roll)
        if (leg.kind === 'bridge' && this.bridge && !ev.side) this.bridge.walk(clamp01(l) * leg.ms * 0.06, leg.fwd !== false); // (the rope bridge bows under them as they cross: ropeBridge.js)
        const P = leg.pose(clamp01(l));
        if (leg.kind !== 'swing' && this.camHold && this.camHold.legCam) { this.rcFrom = this.camHold; this.rcFromSlot = ev.slot; this.camHold = null; } // (past the vine's flight: the board camera again)
        pawn.x = P.x; pawn.y = P.y; pawn.z = P.z;
        pawn.fx = P.fx ? { x: P.x, y: P.y, z: P.z, ...P.fx } : null;
        if (a.arrived && pawn.fx && pawn.fx.clip === RUN_CLIP) { pawn.fx = null; pawn.stopped = 0.5; } // (there: the run hands over to the board idle at once, blended over 0.25 s, not held on its last frame)
        { const fromN = done > 0 ? ev.path[done - 1] : null, ni = fromN ? (fromN.track === 'island' ? fromN.idx : null) : this.idxBefore; pawn.legNear = u >= moveFrac ? null : ni; if (pawn.fx && pawn.fx.near == null && ni != null) pawn.fx.near = ni; } // (which step of the board they are on: for the board camera's shot)
        if (!P.fx) pawn.groundY = null; // back on their feet: no leftover "in the air" from a jump (arms up while running)
        this.place(pawn);
        const reached = Math.min(n, done + (leg.stepAt ? leg.stepAt(clamp01(l)) : Math.min(leg.steps, Math.floor(clamp01(l) * leg.steps + 1e-9))));
        if (reached > 0) pawn.liveAt = ev.path[reached - 1]; // the "Left" banner counts down as each space is reached
        if (count && leg.counter) { const c = leg.counter(clamp01(l)); if (c == null) app.ui.querySelector('#counter').hidden = true; else this.setCounter(count, c); }
        else if (count) this.setCounter(count, count.total - cum[reached]); // ticks down on each step
      };
    } else if (ev.mode === 'spring') {
      // A big spring bounces the player the whole way in one jump: the game's own spring (blue: + spaces and the minigame
      // springs; red: -4) and its own animation, timed as the trace of the real game: it is there under them as they hop
      // up onto it (pm001_15) and land on its plate; 0.3 s in its animation starts, pushing the plate down as they wind up
      // (pm001_08); it is held there, pushed right down, until it fires and throws them (pm001_09 forward, pm001_11
      // back); it wobbles back to rest and stands there until the bounce is over. Every clip and face is the real game's,
      // at its real time (realTimings.js SPRING), and the board camera cuts to the close-up of their reaction 0.23 s
      // into it, for 2.42 s, as the real one does.
      const sp = this.springFor(ev.spring || 'blue'), back = count && count.dir === 'back';
      const kind = back ? 'back' : 'fwd', S = SPRING[kind], n = Math.max(1, ev.path.length); // (the -4 spring is timed as the others' back: the trace)
      const tFly0 = S.rise + S.wind, tFly = n * S.perSpace, tLand = tFly0 + tFly;
      const tReact = kind === 'fwd' ? tLand + S.cheer : tLand + S.land + S.getUp; // the fist pump, or the head hung
      const total = springSecs(kind, n), hold = springHoldFor(S.wind), sc = sp.scale;
      const fwd = this.pathDir(pawn), faceYaw = Math.atan2(fwd.x, fwd.z); // facing along the path, so a backward bounce goes over their back
      const cy = Math.cos(faceYaw), sy = Math.sin(faceYaw);
      const onHook = (f) => { const h = sp.hook(f); return { x: A.x + (h.x * cy + h.z * sy) * sc, y: A.y + h.y * sc, z: A.z + (-h.x * sy + h.z * cy) * sc }; };
      const L = onHook(SPRING_LAUNCH); // where they leave it
      const lift = 4 + Math.hypot(B.x - L.x, B.z - L.z) * 0.16;
      const frameAt = (t) => (t < S.rise ? 0 : springFrame(t - S.rise, hold));
      // the hop up onto it (the trace: up 197 map units at 0.22 s, down onto the plate, 139 up, at 0.35 s)
      const hopY = (t) => Math.max(0, 197 - 3891 * (t - 0.225) * (t - 0.225)) * sc;
      sp.group.position.set(A.x, A.y, A.z); sp.group.rotation.y = faceYaw; sp.pose(0); sp.group.visible = true;
      a.fast = true; a.dur = total * 1000; // (the real game's length for this many spaces: the host's is the same)
      if (count) this.setCounter(count, count.total);
      a.step = (u) => {
        const t = u * a.dur / 1000;
        sp.pose(frameAt(t));
        if (t < tFly0) { // up onto the spring (pm001_15), then winding up on it as it is pushed down (pm001_08)
          const P = onHook(frameAt(t)), y = t < 0.225 ? A.y + hopY(t) : Math.max(P.y, A.y + hopY(t));
          const onPlate = t >= 0.225 && y <= P.y + 1e-6;
          pawn.x = onPlate ? P.x : A.x; pawn.z = onPlate ? P.z : A.z; pawn.y = y;
          const c = t < S.rise ? { clip: 'pm001_15', clipF: t * 60 } : { clip: 'pm001_08', clipF: (t - S.rise) * 60 };
          pawn.fx = { x: pawn.x, y, z: pawn.z, yaw: faceYaw, groundY: A.y, ...c };
        } else if (t < tLand) { // the flight: pm001_09 forward, pm001_11 back
          const f = clamp01((t - tFly0) / tFly);
          const x = L.x + (B.x - L.x) * f, z = L.z + (B.z - L.z) * f, y = L.y + (B.y - L.y) * f + Math.sin(f * Math.PI) * lift;
          const q = nearestPath(x, z), gy = q && q.d < 2.4 ? q.y + 0.08 : terrainHeight(x, z) + 0.14;
          pawn.x = x; pawn.y = y; pawn.z = z;
          pawn.fx = { x, y, z, yaw: faceYaw, clip: kind === 'fwd' ? 'pm001_09' : 'pm001_11', clipF: (t - tFly0) * 60, groundY: ev.path[0] && ev.path[0].track === 'volcano' ? Math.min(A.y, B.y) - 0.28 : gy };
          if (count) this.setCounter(count, Math.round(count.total * (1 - f)));
        } else { // landed: forward, a cheer (pm001_10) and a fist pump with a smile (pm001_06); back, landing (pm001_12), up (pm206_03), head hung (pm001_07, sorrow)
          const k = t - tLand; pawn.x = B.x; pawn.y = B.y; pawn.z = B.z;
          let c;
          if (kind === 'fwd') c = k < S.cheer ? { clip: 'pm001_10', clipF: k * 60 } : k < S.cheer + S.pump ? { clip: 'pm001_06', clipF: (k - S.cheer) * 60, face: 1 } : { clip: 'pm011_08' };
          else c = k < S.land ? { clip: 'pm001_12', clipF: k * 60 } : k < S.land + S.getUp ? { clip: 'pm206_03', clipF: (k - S.land) * 60 } : k < S.land + S.getUp + S.letdown ? { clip: 'pm001_07', clipF: (k - S.land - S.getUp) * 60, face: 3 } : { clip: 'pm011_08' };
          // (the reaction is to the camera: it has cut to the close-up of their face)
          if (!a.reactAt) { const w = placeOnPath(this.pos.island, B.x, B.z, null); a.reactAt = shotAround(B.x, B.y, B.z, presetAt('react', w.i, w.u)); } // (where the close-up will be)
          const cam = a.reactAt, toCam = t >= tReact ? Math.atan2(cam.x - B.x, cam.z - B.z) : faceYaw;
          pawn.fx = { x: B.x, y: B.y, z: B.z, yaw: toCam, ...c }; pawn.faceYaw = toCam; if (t >= tReact) pawn.yaw = toCam; // (no turning round in the close-up)
          if (count) this.setCounter(count, 0);
        }
        // the camera: the board camera follows the flight; the close-up of the reaction, as the real one
        const r = t - tReact - REACT_CAM.at, mine = this.camPreset && this.camPreset.by === a;
        if (r >= 0 && r < REACT_CAM.hold) { if (!mine && !this.camPreset) this.camPreset = { name: 'react', slot: ev.slot, by: a }; }
        else if (mine) this.camPreset = null;
        this.place(pawn);
      };
      a.cleanup = () => { sp.group.visible = false; sp.pose(0); if (this.camPreset && this.camPreset.by === a) this.camPreset = null; };
    } else if (ev.mode === 'knock') {
      // Blown back by the dragon's fireball, as in Wii Party: knocked off their feet in one low arc backwards onto the
      // space behind (pm001_11 in the air, landing pm001_12: the trace of the real game), sat there dazed (pm001_05), then
      // back up (pm206_03). Facing the dragon.
      const faceYaw = Math.atan2(A.x - B.x, A.z - B.z), lift = 1.6, D = Math.max(ev.dur || 0, (FIREBALL.air + FIREBALL.land + FIREBALL.sit) * 1000);
      a.dur = Math.max(a.dur, D);
      const T1 = FIREBALL.air * 1000 / D, T3 = 2; // in the air until T1 (0.6 s, the real game's), landing, then sat dazed to the end (no getting up: the real game goes straight on)
      // once they land: a cut, from the wall's side, back down the path at them (no number badge in the close-up)
      const kc = this.fx && this.fx.knockCam ? this.fx.knockCam(B) : null;
      if (kc) a.cleanup = () => { this.closeUp = false; if (this.camHold === kc) { this.camHold = null; this.snapCamera = true; } };
      if (count) this.setCounter(count, count.total);
      a.step = (u) => {
        if (kc && u >= T1 && !a.knockCut) { a.knockCut = true; this.camHold = kc; this.snapCamera = true; this.closeUp = true; }
        const f = clamp01(u / T1), e = 1 - (1 - f) * (1 - f); // fast off the ground, slowing into the landing
        const x = A.x + (B.x - A.x) * e, z = A.z + (B.z - A.z) * e, y = A.y + (B.y - A.y) * e + Math.sin(f * Math.PI) * lift;
        pawn.x = x; pawn.y = y; pawn.z = z; pawn.yaw = pawn.faceYaw = faceYaw;
        pawn.fx = u >= 1 ? null : this.downAndUp({ x, y, z, yaw: faceYaw }, u * D, T1 * D, T3 * D, f < 1 ? Math.min(A.y, B.y) : null, FIREBALL.land * 1000);
        if (count) this.setCounter(count, f < 1 ? count.total : 0);
        this.place(pawn);
      };
    } else if (ev.mode === 'fly' && ev.meteor && pawn.track === 'island') {
      Object.assign(a, this.meteorHitAnim(ev, pawn, A, B, count));
    } else if (ev.mode === 'fly' && ev.tornado && this.board && pawn.track === 'island') {
      Object.assign(a, this.tornadoAnim(ev, pawn, pts, count));
    } else if (ev.mode === 'fly' && ev.statue && this.statues && this.statues[pawn.idx] && this.statues[pawn.idx].rig) {
      Object.assign(a, this.statueThrowAnim(ev, pawn, this.statues[pawn.idx], A, B, count));
    } else if (ev.mode === 'fly') {
      // Fly for the first 60% of the time, then stay put so the camera catches up and you can see where you landed.
      const lift = 5 + Math.hypot(B.x - A.x, B.z - A.z) * 0.15;
      a.fast = true;
      if (count) this.setCounter(count, count.total);
      a.step = (u) => {
        const f = clamp01(u / 0.6);
        pawn.x = A.x + (B.x - A.x) * f; pawn.z = A.z + (B.z - A.z) * f;
        pawn.y = A.y + (B.y - A.y) * f + Math.sin(f * Math.PI) * lift;
        const q = nearestPath(pawn.x, pawn.z); // the shadow stays on the ground below while the pawn is in the sky
        pawn.groundY = q && q.d < 2.4 ? q.y + 0.08 : terrainHeight(pawn.x, pawn.z) + 0.14;
        if (ev.path[0] && ev.path[0].track === 'volcano') pawn.groundY = Math.min(A.y, B.y) - 0.28;
        this.place(pawn);
        if (count) this.setCounter(count, Math.round(count.total * (1 - f)));
      };
    } else {
      // 'drop' (into / out of the volcano): shrink away where you are, the camera STAYS for a few seconds,
      // fade to black, reappear at the destination (camera cut hidden by the black), fade in, hold.
      const D = DROP, total = Object.values(D).reduce((x, y) => x + y, 0);
      const pushed = pawn.track === 'island' && ISLAND[pawn.idx] && ISLAND[pawn.idx].type === 'volcanoOrNot' && ev.path[0].track === 'volcano';
      const t1 = D.shrink, t2 = t1 + D.hold, t3 = t2 + D.fadeOut, t4 = t3 + D.black, t5 = t4 + D.fadeIn;
      const fade = app.ui.querySelector('#fade'), nm = app.ui.querySelector('#fadeName');
      nm.style.opacity = '0';
      a.step = (u) => {
        const ms = u * total;
        this.pushing = pushed && ms < t3;
        if (ms < t3 && pushed) { // the block shoves the player into the pit, and they fall out of sight
          pawn.x = A.x; pawn.y = A.y; pawn.z = A.z; pawn.scale = 1;
          this.fx.volcanoPush(pawn, ms / t2, A);
          fade.style.opacity = ms < t2 ? '0' : String(clamp01((ms - t2) / D.fadeOut));
        } else if (ms < t3) { // still at the start: shrink, then just watch the spot for a moment
          pawn.x = A.x; pawn.y = A.y; pawn.z = A.z; pawn.scale = ms < t1 ? 1 - ms / t1 : 0;
          fade.style.opacity = ms < t2 ? '0' : String(clamp01((ms - t2) / D.fadeOut));
        } else {
          if (!a.switched) { a.switched = true; pawn.fx = null; pawn.track = last.track; pawn.idx = last.idx; pawn.across = !!last.across; this.snapCamera = true; this.clearDice(); }
          pawn.x = B.x; pawn.y = B.y; pawn.z = B.z;
          if (last.track === 'volcano') { // into the volcano: they come falling down from above
            const k = clamp01((ms - t4) / (total - t4)); pawn.scale = ms < t4 ? 0 : 1;
            pawn.fx = k < 1 ? { x: B.x, y: B.y + (1 - k) * (1 - k) * 24, z: B.z, tilt: (1 - k) * 0.8, arms: [-2.8, -2.8], groundY: B.y } : null;
          } else pawn.scale = ms < t4 ? 0 : clamp01((ms - t4) / D.fadeIn);
          fade.style.opacity = ms < t4 ? '1' : String(clamp01(1 - (ms - t4) / D.fadeIn));
        }
        this.place(pawn);
      };
    }
    a.end = () => {
      if (a.vined) { // (they are on the vine, swinging until the roll: it carries them; they are on the vine's space as far as the game goes)
        pawn.track = last.track; pawn.idx = last.idx; pawn.across = !!last.across; pawn.liveAt = null; this.pushing = false; pawn.scale = 1;
        if (a.cleanup) a.cleanup();
        if (!ev.side) { this.setCounter(null); app.ui.querySelector('#fade').style.opacity = '0'; }
        this.refreshHud();
        return;
      }
      pawn.x = B.x; pawn.y = B.y; pawn.z = B.z; pawn.scale = 1; pawn.groundY = null; pawn.fx = null;
      if (this.fx && this.fx.endsHidden(ev, pawn)) { /* stays in the tunnel mouth (on the space as far as the game goes) */ }
      pawn.track = last.track; pawn.idx = last.idx; pawn.across = !!last.across; pawn.liveAt = null; this.pushing = false;
      if (a.cleanup) a.cleanup();
      this.fx.swinging = false;
      if (this.fx.active && this.fx.active.slot === ev.slot) { if (this.fx.active.kind === 'crates') this.fx.restoreCrates(); this.fx.release(); } // the challenge is over: the camera is free again
      if (this.runHold && !ev.side && this.fx.chase && this.fx.chase.cam) this.runHold = false; // (the camera stays on the rolling spike ball)
      else if (this.runHold && !ev.side) { this.runHold = false; this.camHold = null; this.snapCamera = true; const d = this.pathDir(pawn); pawn.faceYaw = Math.atan2(d.x, d.z); } // back to the follow camera, cut
      this.place(pawn);
      if (!ev.side) { this.setCounter(null); app.ui.querySelector('#fade').style.opacity = '0'; }
      this.refreshHud();
    };
    return a;
  }

  // ===================================================================== per frame
  update(dt) {
    if (this.broken) return;
    if (this.pausedHard) { this.renderer.render(this.scene3d, this.camera); return; } // offline pause: everything stands still
    if (this.seqPaused) { this.updateCamera(dt); this.faceDiceToEye(); this.lightMiis(); this.renderer.render(this.scene3d, this.camera); return; } // the sequence editor's pause: only the camera moves
    this.t += dt;
    this.tickAnim(dt);
    if (this.fx) this.fx.update(dt);
    if (this.bridge && this.bridge.update(dt)) this.poseBridge();
    this.tickRecHold(dt);
    this.updateDice(dt);
    if (this.wheel && !this.wheel.landing) this.wheel.theta += 6.5 * dt; // spins until somebody presses Stop
    this.drawWheel();
    this.updateCamera(dt);
    this.updatePawnPose(dt);
    if (this.hidePawns) for (const p of Object.values(this.pawns || {})) { p.group.visible = false; const sh = p.group.userData.shadow; if (sh) sh.visible = false; } // (the eruption's cutscene: nobody on the board)
    this.setBadges(!this.diceGroup.visible && !this.closeUp && !this.cine && !(this.stage && this.stage.cur)); // (closeUp: a close shot of a set piece, as the game frames it; cine: the game's opening or a round's title)
    for (const f of this.floaters) f.obj.position.y = f.base + Math.sin(this.t * 2) * 0.25;
    this.animateWorld(dt);
    this.faceDiceToEye();
    this.updateDuelPointer();
    this.drawMinimap();
    this.updateHudLive();
    if (this.devOpen || this.devPending) this.devTick();
    if (this.look) { this.look.update(dt); }
    if (this.stage) this.stage.show(dt);
    this.lightMiis();
    if (this.stage && this.stage.cur) this.stage.draw(this.renderer); else { this.renderer.render(this.scene3d, this.camera); if (this.look) this.look.wash(this.renderer); }
  }

  tickAnim(dt) {
    if (!this.anim && this.queue.length && this.queue[0].t === 'intro' && this.loading && !this.loadError && (this.islandWait = (this.islandWait || 0) + dt) < 20) return; // (the opening flies in over the island: not before it is there)
    if (!this.anim && this.queue.length && this.queue[0].t === 'intro' && recordingsPending() && (this.recWait = (this.recWait || 0) + dt) < 8) return; // (wait a moment for the real game's recordings: the game's start is one)
    if (!this.anim) {
      while (!this.anim && this.queue.length && !(this.stage && this.stage.notYet(this.queue[0]))) this.startNext(); // events with nothing to show are skipped (and a copied moment waits until it is unpacked)
      if (!this.anim && this.queue.length) return;
      if (!this.anim) { if (!this.idle) this.syncIdle(); return; }
    }
    const a = this.anim;
    a.t += dt * 1000;
    const u = Math.min(1, a.t / Math.max(1, a.dur));
    if (a.step) a.step(u);
    if (u >= 1 && a.t >= a.dur) { if (a.end) a.end(); this.anim = null; }                    // (a text box can have held it back: stage.js, go)
  }

  /** Nothing left to play: make sure what's on screen matches the host's truth, then show the HUD. */
  syncIdle() {
    this.idle = true;
    if (this.fx && !this.fx.active) this.fx.vine = null;
    if (!this.flying && !this.blackIn) { const f = app.ui.querySelector('#fade'); if (f && f.style.opacity === '1') f.style.opacity = '0'; }
    const b = this.s.board;
    if (this.fx && b.spikeNeeds && this.fx.spikeNumber !== b.spikeNeeds) this.fx.showSpikeNumber(b.spikeNeeds); // the number beside the spike statue
    for (const key of Object.keys(b.positions)) {
      const pawn = this.pawns[key], at = b.positions[key];
      if (pawn && (pawn.track !== at.track || pawn.idx !== at.idx || !!pawn.across !== !!at.across)) this.snapPawn(pawn, at);
    }
    if (b.over) this.setBanner(`${esc(this.nameOf(b.winner))} wins!<small>The host can return everyone to the lobby.</small>`);
    this.refreshHud();
  }

  /** The island is bright and open; the lava cave is dark and red. Switched behind the black fade. */
  setAmbience(track) {
    if (this.ambience === track) return;
    this.ambience = track;
    const cave = track === 'volcano', bg = cave ? 0x1a0a08 : 0x8fd0f2, LK = this.LK || 1;
    this.scene3d.background.set(bg); this.scene3d.fog.color.set(bg);
    this.scene3d.fog.near = cave ? 120 : 500; this.scene3d.fog.far = cave ? 600 : 2600;
    this.hemi.intensity = (cave ? 0.75 : 1.0) * LK; this.hemi.color.set(cave ? 0xffb08a : 0xffffff); this.hemi.groundColor.set(cave ? 0x6a2a1a : 0x9aa890);
    this.sun.intensity = (cave ? 0.2 : 0.7) * LK;
    if (this.look) this.look.place(track);
    this.showArea(track);
  }

  // ===================================================================== the volcano erupts
  /** Where the crater on the summit is (world): its top middle, and how wide it is. From the map's own piece if it is there. */
  craterTop() {
    const S = this.board ? this.board.scale : 0.016, m = this.crater, g = m && m.geometry;
    if (g && g.computeBoundingBox) {
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      if (b && b.max && isFinite(b.max.y)) return { x: (b.min.x + b.max.x) / 2 * S, y: b.max.y * S, z: (b.min.z + b.max.z) / 2 * S, r: (b.max.x - b.min.x) / 2 * S };
    }
    return { x: 2370 * S, y: 1850 * S, z: -5076 * S, r: 1054 * S }; // (the crater's box in the map, Wii units)
  }

  /** A copy of the game's meteor, in its own group (map units, scaled with the board); a plain dark rock if the map has none. */
  makeMeteor(parent, size = METEOR_SIZE) {
    const T = this.T, S = (this.board ? this.board.scale : 0.016) * size, grp = new T.Group();
    let mesh;
    if (this.meteorTpl && this.meteorTpl.geometry) mesh = new T.Mesh(this.meteorTpl.geometry, this.meteorTpl.material);
    else { mesh = new T.Mesh(new T.SphereGeometry(60, 10, 8), new T.MeshLambertMaterial({ color: 0x3a2a24 })); mesh.userData.own = true; }
    mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
    grp.add(mesh); grp.scale.setScalar(S); grp.visible = false; parent.add(grp);
    const out = {
      grp, mesh,
      /** Falls (frame 0..METEOR_LAND) onto the ground at P, coming in from the volcano's side. */
      fall(P, f, fromX, fromZ, yaw = null) {
        grp.position.set(P.x, P.y, P.z); grp.rotation.y = yaw != null ? yaw : Math.atan2(-(fromX - P.x), -(fromZ - P.z)); // (the game's meteor comes in along -z; the real one turned as recorded)
        if (mesh.userData.own) { const k = Math.min(1, f / METEOR_LAND); mesh.matrix.makeTranslation(0, 995 * (1 - k) + 20, -1500 * (1 - k)); }
        else setMat(mesh.matrix, clipFrame(ERUPTION.meteor, f));
        mesh.matrixWorldNeedsUpdate = true; grp.visible = f < METEOR_LAND + 1;
      },
      /** Anywhere else (thrown up out of the crater): its centre at p, turned by `spin`. */
      at(p, spin) {
        grp.position.set(p.x, p.y, p.z); grp.rotation.set(spin, spin * 0.7, 0);
        mesh.matrix.makeTranslation(0, -995, 1500); mesh.matrixWorldNeedsUpdate = true; grp.visible = true; // (its centre on the group's origin)
      },
    };
    return out;
  }

  /** A sprite (glowing burst or smoke puff) for the eruption's effects. */
  eruptSprite(parent, kind) {
    const T = this.T;
    this.eruptTex ||= {};
    if (!(kind in this.eruptTex)) { const c = kind === 'smoke' ? smokeCanvas() : burstCanvas(); this.eruptTex[kind] = c ? canvasTex(T, c) : null; }
    const mat = new T.SpriteMaterial({ map: this.eruptTex[kind], transparent: true, depthWrite: false, fog: false, color: kind === 'smoke' ? 0xffffff : 0xffffff,
      ...(kind === 'smoke' ? {} : { blending: T.AdditiveBlending }) });
    const s = new T.Sprite(mat); s.visible = false; s.renderOrder = 6; parent.add(s);
    return s;
  }

  /**
   * The volcano space, as in the Wii game: a cutscene with nobody on the board. A shot of the summit: the crater rumbles,
   * then blows (the game's own animations of the crater piece), fire and smoke burst out and rocks fly up. Then three
   * shots of the island (always the stretch past the volcano-or-not pit, and two more the host picked): meteors (the
   * game's own falling-rock animation) come down out of the sky from the volcano's side onto every special space there,
   * one after another, and each one turns red (-4) as it is hit.
   */
  eruptionCutscene(ev) {
    const T = this.T, dur = ev.dur, isLava = (i) => ISLAND[i] && !LAVA_TYPES.has(ISLAND[i].type);
    const plan = eruptionSchedule(dur, ev.stretches, isLava, ERUPTION_STRETCHES), vol = plan[0];
    const top = this.craterTop(), root = new T.Group(); this.scene3d.add(root);
    // the tiles: lava everywhere once it is over; until then, the ones no meteor has hit yet stay as they were
    this.eruptionCount = ev.active; this.lavaPending = new Set(); ISLAND.forEach((n, i) => { if (isLava(i)) this.lavaPending.add(i); }); this.paintTiles();
    const wasShown = Object.values(this.pawns || {}).map((p) => [p, p.group.visible !== false]);
    this.clearDice(); this.setCounter(null);
    this.setBanner('The volcano erupts!<small>Lava turns every special space into a -4 for three turns.</small>');
    // the summit shot: from the island's side of the volcano, looking up at the crater
    const toIsland = { x: -14 - top.x, z: -4 - top.z }, tl = Math.hypot(toIsland.x, toIsland.z) || 1, ux = toIsland.x / tl, uz = toIsland.z / tl;
    const volCam = (k) => { const d = 46 - 6 * k; return { x: top.x + ux * d - uz * 9, y: top.y + 6 + 2 * k, z: top.z + uz * d + ux * 9, tx: top.x, ty: top.y - 3 + 4 * k, tz: top.z }; };
    // each stretch's shot: from the lower side of the path, a little ahead, looking along it at the spaces that get hit
    const shotCam = (sh) => {
      const ps = []; for (let i = sh.from; i <= sh.to; i++) if (this.pos.island[i]) ps.push(this.pos.island[i]);
      const hit = sh.idx.map((i) => this.pos.island[i]).filter(Boolean), use = hit.length ? hit : ps;
      const M = use.reduce((m, p) => ({ x: m.x + p.x / use.length, y: m.y + p.y / use.length, z: m.z + p.z / use.length }), { x: 0, y: 0, z: 0 });
      const a = ps[0], b = ps[ps.length - 1], dl = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / dl, dz = (b.z - a.z) / dl;
      const span = use.reduce((m, p) => Math.max(m, Math.hypot(p.x - M.x, p.z - M.z)), 0), dist = Math.max(17, span * 1.25 + 9);
      const side = (sg) => ({ x: M.x - dz * sg * dist - dx * dist * 0.35, z: M.z + dx * sg * dist - dz * dist * 0.35 });
      const L = side(1), R = side(-1), lo = terrainHeight(L.x, L.z) <= terrainHeight(R.x, R.z) ? L : R;
      const cy = Math.max(M.y + dist * 0.55, terrainHeight(lo.x, lo.z) + 6);
      return (k) => ({ x: lo.x + dx * 4 * k, y: cy + 1.5 * (1 - k), z: lo.z + dz * 4 * k, tx: M.x + dx * 2 * k, ty: M.y + 0.5, tz: M.z + dz * 2 * k });
    };
    const shots = plan.slice(1).map((sh) => ({ ...sh, cam: shotCam(sh) }));
    // the pieces: rocks thrown up out of the crater, the meteors, the bursts and the smoke
    const ups = [0, 1, 2, 3, 4, 5].map((k) => ({ m: this.makeMeteor(root), a: (k / 6) * Math.PI * 2 + 0.4, v: 26 + (k % 3) * 6, s: 0.5 + k * 0.17 }));
    const blast = this.eruptSprite(root, 'burst'), puffs = [...Array(10)].map((_, k) => ({ s: this.eruptSprite(root, 'smoke'), k }));
    const hits = shots.flatMap((sh) => sh.hits.map((h) => ({ ...h, shot: sh, m: this.makeMeteor(root), flash: this.eruptSprite(root, 'burst'), dust: this.eruptSprite(root, 'smoke'), done: false })));
    const fallMs = METEOR_LAND / ERUPTION_FPS * 1000 * 1.25; // (a touch slower than the game's 25 frames, so it reads from further back)
    const a = { t: 0, dur, fast: true };
    let shot = null, rec = null;
    const cut = (name, cam) => { if (shot !== name) { shot = name; this.snapCamera = true; } this.camHold = cam; };
    // The real game's eruption (its recording, played by replay.js: the Miis, everyone jumping at it, and the camera): the
    // crater blows at once; the lava frames come up as the first shot of the island starts; then seven meteors, one a
    // space, onto I51..I57 and seven onto I34..I40, each at its own moment and turned as recorded. Nobody is hidden.
    a.useRecording = (R) => {
      if (!R || !R.meteors) return;
      rec = { R, lava: R.lava != null ? R.lava * 1000 : 2500, done: false,
        mets: R.meteors.map(([tm, idx, yaw]) => ({ t: tm * 1000, idx, yaw: yaw * Math.PI / 180, m: this.makeMeteor(root, 1), flash: this.eruptSprite(root, 'burst'), dust: this.eruptSprite(root, 'smoke') })) };
      for (const r of ups) r.m.grp.visible = false;
      for (const h of hits) { h.m.grp.visible = false; h.flash.visible = false; h.dust.visible = false; }
    };
    const recStep = (t) => {
      if (this.crater) { this.crater.matrixAutoUpdate = false; setMat(this.crater.matrix, clipFrame(ERUPTION.crater.erupt, t / 1000 * ERUPTION_FPS)); this.crater.matrixWorldNeedsUpdate = true; }
      this.shake = 0; this.hidePawns = false;
      const b = t / 1000; // (it blows as it starts)
      blast.visible = b < 1.4;
      if (blast.visible) { const k = b / 1.4; blast.position.set(top.x, top.y + 2 + 10 * k, top.z); blast.scale.setScalar(top.r * (1.2 + 2.6 * Math.sqrt(k))); blast.material.opacity = 1 - k * k; }
      for (const p of puffs) {
        const life = 3.2, ph = ((b + p.k * life / puffs.length) % life) / life;
        p.s.visible = true;
        const r = 0.6 * top.r * (0.5 + ph * 1.6), sway = Math.sin(p.k * 2.1) * top.r * 0.3 * ph;
        p.s.position.set(top.x + sway, top.y + 1 + ph * 26, top.z + Math.cos(p.k * 1.7) * top.r * 0.25 * ph);
        p.s.scale.setScalar(r); p.s.material.opacity = 0.85 * Math.sin(Math.PI * ph);
      }
      if (!rec.done && t >= rec.lava) { rec.done = true; this.lavaPending = new Set(); this.paintTiles(); }
      const frames = ERUPTION.meteor.frames, land = METEOR_LAND / ERUPTION_FPS * 1000;
      for (const h of rec.mets) {
        const P = this.pos.island[h.idx], f = (t - h.t) / 1000 * ERUPTION_FPS;
        if (!P) continue;
        if (f >= 0 && f <= frames) h.m.fall(P, f, 0, 0, h.yaw); else h.m.grp.visible = false;
        const k = (t - h.t - land) / 650;
        h.flash.visible = k >= 0 && k < 1;
        if (h.flash.visible) { h.flash.position.set(P.x, P.y + 1.2, P.z); h.flash.scale.setScalar(2.5 + 6 * Math.sqrt(k)); h.flash.material.opacity = 1 - k; }
        const kd = (t - h.t - land) / 1400;
        h.dust.visible = kd >= 0 && kd < 1;
        if (h.dust.visible) { h.dust.position.set(P.x, P.y + 1 + kd * 2.5, P.z); h.dust.scale.setScalar(2 + 4 * kd); h.dust.material.opacity = 0.7 * (1 - kd); }
      }
    };
    a.step = (u) => {
      const t = u * dur;
      if (rec) { recStep(t); return; }
      // the crater: rumbling, then blowing (the game's own animations)
      if (this.crater) {
        const clip = t < vol.blow ? ERUPTION.crater.rumble : ERUPTION.crater.erupt, f = t < vol.blow ? (t / 1000 * ERUPTION_FPS) % (clip.frames - 1) : (t - vol.blow) / 1000 * ERUPTION_FPS;
        this.crater.matrixAutoUpdate = false; setMat(this.crater.matrix, clipFrame(clip, f)); this.crater.matrixWorldNeedsUpdate = true;
      }
      this.shake = t < vol.blow ? 1 : t < vol.t1 ? 1 : 0; // (a rumble the whole time on the summit)
      const b = (t - vol.blow) / 1000; // seconds since it blew
      blast.visible = b > 0 && b < 1.4;
      if (blast.visible) { const k = b / 1.4; blast.position.set(top.x, top.y + 2 + 10 * k, top.z); blast.scale.setScalar(top.r * (1.2 + 2.6 * Math.sqrt(k))); blast.material.opacity = 1 - k * k; }
      for (const p of puffs) { // smoke: a thin trickle while it rumbles, a big rising column once it has blown
        const life = 3.2, ph = ((t / 1000 + p.k * life / puffs.length) % life) / life, big = b > 0;
        p.s.visible = t < vol.t1 + 300;
        const r = (big ? 0.6 : 0.25) * top.r * (0.5 + ph * 1.6), sway = Math.sin(p.k * 2.1) * top.r * 0.3 * ph;
        p.s.position.set(top.x + sway, top.y + 1 + ph * (big ? 26 : 9), top.z + Math.cos(p.k * 1.7) * top.r * 0.25 * ph);
        p.s.scale.setScalar(r); p.s.material.opacity = (big ? 0.85 : 0.45) * Math.sin(Math.PI * ph);
      }
      for (const r of ups) { // rocks flung up out of the crater, out of the top of the shot
        const s = b - 0.08 * r.s;
        if (s <= 0 || t > vol.t1) { r.m.grp.visible = false; continue; }
        r.m.at({ x: top.x + Math.cos(r.a) * s * 6, y: top.y + 1 + r.v * s - 4 * s * s, z: top.z + Math.sin(r.a) * s * 6 }, s * 4 + r.a);
      }
      this.hidePawns = t > 0; // (nobody on the board while it plays; a sequence that holds it at its start can show the Miis first)
      // the cameras
      if (t < vol.t1) cut('volcano', volCam(clamp01(t / vol.t1)));
      else { const sh = shots.find((x) => t < x.t1) || shots[shots.length - 1]; if (sh) cut('s' + sh.stretch, sh.cam(clamp01((t - sh.t0) / (sh.t1 - sh.t0)))); }
      // the meteors: each falls in over `fallMs` and lands on its space with a flash and a puff of dust; the space turns red
      let thud = 0;
      for (const h of hits) {
        const P = this.pos.island[h.idx], f = (t - (h.t - fallMs)) / fallMs * METEOR_LAND;
        if (!P || t < h.shot.t0) { h.m.grp.visible = false; continue; }
        if (f >= 0 && f <= METEOR_LAND) h.m.fall(P, f, top.x, top.z); else h.m.grp.visible = false;
        if (!h.done && t >= h.t) { h.done = true; this.lavaPending.delete(h.idx); this.paintTiles(); }
        const k = (t - h.t) / 650;
        h.flash.visible = k >= 0 && k < 1 && t < h.shot.t1;
        if (h.flash.visible) { h.flash.position.set(P.x, P.y + 1.2, P.z); h.flash.scale.setScalar(2.5 + 6 * Math.sqrt(k)); h.flash.material.opacity = 1 - k; thud = Math.max(thud, 1 - k); }
        const kd = (t - h.t) / 1400;
        h.dust.visible = kd >= 0 && kd < 1 && t < h.shot.t1;
        if (h.dust.visible) { h.dust.position.set(P.x, P.y + 1 + kd * 2.5, P.z); h.dust.scale.setScalar(2 + 4 * kd); h.dust.material.opacity = 0.7 * (1 - kd); }
      }
      if (t >= vol.t1) this.shake = thud > 0.4 ? 1 : 0; // a jolt at every hit
    };
    a.end = () => {
      this.shake = 0; this.hidePawns = false; this.camHold = null; this.snapCamera = true;
      for (const [p, v] of wasShown) p.group.visible = v;
      if (this.crater) { this.crater.matrix.identity(); this.crater.matrixWorldNeedsUpdate = true; }
      this.scene3d.remove(root);
      root.traverse((o) => { if (o.material && o.isSprite) o.material.dispose && o.material.dispose(); if (o.userData && o.userData.own && o.geometry) o.geometry.dispose && o.geometry.dispose(); });
      this.lavaPending = null; this.setEruption(ev.active);
      this.clearBanner();
    };
    a.step(0);
    return a;
  }

  /**
   * Landing on a lava space while the volcano is erupting: instead of a spring, a meteor comes down out of the sky from
   * the volcano's side straight onto the player, and the blast flings them backwards (tumbling) onto the space they are
   * knocked back to. Landing on lava again there, the host sends another of these.
   */
  meteorHitAnim(ev, pawn, A, B, count) {
    const T = this.T, dur = ev.dur || 2200, top = this.craterTop(), root = new T.Group(); this.scene3d.add(root);
    const m = this.makeMeteor(root), flash = this.eruptSprite(root, 'burst'), dust = this.eruptSprite(root, 'smoke');
    const T1 = 0.3, T2 = 0.8; // the meteor lands at T1; they are in the air until T2, then stagger to their feet
    const faceYaw = Math.atan2(A.x - B.x, A.z - B.z), lift = 3 + Math.hypot(B.x - A.x, B.z - A.z) * 0.22;
    const upYaw = Math.atan2(top.x - A.x, top.z - A.z); // (looking up at the meteor coming in from the volcano)
    const out = { fast: true };
    if (count) this.setCounter(count, count.total);
    out.step = (u) => {
      const f = u / T1 * METEOR_LAND;
      if (f <= METEOR_LAND) m.fall(A, f, top.x, top.z); else m.grp.visible = false;
      const k = (u - T1) / 0.3;
      flash.visible = k >= 0 && k < 1; if (flash.visible) { flash.position.set(A.x, A.y + 1.4, A.z); flash.scale.setScalar(3 + 6 * Math.sqrt(k)); flash.material.opacity = 1 - k; }
      const kd = (u - T1) / 0.6;
      dust.visible = kd >= 0 && kd < 1; if (dust.visible) { dust.position.set(A.x, A.y + 1 + kd * 2, A.z); dust.scale.setScalar(2.5 + 4 * kd); dust.material.opacity = 0.75 * (1 - kd); }
      this.shake = k >= 0 && k < 0.5 ? 1 : 0;
      if (u < T1) { // standing there, looking up as it comes in
        const w = clamp01(u / T1);
        pawn.x = A.x; pawn.y = A.y; pawn.z = A.z;
        pawn.fx = { x: A.x, y: A.y, z: A.z, yaw: upYaw, clip: 'pm001_03', arms: [-1.6 * w, -1.6 * w], tilt: -0.25 * w, groundY: A.y };
      } else if (u < T2) { // blown back, tumbling over
        const g = clamp01((u - T1) / (T2 - T1)), e = 1 - (1 - g) * (1 - g);
        const x = A.x + (B.x - A.x) * e, z = A.z + (B.z - A.z) * e, y = A.y + (B.y - A.y) * e + Math.sin(g * Math.PI) * lift;
        const q = nearestPath(x, z), gy = q && q.d < 2.4 ? q.y + 0.08 : terrainHeight(x, z) + 0.14;
        pawn.x = x; pawn.y = y; pawn.z = z;
        pawn.fx = { x, y, z, yaw: faceYaw, clip: 'pm001_11', tilt: 0.5 + 1.6 * Math.sin(g * Math.PI * 0.9), arms: [-2.8, -2.2], legs: [0.6, -0.5], groundY: gy };
        if (count) this.setCounter(count, Math.round(count.total * (1 - e)));
      } else { // down with a bump, and back up
        const l = clamp01((u - T2) / (1 - T2));
        pawn.x = B.x; pawn.y = B.y; pawn.z = B.z;
        pawn.fx = l < 1 ? { x: B.x, y: B.y, z: B.z, yaw: faceYaw, clip: 'pm001_12', clipF: l * 30, tilt: 0.45 * (1 - l), arms: [-1.4 * (1 - l), -1.4 * (1 - l)] } : null;
        if (count) this.setCounter(count, 0);
      }
      this.place(pawn);
    };
    out.cleanup = () => { this.shake = 0; this.scene3d.remove(root); };
    return out;
  }

  /**
   * The tornado space: the game's own tornado (world/tornado.js) forms round the player who was picked and lifts them
   * up, carries them back along the path spinning, dies away on the space they are blown back to, and drops them there.
   */
  tornadoAnim(ev, pawn, pts, count) {
    const T = this.T, D = TORNADO, dur = ev.dur || 7000, k = dur / 7000, frameMs = 1000 / TORNADO_FPS * k;
    if (!this.tornado) { this.tornado = makeTornado(T, D); this.scene3d.add(this.tornado.group); }
    const tor = this.tornado, g = tor.group, S = this.board.scale * TORNADO_SIZE;
    g.scale.setScalar(S); g.visible = false;
    const tForm = (D.clips.form.frames - 1) * frameMs, tFade = (D.clips.fade.frames - 1) * frameMs, tDrop = 450 * k;
    const tTravel = Math.max(500, dur - tForm - tFade - tDrop), t1 = tForm, t2 = t1 + tTravel, t3 = t2 + tFade;
    // the way back along the path, by distance
    const seg = [0]; for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    const L = seg[seg.length - 1] || 1, A = pts[0], B = pts[pts.length - 1];
    const along = (s) => { // the point that far along the path
      let i = 1; while (i < seg.length - 1 && seg[i] < s) i++;
      const a = pts[i - 1], b = pts[Math.min(i, pts.length - 1)], f = seg[i] > seg[i - 1] ? clamp01((s - seg[i - 1]) / (seg[i] - seg[i - 1])) : 1;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
    };
    const out = { fast: true };
    if (count) this.setCounter(count, count.total);
    let lastY = A.y;
    out.step = (u) => {
      const t = u * dur;
      let at, clip, f;
      if (t < t1) { at = A; clip = 'form'; f = t / frameMs; }
      else if (t < t2) { const e = ease01((t - t1) / tTravel); at = along(e * L); clip = 'spin'; f = ((t - t1) / frameMs) % (D.clips.spin.frames - 1);
        if (count) this.setCounter(count, Math.round(count.total * (1 - e))); }
      else { at = B; clip = 'fade'; f = Math.min(D.clips.fade.frames - 1, (t - t2) / frameMs); if (count) this.setCounter(count, 0); }
      g.visible = t < t3; g.position.set(at.x, at.y, at.z);
      if (g.visible) tor.pose(clip, f);
      // the player rides the tornado's hook, spinning with it; once it has gone they drop onto the space
      const h = tor.hook(t < t3 ? clip : 'fade', t < t3 ? f : D.clips.fade.frames - 1);
      const lift = t < t1 ? clamp01(t / (tForm * 0.5)) : 1; // (lifted off the ground as it forms)
      let x = at.x + h.x * S, y = at.y + h.y * S * lift, z = at.z + h.z * S;
      const spinYaw = Math.atan2(h.x, h.z) + Math.PI / 2;
      if (t >= t3) { const d = clamp01((t - t3) / tDrop); x = B.x; z = B.z; y = lastY + (B.y - lastY) * d * d; }
      else lastY = y;
      pawn.x = x; pawn.y = y; pawn.z = z;
      pawn.fx = t >= t3 && y <= B.y + 0.01 ? null : { x, y, z, yaw: spinYaw, clip: 'pm001_11', arms: [-2.6, -2.6], legs: [0.5, -0.4], tilt: t < t3 ? 0.25 : 0, groundY: at.y };
      this.place(pawn);
    };
    out.cleanup = () => { g.visible = false; };
    return out;
  }

  /**
   * A throwing statue (m001_30 blue, m001_31 red), rigged to play the game's own animations (see world/statueRig.js):
   * asleep it shows only its side hands and a dark gem. The two see-through glare cards in front of its face
   * (mr001m031/032) are not shown; the eyes and the gem (…_2) stay dark until it wakes.
   */
  setupStatue(g, model) {
    const out = { root: g, rig: null };
    g.traverse((m) => {
      if (!m.isMesh || !m.material) return;
      const n = m.material.name || '';
      if (/^mr001m03[12]$/.test(n)) m.visible = false;
      if (/^mr001m0(30|48)_2$/.test(n)) { m.material = m.material.clone(); out.eyes = m; }
    });
    try { out.rig = rigStatue(g, STATUES, model); } catch (e) { out.rig = null; }
    this.statueEyes(out, 0);
    return out;
  }

  /** How lit a statue's eyes and gem are: 0 dark (asleep) .. 1 glowing. */
  statueEyes(st, k) {
    if (!st || !st.eyes || !st.eyes.material.color) return;
    st.eyes.material.color.setScalar(0.22 + 0.78 * clamp01(k)); st.eyes.userData.lit = k;
  }

  /**
   * Knocked down, sat there dazed, back up: a set piece's pose `p` (where they are, facing) `t` ms in, knocked down until
   * `down` ms (pm001_12: landing, as the trace of the real game), dazed until `up` (pm001_05), then getting up (pm206_03).
   * In the air (`groundY` set): flying back (pm001_11).
   * `groundY`: in the air (still flying back) or null.
   */
  downAndUp(p, t, down, up, groundY = null, land = 0) {
    if (groundY != null) return { ...p, clip: 'pm001_11', groundY }; // (still flying back)
    if (t < down + land) return { ...p, clip: 'pm001_12', clipF: Math.max(0, t - down) * 0.06 }; // (landing: `land` ms of pm001_12)
    if (t < up) return { ...p, clip: 'sitStunned', clipF: (t - down) / 1000 * 60 };
    if (t - up > GETUP_MS) return { ...p, clip: 'pm011_08' }; // (up: standing, as the real game)
    return { ...p, clip: 'getUp', clipF: Math.min(GETUP_FRAMES - 1, (t - up) / GETUP_MS * (GETUP_FRAMES - 1)) };
  }

  /**
   * A statue throw, as in the Wii game: the statue plays the game's own animation, with its own cameras.
   *  - a wide shot of the statue with the player on the space in front of it. It wakes up: it rattles, its hands jiggle
   *    and its eyes and gem light up;
   *  - blue: its side hands swing round to the front and lie flat for the player, the statue nodding all the while; the
   *    player hops on and the nodding stops. A cut to the statue's side: the hands sink, then fling the player up and over;
   *  - red: it opens its mouth, its hands swing round and grab the player; a cut to the side: it shuts its mouth, lifts
   *    the player over its head and throws them across the island;
   *  - a cut to a camera high over the island that turns to follow the player across the sky;
   *  - a cut to a camera over the statue's platform: the player lands with a thump, stands, and walks off onto the space.
   *    (The statue goes back to sleep behind that cut.)
   */
  statueThrowAnim(ev, pawn, st, A, B, count) {
    const T = this.T, red = ev.statue === 'red', rig = st.rig, TL = statueTimeline(ev.statue), dur = Math.max(ev.dur || 0, TL.dur); // (the real game's timeline: realTimings.js)
    const plat = STATUE_PLATFORMS[ev.statue], P = { x: plat.x, y: plat.y + 0.06, z: plat.z };
    const mesh = rig.mesh; mesh.updateWorldMatrix(true, false);
    const v3 = new T.Vector3(), toWorld = (x, y, z) => { v3.set(x, y, z).applyMatrix4(mesh.matrixWorld); return { x: v3.x, y: v3.y, z: v3.z }; };
    const qStatue = new T.Quaternion(); mesh.getWorldQuaternion(qStatue);
    const turn = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI), m4 = new T.Matrix4(), qh = new T.Quaternion();
    const carried = (clip, f) => { // where the statue's hands hold the player (the game's hook_player bone), turned with them, facing the statue
      const H = rig.hook(clip, f);
      m4.set(H[0], H[1], H[2], 0, H[4], H[5], H[6], 0, H[8], H[9], H[10], 0, 0, 0, 0, 1); qh.setFromRotationMatrix(m4);
      return { p: toWorld(H[3], H[7], H[11]), q: qStatue.clone().multiply(qh).multiply(turn) };
    };
    const statueW = toWorld(0, 0, 0), faceStatue = Math.atan2(statueW.x - A.x, statueW.z - A.z);
    const dx = B.x - P.x, dz = B.z - P.z, dl = Math.hypot(dx, dz) || 1, edge = { x: P.x + dx / dl * Math.min(dl * 0.45, plat.r), y: P.y, z: P.z + dz / dl * Math.min(dl * 0.45, plat.r) };
    const walkYaw = Math.atan2(dx, dz);
    const lift = 40 + Math.hypot(P.x - A.x, P.z - A.z) * 0.3;
    // where the player gets on: blue, onto the flat hands (a hop from the space); red, where the hands close round them
    const onHands = carried(red ? 'throw' : 'launch', 0), getOn = onHands.p;
    const walkUp = Math.hypot(getOn.x - A.x, getOn.z - A.z) > 0.3; // (red: the space is where it grabs; if not, walk there first)
    // the cameras (world): a wide shot, a shot from the statue's side (the hands lifting and throwing), a high shot over the island, a shot over the platform
    const toS = { x: statueW.x - A.x, z: statueW.z - A.z }, sl = Math.hypot(toS.x, toS.z) || 1, ux = toS.x / sl, uz = toS.z / sl, wx = -uz, wz = ux;
    const wide = { x: A.x - ux * 13 + wx * 7, y: A.y + 6.5, z: A.z - uz * 13 + wz * 7, tx: (A.x + statueW.x) / 2, ty: A.y + 2.4, tz: (A.z + statueW.z) / 2 };
    // (the side shot goes on whichever side of the statue the ground in between is lower: no hill in front of the lens)
    const bump = (k) => { let m = -Infinity; for (let d = 6; d <= 16; d += 2) m = Math.max(m, terrainHeight(statueW.x + wx * k * d - ux, statueW.z + wz * k * d - uz) - statueW.y); return m; };
    const sk = bump(-1) <= bump(1) ? -1 : 1, sideY = statueW.y + Math.max(9, Math.max(bump(sk), 0) + 6); // (high enough to see over the ruins and platforms beside the statues)
    const side = { x: statueW.x + wx * sk * 16 - ux * 1, y: sideY, z: statueW.z + wz * sk * 16 - uz * 1, tx: statueW.x - ux * 1, ty: statueW.y + 4.2, tz: statueW.z - uz * 1 };
    const mid = { x: (A.x + P.x) / 2, y: Math.max(A.y, P.y), z: (A.z + P.z) / 2 }, fdx = P.x - A.x, fdz = P.z - A.z, fl = Math.hypot(fdx, fdz) || 1;
    const sky = { x: mid.x - fdx / fl * 30 - fdz / fl * 18, y: mid.y + lift + 34, z: mid.z - fdz / fl * 30 + fdx / fl * 18 };
    const over = { x: P.x - Math.sin(walkYaw) * 7 + Math.cos(walkYaw) * 3, y: P.y + 10, z: P.z - Math.cos(walkYaw) * 7 - Math.sin(walkYaw) * 3 };
    let shot = null;
    const cut = (name, cam) => { if (shot !== name) { shot = name; this.snapCamera = true; } this.camHold = cam; };
    const ms = TL.ms, flyFrom = carried(red ? 'throw' : 'launch', TL.at(TL.release).f).p; // where the hands let go
    const out = { fast: false, dur }; // (the real game's length)
    if (count) this.setCounter(count, count.total);
    const stand = (p, extra = {}) => { pawn.x = p.x; pawn.y = p.y; pawn.z = p.z; pawn.fx = { x: p.x, y: p.y, z: p.z, yaw: faceStatue, ...extra }; };
    out.step = (u) => {
      const t = u * dur;
      // the statue: the game's clips, then asleep again once the camera is over the platform
      if (t < TL.land) { const s = TL.at(t); rig.pose(s.clip, s.f, { jiggle: true }); this.statueEyes(st, clamp01((t - ms(8)) / (TL.lightUp - ms(8)))); }
      else if (rig.clip) { rig.pose(null); this.statueEyes(st, 0); }
      // the player
      if (t < TL.release) {
        const ready = t > ms(red ? 200 : 180) ? [-0.9, -0.9] : [0, 0];
        if (red) {
          if (t < TL.grab) { // waiting on the space (or walking up to where the hands will close)
            const k = walkUp ? clamp01((t - ms(150)) / ms(90)) : 0;
            stand(lerp3v(A, getOn, k), { arms: ready, clip: k > 0 && k < 1 ? 'walk' : 'pm011_08' });
          } else if (t < TL.lift) stand(getOn, { arms: [-2.9, -2.9], legs: [0.2, -0.2], clip: 'pm001_03' }); // grabbed (startled, as the real game)
          else { const c = carried('throw', TL.at(t).f); stand(c.p, { quat: c.q, arms: [-2.9, -2.9], legs: [0.5, -0.5], groundY: A.y, clip: 'pm001_02' }); }
        } else if (t < TL.hop[0]) stand(A, { arms: ready, clip: 'pm011_09' });
        else if (t < TL.hop[1]) { // a hop from the space onto the flat hands
          const k = (t - TL.hop[0]) / (TL.hop[1] - TL.hop[0]);
          stand(hop(A, getOn, ease01(k), 1.3), { arms: [-2.4, -2.4], legs: [0.5 * Math.sin(Math.PI * k), -0.4 * Math.sin(Math.PI * k)], groundY: k < 0.5 ? A.y : getOn.y, clip: 'pm405_02' });
        } else if (t < TL.lift) stand(getOn, { arms: [-0.5, -0.5], groundY: getOn.y, clip: 'pm011_08' });
        else { // riding the hands: down, then flung up
          const f = TL.at(t).f, c = carried('launch', f);
          stand(c.p, { quat: c.q, arms: f < 58 ? [-0.5, -0.5] : [-2.8, -2.8], legs: f < 58 ? [0.35, -0.35] : [0.6, -0.5], groundY: f < 58 ? c.p.y : A.y, clip: f < 58 ? 'pm011_08' : 'pm405_09' });
        }
      } else if (t < TL.land) { // high over the island
        // the real flight (realTimings.js STATUE_FLIGHT: where the real camera looked, all the way), eased onto where
        // the hands let go here at the start and onto the platform at the end
        const f = (t - TL.release) / (TL.land - TL.release), s0 = flyFrom, path = STATUE_FLIGHT[ev.statue];
        const g = f * (path.length - 1), i = Math.min(path.length - 2, Math.floor(g)), w = g - i, pa = path[i], pb = path[i + 1];
        const q0 = path[0], q1 = path[path.length - 1], e = ease01(f);
        const x = pa[0] + (pb[0] - pa[0]) * w + (s0.x - q0[0]) * (1 - e) + (P.x - q1[0]) * e;
        const y = pa[1] + (pb[1] - pa[1]) * w + (s0.y - q0[1]) * (1 - e) + (P.y - q1[1]) * e;
        const z = pa[2] + (pb[2] - pa[2]) * w + (s0.z - q0[2]) * (1 - e) + (P.z - q1[2]) * e;
        const q = nearestPath(x, z), gy = q && q.d < 2.4 ? q.y + 0.08 : terrainHeight(x, z) + 0.14;
        pawn.x = x; pawn.y = y; pawn.z = z;
        pawn.fx = { x, y, z, yaw: Math.atan2(P.x - s0.x, P.z - s0.z), arms: [-2.8, -2.8], legs: [0.6, -0.5], groundY: gy, clip: red ? 'pm001_01' : 'pm405_09' }; // (as the real game: red, pm001_01; blue, pm405_09)
        if (count) this.setCounter(count, Math.round(count.total * (1 - f)));
      } else if (t < TL.walk) { // a thump on the platform, then a moment standing there (red: down on their bottom, dazed, and back up)
        const k = clamp01((t - TL.land) / (dur * 0.03));
        pawn.x = P.x; pawn.y = P.y; pawn.z = P.z;
        pawn.fx = red ? this.downAndUp({ x: P.x, y: P.y, z: P.z, yaw: walkYaw }, t - TL.land, 0, TL.getUp - TL.land)
          : { x: P.x, y: P.y - Math.sin(k * Math.PI) * 0.3, z: P.z, yaw: walkYaw, arms: [-0.7 * (1 - k), -0.7 * (1 - k)], legs: [0.5 * (1 - k), -0.5 * (1 - k)], ...(t - TL.land < Math.min(1100, (TL.walk - TL.land) * 0.45) ? { clip: 'pm001_09', clipF: Math.min(29, (t - TL.land) * 0.06) } : { clip: 'pm001_10', clipF: (t - TL.land - Math.min(1100, (TL.walk - TL.land) * 0.45)) * 0.06 }) }; // (blue: touching down, pm001_09, then the cheer, pm001_10: the trace)
        if (count) this.setCounter(count, 0);
      } else { // walk to the edge, step down, walk onto the space
        const k = clamp01((t - TL.walk) / (TL.walkEnd - TL.walk)), s1 = { x: edge.x + (B.x - edge.x) * 0.35, y: B.y, z: edge.z + (B.z - edge.z) * 0.35 };
        const p = k < 0.4 ? lerp3v(P, edge, k / 0.4) : k < 0.6 ? hop(edge, s1, (k - 0.4) / 0.2, 0.6) : lerp3v(s1, B, (k - 0.6) / 0.4);
        pawn.x = p.x; pawn.y = p.y; pawn.z = p.z; pawn.fx = null; pawn.groundY = null; pawn.faceYaw = walkYaw;
      }
      this.place(pawn);
      // the camera
      if (t < (red ? ms(286) : TL.lift)) cut('wide', wide);
      else if (t < TL.release + ms(10)) cut('side', side);
      else if (t < TL.land - dur * 0.03) cut('sky', { ...sky, tx: pawn.x, ty: pawn.y, tz: pawn.z });
      else cut('platform', { ...over, tx: pawn.x, ty: pawn.y + 1, tz: pawn.z });
    };
    out.cleanup = () => { rig.pose(null); this.statueEyes(st, 0); this.camHold = null; this.snapCamera = true; };
    return out;
  }

  /** (Old quick throw: no longer used; statue throws have their own move.) */
  statueThrow() {}

  /**
   * Moves played at the same time (everyone on the stretch running from the spike ball): the first one leads (camera,
   * counter); the others run alongside, without a counter or a camera of their own.
   */
  together(ev, main, side) {
    const subs = [{ ev, a: main }];
    for (const e of side) { const a = this.beginMove({ ...e, count: null, side: true }); if (a) subs.push({ ev: e, a }); }
    const all = subs.filter((x) => x.a), dur = Math.max(...all.map((x) => x.a.dur || 0), 1);
    const slotsMoving = new Set(all.map((x) => x.ev.slot));
    const comp = { t: 0, dur, slotMoving: ev.slot, slotsMoving, fast: main && main.fast };
    comp.step = (u) => {
      const ms = u * dur;
      for (const x of all) {
        if (x.done) continue;
        const v = Math.min(1, ms / Math.max(1, x.a.dur));
        if (x.a.step) x.a.step(v);
        if (v >= 1) { x.done = true; slotsMoving.delete(x.ev.slot); if (x.a.end) x.a.end(); }
      }
    };
    comp.end = () => { for (const x of all) if (!x.done) { x.done = true; if (x.a.step) x.a.step(1); if (x.a.end) x.a.end(); } };
    return comp;
  }

  /** Extra pieces of a move: a statue's hands throwing the player, the volcano's way out lighting up. */
  wrapMove(ev, anim) {
    const pw = this.pawns[ev.slot];
    const st = pw && pw.track === 'island' && ev.mode === 'fly' && !ev.statue && this.statues && this.statues[pw.idx];
    if (st) { // the statue throws them: its hands come up under the player as they are launched
      const step = anim.step, end = anim.end;
      anim.step = (u) => { if (step) step(u); this.statueThrow(st, u); };
      anim.end = () => { if (end) end(); this.statueThrow(st, 1); };
    }
    if (pw && ev.mode === 'fast' && !ev.swim && ev.count && ev.count.dir === 'back') { // chased back by the spike ball: the scared run (pm405_04), then head hung (pm001_16) and Sorrow, as the real game
      pw.fleeing = true;
      const end = anim.end; anim.end = () => { if (end) end(); pw.fleeing = false; pw.after = { clip: 'sad', face: 3, left: 4.5 }; };
    }
    if (pw && ev.swim) { const end = anim.end; anim.end = () => { if (end) end(); pw.after = { clip: 'pm001_16', face: 3, left: 2.2 }; }; } // out of the water: head hung, sorrow (pm001_16, as the real game)
    const last = ev.path[ev.path.length - 1];
    if (pw && (ev.mode === 'walk' || ev.mode === 'fast') && !ev.stopShort && last && last.track === 'island' && !last.across) { // stopped by a challenge: how the real game has them take it in
      const type = ISLAND[last.idx] && ISLAND[last.idx].type;
      const end = anim.end;
      if (type === 'volcanoOrNot') anim.end = () => { if (end) end(); pw.after = { clip: 'pm001_14', face: 4, left: 1.0 }; }; // startled at the edge of the volcano (then the nervous wait, pm001_18)
      else if (type === 'final' && !(this.fx && this.fx.broken.final)) anim.end = () => { if (end) end(); pw.after = { clip: 'pm011_08', left: 0.4 }; }; // a breath, then the fighting stance (pm301_01) in front of the gate
    }
    if (pw && pw.track === 'volcano' && ev.path.some((n) => n.track === 'island') && this.exitGlow) { // the way out lights up as the player leaves
      for (const m of this.exitGlow) m.visible = true;
      const end = anim.end; anim.end = () => { if (end) end(); for (const m of this.exitGlow) m.visible = false; };
    }
    return anim;
  }

  /** Somebody won: the gate in front of the treasure opens and the light shines out of the summit. */
  openSummit() {
    if (this.gate) this.gate.visible = false;
    for (const m of this.rays || []) m.visible = true;
  }

  /** Only the place the camera is in is drawn: the volcano's inside would otherwise show on the island's horizon. */
  showArea(track) {
    if (!this.board) return;
    const cave = track === 'volcano';
    this.board.island.visible = !cave; this.board.sky.visible = !cave; this.board.volcano.visible = cave;
    if (this.fx && this.fx.root) this.fx.root.visible = !cave;
  }

  /**
   * Keeps the island out of the way of the camera. If hillside, cliff or temple wall is between the wanted camera spot and
   * the pawn, try the same shot swung round the pawn or lifted higher, and take the first that sees it. The choice is kept
   * for as long as it still works, so the camera does not flip back and forth. Under a roof (the cave tunnel) it comes close.
   */
  fitCamera(want, pawn) {
    if (terrainHeight(pawn.x, pawn.z) - pawn.y > 5) { // something overhead: stay low and near
      const dx = want.x - pawn.x, dz = want.z - pawn.z, d = Math.hypot(dx, dz) || 1;
      return { ...want, x: pawn.x + dx / d * 6, y: pawn.y + 3.4, z: pawn.z + dz / d * 6 };
    }
    const ox = want.x - pawn.x, oy = want.y - pawn.y, oz = want.z - pawn.z;
    const make = ([ang, dm, up]) => { const c = Math.cos(ang), sn = Math.sin(ang); return { ...want, x: pawn.x + (ox * c - oz * sn) * dm, y: pawn.y + oy + up, z: pawn.z + (ox * sn + oz * c) * dm }; };
    const blocked = (w) => {
      let worst = terrainHeight(w.x, w.z) + 1.5 - w.y;
      for (let k = 3; k <= 9; k++) { const f = k / 10; worst = Math.max(worst, terrainHeight(pawn.x + (w.x - pawn.x) * f, pawn.z + (w.z - pawn.z) * f) + 0.6 - (pawn.y + 1.6 + (w.y - pawn.y - 1.6) * f)); }
      return worst;
    };
    const O = BoardScene.CAM_OPTIONS;
    if (this.camPick != null && blocked(make(O[this.camPick])) <= 0) { if (this.camPick === 0 || blocked(make(O[0])) > -1.5) return make(O[this.camPick]); }
    let best = 0, bestV = Infinity;
    for (let i = 0; i < O.length; i++) { const v = blocked(make(O[i])); if (v <= 0) { best = i; bestV = v; break; } if (v < bestV) { bestV = v; best = i; } }
    this.camPick = best;
    return make(O[best]);
  }

  updateCamera(dt) {
    if (this.stage && this.stage.camera) return; // (a copied moment brings its own)
    if (this.flying && this.flyCam) { // fixed orbit, no easing
      const f = this.flyCam;
      this.setAmbience('island');
      this.camera.position.set(f.x, f.y, f.z);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(f.tx, f.ty, f.tz);
      const fov = f.fov || 50; if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); } // (the game's scene cameras have their own lens)
      this.rolling = false;
      return;
    }
    if (this.camera.fov !== 50) { this.camera.fov = 50; this.camera.updateProjectionMatrix(); }
    const pawn = this.pawns[this.camSlot];
    if (!pawn) return;
    const volcano = pawn.track === 'volcano';
    if (this.copiedCamera(dt, pawn)) return;
    this.setAmbience(this.camHold && this.camHold.up ? (this.camHold.x > VOLCANO_OFFSET.x / 2 ? 'volcano' : 'island') : pawn.track); // (a recorded camera: wherever it is)
    // The chase camera sits behind the pawn along the way it is walking (so it follows the path round every bend).
    if (!this.cam || this.camTrack !== pawn.track) { const d0 = this.pathDir(pawn); pawn.faceYaw = Math.atan2(d0.x, d0.z); } // a fresh place: start looking down the path
    const way = pawn.faceYaw !== undefined ? { x: Math.sin(pawn.faceYaw), z: Math.cos(pawn.faceYaw) } : this.pathDir(pawn);
    const dist = volcano ? 12 : 13, height = volcano ? 9 : 9.5;
    let want = { x: pawn.x - way.x * dist, y: pawn.y + height, z: pawn.z - way.z * dist, tx: pawn.x + way.x * 3.5, ty: pawn.y + 1.6, tz: pawn.z + way.z * 3.5 };
    this.rolling = this.diceGroup.visible || !!this.wheel; // (a wheel spinning, as the UFO's: the same shot as a roll) // dice on screen: get close to the roller and look the way they will go
    if (this.rolling || this.staged) {
      const d = this.pathDir(pawn), c = (pawn.track === 'island' && pawn.idx === 0) ? pawn : (this.restCentre(pawn) || pawn); // aim at the space's centre (at the start: at the roller)
      want = { x: c.x - d.x * 12, y: pawn.y + 6.8, z: c.z - d.z * 12, tx: c.x + d.x * 7, ty: pawn.y + 1.8, tz: c.z + d.z * 7 }; // well back, the roller in the middle
    }
    // volcano or not: stand back and look at the rock face, the block and the player in front of it (as in the Wii game)
    const vn = this.fx && this.fx.sp && this.fx.sp.volcano, onV = !volcano && !pawn.across && ISLAND[pawn.idx] && ISLAND[pawn.idx].type === 'volcanoOrNot'; // (not someone already past it)
    const vView = vn && onV && !this.camHold && (this.rolling || this.pushing);
    if (vView) { const st = vn.star, d = vn.dir; want = { x: st.x + d.x * 11, y: st.y + 5.2, z: st.z + d.z * 11, tx: st.x - d.x * 0.6, ty: st.y + 2.2, tz: st.z - d.z * 0.6 }; }
    if (this.camHold) { want = { ...this.camHold }; this.rcFrom = null; } // (whatever comes next cuts from a held camera)
    if (this.camHold && this.camHold.ease) { // a recorded shot that takes over from a near one (made on another run): eased into, not a jump
      if (!this.easeS) this.easeS = this.cam ? { from: { ...this.cam }, t: 0, dur: this.camHold.ease } : { done: true };
      const E = this.easeS;
      if (!E.done) {
        E.t += dt; const u = Math.min(1, E.t / E.dur), w = u * u * (3 - 2 * u);
        for (const k of ['x', 'y', 'z', 'tx', 'ty', 'tz']) want[k] = E.from[k] + (want[k] - E.from[k]) * w;
        if (u >= 1) E.done = true;
      }
    } else this.easeS = null;
    if (!volcano && !this.camHold && !vView && !this.oldCamera) { this.realCamera(dt, pawn); return; } // the real game's board camera (boardCamera.js)
    if (!volcano && !this.camHold && !vView) want = this.fitCamera(want, pawn);
    if (!this.cam || this.camTrack !== pawn.track || this.snapCamera || this.camHold) { // cuts only happen behind a black screen
      this.cam = want; this.camTrack = pawn.track; this.snapCamera = false;
    } else {
      const k = 1 - Math.exp(-dt * (this.rolling ? 2.5 : this.anim && this.anim.fast ? 6 : 3)); // follow faster during a throw
      for (const key of Object.keys(want)) this.cam[key] += (want[key] - this.cam[key]) * k;
    }
    const sh = this.shake > 0 ? 0.35 : 0; // a little rumble while the volcano erupts
    this.camera.position.set(this.cam.x + Math.sin(this.t * 53) * sh, this.cam.y + Math.sin(this.t * 61) * sh, this.cam.z + Math.cos(this.t * 47) * sh);
    const up = this.camHold && this.camHold.up; // (a recorded camera: the real one's own up, so it rolls as it did)
    if (this.camera.up) { if (up) this.camera.up.set(up[0], up[1], up[2]); else this.camera.up.set(0, 1, 0); }
    this.camera.lookAt(this.cam.tx, this.cam.ty, this.cam.tz);
  }

  /**
   * The board's camera between the copied moments: the roll's shot, and the run's, which depends on nothing but where they are
   * (both copied: runCam.js). When they set off, the one goes over into the other as recorded. False: the older cameras are to do it.
   */
  copiedCamera(dt, pawn) {
    const ev = this.lastEv, run = !!(this.anim && this.anim.legs && !this.anim.arrived); if (!this.look || this.camPreset || !ev) return false;
    if (ev.t === 'intro' || ev.t === 'roundStart' || (ev.t === 'move' && ev.mode !== 'walk') || (this.camHold && !['move', 'turnStart', 'diceStart', 'diceStop', 'turnEnd'].includes(ev.t))) { this.cc = null; return false; }
    if (this.camHold) { this.camHold = null; this.rcFrom = null; }
    this.rolling = this.diceGroup.visible || !!this.wheel; this.setAmbience(pawn.track);
    const q = pawn.fx && pawn.fx.x != null ? pawn.fx : pawn, off = pawn.track === 'volcano' ? VOLCANO_OFFSET : { x: 0, y: 0, z: 0 }, x = (q.x - off.x) / GAME_UNIT, z = (q.z - off.z) / GAME_UNIT;
    const near = run && pawn.legNear != null ? pawn.legNear : pawn.idx, roll = this.rolling || this.staged || ev.t === 'turnStart'; let c = this.cc;
    if (!c || c.who !== pawn || c.track !== pawn.track || this.snapCamera) c = this.cc = { who: pawn, track: pawn.track, f: Infinity, k: pawn.idx, lead: 0, turn: null };
    const G = (this.gamePos ||= {})[pawn.track] ||= this.pos[pawn.track].map((p) => ({ x: p.x - off.x, z: p.z - off.z }));
    let s;
    if (roll) { s = c.turn = turnShot(pawn.track, pawn.idx, G); if (!s) return false; c.k = pawn.idx; c.f = -1; c.lead = 0; }
    else {
      s = runShot(pawn.track, near, x, z, G.game ||= G.map((q) => ({ x: q.x / GAME_UNIT, z: q.z / GAME_UNIT }))); if (!s) return false;
      c.f += c.f >= 0 || run ? dt * 60 : 0; c.lead = Math.max(0, Math.min(1, c.lead + (run ? 1 : -1) * dt * 60 / 3));   // (it looks a little ahead of whoever runs: there after three frames)
      const [wd, wp] = c.turn && Number.isFinite(c.f) ? (c.f < 0 ? [0, 0] : startOver(c.track, c.k, c.f)) : [1, 1], T = c.turn;
      if (wd < 1 || wp < 1) { const y = Math.min(1, Math.max(0, c.f) / 10), dy = (((s.yaw - T.yaw) % 360) + 540) % 360 - 180; s = { ...s, d: T.d + (s.d - T.d) * wd, p: T.p + (s.p - T.p) * wp, yaw: T.yaw + dy * y }; }
      s = { ...s, ox: s.ox * c.lead, oy: 150 + (s.oy - 150) * c.lead, oz: s.oz * c.lead };
    }
    s = { ...s, oy: s.oy + 10 };                                                 // (the game's Miis are placed 10 over the ground; ours stand on it)
    this.cam = shotAround(q.x, q.y, q.z, s); this.camTrack = pawn.track; this.snapCamera = false; this.camStop = null; this.rc = { d: s.d, p: s.p, yaw: s.yaw }; this.rcBlend = null; this.rcFrom = null; this.rcName = roll ? 'turn' : 'follow'; this.rcWho = pawn;
    this.camera.position.set(this.cam.x, this.cam.y, this.cam.z); if (this.camera.up) this.camera.up.set(0, 1, 0); this.camera.lookAt(this.cam.tx, this.cam.ty, this.cam.tz); return true;
  }

  /**
   * The real Board Game Island's board camera (measured from a trace of the real game: js15/game/boardCamera.js): each
   * space's own shot, eased between as the Mii runs, looking 160 above them (in the air too); the turn shot while the
   * die spins; the close-up on their face when a sequence asks for it (camPreset: { name, slot }).
   */
  realCamera(dt, pawn) {
    if (this.camStop && !this.camPreset && !this.rolling && !this.staged && !this.snapCamera) { // (the run is over: the camera stops where it is, still looking at them, until the next thing happens)
      const c = this.camStop; this.camera.position.set(c.x, c.y, c.z); if (this.camera.up) this.camera.up.set(0, 1, 0); this.camera.lookAt(c.tx, c.ty, c.tz); this.cam = { ...c }; return;
    }
    this.camStop = null;
    // As the trace of the real game shows it: the camera looks at a point 160 game units over the Mii and moves with them
    // exactly (no lag). Its shot (distance, pitch, angle) is the space's own, changing smoothly along the path as the Mii
    // runs from one space to the next (followAt). Going from the turn shot to the running shot, or back, it blends in a
    // straight line over one second; the reaction close-up is a cut, and so is the cut back.
    const pre = this.camPreset, who = (pre && pre.slot != null && this.pawns[pre.slot]) || pawn;
    const q = who.fx && who.fx.x != null ? who.fx : who, P = this.pos.island;
    const at = placeOnPath(P, q.x, q.z, who.track === 'island' ? (q.near != null ? q.near : who.legNear != null ? who.legNear : who.idx) : null); // (on a recorded step: the step they are on)
    const name = pre ? pre.name : this.rolling || this.staged ? 'turn' : 'follow';
    const live = presetAt(name, at.i, at.u);
    const cut = !this.rc || this.snapCamera || !!this.rcFrom || this.camTrack !== 'island' || name === 'react' || this.rcName === 'react' && name !== 'react' || this.rcWho !== who;
    const same = this.rcFromSlot == null || this.pawns[this.rcFromSlot] === who; // (a held shot of someone else: a cut, never a pan across to this one)
    const from = cut && this.rcFrom && same ? this.shotOf(this.rcFrom, q, live) : null; this.rcFrom = null; this.rcFromSlot = null;
    if (from) { this.rc = from; this.rcBlend = { from, t: 0 }; } // (from a recorded shot near this one, as the roll's: the real game's one-second blend on to the board's own)
    else if (cut) { this.rc = { d: live.d, p: live.p, yaw: live.yaw }; this.rcBlend = null; }
    else if (name !== this.rcName) { // (turn <-> follow: a one-second blend when the two shots are on the same side; from the other side, a cut, as the real game's run starts: never a swing round the Mii)
      const dyaw = Math.abs((((live.yaw - this.rc.yaw) % 360) + 540) % 360 - 180);
      if (dyaw > 60) { this.rc = { d: live.d, p: live.p, yaw: live.yaw }; this.rcBlend = null; }
      else this.rcBlend = { from: { d: this.rc.d, p: this.rc.p, yaw: this.rc.yaw }, t: 0 };
    }
    if (!cut || from) {
      const B = this.rcBlend;
      if (B) {
        B.t += dt; const w = Math.min(1, B.t / 1.0);
        let dy = (((live.yaw - B.from.yaw) % 360) + 540) % 360 - 180; // (the short way round, but kept the way it started: a blend near half a turn must not flip sides half-way, a jump of most of a turn)
        if (B.way == null) B.way = Math.sign(dy) || 1; else if (Math.abs(dy) > 90 && Math.sign(dy) !== B.way) dy += 360 * B.way;
        this.rc = { d: B.from.d + (live.d - B.from.d) * w, p: B.from.p + (live.p - B.from.p) * w, yaw: B.from.yaw + dy * w };
        if (w >= 1) this.rcBlend = null;
      } else this.rc = { d: live.d, p: live.p, yaw: live.yaw };
    }
    this.rcName = name; this.rcWho = who; this.camTrack = 'island'; this.snapCamera = false;
    this.cam = shotAround(q.x, q.y, q.z, this.rc);
    const sh = this.shake > 0 ? 0.35 : 0;
    this.camera.position.set(this.cam.x + Math.sin(this.t * 53) * sh, this.cam.y + Math.sin(this.t * 61) * sh, this.cam.z + Math.cos(this.t * 47) * sh);
    if (this.camera.up) this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.cam.tx, this.cam.ty, this.cam.tz);
  }

  /**
   * A held camera (a recording's) as a board shot around the Mii (distance, pitch, angle as boardCamera.js has them), to
   * blend from; null when it is too far from the shot the board wants (the other side of them, much further): then a cut.
   */
  shotOf(h, q, live) {
    const ty = q.y + TARGET_UP * GAME_UNIT, dx = h.x - q.x, dy = h.y - ty, dz = h.z - q.z, L = Math.hypot(dx, dy, dz);
    if (!(L > 0.5)) return null;
    const s = { d: L / GAME_UNIT, p: Math.asin(Math.max(-1, Math.min(1, dy / L))) * 180 / Math.PI, yaw: Math.atan2(dx, dz) * 180 / Math.PI };
    const dyaw = Math.abs((((live.yaw - s.yaw) % 360) + 540) % 360 - 180);
    if (dyaw > 60 || Math.abs(s.p - live.p) > 45 || s.d > live.d * 2.5 || s.d < live.d * 0.4) return null;
    return s;
  }

  /** Flat unit vector along the path at this pawn's space (the way the next step goes). */
  pathDir(pawn) {
    const n = this.pos[pawn.track][pawn.idx];
    return n && n.dir ? { x: n.dir.x, z: n.dir.z } : { x: 0, z: 1 };
  }

  /**
   * Where each Mii's body is drawn and which way it faces, as the real game does it (realWalk.js): exactly where the
   * game has put them (their spot on the space, a run, a set piece or a recording), facing the way it says. Nobody
   * drifts into place or turns gradually; a step aside is the real 0.1 s hop (stepAside).
   */
  updatePawnPose(dt) {
    for (const key of Object.keys(this.pawns)) {
      const pawn = this.pawns[key];
      // what way are we walking? (from how far the pawn moved since the last frame: the old chase camera's guide only)
      const mx = pawn.x - (pawn.lx ?? pawn.x), mz = pawn.z - (pawn.lz ?? pawn.z);
      pawn.lx = pawn.x; pawn.lz = pawn.z;
      if (pawn.faceYaw === undefined) { const d0 = this.pathDir(pawn); pawn.faceYaw = Math.atan2(d0.x, d0.z); }
      if (Math.hypot(mx, mz) > 8) { const d1 = this.pathDir(pawn); pawn.faceYaw = Math.atan2(d1.x, d1.z); }
      else if (Math.hypot(mx, mz) > 0.02) pawn.faceYaw = Math.atan2(mx, mz);
      const H = pawn.hop;
      if (H && !pawn.fx) { // stepping aside: face the new spot, run there in a straight line, turn straight back
        H.t += dt * 1000; const u = Math.min(1, H.t / STEP_ASIDE_MS);
        pawn.x = H.from.x + (H.to.x - H.from.x) * u; pawn.z = H.from.z + (H.to.z - H.from.z) * u; pawn.y = H.from.y + (H.to.y - H.from.y) * u;
        pawn.yaw = H.yaw;
        if (u >= 1) { pawn.yaw = H.back; pawn.hop = null; const o = BOARD_IDLES; pawn.idleCycle = { clip: o[Math.floor(Math.random() * o.length)], left: 15 + Math.random() * 5, f0: Math.floor(Math.random() * 60) }; } // (then any of the idles, as 01030090)
      } else if (H) pawn.hop = null;
      this.keepFinite(pawn);
      pawn.ox = 0; pawn.oz = 0; pawn.oh = 0;
      pawn.group.position.set(pawn.x, pawn.y, pawn.z);
      if (pawn.fx) { // a run, a challenge, a jump or a recording has this pawn's body
        const F = pawn.fx;
        pawn.group.position.set(F.x, F.y, F.z);
        if (F.yaw !== undefined) pawn.yaw = F.yaw;
        pawn.groundY = F.groundY === undefined ? null : F.groundY;
      }
      pawn.group.rotation.x = pawn.fx && pawn.fx.tilt ? pawn.fx.tilt : 0;
      pawn.group.rotation.z = 0; // (only a statue's hands roll the pawn, through fx.quat below; nothing keeps that roll afterwards)
      pawn.group.scale.setScalar(pawn.scale * PAWN_SCALE);
      this.animateLimbs(pawn, dt);
      pawn.pitch = 0;
      pawn.group.rotation.y = pawn.yaw;
      if (pawn.fx && pawn.fx.quat) pawn.group.quaternion.copy(pawn.fx.quat); // carried by a statue's hands: turned with them
      if (pawn.head) this.lookAtCamera(pawn, dt);
    }
  }

  /**
   * While they roll, the roller looks at the camera, as the real game turns their head to it (its look-at): the head
   * turns and tips toward the camera, eased in and out; while a wheel spins they turn right round to it. Not at a challenge (the vine, the dragon wall, the crates, the
   * volcano-or-not, the spike ball, the summit): there they keep looking ahead.
   */
  lookAtCamera(pawn, dt) {
    const H = pawn.head, node = pawn.track === 'island' && !pawn.across ? ISLAND[pawn.idx] : null;
    const atChallenge = !!(node && isChallenge(node.type));
    const on = !!(this.rolling && this.camSlot != null && this.pawns[this.camSlot] === pawn && !atChallenge && !this.closeUp && !this.cine);
    const k = 1 - Math.exp(-(dt || 0) * 8);
    // a wheel spinning (the UFO, the tornado): they turn round to face the camera, as the real game has them
    const faceCam = on && !!this.wheel && this.camera;
    if (faceCam) { const c = this.camera.position, want = Math.atan2(c.x - pawn.group.position.x, c.z - pawn.group.position.z); if (pawn.lookBody == null) pawn.lookBody = pawn.group.rotation.y; pawn.lookBody += Math.atan2(Math.sin(want - pawn.lookBody), Math.cos(want - pawn.lookBody)) * k; pawn.group.rotation.y = pawn.lookBody; }
    else pawn.lookBody = null;
    let yaw = 0, pitch = 0;
    if (on && H.parent && this.camera) {
      const T = this.T; pawn.group.updateMatrixWorld(true);
      const v = (this.tmpLook ||= new T.Vector3()).copy(this.camera.position), inv = (this.tmpInv ||= new T.Matrix4()).copy(H.parent.matrixWorld).invert();
      v.applyMatrix4(inv).sub(H.position); // (the camera, seen from where the head pivots, in the neck's own frame)
      yaw = Math.max(-1.0, Math.min(1.0, Math.atan2(v.x, v.z)));
      pitch = Math.max(-0.6, Math.min(0.3, -Math.atan2(v.y, Math.hypot(v.x, v.z))));
      if (!(Math.abs(Math.atan2(v.x, v.z)) < 2.2)) { yaw = 0; pitch = 0; } // (the camera behind them: they don't wring their neck round)
    }
    H.rotation.order = 'YXZ';
    H.rotation.y += (yaw - H.rotation.y) * k;
    H.rotation.x += (pitch - H.rotation.x) * k;
  }

  /**
   * A safety net: a position that is not a number (NaN) would hide the Mii and stop the map in the corner from drawing.
   * If one ever turns up, the Mii stays where it last was (or on its space) and what was playing is noted in the console
   * once (window.__badPose), so the cause can be found.
   */
  keepFinite(pawn) {
    const ok = (o) => o && Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.z);
    if (pawn.fx && pawn.fx.x != null && !ok(pawn.fx)) { this.notePose(pawn, 'fx'); pawn.fx = null; }
    if (ok(pawn)) { pawn.good = { x: pawn.x, y: pawn.y, z: pawn.z }; return; }
    this.notePose(pawn, 'pos');
    const q = pawn.good || (this.pos[pawn.track] && this.pos[pawn.track][pawn.idx] ? this.nodeXYZ(pawn.track, pawn.idx, pawn.slot) : { x: 0, y: 0, z: 0 });
    pawn.x = q.x; pawn.y = q.y; pawn.z = q.z; pawn.hop = null;
  }

  notePose(pawn, what) {
    if (this.posesNoted >= 3) return; this.posesNoted = (this.posesNoted || 0) + 1;
    const A = this.anim, info = { what, slot: pawn.slot, track: pawn.track, idx: pawn.idx, spot: pawn.spot, hop: pawn.hop, x: pawn.x, z: pawn.z, ev: this.lastEv, rec: A && A.replayed, legs: A && A.inner && A.inner.legs && A.inner.legs.map((l) => [l.kind, l.ms]), hold: this.recHold && this.recHold.h && this.recHold.h.src };
    try { (globalThis.__badPose ||= []).push(info); console.warn('Party Island: a Mii position was not a number; kept it in place.', JSON.stringify(info)); } catch { /* (nothing to note it in) */ }
  }

  /**
   * Someone starts a step towards (track, idx): the others standing there take spots 1, 2, 3 in player order, as the
   * real game does (mr001 0102d200). One already on its spot stays; the rest hop there (updatePawnPose).
   */
  stepAside(moverSlot, track, idx) {
    let r = 1;
    for (const key of Object.keys(this.pawns).map(Number).sort((a, b) => a - b)) {
      const p = this.pawns[key];
      if (key === moverSlot || p.track !== track || p.idx !== idx || p.across || p.fx) continue;
      if (p.spot === r) { r++; continue; }
      p.spot = r++;
      const to = this.nodeXYZ(track, idx, key), from = { x: p.x, y: p.y, z: p.z };
      p.hop = { from, to, t: 0, yaw: Math.atan2(to.x - from.x, to.z - from.z), back: p.yaw };
    }
  }

  /**
   * The start of a turn, as the real game (mr001 0102d420): the roller on the centre of their space, facing its way
   * (towards the board camera), the others there round it on spots 1, 2, 3 facing the other way. At once.
   */
  arrangeForTurn(slot) {
    const me = this.pawns[slot];
    this.idleTurn = Math.floor(Math.random() * BOARD_IDLES.length);
    if (!me || me.across) return;
    const face = nodeFace(me.track, me.idx);
    let r = 1;
    for (const key of Object.keys(this.pawns).map(Number).sort((a, b) => a - b)) {
      const p = this.pawns[key];
      if (p.track !== me.track || p.idx !== me.idx || p.across || p.fx) continue;
      p.spot = key === slot ? 0 : r++;
      const q = this.nodeXYZ(p.track, p.idx, key); p.x = q.x; p.y = q.y; p.z = q.z; p.hop = null;
      if (key !== slot) { // (the others: each its own idle, from its own frame, and its own time to the next one, so no two move together)
        const o = BOARD_IDLES, clip = p.spot <= o.length ? o[(p.spot - 1 + this.idleTurn) % o.length] : o[Math.floor(Math.random() * o.length)]; // (up to three waiting: all three idles, none twice)
        p.idleCycle = { clip, left: 15 + Math.random() * 5, f0: Math.floor(Math.random() * (clipLength(clip) || 60)) };
        p.idleRestart = true;
      }
      p.yaw = key === slot ? face : waitsAside(p.track, p.idx, p.spot) ? sideOffset(p.track, p.idx, p.spot).yaw : face + Math.PI; // (to the side on the start space, facing the centre)
      this.place(p);
    }
  }

  /** Walking: legs and arms swing from the hips and shoulders in step with how fast the pawn is actually moving. */
  animateLimbs(pawn, dt) {
    const g = pawn.group, U = g.userData;
    const gx = g.position.x, gz = g.position.z;
    const moved = pawn.gx === undefined ? 0 : Math.hypot(gx - pawn.gx, gz - pawn.gz);
    pawn.gx = gx; pawn.gz = gz;
    const speed = dt > 0 ? (moved < 4 ? moved / dt : 0) : 0;            // jumps (teleports) do not count as running
    const want = Math.min(1, speed / 9);
    pawn.amp = (pawn.amp || 0) + (want - (pawn.amp || 0)) * Math.min(1, dt * 12);
    if (pawn.stopped > 0) { pawn.stopped -= dt; pawn.amp = 0; } // (just stopped from the real run: straight into the board idle, no walk to a stop)
    pawn.phase = (pawn.phase || 0) + Math.min(moved, 1.6) * 1.1;       // long strides: one full stride about every 5.7 units
    const sw = Math.sin(pawn.phase) * pawn.amp * 1.3, flying = pawn.groundY != null, F = pawn.fx;
    if (U.wp) { this.animateWp(pawn, U.wp, dt, flying, F, speed, moved); if (U.shadow) this.placeShadow(pawn, U.shadow, flying); return; }
    if (U.legs) {
      if (F && F.legs) { U.legs[0].rotation.x = F.legs[0]; U.legs[1].rotation.x = F.legs[1]; }
      else { U.legs[0].rotation.x = flying ? 0.5 : sw; U.legs[1].rotation.x = flying ? -0.4 : -sw; }
      if (F && F.arms) { U.arms[0].rotation.x = F.arms[0]; U.arms[1].rotation.x = F.arms[1]; }
      else { U.arms[0].rotation.x = flying ? -2.4 : -sw * 0.8; U.arms[1].rotation.x = flying ? -2.4 : sw * 0.8; } // arms up while flying
    }
    if (!F) g.position.y += Math.abs(Math.cos(pawn.phase)) * pawn.amp * 0.24;    // a little spring in each step
    if (U.shadow) this.placeShadow(pawn, U.shadow, flying);
  }

  /**
   * The Mii body's animation, from Wii Party's own clips (world/wpMii.js): what the pawn is doing picks the clip.
   *  - a set piece can name one (fx.clip, at fx.clipF frames or from when it started);
   *  - hanging from the vine (arms straight up): 'hang'; in the air: 'fly' (arms and legs flailing);
   *  - a set piece holding the pawn on the ground with its arms up high (a fright): pm001_03; otherwise standing: pm011_08 (the real game's);
   *  - walking or running along the path: 'walk' / 'run', in step with how far the pawn has gone.
   * A change of clip blends over a fifth of a second.
   */
  animateWp(pawn, wp, dt, flying, F, speed, moved) {
    let clip, frame = null;
    if (F && F.face != null) { setPawnFace(pawn, F.face); pawn.fxFace = true; } else if (pawn.fxFace && !(F && F.__dir)) { setPawnFace(pawn, 0); pawn.fxFace = false; } // (a set piece's face, back to normal after it)
    if (F && F.clip) { clip = F.clip; if (F.clipF != null) frame = F.clipF; }
    else if (F && F.arms && F.arms[0] <= -2.95) clip = 'hang';
    else if (flying) clip = 'fly';
    else if (F && F.arms && F.arms[0] <= -2.5) clip = 'pm001_03'; // (startled: the real game's pm001_03)
    else if (F) clip = 'pm011_08'; // (standing in a set piece: the real game's board idle, pm011_08)
    else if (pawn.recClip) { clip = pawn.recClip.clip; frame = pawn.recClip.f; if (pawn.recFace != null) setPawnFace(pawn, pawn.recFace); } // (reacting to a recorded moment where they stand)
    else if (pawn.wonder) clip = 'wonder'; // ("what is about to happen?": before the UFO, a blue spring, the fireball, the skull, the ! space, a tornado)
    else if (pawn.hop) clip = RUN_CLIP; // (stepping aside: the real game's run clip)
    else if (pawn.amp > 0.2) clip = pawn.fleeing ? 'pm405_04' : speed > 6 ? 'run' : 'walk'; // (the real board runs everywhere, walking only as they come to a stop)
    else if (pawn.after && pawn.after.left > 0) { // (a moment that lingers: sad after the spike ball; `next`: what comes after it)
      clip = pawn.after.clip; pawn.after.left -= dt;
      if (pawn.after.face != null) setPawnFace(pawn, pawn.after.left > 0 ? pawn.after.face : 0);
      if (pawn.after.left <= 0 && pawn.after.next) pawn.after = pawn.after.next;
    }
    else clip = pawn.rollClip || pawn.cheer || this.boardIdle(pawn, dt);
    if (clip === pawn.cheer && (clip === 'pm000_11' || clip === 'pm000_15')) setPawnFace(pawn, clip === 'pm000_11' ? 1 : 3); // (after the win: the winner smiling, the others sad) // (rollClip: waiting on the die: puzzled, or eager at the dragon wall and the summit)
    const W = pawn.wp || (pawn.wp = { clip: null, t: 0, prev: null, prevF: 0, blend: 1, dist: 0 });
    if (clip !== W.clip || (pawn.idleRestart && pawn.idleCycle && clip === pawn.idleCycle.clip)) { pawn.idleRestart = false; W.prev = W.clip; W.prevF = W.f || 0; W.clip = clip; W.t = 0; W.blend = W.prev ? 0 : 1; W.f0 = pawn.idleCycle && clip === pawn.idleCycle.clip ? pawn.idleCycle.f0 || 0 : 0; }
    W.t += dt; W.blend = Math.min(1, W.blend + dt / 0.25); // (the board Mii's clip changes blend over 0.25 s: shiftMotion(id, 0, 0.25) everywhere in its code)
    if (clip === 'walk' || clip === 'run') W.dist += Math.min(moved, 2) * (clip === 'run' ? 8 : 19); // (frames per unit walked: the feet keep up with the ground)
    const f = frame != null ? frame : clip === 'walk' || clip === 'run' ? W.dist : (W.f0 || 0) + W.t * 60;
    W.f = f;
    if (W.blend < 1 && W.prev) { wp.pose(W.prev, W.prevF); wp.pose(clip, f, W.blend); } else wp.pose(clip, f);
    // the body stays where the game puts the pawn: the clip's own travel (its root bone moving off) is left out
    const root = wp.bones.ske_root;
    if (root && !(F && F.raw)) { if (rootTravels(clip) || (W.blend < 1 && W.prev && rootTravels(W.prev))) { root.position.x = 0; root.position.z = 0; } /* (a sway keeps its hips' movement, so the feet stay planted: rootTravels) */ if ((flying && clip !== 'knock' && clip !== 'pm001_12') || clip === 'hang' || clip === 'fly' || clip === 'tumble' || clip === 'pm001_13' || clip === 'pm001_11' || clip === 'pm001_09') root.position.y = 60; } // (knock: falling onto their bottom as they land, not held up)
  }

  /**
   * Standing about on the board, as the real game: the Miis switch between three idles (pm011_08, and looking about:
   * pm000_16, pm000_17) every few seconds, each on their own (from a trace of the real Board Game Island).
   */
  boardIdle(pawn, dt) {
    // waiting at a challenge, as the real game: nervous at the volcano's edge (pm001_18), the fighting stance at the summit gate (pm301_01)
    const at = pawn.track === 'island' && !pawn.across && ISLAND[pawn.idx] ? ISLAND[pawn.idx].type : null;
    if (at === 'volcanoOrNot') return 'pm001_18';
    if (at === 'final' && !(this.fx && this.fx.broken.final)) return 'pm301_01';
    // the real game (mr001 01030090): a new idle every 15 to 20 s while standing, any of the three but the one playing,
    // blended in over 0.25 s from a random frame of its first second; the time only runs while they are idling
    const I = pawn.idleCycle || (pawn.idleCycle = { clip: 'pm011_08', left: 15 + Math.random() * 5, f0: 0 });
    I.left -= dt;
    if (I.left <= 0) { const o = BOARD_IDLES.filter((c) => c !== I.clip); I.clip = o[Math.floor(Math.random() * o.length)]; I.left = 15 + Math.random() * 5; I.f0 = Math.floor(Math.random() * 60); }
    return I.clip;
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

  // ===================================================================== HUD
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
      <canvas id="wheel" class="wheel" width="760" height="760" hidden aria-label="Spinning wheel of players"></canvas>
      <div id="duel" class="duel" hidden></div>
      <canvas id="ptrs" class="ptrs" width="1280" height="720" aria-hidden="true"></canvas>
      <div id="counter" class="counter" hidden aria-live="polite"></div>
      <div class="hud-bottom">
        <div id="turnmsg" class="turnmsg"></div><br>
        <button id="stop" class="btn big" data-act="stop" hidden>Stop</button>
        <button id="next" data-act="next" aria-label="Next" hidden style="position:absolute;left:190px;top:481px;width:900px;height:193px;z-index:5;background:none;border:0;padding:0;cursor:pointer;pointer-events:auto"></button>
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
      else if (act === 'next') this.doNext();
      else if (act === 'choose') this.doChoose(Number(e.target.closest('[data-o]').dataset.o));
      else if (act === 'lobby') { this.setPaused(false); this.s.backToLobby(); }
      else if (act === 'leave') { this.setPaused(false); app.leave(); }
    };
  }

  // ---------------------------------------------------------------- dev tools (offline games only)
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
        ${tier ? `<span class="pill tier-${tier}">${TIER_STYLE[tier].name} die</span>` : ''}</div>`;
    }).join('');
  }

  setBanner(html) { this.bannerText = html; app.ui.querySelector('#banner').innerHTML = ''; } // (no captions for now: the final text boxes come later. The text is kept for the test scripts)
  clearBanner() { app.ui.querySelector('#banner').innerHTML = ''; }

  /** A text box waits for you: it is yours, or a computer's (then anybody can go on). */
  mayNext() {
    const R = this.stage && this.stage.read, r = R && this.s.roster && this.s.roster.players[R.owner]; if (!R || R.id == null) return false;
    return R.owner === this.s.mySlot || !!(r && r.kind === 'npc') || !!(this.s.board && this.s.board.open && this.s.board.open.includes(R.id));
  }
  canNext() { return !this.paused && this.mayNext() && this.stage.read.waited > 6 && !(this.nextSent && this.nextSent.id === this.stage.read.id && this.t - this.nextSent.t < 1); }
  doNext() { if (!this.canNext()) return; const id = this.stage.read.id; this.nextSent = { id, t: this.t }; this.s.next(id); const b = app.ui.querySelector('#next'); if (b && b.blur) b.blur(); }
  /** The box itself can be clicked, by whoever may go on. */
  showNext() { const b = app.ui.querySelector('#next'), on = this.mayNext(); if (this.stage && this.stage.read) this.stage.read.mine = on; if (b && b.hidden === on) { b.hidden = !on; const home = app.ui; if (home.appendChild && b.parentNode !== home) home.appendChild(b); } }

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
    duel.hidden = !showDuel; if (duel.classList) duel.classList.toggle('drawn', !!(this.stage && this.stage.cur)); // (the stage draws the cards; these are what is clicked)
    if (duelKey !== this.duelKey) { this.duelKey = duelKey; duel.innerHTML = showDuel ? this.duelHtml(c) : ''; }
    this.duelShown = showDuel ? c : null;
    choices.hidden = !this.canChoose() || showDuel;
    const drawn = !!(this.stage && this.stage.cur && !c?.slots); if (choices.classList) { choices.classList.toggle('drawn', drawn); const home = drawn ? app.ui : app.ui.querySelector('.hud-bottom'); if (home && choices.parentNode !== home) home.appendChild(choices); }
    if (choices.hidden) choices.innerHTML = '';
    else if (drawn) { choices.innerHTML = c.options.map((o, i) => `<button data-act="choose" data-o="${i}" aria-label="${esc(o)}" style="left:${i ? 724 : 384}px"></button>`).join(''); choices.onpointerover = (e) => { this.choiceHover = Number(e.target.dataset?.o ?? -1); }; choices.onpointerleave = () => { this.choiceHover = -1; }; }
    else choices.innerHTML = c.options.map((o, i) => `<button class="btn big" data-act="choose" data-o="${i}">${esc(c.slots ? this.nameOf(c.slots[i]) : o)}</button>`).join('');
  }

  /** 1v1: one box per possible opponent, sorted by place, and a last "?" box that lets the game pick. */
  duelHtml(c) {
    const ord = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;
    const mine = this.canChoose(), n = c.slots.length, z = duelCard(n);
    const pos = (i) => { const q = duelCardCenter(i, n); return `left:${q.x * 1280 - z.w / 2}px;top:${q.y * 720 - z.h / 2}px;width:${z.w}px;height:${z.h}px`; };
    const boxes = c.slots.map((slot, i) => {
      const attrs = mine ? `data-act="choose" data-o="${i}"` : 'tabindex="-1" aria-disabled="true"';
      if (slot == null) return `<button class="pbox random" ${attrs} data-card="${i}" style="${pos(i)}"><span class="pbox-place">&nbsp;</span><span class="pbox-q">?</span><span class="pbox-name">Random</span></button>`;
      const col = PLAYER_COLORS[slot];
      return `<button class="pbox" ${attrs} data-card="${i}" style="${pos(i)};--c:${col.hex};--ink-on:${col.ink}"><span class="pbox-place">${ord(c.places[i])}</span><span class="badge">${slot + 1}</span><span class="pbox-name">${esc(this.nameOf(slot))}</span></button>`;
    }).join('');
    const title = mine ? (c.label || 'Pick who to challenge') : `${this.nameOf(c.slot)} is picking who to challenge`;
    return `<div class="duel-title" style="top:${DUEL_Y - z.h / 2 - 64}px">${esc(title)}</div><div class="duel-row ${mine ? 'mine' : 'watching'}">${boxes}</div>`;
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

  /** Little things that move: the whirlwinds turn, and the loading note shows until the map is in. */
  animateWorld(dt) {
    for (const sp of this.spinners) sp.rotation.y += dt * 1.6;
    if (this.board && this.board.tick) this.board.tick(dt); // the map's own motion: the water runs (see world/water.js)
    const el = app.ui.querySelector('#loadnote');
    if (el && !this.debugNote) { const msg = this.loadError ? 'The island could not load: ' + this.loadError : this.loading ? 'Loading the island\u2026' : ''; if (el.textContent !== msg) { el.textContent = msg; el.style.display = msg ? 'block' : 'none'; } }
  }
}
