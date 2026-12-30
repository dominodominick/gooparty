// The challenges, played on the real map: the vine over the river gorge, the stone guardian, the crates and barrels
// on the waterfall pool, and the spiked boulder. Also every "long step" of the route (rope bridge, cave tunnel, temple
// stairs), which is walked through the map's own waypoints.
// The props (vine, guardian, crates, barrels, boulder) are the map's own models; they arrive with attach(board).
import { PAWN_SCALE } from '../world/miis.js';
import { ISLAND, gapBetween } from '../game/boardData.js';
const islandTypeAt = (i) => ISLAND[i] && ISLAND[i].type;
import { FIREBALL, SMASH_REAL, REACT_CAM } from '../game/realTimings.js';
import { DUR, VINE, crossMs, SPIKE_START, SPIKE_MIN, SMASH, DRAGON_SMASH, GATE_SMASH } from '../game/boardGame.js';
import { BREAKS } from '../world/breakData.js';
import { rigBreak, restorePristine } from '../world/breakRig.js';
import { GLINT_STAR, GLINT_GLOW, GLINT_RING, GLINT_STREAK } from '../world/glintTex.js';
import { PLAYER_COLORS } from '../config.js';
import { DRAGON } from '../world/dragonData.js';
import { rigDragon, spatBallAt, DRAGON_FPS } from '../world/dragon.js';
import { SPIKE_HEAD } from '../world/spikeHeadData.js';
import { rigSpikeHead, JAW_FPS, jawSecs } from '../world/spikeHead.js';
import { islandWorld, legVia, terrainHeight, MAP_SCALE } from '../game/boardLayout.js';
import { vineRecording, stepRecording } from './replay.js';
import { realPath, RUN_SPEED, RUN_CLIP } from '../game/realWalk.js';
import { BRIDGE_RUN, BRIDGE_FPS } from '../game/bridgeRun.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => t * t * (3 - 2 * t);
const sname = (track, idx) => `${track === 'volcano' ? 'V' : 'I'}${idx}`;
const lerp3 = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hop = (a, b, t, h) => { const p = lerp3(a, b, t); p.y += Math.sin(Math.PI * t) * h; return p; };

/** Walk along a chain of points at an even speed: returns pose(l), l = 0..1. */
function chainPose(chain) {
  const cum = [0];
  for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + dist(chain[i - 1], chain[i]));
  const total = cum[cum.length - 1] || 1;
  return (l) => {
    const d = clamp01(l) * total;
    for (let i = 1; i < chain.length; i++) if (d <= cum[i] || i === chain.length - 1) return lerp3(chain[i - 1], chain[i], clamp01((d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
    return { ...chain[0] };
  };
}
/** Several pieces one after another, each with a share of the time: [[weight, fn(t)], ...]. */
function sequence(parts) {
  const total = parts.reduce((s, p) => s + p[0], 0);
  return (l) => {
    let d = clamp01(l) * total;
    for (let i = 0; i < parts.length; i++) { if (d <= parts[i][0] || i === parts.length - 1) return parts[i][1](clamp01(d / (parts[i][0] || 1))); d -= parts[i][0]; }
    return parts[0][1](0);
  };
}

export const SWING_AMP = 0.85;   // how far the vine swings each way (radians)
const VINE_W = Math.PI;          // the vine's rhythm while a player swings on it (radians of phase per second): a second each way, as the real game
/** The real game's swing clips, kept in time with the vine: pm434_01 on the way forward, pm434_02 on the way back. */
const swingClip = (ph) => { const m = ((ph % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return m < Math.PI ? { clip: 'pm434_01', clipF: (m / Math.PI) * 60 } : { clip: 'pm434_02', clipF: ((m - Math.PI) / Math.PI) * 60 }; };
/** Which of the real game's clips the vine crossing is in, `tau` seconds after the leap for the vine (VINE). */
function vineClip(tau) {
  if (tau < VINE.hang) return { clip: 'pm405_01', clipF: tau * 60 };
  if (tau < VINE.swing) return { clip: 'pm001_13', clipF: Math.min(9, (tau - VINE.hang) * 60) };
  if (tau < VINE.letGo) {
    const starts = [VINE.swing, ...VINE.turns]; let k = 0;
    while (k + 1 < starts.length && tau >= starts[k + 1]) k++;
    return { clip: k % 2 ? 'pm434_02' : 'pm434_01', clipF: (tau - starts[k]) * 60 };
  }
  if (tau < VINE.land) return { clip: 'pm405_02', clipF: 1 };
  if (tau < VINE.cheer) return { clip: 'pm001_09', clipF: Math.min(29, (tau - VINE.land) * 60) };
  return { clip: 'pm001_10', clipF: Math.min(70, (tau - VINE.cheer) * 60) };
}
export const CHASE_SPEED = 17;   // world units a second, once nobody is in its way (it can go twice that to keep up)
export const CHASE_GAP = 3.4;    // how far behind the hindmost runner the ball's centre stays (its radius is 2.5)
const HIDE_MS = 450;             // ducking into the tunnel mouth   // how fast the spike ball rolls down the stretch (world units per second)              // the vine's rhythm while a player swings on it (radians of phase per second)
export const FLOATERS = 3;       // crates / barrels in each lane of the pool

/** Where the set pieces are, worked out from the map's hooks (world units). */
const lerpCam = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, tx: a.tx + (b.tx - a.tx) * k, ty: a.ty + (b.ty - a.ty) * k, tz: a.tz + (b.tz - a.tz) * k });

export function challengeSpecs(W = islandWorld()) {
  const H = W.hooks, A = W.aux, gap = (k) => W.gaps.find((g) => g.kind === k);
  // ---- the vine
  const near = A['2'], far = A['3'], pivot = H.tarzan, ul = flat(near, far);
  const u = { x: (far.x - near.x) / ul, z: (far.z - near.z) / ul };
  const L = pivot.y - (near.y + far.y) / 2;   // the vine reaches down to the level of the two banks
  const swing = { g: gap('swing'), near, far, pivot, u, L, riverY: H.river.y };
  swing.tip = (th) => ({ x: pivot.x + u.x * Math.sin(th) * L, y: pivot.y - Math.cos(th) * L, z: pivot.z + u.z * Math.sin(th) * L });
  swing.hang = (th) => { const t = swing.tip(th); return { x: t.x, y: t.y - 3.9 * PAWN_SCALE, z: t.z }; }; // the pawn's feet when its hands hold the end
  // ---- the dragon wall: the challenger stands on the star, facing the dragon
  const wall = { g: gap('wall'), at: H.enemy, stand: H.star1 };
  wall.yaw = Math.atan2(wall.stand.x - wall.at.x, wall.stand.z - wall.at.z);
  // ---- the pool: lane 0 = crates (the "step" hooks), lane 1 = barrels (the "taru" hooks)
  const lanes = [[H.step1, H.step2], [H.taru1, H.taru2]], water = H.taru1.y;
  const crates = { g: gap('crates'), water, stand: A['13'], out: A['17'], lanes: lanes.map(([a, b]) => {
    const spots = [];
    for (let k = 0; k < FLOATERS; k++) { const t = (k + 0.5) / FLOATERS; spots.push({ x: a.x + (b.x - a.x) * t, y: water, z: a.z + (b.z - a.z) * t }); }
    return { a, b, spots, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }) };
  crates.top = water + 1.75; // where a pawn's feet are when it stands on a crate or barrel
  // ---- the spiked boulder
  // the ball floats in the open mouth of the statue's head, which sits on a stone block (all part of the map)
  const S = MAP_SCALE, w = (x, y, z) => ({ x: x * S, y: y * S, z: z * S });
  // the volcano-or-not star: a stone block beside it shoves a failing player into the pit next to it
  const vStar = W.nodes[W.nodes.findIndex((_, i) => i > 0 && islandTypeAt(i) === 'volcanoOrNot')];
  // The block (map node m001_36) is a stone cube set in the rock face; its front face looks at the star along
  // (0.43, 0.90) (worked out from its geometry). It slides straight out along that, and the pit is right in front.
  const fl = Math.hypot(0.43, 0.9), dir = { x: 0.43 / fl, z: 0.9 / fl };
  const volcano = { star: vStar, pit: { x: vStar.x + dir.x * 3.2, y: vStar.y, z: vStar.z + dir.z * 3.2 }, dir, block: 'm001_36' };
  // The ball's own stops, from the spare copies of it the map keeps: in the statue's mouth (from), rolled out onto the
  // ledge in front of the statue (popTo), and at the far end of the stretch, going over the edge (overEdge). Players
  // escape the ball by ducking into the tunnel mouth beside the last space of the stretch (hide).
  const pit = { g: gap('pit'), stand: H.star2, from: w(-1425, 2350, 0), mid: H.count, head: w(-1612, 2281, 212), R: 2.5,
    popTo: w(-2050, 2340, 0), overEdge: w(1205, 1480, 1825), hide: w(524, 1505, 1670) };
  return { swing, wall, crates, pit, volcano };
}

/**
 * A plain step of a run, as the real game makes it (realWalk.js): along its curve at the real speed, facing the way
 * they run every frame, the run clip pm000_04 at normal speed (its frame counted from the start of the whole move:
 * leg.t0, set by the scene once the legs are built).
 */
const PLAIN_RUN = new Set(['walk', 'stairs', 'tunnel', 'pit', 'wall']); // (gaps the real game simply runs through, once nothing stops them)
function realLeg(points, span) {
  const R = realPath(points), leg = { ms: (R.len / RUN_SPEED) * 1000, steps: 1, kind: 'walk', span, real: R, t0: 0 };
  const near = span && span[0][0] === 'I' ? Number(span[0].slice(1)) : null; // (which step of the board: for the board camera's shot)
  leg.pose = (l) => { const d = l * R.len, p = R.at(d); return { x: p.x, y: p.y, z: p.z, fx: { yaw: R.heading(d), snapYaw: true, clip: RUN_CLIP, clipF: ((leg.t0 + l * leg.ms) / 1000) * 60, near } }; };
  return leg;
}

/**
 * The last step up to the dragon wall, as the real game recorded it: the run (pm000_04), slowing to the walk (pm000_03)
 * as they come up to the wall, then standing (pm011_08). Moved from where the recording starts and stops onto our own
 * spots (eased along the step); our run clip carries on until the recording's next clip.
 */
function wallLeg(rec, P0, P1, span) {
  const o0 = { x: P0.x - rec.start.x, y: P0.y - rec.start.y, z: P0.z - rec.start.z }, o1 = { x: P1.x - rec.end.x, y: P1.y - rec.end.y, z: P1.z - rec.end.z };
  const leg = { ms: rec.stop * 1000, steps: 1, kind: 'walk', span, t0: 0, rec: null, wall: rec.src };
  const near = span && span[0][0] === 'I' ? Number(span[0].slice(1)) : null;
  leg.pose = (l) => {
    const t = l * rec.stop, m = rec.sample(t) || { ...rec.end, ry: 0 }, run = !m.clip || m.clip === RUN_CLIP;
    return { x: m.x + o0.x + (o1.x - o0.x) * l, y: m.y + o0.y + (o1.y - o0.y) * l, z: m.z + o0.z + (o1.z - o0.z) * l,
      fx: { yaw: m.ry * Math.PI / 180, snapYaw: true, clip: run ? RUN_CLIP : m.clip, clipF: run ? ((leg.t0 + l * leg.ms) / 1000) * 60 : m.clipF, near } };
  };
  return leg;
}

export class ChallengeFX {
  constructor(scene) {
    this.s = scene; this.T = scene.T; this.W = islandWorld(); this.sp = challengeSpecs(this.W);
    this.active = null; this.vine = null; this.swinging = false; this.pending = null; this.broken = {};
    this.ropeTheta = 0; this.debris = []; this.shot = null; this.chase = null; this.o = null; this.walkTo = null; this.hidden = new Map();
    this.root = new this.T.Group(); scene.scene3d.add(this.root);
    // things that do not need the map's models
    const T = this.T;
    this.fire = new T.Mesh(new T.SphereGeometry(1.1, 12, 8), new T.MeshBasicMaterial({ color: 0xff8a2a })); this.fire.visible = false; this.root.add(this.fire);
    this.glints = []; this.rigs = {};
    this.chips = [];
    for (let i = 0; i < 26; i++) { const m = new T.Mesh(new T.BoxGeometry(0.7, 0.5, 0.6), new T.MeshLambertMaterial({ color: i % 2 ? 0x9a948a : 0xb9b2a6 })); m.visible = false; this.root.add(m); this.chips.push(m); }
  }

  /** The map has loaded: build the set pieces from its prop models. */
  attach(board) {
    const T = this.T, sp = this.sp, make = (name) => {
      const h = new T.Group(), tpl = board.props.get(name);
      if (tpl) h.add(tpl.clone(true));
      h.scale.setScalar(board.scale); this.root.add(h); return h;
    };
    const o = this.o = {};
    o.rope = make('m001_20'); o.rope.position.set(sp.swing.pivot.x, sp.swing.pivot.y, sp.swing.pivot.z);
    o.ropeAxis = new T.Vector3(-sp.swing.u.z, 0, sp.swing.u.x);
    // the dragon wall: m001_35l is the dragon at rest. When it shoots, its head is swapped for the full model (m001_35), rigged
    // with the game's own skeleton and shooting animation: the head rears back, the jaws open, the ball in its mouth rises
    // and is spat. The wall is always m001_35l's: it never moves.
    o.guard = make('m001_35l'); o.guard.position.set(sp.wall.at.x, sp.wall.at.y, sp.wall.at.z); o.guard.rotation.y = sp.wall.yaw;
    o.guardFire = make('m001_35'); o.guardFire.position.copy(o.guard.position); o.guardFire.rotation.y = sp.wall.yaw; o.guardFire.visible = false;
    restorePristine(o.guardFire); restorePristine(this.s.gate); // (a smash cut short on another board left them in pieces)
    o.guardHead = []; o.guard.traverse((m) => { if (m.isMesh && /^mr001m067/.test((Array.isArray(m.material) ? m.material[0] : m.material)?.name || '')) o.guardHead.push(m); });
    try { o.dragon = rigDragon(o.guardFire, DRAGON); } catch (e) { o.dragon = null; }
    if (o.dragon) o.dragon.pose(0);
    // the spike ball: the map's own, re-centred so it can roll; its loose copies along the old course are hidden
    o.ball = this.mapBall(board);
    if (o.ball) for (const m of o.ball.parts) restorePristine(m);
    // the spike ball statue: a monster head that holds the ball in its open mouth, sitting on a stone block. Both are part
    // of the map (m001_50), but the converted map left the head at the middle of the island, under the ground.
    o.statue = this.spikeHead(board);
    o.jaws = null;
    if (o.statue) { try { o.jaws = o.statue.userData.jaws ||= rigSpikeHead(o.statue, SPIKE_HEAD); } catch (e) { o.jaws = null; } }
    if (o.jaws) o.jaws.rest();
    o.plate = []; board.island.traverse((m) => { if (m.isMesh && /^mr001m0(67|68|86_[2-5])$/.test(m.material && m.material.name || '') && m.parent && /m001_51/.test(m.parent.name + m.name)) o.plate.push(m); });
    o.block = board.island.getObjectByName(sp.volcano.block); o.S = board.scale;
    o.numbers = this.numberPanels(board); this.showSpikeNumber(this.spikeNumber ?? SPIKE_START);
    // the UFO (m001_82, without its painted-on shadow) and its striped tractor beam (m001_83, 450 tall)
    o.ufo = make('m001_82'); o.ufo.visible = false;
    o.ufo.traverse((m) => { if (m.isMesh && m.material && /^mr001m032/.test(m.material.name || '')) m.visible = false; });
    o.beam = make('m001_83'); o.beam.visible = false;
    o.floaters = sp.crates.lanes.map((lane, li) => lane.spots.map((p, k) => {
      const m = make(li === 0 ? (k % 2 ? 'm001_27' : 'm001_26') : (k % 2 ? 'm001_29' : 'm001_28'));
      m.position.set(p.x, p.y + 0.45, p.z); m.rotation.y = lane.yaw; m.userData.bob = { y: p.y + 0.45, rise: 1, h: 0, vh: 0, rx: 0, vx: 0, rz: 0, vz: 0, water: [0, 1, 2, 3].map(() => { const n = 30 + Math.floor(Math.random() * 60); return { n, f: Math.random() * n }; }) }; return m;
    }));
    // the map is loaded once and shared, so a statue smashed earlier (in a game, or the viewer's demo) is put back first
    if (o.statue) this.statueStanding();
    for (const m of o.plate) m.visible = true; if (o.blank) { o.blank.visible = false; o.blank.material.opacity = 0; }
    this.showSpikeNumber(this.spikeNumber ?? SPIKE_START); // (only the current number's panel)
    for (const k of Object.keys(this.broken)) this.setBroken(k);
  }

  /**
   * The number beside the spike statue (map node m001_51): what you need to roll. The map keeps four panels in the same
   * place, one each for 5, 4, 3 and 2 (materials mr001m086_5 .. _2); only the current one is shown. It stops at 2.
   */
  numberPanels(board) {
    const panels = {};
    board.island.traverse((m) => {
      const n = m.isMesh && m.material && /^mr001m086_([2-5])$/.exec(m.material.name || '');
      if (n && /m001_51/.test((m.parent && m.parent.name || '') + m.name)) panels[+n[1]] = m;
    });
    if (!panels[2]) return null;
    for (const m of Object.values(panels)) if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; }
    return panels;
  }

  /** Show the number n (2..5) beside the spike statue. */
  showSpikeNumber(n) {
    this.spikeNumber = n;
    const P = this.o && this.o.numbers;
    if (!P) return;
    for (const [k, m] of Object.entries(P)) {
      m.visible = +k === n && !(this.broken && this.broken.spike);
      m.material.transparent = false; m.material.opacity = 1; m.material.polygonOffset = false; m.renderOrder = 0;
    }
    this.numberBlank(this.broken && this.broken.spike ? 1 : 0);
  }

  /**
   * The number panel with no number on it (the statue is gone: the sign stays, blank). Made once from the panel's own
   * picture: the number and its glow are painted out with the panel's own dark ground. Returns null where there is no
   * canvas to paint on.
   */
  blankPanel() {
    const o = this.o, P = o && o.numbers;
    if (!P) return null;
    if (o.blank !== undefined) return o.blank;
    o.blank = null;
    const src = P[5] || Object.values(P)[0], img = src && src.material.map && src.material.map.image, T = this.T;
    if (!img || typeof document === 'undefined' || !T.CanvasTexture) return null;
    try {
      const w = img.width, h = img.height, c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, w, h), px = d.data;
      const at = (x, y) => (Math.floor(y) * w + Math.floor(x)) * 4, b = at(w * 0.2, h * 0.5), bg = [px[b], px[b + 1], px[b + 2]];
      for (let i = 0; i < px.length; i += 4) { // how much brighter and greener than the ground this pixel is: that much number
        const k = Math.min(1, Math.max(0, (px[i + 1] - bg[1] - 6) / 60));
        for (let j = 0; j < 3; j++) px[i + j] = px[i + j] + (bg[j] - px[i + j]) * k;
      }
      g.putImageData(d, 0, 0);
      const t = new T.CanvasTexture(c), sm = src.material.map; t.flipY = sm.flipY; t.colorSpace = sm.colorSpace; t.wrapS = sm.wrapS; t.wrapT = sm.wrapT;
      const mat = src.material.clone(); mat.map = t; mat.transparent = true; mat.opacity = 0; mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -2;
      const m = new T.Mesh(src.geometry, mat); m.name = 'spike_number_blank'; m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
      m.renderOrder = 2; m.visible = false; src.parent.add(m); o.blank = m;
    } catch (e) { o.blank = null; }
    return o.blank;
  }

  /** The blank panel over the number: 0 not there .. 1 all blank (the number under it is hidden then). */
  numberBlank(k) {
    const o = this.o, m = k > 0 ? this.blankPanel() : (o && o.blank);
    if (!m) { if (k >= 1 && o && o.numbers) for (const n of Object.values(o.numbers)) n.visible = false; return; }
    m.visible = k > 0; m.material.opacity = Math.min(1, k); m.material.transparent = k < 1;
    if (k >= 1 && o.numbers) for (const n of Object.values(o.numbers)) n.visible = false;
  }

  /**
   * After the spike ball has gone by: the camera cuts to the number beside the statue, a ripple runs out across the
   * panel from its middle and the next number down comes up behind the ring, then the camera cuts back.
   */
  countAnim(ev) {
    const o = this.o, P = o && o.numbers, from = ev.from, to = ev.to, s = this.s, T = this.T;
    const a = { t: 0, dur: ev.dur };
    if (!P || !P[from] || !P[to]) { a.end = () => this.showSpikeNumber(to); return a; }
    // where to look from: square in front of the panel, on the path's side
    const m = P[from]; m.updateWorldMatrix(true, false);
    const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new T.Vector3()).applyMatrix4(m.matrixWorld);
    const pos = g.attributes.position, v = (i) => new T.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld);
    const nrm = new T.Vector3().subVectors(v(1), v(0)).cross(new T.Vector3().subVectors(v(2), v(0))); nrm.y = 0; nrm.normalize();
    const stand = this.sp.pit.stand; if ((stand.x - c.x) * nrm.x + (stand.z - c.z) * nrm.z < 0) nrm.negate();
    const view = { x: c.x + nrm.x * 6.5, y: c.y + 0.9, z: c.z + nrm.z * 6.5, tx: c.x, ty: c.y, tz: c.z };
    const ripple = this.rippleFor(P[from], P[to]);
    const R0 = 0.12, R1 = 0.82; // the part of the whole the ripple takes
    a.fast = true;
    a.step = (u) => {
      if (this.chase && (a.waited = (a.waited || 0) + 1) < 400) { a.t = 0; this.countWaiting = true; return; } // the ball goes over the edge and into the pit first
      this.countWaiting = false;
      if (!a.cut) { a.cut = true; this.counting = true; s.camHold = view; s.snapCamera = true; } // a cut, not a pan
      else s.camHold = view;
      const k = clamp01((u - R0) / (R1 - R0));
      if (ripple) { ripple.set(k); P[from].visible = false; P[to].visible = false; }
      else { const A = P[from], B = P[to]; A.visible = k < 0.5; B.visible = k >= 0.5; }
    };
    a.end = () => { if (ripple) ripple.dispose(); this.counting = false; s.camHold = null; s.snapCamera = true; this.showSpikeNumber(to); }; // and cut back
    return a;
  }

  /**
   * The ripple: a finely divided copy of the round number panel (the map's own is a fan of 32 triangles, too coarse to
   * bend) laid just in front of it. A ring of waves runs out from the middle; the surface rises and falls along the
   * panel's facing, the picture is bent by the slope and shaded by it, and inside the ring the new number shows.
   */
  rippleFor(A, B) {
    const T = this.T, g = A.geometry, pos = g.attributes.position, uv = g.attributes.uv;
    if (!pos || !uv || !A.material.map || !B.material.map || !T.ShaderMaterial) return null;
    // the panel's own frame, from its UVs: the middle (0.5,0.5), and the points at u=1 and v=1
    const near = (tu, tv) => { let best = 0, bd = Infinity; for (let i = 0; i < uv.count; i++) { const d = (uv.getX(i) - tu) ** 2 + (uv.getY(i) - tv) ** 2; if (d < bd) { bd = d; best = i; } } return new T.Vector3(pos.getX(best), pos.getY(best), pos.getZ(best)); };
    const C = near(0.5, 0.5), U = near(1, 0.5).sub(C), V = near(0.5, 1).sub(C), N = new T.Vector3().crossVectors(U, V).normalize();
    // which way is out: towards where players stand
    A.updateWorldMatrix(true, false);
    const wc = C.clone().applyMatrix4(A.matrixWorld), wn = C.clone().add(N).applyMatrix4(A.matrixWorld).sub(wc), st = this.sp.pit.stand;
    if ((st.x - wc.x) * wn.x + (st.z - wc.z) * wn.z < 0) N.negate();
    const n = 64, verts = [], uvs = [], idx = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const fu = i / n, fv = j / n, p = C.clone().addScaledVector(U, (fu - 0.5) * 2).addScaledVector(V, (fv - 0.5) * 2).addScaledVector(N, 0.6);
      verts.push(p.x, p.y, p.z); uvs.push(fu, fv);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * (n + 1) + i; idx.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); geo.setIndex(idx);
    const amp = U.length() * 0.09; // in the map's units: about a tenth of the panel's radius
    const mat = new T.ShaderMaterial({
      uniforms: { mapA: { value: A.material.map }, mapB: { value: B.material.map }, colA: { value: A.material.color ? A.material.color.clone() : new T.Color(1, 1, 1) },
        k: { value: 0 }, amp: { value: amp }, nrm: { value: N } },
      vertexShader: `
        uniform float k; uniform float amp; uniform vec3 nrm;
        varying vec2 vUv; varying float vSlope; varying float vR; varying vec2 vDir;
        float wave(float r) { // a ring of a few crests travelling out, dying away as it goes
          float R = k * 1.35, d = r - R, env = exp(-d * d * 22.0) * (1.0 - k) * (1.0 - k * 0.4);
          return sin(d * 34.0) * env;
        }
        void main() {
          vUv = uv; vec2 q = uv - 0.5; float r = length(q) * 2.0; vR = r; vDir = r > 0.0001 ? normalize(q) : vec2(0.0);
          float h = wave(r); vSlope = (wave(r + 0.01) - wave(r - 0.01)) / 0.02;
          vec3 p = position + nrm * h * amp * smoothstep(1.02, 0.85, r);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D mapA; uniform sampler2D mapB; uniform vec3 colA; uniform float k;
        varying vec2 vUv; varying float vSlope; varying float vR; varying vec2 vDir;
        void main() {
          if (vR > 1.0) discard;
          vec2 bent = vUv - vDir * vSlope * 0.012;            // the picture bends with the surface
          float inside = 1.0 - smoothstep(k * 1.35 - 0.12, k * 1.35 + 0.02, vR);
          vec4 c = mix(texture2D(mapA, bent), texture2D(mapB, bent), inside);
          float shade = clamp(1.0 + vSlope * 0.06, 0.6, 1.5);   // lit on the slopes facing up, dark on the others
          float glint = pow(max(0.0, vSlope * 0.05), 3.0) * 0.6;
          gl_FragColor = vec4(c.rgb * colA * shade + glint, 1.0);
          #include <colorspace_fragment>
        }`,
      side: T.DoubleSide,
    });
    const mesh = new T.Mesh(geo, mat); mesh.name = 'spike_number_ripple'; mesh.frustumCulled = false;
    mesh.position.copy(A.position); mesh.quaternion.copy(A.quaternion); mesh.scale.copy(A.scale); A.parent.add(mesh);
    return { mesh, set: (k) => { mat.uniforms.k.value = k; }, dispose: () => { mesh.parent && mesh.parent.remove(mesh); geo.dispose(); mat.dispose(); } };
  }

  /**
   * The spike statue's head. In the map it is part of the same mesh as the block it sits on, but it was left at the map's
   * centre: split it off and put it on its block (centre x -1375, z 0, top 175 above 2050), mouth toward the path, where
   * (the game's own animation, m001_50_1, carries it there the same way: tools/extract_spike_head.py),
   * it closes round the floating spike ball.
   */
  spikeHead(board) {
    const T = this.T; let src = null;
    board.island.traverse((m) => {
      if (src || !m.isMesh || !m.material || m.material.name !== 'mr001m067') return;
      let p = m; while (p && !/m001_50/.test(p.name || '')) p = p.parent;
      if (p) src = m;
    });
    if (!src) return null;
    if (src.userData.spikeHead) return src.userData.spikeHead;
    const g = src.geometry, pos = g.attributes.position, idx = g.index, n = (idx ? idx.count : pos.count) / 3;
    const vi = (t, v) => (idx ? idx.getX(t * 3 + v) : t * 3 + v), head = [], rest = [];
    for (let t = 0; t < n; t++) { const cx = (pos.getX(vi(t, 0)) + pos.getX(vi(t, 1)) + pos.getX(vi(t, 2))) / 3; (Math.abs(cx) < 600 ? head : rest).push(t); }
    if (!head.length) return null;
    const pick = (tris) => {
      const out = new T.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) {
        const sz = a.itemSize, arr = new Float32Array(tris.length * 3 * sz), get = ['getX', 'getY', 'getZ', 'getW'];
        tris.forEach((t, i) => { for (let v = 0; v < 3; v++) { const j = vi(t, v); for (let c = 0; c < sz; c++) arr[(i * 3 + v) * sz + c] = a[get[c]](j); } });
        out.setAttribute(k, new T.BufferAttribute(arr, sz));
      }
      out.computeBoundingSphere();
      return out;
    };
    const mesh = new T.Mesh(pick(head), src.material);
    src.geometry = pick(rest);
    mesh.position.set(-1375, 2050, 0); mesh.rotation.y = -Math.PI / 2; // in the map's own units, like the mesh it came from
    mesh.name = 'spike_head';
    src.add(mesh);
    src.userData.spikeHead = mesh;
    return mesh;
  }

  /**
   * The spike ball floating by the statue is part of the island model. Re-centre it so it can roll, and hide the loose
   * copies of it that the converted map scatters along the ball's old course.
   */
  mapBall(board) {
    const S = board.scale, parts = [], home = this.sp.pit.from;
    board.island.traverse((m) => {
      if (!m.isMesh || !m.material) return;
      const n = m.material.name || '';
      if (n === 'mr001m016' || n === 'mr001m016_2') m.visible = false;
      if (n === 'mr001m016_21' || n === 'mr001m016_22') parts.push(m);
    });
    for (const m of parts) { if (m.userData.recentred) continue; m.userData.recentred = true; m.geometry = m.geometry.clone(); m.geometry.translate(-home.x / S, -home.y / S, -home.z / S); m.frustumCulled = false; }
    // it rolls the way it goes: each move turns it about the level axis across its path, by the distance over its radius
    const T = this.T, R = this.sp.pit.R, turn = new T.Quaternion(), axis = new T.Vector3();
    const ball = {
      parts, home, at: { ...home }, spinX: 0, quat: new T.Quaternion(),
      set(p, roll = true) {
        const dx = p.x - this.at.x, dz = p.z - this.at.z, d = Math.hypot(dx, dz);
        if (roll && d > 1e-6) { axis.set(dz / d, 0, -dx / d); turn.setFromAxisAngle(axis, d / R); this.quat.premultiply(turn); }
        this.at = { ...p };
        for (const m of parts) { m.position.set(p.x / S, p.y / S, p.z / S); m.quaternion.copy(this.quat); }
      },
      spin(a) { this.spinX = a; }, // (kept for old callers: the ball now turns by itself as it moves)
      show(v) { for (const m of parts) m.visible = v; },
      get visible() { return parts.length ? parts[0].visible : false; },
      goHome() { this.quat.identity(); this.set(home, false); this.show(false); }, // nothing sits in the statue's mouth between chases
    };
    ball.goHome();
    return ball;
  }

  reset() { this.pending = null; }

  // ------------------------------------------------------------------ camera
  /** A fixed camera spot that really sees `t`: tries both sides and a few distances and heights, staying clear of the ground. */
  clearCam(base, side, dists, ups, t) {
    let best = null;
    for (const sg of [1, -1]) for (const d of dists) for (const up of ups) {
      const a = { x: base.x + side.x * sg * d, y: base.y + up, z: base.z + side.z * sg * d };
      a.y = Math.max(a.y, terrainHeight(a.x, a.z) + 3);
      let worst = 0;
      for (let k = 1; k <= 8; k++) { const f = k / 10, y = a.y + (t.y - a.y) * f; worst = Math.max(worst, terrainHeight(a.x + (t.x - a.x) * f, a.z + (t.z - a.z) * f) + 0.8 - y); }
      const score = worst + d * 0.02 + up * 0.03;
      if (!best || score < best.score) best = { a, score };
    }
    return { x: best.a.x, y: best.a.y, z: best.a.z, tx: t.x, ty: t.y, tz: t.z };
  }

  holdFor(kind) {
    const sp = this.sp;
    if (kind === 'vine') { const v = sp.swing, t = v.tip(0), side = { x: -v.u.z, z: v.u.x }; return this.clearCam({ x: t.x, y: v.near.y, z: t.z }, side, [24, 30, 36], [7, 12, 18], { x: t.x, y: v.near.y + 1, z: t.z }); }
    if (kind === 'dragon') { const w = sp.wall, m = lerp3(w.stand, w.at, 0.5), d = flat(w.stand, w.at) || 1, side = { x: -(w.at.z - w.stand.z) / d, z: (w.at.x - w.stand.x) / d };
      return this.clearCam({ x: m.x - (w.at.x - w.stand.x) / d * 6, y: m.y, z: m.z - (w.at.z - w.stand.z) / d * 6 }, side, [11, 15, 20], [6, 9, 13], { x: m.x, y: m.y + 2.2, z: m.z }); }
    if (kind === 'crates') { const c = sp.crates, a = lerp3(c.lanes[0].a, c.lanes[1].a, 0.5), b = lerp3(c.lanes[0].b, c.lanes[1].b, 0.5), m = lerp3(a, b, 0.5), d = flat(a, b) || 1;
      return this.clearCam({ x: m.x, y: c.water, z: m.z }, { x: (a.x - b.x) / d, z: (a.z - b.z) / d }, [20, 25, 30], [11, 15, 20], { x: m.x, y: c.water + 1, z: m.z }); }
    if (kind === 'final') { const f = this.finalStar(), g = this.gateAt(); if (!f || !g) return null; const m = lerp3(f, g, 0.5), d = flat(f, g) || 1, side = { x: -(g.z - f.z) / d, z: (g.x - f.x) / d };
      return this.clearCam({ x: m.x - (g.x - f.x) / d * 6, y: m.y, z: m.z - (g.z - f.z) / d * 6 }, side, [11, 15, 20], [5, 8, 12], { x: m.x, y: f.y + 2.2, z: m.z }); }
    if (kind === 'spike') { const p = sp.pit, d = flat(p.stand, p.from) || 1, back = { x: (p.stand.x - p.from.x) / d, z: (p.stand.z - p.from.z) / d };
      return this.clearCam(p.stand, back, [10, 14], [7, 10, 14], { x: (p.stand.x + p.mid.x) / 2, y: p.stand.y + 2.5, z: (p.stand.z + p.mid.z) / 2 }); }
    return null;
  }

  /** A challenge roll or choice is starting: the pawn takes its place and the camera stays put. */
  begin(slot) {
    const pawn = this.s.pawns[slot];
    if (pawn && (pawn.track !== 'island' || pawn.across)) pawn.rollClip = 'puzzled'; // (the turn pose, in the volcano or just past a challenge)
    if (!pawn || pawn.track !== 'island' || pawn.across) return; // (someone already past a challenge, on the spot after it, just rolls)
    const kind = ISLAND[pawn.idx].type;
    // while the die spins: eager at the dragon wall and the summit gate (pm011_09); everywhere else the real game's
    // turn pose, pm011_07 (the spike ball too)
    pawn.rollClip = (kind === 'dragon' || kind === 'final') && !this.broken[kind] ? 'eager' : kind === 'volcanoOrNot' ? 'pm001_18' : 'puzzled'; // (at the volcano: still the nervous wait)
    if (!['vine', 'dragon', 'crates', 'spike', 'final'].includes(kind) || this.broken[kind]) return;
    if (this.active && this.active.slot === slot && this.active.kind === kind) return;
    this.active = { slot, kind };
    const hold = this.holdFor(kind);
    if (hold) this.s.camHold = hold;
    if (kind === 'vine') this.vine = { slot, t: 0, from: { x: pawn.x, y: pawn.y, z: pawn.z } }; // leap onto the vine and swing while the die rolls
    if (kind === 'dragon') this.walkTo = { slot, to: this.sp.wall.stand };
    if (kind === 'crates') { this.restoreCrates(); this.walkTo = { slot, to: this.sp.crates.stand }; } // every player gets a full set
    if (kind === 'spike') this.walkTo = { slot, to: this.sp.pit.stand };
  }

  release() {
    this.active = null; this.walkTo = null; // (a spike ball still rolling keeps rolling)
    if (this.s.camHold && !this.s.runHold && !(this.chase && this.chase.cam)) { this.s.camHold = null; this.s.snapCamera = true; } // (the camera on a rolling spike ball stays)
  }

  // ------------------------------------------------------------------ broken for good
  setBroken(kind) {
    this.broken[kind] = true;
    if (this.o && kind === 'dragon') { this.o.guard.visible = false; this.o.guardFire.visible = false; }
    if (this.o && kind === 'spike') { if (this.o.ball) this.o.ball.show(false); if (this.o.statue) { this.o.statue.visible = false; this.statueRubble(1); } /* a broken stump and rubble stay */ /* the sign stays, blank */ this.numberBlank(1); if (this.o.jaws) this.o.jaws.rest(); } // the statue is broken for good
  }

  /** Everything smashed stands again (the viewer, between its demos). */
  unbreak() {
    this.broken = {}; this.pendingChase = null;
    for (const r of Object.values(this.rigs)) if (r) r.rest();
    const o = this.o; if (!o) return;
    o.guard.visible = true; o.guardFire.visible = false; for (const m of o.guardHead) m.visible = true;
    if (o.statue) { this.statueStanding(); o.statue.visible = true; }
    if (o.ball) o.ball.goHome();
    this.showSpikeNumber(this.spikeNumber ?? SPIKE_START);
    if (this.s.gate) this.s.gate.visible = true;
    for (const m of this.s.rays || []) m.visible = false;
  }

  burst(at, n = 26) {
    return; // (our own grey chips: the real game has none of them, so they are gone; the disc's break pieces and effects play instead)
    // eslint-disable-next-line no-unreachable
    for (let i = 0; i < Math.min(n, this.chips.length); i++) {
      const m = this.chips[i], r = ((i * 37) % 11) / 11, a = i * 2.4;
      m.visible = true; m.position.set(at.x + Math.cos(a) * 1.2, at.y + 1 + r * 4, at.z + Math.sin(a) * 1.2); m.scale.set(1.4, 1.4, 1.4);
      this.debris.push({ m, vx: Math.cos(a) * (4 + r * 7), vy: 7 + r * 8, vz: Math.sin(a) * (4 + r * 7), spin: (r - 0.5) * 14, t: 0, floor: at.y + 0.3 });
    }
  }

  /** The roller hits the thing in the way three times and it goes to pieces. */
  brokenAnim(ev, pawn) { const a = this._brokenAnim(ev, pawn); if (a && !a.ev) a.ev = { t: 'broken', slot: pawn ? pawn.slot : 0, ...ev }; return a; } // (ev: for the sequence editor, director.js)
  _brokenAnim(ev, pawn) {
    const kind = ev.challenge, sp = this.sp, o = this.o;
    if (kind === 'spike') return ev.later ? this.spikeBreakAnim(ev, pawn) : this.statueSmash(ev, pawn);
    if ((kind === 'dragon' || kind === 'final') && this.breakRig(kind === 'dragon' ? 'dragon' : 'gate')) return this.smashAnim(kind, ev, pawn);
    const target = sp.wall.at, obj = o ? o.guard : null;
    const from = { x: pawn.x, y: pawn.y, z: pawn.z }, d = flat(from, target) || 1, ux = (target.x - from.x) / d, uz = (target.z - from.z) / d;
    const reach = { x: target.x - ux * 3.8, y: from.y, z: target.z - uz * 3.8 }, yaw = Math.atan2(ux, uz);
    const base = obj ? { x: obj.position.x, y: obj.position.y, z: obj.position.z } : null;
    this.walkTo = null;
    let shattered = false;
    const a = { t: 0, dur: ev.dur };
    a.step = (u) => {
      if (u < 0.2) { const p = lerp3(from, reach, ease(u / 0.2)); pawn.x = p.x; pawn.y = p.y; pawn.z = p.z; pawn.fx = null; } // run up to it
      else if (u < 0.62) { // three hits: lunge, the wall shakes
        const k = (u - 0.2) / 0.42 * 3, f = k - Math.floor(k), lunge = Math.sin(Math.min(1, f * 1.6) * Math.PI);
        pawn.x = reach.x + ux * lunge * 1.3; pawn.z = reach.z + uz * lunge * 1.3; pawn.y = reach.y + lunge * 0.5;
        pawn.fx = { x: pawn.x, y: pawn.y, z: pawn.z, yaw, arms: [-1.6 - lunge * 1.2, -1.6 - lunge * 1.2], tilt: lunge * 0.25, clip: Math.floor(k) % 2 ? 'pm301_05' : 'pm301_03', clipF: f * 24 }; // (the real game's punch and kick)
        const sh = f > 0.3 && f < 0.75 ? Math.sin(f * 60) * 0.35 : 0;
        if (obj && base) obj.position.set(base.x + sh, base.y, base.z + sh * 0.6);
      } else {
        if (!shattered) { shattered = true; pawn.fx = null; pawn.x = reach.x; pawn.y = reach.y; pawn.z = reach.z; this.burst(target); }
        if (obj) { const k = clamp01((u - 0.62) / 0.2); obj.position.y = (base ? base.y : target.y) - k * 2; obj.rotation.x = -k * 1.2; if (k >= 1) obj.visible = false; }
      }
      this.s.place(pawn);
    };
    a.end = () => { pawn.fx = null; if (obj) { obj.visible = false; obj.rotation.x = 0; if (base) obj.position.set(base.x, base.y, base.z); } this.setBroken(kind); this.release(); };
    return a;
  }

  // ------------------------------------------------------------------ the game's own smashing (breakRig.js)
  /** Where the final challenge is faced (the last star) and the summit gate. */
  finalStar() { const P = this.s.pos && this.s.pos.island, i = ISLAND.findIndex((n) => n.type === 'final'); return P && P[i] ? { x: P[i].x, y: P[i].y + 0.05, z: P[i].z } : null; }
  gateAt() { const g = this.s.gate; return g ? { x: g.position.x, y: g.position.y, z: g.position.z } : null; }

  /** The meshes of a model to smash: the dragon (the whole of m001_35, head and wall), the summit gate, the spike ball. */
  breakMeshes(kind) {
    const out = [], o = this.o;
    const obj = kind === 'dragon' ? o && o.guardFire : kind === 'gate' ? this.s.gate : null;
    if (kind === 'ball') return o && o.ball ? o.ball.parts : [];
    if (obj) obj.traverse((m) => { if (m.isMesh && m.geometry && m.geometry.attributes && m.geometry.attributes.position) out.push(m); });
    return out;
  }

  /** The game's hit and break animations on a model (made once): { pose, rest, hook } or null when the meshes do not match. */
  breakRig(kind) {
    if (kind in this.rigs) return this.rigs[kind];
    let rig = null;
    try {
      const meshes = this.breakMeshes(kind), B = BREAKS[kind];
      if (meshes.length && B) {
        if (kind === 'dragon' && this.o.dragon) this.o.dragon.pose(0); // (the shooting rig shares the head's vertices: at rest)
        const S = this.o.S || 1, h = this.sp.pit.from, off = kind === 'ball' ? [h.x / S, h.y / S, h.z / S] : [0, 0, 0];
        rig = rigBreak(meshes, B, { off, split: kind !== 'dragon' }); // (the dragon's head is also the fireball rig's: it keeps its geometry)
        rig.meshes = meshes;
        if (rig.matched < rig.total * 0.5) rig = null; // (not the model we think it is: keep the old way)
      }
    } catch (e) { rig = null; }
    return (this.rigs[kind] = rig);
  }

  /** A hit spot of a rigged model, in the scene (null without it). */
  hookAt(kind, name) {
    const rig = this.rigs[kind], h = rig && rig.hook(name), m = rig && rig.meshes[0];
    if (!h || !m || !this.T.Vector3) return null;
    m.updateWorldMatrix(true, false);
    const v = m.localToWorld(new this.T.Vector3(h.x, h.y, h.z)); return { x: v.x, y: v.y, z: v.z };
  }

  /**
   * The hit glint: a spiky burst with a soft glow and a ring of streaks (the board's effect e001_00_5, its own pictures),
   * in the player's colour, flaring up and fading in a third of a second.
   */
  glint(at, color = '#3f7fe8', size = 1) {
    const T = this.T;
    if (!T.Sprite || !T.SpriteMaterial || !T.TextureLoader) return;
    if (!this.glintTex) { const L = new T.TextureLoader(); this.glintTex = { star: L.load(GLINT_STAR), glow: L.load(GLINT_GLOW), ring: L.load(GLINT_RING), streak: L.load(GLINT_STREAK) }; }
    const c = new T.Color(color), light = c.clone().lerp(new T.Color(0xffffff), 0.2);
    const make = (tex, col, s0, s1, life, spin) => {
      const m = new T.Sprite(new T.SpriteMaterial({ map: tex, color: col, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      m.position.set(at.x, at.y, at.z); m.renderOrder = 5; this.root.add(m);
      return { m, s0: s0 * size, s1: s1 * size, life, spin };
    };
    const g = { t: 0, parts: [make(this.glintTex.glow, c, 2.4, 4.2, 0.42, 0), make(this.glintTex.ring, c, 1.6, 4.6, 0.36, 0.6), make(this.glintTex.streak, c, 1.2, 3.6, 0.3, -0.9), make(this.glintTex.star, light, 0.6, 2.4, 0.3, 0.35), make(this.glintTex.glow, new T.Color(0xffffff), 0.5, 1.1, 0.22, 0)] }; // (a small white-hot middle)
    this.glints.push(g);
  }

  updateGlints(dt) {
    for (const g of this.glints) {
      g.t += dt;
      for (const p of g.parts) {
        const k = clamp01(g.t / p.life), grow = 1 - (1 - Math.min(1, k * 2.5)) ** 3; // flares up fast, then fades
        p.m.scale.setScalar(p.s0 + (p.s1 - p.s0) * grow);
        p.m.material.opacity = k < 0.25 ? 1 : 1 - (k - 0.25) / 0.75;
        p.m.material.rotation = p.spin * g.t;
        p.m.visible = k < 1;
      }
    }
    const over = (g) => g.parts.every((p) => g.t >= p.life);
    for (const g of this.glints) if (over(g)) for (const p of g.parts) { this.root.remove(p.m); p.m.material.dispose(); }
    this.glints = this.glints.filter((g) => !over(g));
  }

  /**
   * The camera after a smash, on the way on: from behind the star, low, looking along the path past the gap where the
   * wall stood (the dragon wall), or into the opening the gate leaves (the summit). The player turns to face it.
   */
  smashCam(kind) {
    const f = kind === 'dragon' ? this.sp.wall.stand : this.finalStar(), g = kind === 'dragon' ? this.sp.wall.at : this.gateAt();
    if (!f || !g) return null;
    const d = flat(f, g) || 1, ux = (g.x - f.x) / d, uz = (g.z - f.z) / d;
    const back = kind === 'dragon' ? 7.5 : 7, up = kind === 'dragon' ? 3.4 : 3.2;
    const cam = { x: f.x - ux * back, y: f.y + up, z: f.z - uz * back };
    cam.y = Math.max(cam.y, terrainHeight(cam.x, cam.z) + 2.2);
    return { ...cam, tx: f.x + ux * 3.5, ty: f.y + (kind === 'dragon' ? 1.2 : 1.8), tz: f.z + uz * 3.5 };
  }

  /** The dragon wall's fireball knocked them back: from the wall's side of them, low, looking back down the path at them. */
  knockCam(B) {
    const w = this.sp.wall, d = flat(w.stand, w.at) || 1, ux = (w.at.x - w.stand.x) / d, uz = (w.at.z - w.stand.z) / d;
    const cam = { x: B.x + ux * 6.5, y: B.y + 3.1, z: B.z + uz * 6.5 };
    cam.y = Math.max(cam.y, terrainHeight(cam.x, cam.z) + 2.2);
    return { ...cam, tx: B.x - ux * 2.5, ty: B.y + 0.6, tz: B.z - uz * 2.5 };
  }

  /**
   * Smashing the dragon wall (4 punches) or the summit gate (6 kicks), as in Wii Party. The player stays on the star
   * and punches (pm301_03) or kicks (pm301_05) at the air; each time the fist or foot is out (frame 4), a glint in their
   * colour bursts on one of the wall's hit spots and the wall jolts (the game's own animation). The last blow blows it to
   * pieces (the game's break animation) while the player goes into the stance (pm301_01, dragon) or stands watching (gate).
   * Then the camera cuts to the way on; they turn to it, stand a moment (dragon) and cheer (pm001_06).
   */
  smashAnim(kind, ev, pawn) {
    // as the real game plays it (realTimings.js SMASH_REAL, from the trace): its blows (kicks and punches) at their real
    // times, the wall or gate jolting at each, breaking at its real time while they hold the stance, the cut to the way
    // on, and (the dragon) a fist pump with a smile
    const dragon = kind === 'dragon', rigName = dragon ? 'dragon' : 'gate', rig = this.breakRig(rigName), S = SMASH, o = this.o, R = SMASH_REAL[kind];
    const obj = dragon ? o && o.guardFire : this.s.gate, target = dragon ? this.sp.wall.at : this.gateAt();
    const here = { x: pawn.x, y: pawn.y, z: pawn.z }, yaw = Math.atan2(target.x - here.x, target.z - here.z);
    const hooks = dragon ? ['hit1', 'hit2', 'hit3', 'hit4'] : ['hit1', 'hit2', 'hit3', 'hit4', 'hit5', 'break'];
    const impacts = R.blows.map(([at]) => at + S.impact / 60);
    const color = (PLAYER_COLORS[pawn.slot] || PLAYER_COLORS[0]).hex;
    this.walkTo = null;
    if (dragon && o) { o.guard.visible = false; o.guardFire.visible = true; for (const m of o.guardHead) m.visible = false; } // the whole model, which has the pieces
    const a = { t: 0, dur: Math.max(ev.dur || 0, R.end * 1000), shown: 0, cut: false };
    const cam = this.smashCam(kind);
    a.step = (u) => {
      const t = u * a.dur / 1000;
      // the player
      pawn.faceYaw = a.cut && cam ? Math.atan2(cam.x - here.x, cam.z - here.z) : yaw; // (the scene turns each pawn to its heading)
      if (t < R.stance) { let k = 0; while (k + 1 < R.blows.length && t >= R.blows[k + 1][0]) k++; pawn.fx = { ...here, yaw, clip: R.blows[k][1], clipF: (t - R.blows[k][0]) * 60 }; }
      else if (t < R.idle) pawn.fx = { ...here, yaw, clip: 'pm301_01', clipF: (t - R.stance) * 60 };
      else if (t < R.cut || !dragon) pawn.fx = { ...here, yaw, clip: 'pm011_08' };
      if (t >= R.cut && !a.cut) { // the cut: the wall is gone, the player turns to the camera on the way on
        a.cut = true;
        if (cam) { this.s.camHold = cam; this.s.snapCamera = true; }
        this.s.closeUp = true; // (no number badges in the close-up, as in the game)
        if (obj) obj.visible = false; rig.rest();
        if (!dragon) this.s.openSummit && this.s.openSummit();
      }
      if (a.cut && dragon) {
        const face = cam ? Math.atan2(cam.x - here.x, cam.z - here.z) : yaw;
        pawn.fx = t < R.cheer || t >= R.rest ? { ...here, yaw: face, clip: 'pm011_08' } : { ...here, yaw: face, clip: 'pm001_06', clipF: (t - R.cheer) * 60, face: 1 };
      }
      // a glint on each blow
      while (a.shown < impacts.length && t >= impacts[a.shown]) {
        const h = this.hookAt(rigName, hooks[a.shown % hooks.length]);
        if (h) { const d = Math.hypot(here.x - h.x, here.z - h.z) || 1; this.glint({ x: h.x + (here.x - h.x) / d * 0.9, y: h.y, z: h.z + (here.z - h.z) / d * 0.9 }, color, dragon ? 1 : 1.15); }
        a.shown++;
      }
      // the wall: a jolt on each blow, then it breaks
      if (!a.cut) {
        if (t >= R.breakAt) rig.pose('break', (t - R.breakAt) * 60);
        else { let k = -1; impacts.forEach((x, i) => { if (t >= x) k = i; }); const since = k >= 0 ? (t - impacts[k]) * 60 : Infinity; if (since < S.jolt) rig.pose('hit', since); else rig.rest(); }
      }
      this.s.place(pawn);
    };
    a.end = () => { pawn.fx = null; rig.rest(); if (obj) obj.visible = false; this.s.closeUp = false; this.setBroken(kind); this.release(); };
    return a;
  }

  /** The final challenge missed: the same shot as the opened gate's, but shut; the player turns to the camera, let down (pm001_07). */
  finalFailAnim(ev, pawn) {
    const cam = this.smashCam('final'), S = SMASH, here = { x: pawn.x, y: pawn.y, z: pawn.z };
    const total = S.beat + S.letdown + S.beat, a = { t: 0, dur: ev.dur };
    const face = cam ? Math.atan2(cam.x - here.x, cam.z - here.z) : pawn.yaw;
    a.step = (u) => {
      const f = u * total;
      if (cam && !a.cut) { a.cut = true; this.s.camHold = cam; this.s.snapCamera = true; this.s.closeUp = true; }
      pawn.faceYaw = face; pawn.fx = f < S.beat ? { ...here, yaw: face, clip: 'pm011_08' } : { ...here, yaw: face, clip: 'letdown', clipF: f - S.beat };
      this.s.place(pawn);
    };
    a.end = () => { pawn.fx = null; this.s.closeUp = false; this.release(); };
    return a;
  }

  /** The spike ball's whole stretch, from out beside it, a little above: everyone on it in one shot. */
  stretchCam() {
    const r = this.chaseRoute(), pts = [];
    for (let k = 0; k <= 8; k++) pts.push(r.at(r.sLast * k / 8));
    const mid = pts.reduce((m, p) => ({ x: m.x + p.x / pts.length, y: m.y + p.y / pts.length, z: m.z + p.z / pts.length }), { x: 0, y: 0, z: 0 });
    const a = pts[0], b = pts[pts.length - 1], len = flat(a, b) || 1, side = { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
    return this.clearCam({ x: mid.x, y: mid.y - this.sp.pit.R, z: mid.z }, side, [len * 0.75, len * 0.95, len * 1.15], [len * 0.3, len * 0.45, len * 0.6], { x: mid.x, y: mid.y - this.sp.pit.R + 1.2, z: mid.z });
  }

  /**
   * The spike ball is out: everyone on the stretch below the statue jumps (pm001_03) at the same time, in one shot of the
   * whole stretch. Then back to the ball's own shots, and they all run.
   */
  shockAnim(ev) { const a = this._shockAnim(ev); if (a && !a.ev) a.ev = { t: 'spikeShock', ...ev }; return a; }
  _shockAnim(ev) {
    const S = SMASH, total = S.beat + S.shock + S.beat, cam = this.stretchCam();
    const pawns = (ev.slots || [ev.slot]).map((k) => this.s.pawns[k]).filter(Boolean);
    const at = pawns.map((p) => ({ x: p.x, y: p.y, z: p.z, yaw: p.yaw }));
    const a = { t: 0, dur: ev.dur };
    a.step = (u) => {
      const f = u * total;
      if (!a.cut) { a.cut = true; if (cam) { this.s.camHold = cam; this.s.snapCamera = true; } }
      pawns.forEach((p, i) => { p.fx = f < S.beat ? { ...at[i], clip: 'pm011_08' } : { ...at[i], clip: 'shock', clipF: f - S.beat }; this.s.place(p); });
    };
    a.end = () => {
      for (const p of pawns) p.fx = null;
      const go = this.pendingChase; this.pendingChase = null; this.expectShock = false;
      if (go) { this.startChase(go.slot, go.shots); this.s.snapCamera = true; } // cut back to the ball's own shots, and they run
    };
    return a;
  }

  /**
   * The spike statue, passed: once that turn has played out, the camera cuts to the statue, everything rumbles, and the
   * ball in its mouth shatters (the game's own animation, m001_50_2) as the head bursts; the number on its sign fades away.
   */
  spikeBreakAnim(ev, pawn) {
    const S = SMASH, o = this.o, rig = this.breakRig('ball'), shots = this.spikeShots(pawn || {});
    const t0 = S.beat * 2, t1 = t0 + S.rumble, t2 = t1 + S.shatter, total = t2 + S.beat * 3;
    const P = this.statueParts(), box = P && P.box, c = box ? box.c : this.sp.pit.from;
    const plate = (o && o.plate) || [], Sc = (o && o.S) || 1, body = P && P.body;
    const bases = [body, ...plate].filter(Boolean).map((m) => ({ m, x: m.position.x, y: m.position.y, z: m.position.z }));
    const shake = (sh) => { for (const b of bases) b.m.position.set(b.x + sh / Sc, b.y, b.z + sh * 0.6 / Sc); };
    if (o && o.ball) { o.ball.goHome(); o.ball.show(true); } // the ball sits in its mouth
    if (o && o.jaws) o.jaws.rest();
    const a = { t: 0, dur: ev.dur };
    a.step = (u) => {
      const f = u * total;
      if (!a.cut) { a.cut = true; if (shots) { this.s.camHold = shots.A0; this.s.snapCamera = true; } } // (the wider of the statue's shots: the shards fly out at the camera)
      this.s.shake = f >= t0 && f < t1 + 10 ? 1 : 0; // the screen rumbles
      shake(f >= t0 && f < t1 ? Math.sin(f * 2.1) * 0.12 * clamp01((f - t0) / 20) : 0);
      if (f >= t1 && !a.burst) {
        a.burst = true;
        this.burst({ x: c.x, y: box ? box.min.y : c.y, z: c.z });
        if (P) P.head.visible = false;
      }
      if (f >= t1) {
        if (rig) rig.pose('explode', f - t1 + (a.from ??= rig.shownFrom('explode'))); else if (o && o.ball) o.ball.show(false); // (the ball, as its shards, stays whole until it bursts)
        this.statueRubble(clamp01((f - t1) / 24));
        this.numberBlank(clamp01((f - t1 - 10) / 30));
      }
    };
    a.end = () => { this.s.shake = 0; shake(0); if (rig) rig.rest(); this.setBroken('spike'); this.release(); this.s.camHold = null; this.s.snapCamera = true; };
    return a;
  }

  /** The spike statue as it stands: its stone block (with the head on it), and where it is in the scene. */
  statueParts() {
    const o = this.o, T = this.T;
    if (!o || !o.statue) return null;
    const body = o.statue.parent && o.statue.parent.isMesh ? o.statue.parent : o.statue; // the block the head sits on
    if (!body.userData.rest) body.userData.rest = { x: body.position.x, y: body.position.y, z: body.position.z, rx: body.rotation.x, rz: body.rotation.z };
    if (!body.userData.box && T && T.Box3) {
      const r = body.userData.rest, pos = body.position, rot = body.rotation, keep = { x: pos.x, y: pos.y, z: pos.z, rx: rot.x, rz: rot.z }, vis = o.statue.visible;
      pos.set(r.x, r.y, r.z); rot.x = r.rx; rot.z = r.rz; o.statue.visible = true; body.updateWorldMatrix(true, true); // (measured standing)
      const box = new T.Box3().setFromObject(body);
      const c = box.getCenter(new T.Vector3());
      body.userData.box = { min: { ...box.min }, max: { ...box.max }, c: { x: c.x, y: c.y, z: c.z } };
      pos.set(keep.x, keep.y, keep.z); rot.x = keep.rx; rot.z = keep.rz; o.statue.visible = vis;
    }
    return { body, head: o.statue, box: body.userData.box };
  }

  /**
   * The base left behind: the block sunk to a broken stump, a little askew, with chunks of it lying round about.
   * k: 0 standing .. 1 broken. The chunks use the statue's own stone and are placed the same way every time.
   */
  statueRubble(k) {
    const o = this.o, T = this.T, P = this.statueParts();
    if (!P) return;
    const { body, box } = P, r = body.userData.rest, SINK = 0.5; // (most of the block is below the cave floor: a little lower, askew, is a stump)
    let S = o.S || 1; // world units per unit of the block's own space
    if (body.parent && body.parent.getWorldScale && T && T.Vector3) { const ws = body.parent.getWorldScale(new T.Vector3()); if (ws.y > 0) S = ws.y; }
    body.visible = true;
    body.position.set(r.x, r.y - SINK * ease(k) / S, r.z); // (no tilting: the block's own origin is the middle of the map, far from it)
    if (!box || !T || !T.Mesh) return;
    if (!o.rubble) {
      const g = new T.Group(); g.name = 'spike_statue_rubble';
      const mat = Array.isArray(body.material) ? body.material[0] : body.material;
      const hx = (box.max.x - box.min.x) / 2, hz = (box.max.z - box.min.z) / 2;
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const face = this.sp.pit.popTo, fa = Math.atan2(face.z - box.c.z, face.x - box.c.x); // mostly out in front, where the cave floor is open
      for (let i = 0; i < 11; i++) {
        const a = fa + ((i + rnd() * 0.6) / 11 - 0.5) * Math.PI * 1.4, out = 1.08 + rnd() * 0.55, w = 0.7 + rnd() * 1.0;
        const m = new T.Mesh(new T.BoxGeometry(w, w * (0.5 + rnd() * 0.5), w * (0.6 + rnd() * 0.6)), mat);
        m.position.set(box.c.x + Math.cos(a) * hx * out, box.min.y + w * 0.22, box.c.z + Math.sin(a) * hz * out);
        m.rotation.set(rnd() * 0.8, rnd() * Math.PI, rnd() * 0.8);
        m.userData.size = 1; g.add(m);
      }
      this.root.add(g); o.rubble = g;
    }
    o.rubble.visible = k > 0;
    o.rubble.children.forEach((m, i) => { const s = clamp01(k * 1.6 - i * 0.04); m.scale.setScalar(Math.max(0.001, s)); });
  }

  /** Put the spike statue back up (a fresh map, or the viewer's reset). */
  statueStanding() {
    const o = this.o, P = this.statueParts();
    if (!P) return;
    const r = P.body.userData.rest; P.body.position.set(r.x, r.y, r.z); P.body.rotation.x = r.rx; P.body.rotation.z = r.rz; P.body.visible = true; P.head.visible = true;
    if (o.rubble) o.rubble.visible = false;
  }

  /**
   * Smashing the spike statue: the player runs up to its front, stopping clear of it, and hits it three times; it
   * shakes, the head bursts apart, the block sinks to a broken stump with rubble round it, and the number on the sign
   * beside it fades to blank (the sign stays).
   * The spike ball takes no part.
   */
  statueSmash(ev, pawn) {
    const o = this.o, sp = this.sp, P = this.statueParts();
    if (o && o.ball) o.ball.show(false);
    if (o && o.jaws) o.jaws.rest();
    const box = P && P.box, c = box ? box.c : lerp3(sp.pit.stand, sp.pit.mid, 0.7);
    const from = { x: pawn.x, y: pawn.y, z: pawn.z };
    // where to stand: square in front of the statue's face (the way its mouth looks, out at the ledge the ball lands on),
    // just clear of it, which also keeps clear of the number pillar standing at its front corner
    const face = sp.pit.popTo;
    let dx = face.x - c.x, dz = face.z - c.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    let t = 2.6;
    if (box) { const M = 1.7, hx = (box.max.x - box.min.x) / 2 + M, hz = (box.max.z - box.min.z) / 2 + M; t = Math.min(Math.abs(dx) > 1e-4 ? hx / Math.abs(dx) : Infinity, Math.abs(dz) > 1e-4 ? hz / Math.abs(dz) : Infinity); }
    const reach = { x: c.x + dx * t, y: from.y, z: c.z + dz * t }, yaw = Math.atan2(-dx, -dz);
    const S = (o && o.S) || 1, plate = (o && o.plate) || [], body = P && P.body;
    const bases = [body, ...plate].filter(Boolean).map((m) => ({ m, x: m.position.x, y: m.position.y, z: m.position.z }));
    const shake = (sh) => { for (const b of bases) b.m.position.set(b.x + sh / S, b.y, b.z + sh * 0.6 / S); };
    this.walkTo = null;
    let shattered = false;
    const a = { t: 0, dur: ev.dur };
    a.step = (u) => {
      if (u < 0.2) { const p = lerp3(from, reach, ease(u / 0.2)); pawn.x = p.x; pawn.y = p.y; pawn.z = p.z; pawn.fx = { x: p.x, y: p.y, z: p.z, yaw, clip: 'run' }; } // run up to it
      else if (u < 0.62) { // three hits: a lunge at it each time, and it shakes
        const k = (u - 0.2) / 0.42 * 3, f = k - Math.floor(k), lunge = Math.sin(Math.min(1, f * 1.6) * Math.PI);
        pawn.x = reach.x - dx * lunge * 0.7; pawn.z = reach.z - dz * lunge * 0.7; pawn.y = reach.y + lunge * 0.5;
        pawn.fx = { x: pawn.x, y: pawn.y, z: pawn.z, yaw, arms: [-1.6 - lunge * 1.2, -1.6 - lunge * 1.2], tilt: lunge * 0.25, clip: Math.floor(k) % 2 ? 'pm301_05' : 'pm301_03', clipF: f * 24 }; // (the real game's punch and kick)
        shake(f > 0.3 && f < 0.75 ? Math.sin(f * 60) * 0.2 : 0);
      } else {
        if (!shattered) {
          shattered = true; shake(0); pawn.fx = { x: reach.x, y: reach.y, z: reach.z, yaw, clip: 'pm301_01' }; pawn.x = reach.x; pawn.y = reach.y; pawn.z = reach.z;
          const ground = box ? box.min.y : c.y; this.burst({ x: c.x, y: ground, z: c.z }); // (the chips fly up from the ground and land on it)
          if (P) P.head.visible = false;
        }
        this.statueRubble(clamp01((u - 0.62) / 0.22));
        this.numberBlank(clamp01((u - 0.68) / 0.25)); // the sign stays; its number fades away
      }
      this.s.place(pawn);
    };
    a.end = () => { pawn.fx = null; shake(0); this.setBroken('spike'); this.release(); };
    return a;
  }



  // ------------------------------------------------------------------ what a "space" note shows
  playNote(ev, pawn) { const a = this._playNote(ev, pawn); if (a && !a.ev) a.ev = { t: 'space', slot: pawn ? pawn.slot : 0, ...ev }; return a; }
  _playNote(ev, pawn) {
    if (!pawn) return null;
    const sp = this.sp, o = this.o;
    if (ev.fx === 'crates') { this.pending = { picked: ev.picked, safe: ev.safe, hit: ev.hit }; return null; }
    if (ev.fx === 'fireball') { // the dragon opens its jaws and spits the fireball it holds in its mouth; it bursts on the player
      const start = { x: pawn.x, y: pawn.y, z: pawn.z }, rig = o && !this.broken.dragon ? o.dragon : null, T = this.T;
      this.walkTo = null;
      const a = { t: 0, dur: ev.dur }, secs = ev.dur / 1000;
      const target = { x: start.x, y: start.y + 1.3, z: start.z };
      // seconds, as the real game (realTimings.js FIREBALL): the dragon waits while they look round, starts at 0.86 s and the
      // ball hits them at 1.39 s; the note ends there and the knock-back starts on the hit
      const WAIT = FIREBALL.spit, SPIT = DRAGON.spit / DRAGON_FPS, FLY = Math.max(0.12, FIREBALL.hit - FIREBALL.spit - SPIT), POP = 0.2;
      let from = null;
      if (rig) { // where the spat ball starts: its bone at the frame it appears, in the scene's space
        o.guardFire.updateWorldMatrix(true, false);
        from = o.guardFire.localToWorld(new T.Vector3(...spatBallAt(DRAGON, DRAGON.spit)));
      } else from = new T.Vector3(sp.wall.at.x + Math.sin(sp.wall.yaw) * 1.6, sp.wall.at.y + 3.4, sp.wall.at.z + Math.cos(sp.wall.yaw) * 1.6);
      const toModel = (p) => { const v = o.guardFire.worldToLocal(new T.Vector3(p.x, p.y, p.z)); return [v.x, v.y, v.z]; };
      const showRig = (on) => {
        if (!o || this.broken.dragon) return;
        o.guardFire.visible = on && !!rig; for (const m of o.guardHead) m.visible = !(on && rig);
      };
      const reset = () => { showRig(false); if (rig) rig.pose(0); this.fire.visible = false; };
      a.step = (u) => {
        const t = Math.max(0, u * secs - WAIT), f = t * DRAGON_FPS;
        showRig(true);
        if (t >= SPIT + FLY && !a.hit) { a.hit = true; this.burst(target, 14); } // (the burst, which outlives the note)
        if (t < SPIT) { // rear back, jaws open, the ball rises in its mouth
          if (rig) rig.pose(f); else { this.fire.visible = true; this.fire.position.copy(from); this.fire.scale.setScalar(0.8); }
        } else if (t < SPIT + FLY) { // spat: the ball flies at the player
          const k = (t - SPIT) / FLY, p = hop(from, target, k, 0.8);
          if (rig) rig.pose(f, { at: toModel(p) }); else { this.fire.visible = true; this.fire.position.set(p.x, p.y, p.z); this.fire.scale.setScalar(0.8); }
          if (k > 0.85) pawn.fx = { x: start.x, y: start.y, z: start.z, tilt: 0.25 * (k - 0.85) / 0.15, arms: [-1.4, -1.4], clip: pawn.wonder ? 'wonder' : undefined }; // (still looking around until it hits)
        } else { // it bursts on them; the dragon settles back
          const k = clamp01((t - SPIT - FLY) / POP);
          if (rig) rig.pose(f, k < 1 ? { at: toModel(target), scale: 1 + k * 1.5 } : { hide: true });
          else { this.fire.visible = k < 1; this.fire.position.set(target.x, target.y, target.z); this.fire.scale.setScalar(0.8 * (1 + k * 1.5)); }
          pawn.fx = { x: start.x, y: start.y, z: start.z, tilt: 0.25, arms: [-1.4, -1.4], clip: pawn.wonder ? 'wonder' : undefined };
          if (f >= DRAGON.frames - 1 && k >= 1) reset();
        }
        this.s.place(pawn);
      };
      a.end = () => { reset(); pawn.fx = null; pawn.x = start.x; pawn.y = start.y; pawn.z = start.z; this.s.place(pawn); };
      return a;
    }
    if (ev.fx === 'pit') { // the statue opens its jaws and spits the spike ball out onto the ledge in front of it
      const p = sp.pit, out = { x: p.popTo.x, y: p.popTo.y, z: p.popTo.z }, secs = ev.dur / 1000, jaws = o && o.jaws;
      this.walkTo = null; this.chase = null; this.jawAnim = null;
      const OPEN = 0.35, SPIT = 0.4, BOUNCE = 0.2; // seconds: the jaws open / the ball flies out / one bounce
      const a = { t: 0, dur: ev.dur };
      const shots = this.spikeShots(pawn), B0 = Math.min(1.15, secs * 0.62), B1 = Math.min(1.75, secs * 0.97);
      a.step = (u) => {
        if (!o || !o.ball) return;
        const t = u * secs;
        if (shots) { // the camera: the statue from out below the ledge, pushing in; a look down the path at the others; back
          const onB = shots.B && t >= B0 && t < B1, name = onB ? 'B' : 'A';
          if (a.shot !== name) { a.shot = name; this.s.snapCamera = true; }
          this.s.camHold = onB ? shots.B : lerpCam(shots.A0, shots.A1, ease(clamp01(t / secs)) * 0.75);
        }
        if (jaws) { jaws.pose('open', t * JAW_FPS); jaws.state = 'open'; }
        o.ball.show(t > OPEN * 0.45); // it comes up out of the statue's throat once the jaws are parting
        let q;
        if (t < OPEN) { const w = Math.sin(t * 60) * 0.1 * (t / OPEN); q = { x: p.from.x, y: p.from.y + Math.abs(w), z: p.from.z + w }; } // rattles as the mouth opens
        else if (t < OPEN + SPIT) q = hop(p.from, out, ease((t - OPEN) / SPIT), 1.6);                                                      // shoots out
        else if (t < OPEN + SPIT + BOUNCE) q = hop(out, out, (t - OPEN - SPIT) / BOUNCE, 0.7);                                              // one bounce
        else q = { ...out };
        o.ball.set(q);
        if (t > OPEN + SPIT * 0.6) { const j = Math.abs(Math.sin((t - OPEN) * 14)) * 0.9; pawn.fx = { x: pawn.x, y: pawn.y + j * 0.3, z: pawn.z, arms: [-2.8, -2.8], clip: 'pm001_03' }; } // the player jumps in fright (pm001_03, as the real game)
      };
      a.end = () => {
        pawn.fx = null;
        if ((this.s.queue && this.s.queue[0] && this.s.queue[0].t === 'spikeShock') || this.expectShock) this.pendingChase = { slot: pawn.slot, shots }; // (after everyone's jump)
        else this.startChase(pawn.slot, shots);
      };
      return a;
    }
    if (ev.fx === 'spikeCount') return this.countAnim(ev);
    if (ev.fx === 'finalFail') return this.finalFailAnim(ev, pawn);
    return null;
  }

  /** The way the spike ball rolls: off the ledge in front of the statue, down the whole stretch, over the edge. */
  chaseRoute() {
    const p = this.sp.pit, P = this.s.pos.island, R = p.R;
    const spikeIdx = ISLAND.findIndex((n) => n.type === 'spike'), lastIdx = ISLAND.findIndex((n) => n.type === 'volcanoOrNot') + 1;
    const pts = [{ ...p.popTo }];
    for (let i = spikeIdx; i >= lastIdx; i--) {
      pts.push({ x: P[i].x, y: P[i].y + R, z: P[i].z });
      if (i > lastIdx) for (const q of legVia('island', i, i - 1)) pts.push({ x: q.x, y: q.y + R, z: q.z });
    }
    const atLast = pts.length - 1;
    const edge = { ...p.overEdge }, dx = edge.x - P[lastIdx].x, dz = edge.z - P[lastIdx].z, dl = Math.hypot(dx, dz) || 1;
    pts.push(edge, { x: edge.x + dx / dl * 4, y: edge.y - 30, z: edge.z + dz / dl * 4 }); // over the edge and down
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    const at = (sd) => {
      const d = Math.max(0, Math.min(cum[cum.length - 1], sd));
      for (let i = 1; i < pts.length; i++) if (d <= cum[i]) return lerp3(pts[i - 1], pts[i], (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1));
      return { ...pts[pts.length - 1] };
    };
    const near = (q) => { // how far along the route the point nearest to q is
      let best = 0, bd = Infinity;
      for (let i = 1; i <= atLast; i++) {
        const A = pts[i - 1], B = pts[i], vx = B.x - A.x, vy = B.y - A.y, vz = B.z - A.z, L2 = vx * vx + vy * vy + vz * vz || 1;
        const k = Math.max(0, Math.min(1, ((q.x - A.x) * vx + (q.y + R - A.y) * vy + (q.z - A.z) * vz) / L2));
        const d = Math.hypot(A.x + vx * k - q.x, A.y + vy * k - q.y - R, A.z + vz * k - q.z);
        if (d < bd) { bd = d; best = cum[i - 1] + k * (cum[i] - cum[i - 1]); }
      }
      return best;
    };
    return { pts, cum, at, near, total: cum[cum.length - 1], sLast: cum[atLast], sEdge: cum[atLast + 1], lastIdx };
  }

  startChase(slot, shots = null) {
    if (!this.o || !this.o.ball) return;
    this.chase = { slot, t: 0, s: 0, v: 0, route: this.chaseRoute(), dodgers: new Map(), shots };
  }

  /**
   * The cameras for the spike ball, as the game frames it. A: out past the edge of the ledge and below it, looking up at
   * the statue with the player in front of it (the path running off towards the camera's right); it pushes in from A0 to
   * A1. B: down the path, low, looking back up at the ledge past whoever else is on the stretch (only when someone is).
   */
  spikeShots(pawn) {
    const sp = this.sp, p = sp.pit, M = p.from, st = p.stand, P = this.s.pos && this.s.pos.island;
    if (!M || !st) return null;
    const tgt = { x: (M.x + st.x) / 2, y: st.y + 2.6, z: (M.z + st.z) / 2 };
    let fx = p.popTo.x - M.x, fz = p.popTo.z - M.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl; // the way the statue looks
    const spikeIdx = ISLAND.findIndex((n) => n.type === 'spike');
    let dx = 0, dz = 1;
    if (P && P[spikeIdx] && P[spikeIdx - 1]) { dx = P[spikeIdx - 1].x - P[spikeIdx].x; dz = P[spikeIdx - 1].z - P[spikeIdx].z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl; } // the way the ball will roll
    let cx = fx * 0.85 + dx * 0.5, cz = fz * 0.85 + dz * 0.5; const cl = Math.hypot(cx, cz) || 1; cx /= cl; cz /= cl;
    const cam = (dist, up) => ({ x: tgt.x + cx * dist, y: st.y + up, z: tgt.z + cz * dist, tx: tgt.x, ty: tgt.y, tz: tgt.z });
    const A0 = cam(23, 7), A1 = cam(15, 5.6); // above the ledge, looking a little down across it at the statue
    // someone else on the stretch below the statue: a look from down the path, past them, back up at the ledge
    let B = null;
    if (P && this.s.pawns) {
      const r = this.chaseRoute();
      let far = -1;
      for (const o of Object.values(this.s.pawns)) {
        if (!o || o === pawn || o.track !== 'island' || (o.group && o.group.visible === false)) continue;
        if (o.idx < r.lastIdx || o.idx >= spikeIdx) continue;
        far = Math.max(far, r.near(o));
      }
      if (far >= 0) {
        const at = r.at(Math.min(r.sLast, far + 16)), R = p.R, ground = at.y - R;
        let ox = at.x, oz = at.z; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol; // out from the middle of the island, off the rock
        const look = r.at(2);
        B = { x: at.x + ox * 1.2, y: ground + 4, z: at.z + oz * 1.2, tx: look.x, ty: look.y - R + 1.6, tz: look.z };
      }
    }
    return { A0, A1, B };
  }

  /** Where a player ducks in, and the pose they hold there (looking out at the path). */
  hidePose(i = 0) {
    const p = this.sp.pit, last = this.s.pos.island[ISLAND.findIndex((n) => n.type === 'volcanoOrNot') + 1];
    const a = { x: p.hide.x + (i % 2 ? 0.7 : -0.7) * (i ? 1 : 0), y: last.y, z: p.hide.z - Math.floor(i / 2) * 0.8 }; // a few can squeeze in
    return { at: a, yaw: Math.atan2(last.x - a.x, last.z - a.z) };
  }

  /** A run back that ends on the last space while the spike ball is coming: one more leg, into the tunnel mouth. */
  hideLegFor(ev, B) {
    const c = this.chase, last = ev.path[ev.path.length - 1];
    this.hidden ||= new Map();
    if (!c || !last || last.track !== 'island' || last.idx !== c.route.lastIdx) return null;
    this.hideSpots ||= new Map(); // everyone running in at once gets their own spot
    if (!this.hideSpots.has(ev.slot)) this.hideSpots.set(ev.slot, this.hidePose(this.hidden.size + this.hideSpots.size));
    const hp = this.hideSpots.get(ev.slot);
    return { ms: HIDE_MS, steps: 0, kind: 'hide', pose: (l) => { const q = lerp3(B, hp.at, ease(l)); q.y += Math.sin(Math.PI * l) * 0.6; return { ...q, fx: { yaw: hp.yaw, arms: [-2.6, -2.6], hiding: true } }; } };
  }

  /** The run back has ended: if it ended in the tunnel mouth, the player stays there out of sight of the ball. */
  endsHidden(ev, pawn) {
    if (!this.hideLegFor(ev, pawn)) return false;
    this.hide(pawn);
    return true;
  }

  hide(pawn) {
    this.hidden ||= new Map();
    if (this.hidden.has(pawn)) return;
    const hp = (this.hideSpots && this.hideSpots.get(pawn.slot)) || this.hidePose(this.hidden.size + (this.hideSpots ? this.hideSpots.size : 0));
    if (this.hideSpots) this.hideSpots.delete(pawn.slot);
    this.hidden.set(pawn, hp);
    pawn.fx = { x: hp.at.x, y: hp.at.y, z: hp.at.z, yaw: hp.yaw, arms: [0, 0], clip: 'pm011_08' };
  }

  /** Back onto the space, without being seen: only once the ball is gone and the camera is not on them. */
  unhide(pawn) {
    if (!this.hidden || !this.hidden.has(pawn)) return;
    this.hidden.delete(pawn); pawn.fx = null;
    if (this.s.place) this.s.place(pawn);
  }

  /**
   * The camera while the spike ball rolls, as the game does it. First (C) it stays on the statue shot and pans with the
   * ball as it comes off the ledge. Then (D) it cuts to the path ahead of the runners, low over it, looking back up at
   * them with the ball behind them, and backs away down the path as they come; it stops at the far end, over the pit,
   * where the runners duck into the tunnel mouth and the ball rolls on past them. Then (E) it holds still, looking at the
   * lip of the pit, and the ball drops out of sight.
   */
  chaseCamera(c, q, dt) {
    const s = this.s, r = c.route, R = this.sp.pit.R, k = 1 - Math.exp(-dt * 6);
    if (this.counting) return;
    c.camT = (c.camT || 0) + dt;
    if (!c.phase) c.phase = c.shots ? 'C' : 'D';
    if (c.phase === 'C') {
      const A = lerpCam(c.shots.A0, c.shots.A1, 0.75), A1 = c.shots.A1;
      if (!c.cam) { c.cam = { x: A.x, y: A.y, z: A.z }; c.look = { x: A.tx, y: A.ty, z: A.tz }; }
      for (const key of ['x', 'y', 'z']) c.cam[key] += (A1[key] - c.cam[key]) * k * 0.25; // still pushing in a little
      const kk = 1 - Math.exp(-dt * 7);
      c.look.x += (q.x - c.look.x) * kk; c.look.y += (q.y - c.look.y) * kk; c.look.z += (q.z - c.look.z) * kk; // pans with the ball
      if (c.s > 9 || c.camT > 1.1) { c.phase = 'D'; c.cut = true; }
    }
    if (c.phase === 'D' && c.s <= r.sEdge) {
      // well ahead of the ball, and of whoever is out in front running from it; it only ever backs away, never comes back
      let lead = c.s;
      for (const pw of Object.values(s.pawns || {})) if (pw && c.running && c.running.has(pw.slot) && !(this.hidden && this.hidden.has(pw))) lead = Math.max(lead, r.near(pw));
      const stopS = r.sEdge + 8; // it stops out beyond the pit, so the ball drops into it between them and the camera
      c.camS = Math.min(stopS, Math.max(c.camS || 0, c.s + 18, lead + 12));
      const camS = c.camS, at = this.routeAhead(r, camS);
      let ox = at.x, oz = at.z; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol; // a little out from the rock
      const want = { x: at.x + ox * 1.2, y: at.y - R + 4.6 + clamp01((camS - r.sEdge) / 8) * 2.5, z: at.z + oz * 1.2 };
      const lk = r.at(Math.min(c.s + 6, r.sEdge)), look = { x: lk.x, y: lk.y - R + 1.2, z: lk.z };
      if (!c.cam || c.cut) { c.cam = { ...want }; c.look = { ...look }; c.cut = false; s.snapCamera = true; } // the cut
      else { const kf = 1 - Math.exp(-dt * 10); for (const key of ['x', 'y', 'z']) { c.cam[key] += (want[key] - c.cam[key]) * kf; c.look[key] += (look[key] - c.look[key]) * kf; } }
    } else if (c.s > r.sEdge && c.cam) { // over the edge: the camera holds still, looking at the lip of the pit; the ball drops out of sight
      if (!c.edgeLook) { const e = r.at(r.sEdge); c.edgeLook = { x: e.x, y: e.y - R + 1.2, z: e.z }; }
      const kk = 1 - Math.exp(-dt * 4);
      c.look.x += (c.edgeLook.x - c.look.x) * kk; c.look.y += (c.edgeLook.y - c.look.y) * kk; c.look.z += (c.edgeLook.z - c.look.z) * kk;
    }
    if (c.cam) s.camHold = { x: c.cam.x, y: c.cam.y, z: c.cam.z, tx: c.look.x, ty: c.look.y, tz: c.look.z };
  }

  /** A point on the ball's route, carried straight on past the edge (level) for the camera. */
  routeAhead(r, sd) {
    if (sd <= r.sEdge) return r.at(sd);
    const e = r.at(r.sEdge), e0 = r.at(r.sEdge - 1); let dx = e.x - e0.x, dz = e.z - e0.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    return { x: e.x + dx * (sd - r.sEdge), y: e.y, z: e.z + dz * (sd - r.sEdge) };
  }

  updateChase(dt) {
    const c = this.chase, o = this.o, s = this.s, p = this.sp.pit, r = c.route, R = p.R;
    this.hidden ||= new Map();
    c.t += dt;
    // The ball stays right behind whoever is running from it (the hindmost of them), and once they are all out of its
    // way it rolls on at full speed, over the edge and down.
    const running = s.anim ? (s.anim.slotsMoving || new Set([s.anim.slotMoving])) : new Set();
    c.running = running;
    let behind = Infinity;
    for (const pawn of Object.values(s.pawns)) {
      if (!pawn || !running.has(pawn.slot) || this.hidden.has(pawn) || (pawn.fx && pawn.fx.hiding)) continue;
      if (r.near(pawn) >= r.sLast - 0.3) continue; // on the last space or ducking into the tunnel mouth: out of its way, it rolls on
      behind = Math.min(behind, r.near(pawn));
    }
    const want = behind < Infinity ? Math.max(0, Math.min(CHASE_SPEED * 2, (behind - CHASE_GAP - c.s) * 5)) : CHASE_SPEED * 1.6;
    c.v += Math.max(-60 * dt, Math.min(40 * dt, want - c.v)); // no sudden jumps in speed
    c.s += c.v * (c.s > r.sEdge ? 1.6 : 1) * dt; // picks up speed as it goes over the edge
    const q = r.at(c.s);
    if (c.s > r.sEdge) { c.fall = (c.fall || 0) + dt; q.y -= c.fall * c.fall * 40; } // falling
    o.ball.show(true); o.ball.set(q);
    this.chaseCamera(c, q, dt);
    for (const pawn of Object.values(s.pawns)) {
      if (!pawn || pawn.track !== 'island' || running.has(pawn.slot) || this.hidden.has(pawn)) continue;
      // already standing on the last space when the ball comes: duck in too
      if (pawn.idx === r.lastIdx) { if (c.s > r.sLast - 6) this.hide(pawn); continue; }
      // anyone else the ball passes on the stretch hops aside and back
      const near = Math.hypot(pawn.x - q.x, pawn.z - q.z), side = c.s < r.sEdge ? clamp01(1 - (near - 2) / 4) : 0;
      if (side > 0.01) {
        const a2 = r.at(c.s + 1), dx = a2.x - q.x, dz = a2.z - q.z, l = Math.hypot(dx, dz) || 1;
        pawn.fx = { x: pawn.x - dz / l * side * 2.6, y: pawn.y + side * 0.6, z: pawn.z + dx / l * side * 2.6, arms: [-2.4, -2.4], clip: 'pm001_03' }; c.dodgers.set(pawn, true);
      } else if (c.dodgers.has(pawn)) { pawn.fx = null; c.dodgers.delete(pawn); }
    }
    if (c.s > r.total || (c.fall || 0) > 1.6) { // long gone: the ball back in the statue's mouth, which shuts (the hiders stay put until the camera has left them)
      for (const pw of c.dodgers.keys()) pw.fx = null;
      this.chase = null;
      if (c.cam && !this.counting && !this.countWaiting) this.afterChase = { t: 1.2, hold: s.camHold }; // keep looking into the pit a moment: the number count-down may be about to cut in
      if (!(this.broken && this.broken.spike)) { o.ball.goHome(); if (o.jaws && o.jaws.state === 'open') this.jawAnim = { t: 0 }; } else o.ball.show(false);
    }
  }

  /** Hiders step back onto their space as soon as nobody is looking: the ball is gone and the camera is on someone else. */
  updateHidden() {
    if (!this.hidden || !this.hidden.size || this.chase) return;
    for (const pawn of [...this.hidden.keys()]) if (this.s.camSlot !== pawn.slot || this.s.flying) this.unhide(pawn);
  }

  /**
   * One step of the UFO swap. 'up': the UFO flies in over the player, the beam comes on, the player floats up into it,
   * shrinking and turning, the beam goes off and the UFO zooms away. 'down' is the same backwards at the new spot.
   */
  ufoAnim(phase, pawn, dur) {
    const o = this.o;
    if (!o || !o.ufo) return null;
    const S = o.S, ground = { x: pawn.x, y: pawn.y, z: pawn.z }, HOVER = 8.5;
    const over = { x: ground.x, y: ground.y + HOVER, z: ground.z }, away = { x: ground.x - 26, y: ground.y + HOVER + 16, z: ground.z + 10 };
    const up = phase === 'up';
    const a = { t: 0, dur };
    const setBeam = (k) => { o.beam.visible = k > 0.01; o.beam.position.set(ground.x, ground.y, ground.z); o.beam.scale.set(S * (0.6 + 0.4 * k), (HOVER - 0.6) / 450 * Math.max(0.01, k), S * (0.6 + 0.4 * k)); };
    a.step = (u) => {
      o.ufo.visible = true;
      // the UFO: in, hover (bobbing), out
      let pos;
      if (u < 0.25) pos = lerp3(away, over, ease(u / 0.25));
      else if (u < 0.82) pos = { x: over.x, y: over.y + Math.sin((u - 0.25) * 18) * 0.15, z: over.z };
      else pos = lerp3(over, { x: away.x * -1 + 2 * over.x, y: away.y, z: away.z * -1 + 2 * over.z }, ease((u - 0.82) / 0.18));
      o.ufo.position.set(pos.x, pos.y, pos.z); o.ufo.rotation.y = u * 6;
      // the beam: on, then off
      const beamK = u < 0.28 ? 0 : u < 0.36 ? (u - 0.28) / 0.08 : u < 0.74 ? 1 : u < 0.8 ? 1 - (u - 0.74) / 0.06 : 0;
      setBeam(beamK); o.beam.rotation.y = u * 10;
      // the player: floats up into the UFO (or down out of it)
      let k = clamp01((u - 0.36) / 0.36); if (!up) k = 1 - k;          // 0 on the ground, 1 inside the UFO
      const e = ease(k);
      pawn.scale = 1 - 0.85 * e;
      pawn.fx = { x: ground.x, y: ground.y + (HOVER - 1.2) * e, z: ground.z, yaw: (pawn.yaw || 0) + e * 6, arms: [-2.8 * Math.min(1, e * 3), -2.8 * Math.min(1, e * 3)], groundY: ground.y, clip: up ? 'pm001_01' : 'pm001_11' }; // (the real game: pm001_01 beamed up, pm001_11 coming down)
      if (up ? u > 0.72 : u < 0.36) { pawn.scale = 0; } // inside the UFO: not to be seen
      this.s.place(pawn);
    };
    a.end = () => {
      o.ufo.visible = false; setBeam(0);
      pawn.fx = null;
      if (up) { pawn.scale = 0; pawn.group.visible = false; } // gone until the UFO drops them off
      else { pawn.scale = 1; pawn.group.visible = true; pawn.after = { clip: 'pm001_12', left: 0.25, next: { clip: 'pm206_03', left: 0.88 } }; } // landed, as the real game: pm001_12, then up (pm206_03)
      this.s.place(pawn);
    };
    if (!up) { pawn.group.visible = true; pawn.scale = 0; }
    return a;
  }

  /** Volcano or not, failed: the stone block slides out and shoves the player over the edge into the pit (0..1 of `u`). */
  volcanoPush(pawn, u, A) {
    const V = this.sp.volcano, o = this.o, S = o ? o.S : 1;
    const slide = ease(clamp01(u / 0.3)) - ease(clamp01((u - 0.75) / 0.25)); // out, and back in at the end
    if (o && o.block) o.block.position.set(V.dir.x * slide * 3.2 / S, 0, V.dir.z * slide * 3.2 / S);
    const shove = ease(clamp01((u - 0.18) / 0.25)), fall = clamp01((u - 0.4) / 0.35);
    const p = lerp3(A, V.pit, shove); p.y = A.y + Math.sin(shove * Math.PI) * 0.8 - fall * fall * 26;
    pawn.fx = { x: p.x, y: p.y, z: p.z, tilt: fall * 1.4, clip: 'pm001_11', arms: [-2.8, -2.8], groundY: A.y - 30 };
    return p;
  }

  restoreCrates() {
    if (!this.o) return;
    for (const lane of this.o.floaters) for (const m of lane) { m.visible = true; if (m.userData.bob) m.userData.bob.rise = 1; }
  }

  /**
   * The crates and barrels float, as the real game's code has them (mr001 01043570, 01043940, 01043a40): under each of
   * a floater's four corners the water goes up and down 10 units, over its own 30 to 89 frames (picked at random), and
   * pushes that corner up. (Theirs is a rigid body on those four pushes; ours a damped spring to the plane through them.)
   * One stood on dips a little under the player. Returns how far floater (li, k) is from where it rests, now.
   */
  floaterBob(li, k) {
    const m = this.o && this.o.floaters && this.o.floaters[li] && this.o.floaters[li][k], B = m && m.userData.bob;
    return B ? B.h - (B.dip || 0) : 0;
  }
  updateFloaters(dt) {
    if (!this.o || !this.o.floaters) return;
    const F = this.crateFall, inWater = (q) => !!(q && q.fx && q.fx.clip === 'pm001_01');
    if (F && !F.who) { // the one under them gives way as they fall in (the recorded fall: pm001_01), whichever it is
      const P = Object.values(this.s.pawns || {}).find(inWater);
      if (P) {
        F.who = P;
        if (!F.done) { let best = null; this.o.floaters[F.li].forEach((m, k) => { const d = Math.hypot(m.position.x - P.group.position.x, m.position.z - P.group.position.z); if (m.visible && (!best || d < best.d)) best = { d, k }; }); if (best) this.breakFloater(F.li, best.k); F.done = true; }
      }
    } else if (F && !inWater(F.who)) this.reviveFloaters(); // (out on the far side: it comes back up)
    const st = Math.min(0.05, dt), K = 70, C = 9; // (the spring: settles in about a third of a second)
    this.o.floaters.forEach((lane, li) => lane.forEach((m, k) => {
      const B = m.userData.bob; if (!B) return;
      B.dip = (B.dip || 0) + ((B.on ? 0.14 : 0) - (B.dip || 0)) * Math.min(1, dt * 10); B.on = false;
      if (B.rise < 1) B.rise = Math.min(1, B.rise + dt / 0.6); // (one given way comes back up out of the water)
      const w = B.water.map((c) => { c.f = (c.f + dt * 60) % c.n; return 0.16 * Math.sin((c.f / c.n) * 2 * Math.PI); }); // (corners: -x -z, +x -z, +x +z, -x +z)
      const h = (w[0] + w[1] + w[2] + w[3]) / 4, rx = -(w[2] + w[3] - w[0] - w[1]) / 2 / 2.56, rz = (w[1] + w[2] - w[0] - w[3]) / 2 / 2.56; // (corners 160 units apart)
      B.vh += (K * (h - B.h) - C * B.vh) * st; B.h += B.vh * st;
      B.vx += (K * (rx - B.rx) - C * B.vx) * st; B.rx += B.vx * st;
      B.vz += (K * (rz - B.rz) - C * B.vz) * st; B.rz += B.vz * st;
      const up = B.rise < 1 ? -1.6 * (1 - B.rise) ** 2 : 0;
      m.position.y = B.y + this.floaterBob(li, k) + up;
      m.rotation.order = 'YXZ'; m.rotation.x = B.rx; m.rotation.z = B.rz;
    }));
  }
  /** Every floater that gave way comes back up (at the latest, when the next turn starts). */
  reviveFloaters() { this.crateFall = null; if (this.o && this.o.floaters) this.o.floaters.forEach((lane, li) => lane.forEach((m, k) => this.reviveFloater(li, k))); }
  /** A floater that gave way comes back: up out of the water, as good as new. */
  reviveFloater(li, k) {
    const m = this.o && this.o.floaters && this.o.floaters[li] && this.o.floaters[li][k];
    if (!m || m.visible) return;
    m.visible = true; if (m.userData.bob) m.userData.bob.rise = 0;
  }

  // ------------------------------------------------------------------ moving along the route
  /** The points walked through from pts[i] to pts[i + 1] (the map's waypoints, minus any the pawn is already past). */
  chainFor(a, b, P0, P1, first) {
    let via = legVia('island', a, b);
    if (first && via.length) { // the pawn may already be standing part-way (in front of the guardian, by the pool...)
      let k = -1, best = flat(P0, this.s.pos.island[a]) < 2.6 ? Infinity : 1e9;
      if (best !== Infinity) { via.forEach((v, i) => { const d = flat(P0, v); if (d < best) { best = d; k = i; } }); via = via.slice(k + 1); }
    }
    return [P0, ...via, P1];
  }

  /** The legs of a walk: ordinary steps, steps that follow the map's waypoints, and the long ones across each gap. */
  buildLegs(ev, pts, stepMs, pawn) {
    const legs = [], n = pts.length - 1;
    const hanging = this.vine;                  // the roller has been swinging on the vine while the dice rolled
    this.vine = null; this.walkTo = null;
    let prev = this.s.idxBefore, track = pawn.track, startAt = null, restoreAt = -1;
    for (let i = 0; i < n; i++) {
      const node = ev.path[i], cur = node.idx, P0 = startAt && startAt.i === i ? startAt.P : pts[i], P1 = pts[i + 1];
      const same = prev != null && node.track === track;
      const g = same && track === 'island' ? gapBetween(prev, cur) : null, fwd = cur > prev;
      if (!g) {
        const via = same ? legVia(track, prev, cur) : [];
        const span = prev != null ? [sname(track, prev), sname(node.track, cur)] : null; // (which step of the board: its recording, replay.js)
        const wallUp = ev.mode === 'walk' && i === n - 1 && node.track === 'island' && ISLAND[cur] && ISLAND[cur].type === 'dragon' && !this.broken.dragon && track === 'island' && prev != null;
        const up = wallUp && (stepRecording(n === 1 ? 'step.single' : 'step.end', `I${prev}`, `I${cur}`) || stepRecording(n === 1 ? 'step.end' : 'step.single', `I${prev}`, `I${cur}`));
        if (up) legs.push(wallLeg(up, P0, P1, span)); // (up to the dragon wall: the real game's run slows to a walk as they come up to it)
        else if (ev.mode === 'walk') legs.push(realLeg([P0, ...via, P1], span)); // (the real game's run: realWalk.js)
        else if (via.length) legs.push({ ms: stepMs * 2, steps: 1, kind: 'walk', span, pose: chainPose([P0, ...via, P1]) }); // (fleeing the spike ball: its own run)
        else legs.push({ ms: stepMs, steps: 1, kind: 'walk', span, pose: (l) => lerp3(P0, P1, l) });
        prev = cur; track = node.track; continue;
      }
      if (g.kind === 'swing' && fwd && i === 0 && ev.swing > 0 && hanging && hanging.rec) {
        // the vine roll, as the real game recorded it: the swing they are on carries on to the start of the next forward
        // swing, then the recording that flew this many spaces takes over from the same point of its swing: the let-go,
        // the flight, landing on the space (pm001_09), the cheer (pm001_10). Then they run any spaces left.
        const d = Math.min(ev.swing, n), r0 = hanging.rec, land = ev.path[d - 1], rv = vineRecording(`I${land.idx}`) || r0;
        const th = hanging.t, t0 = th < r0.b ? th : r0.a + ((th - r0.a) % (r0.b - r0.a)), lead = Math.max(0, r0.b - t0), main = Math.max(0.1, rv.len - rv.b);
        const end = rv.sample(rv.len) || { ...pts[d] };
        const held = r0.cam(r0.a), mixCam = (a2, b2, k) => (a2 && b2 ? { x: a2.x + (b2.x - a2.x) * k, y: a2.y + (b2.y - a2.y) * k, z: a2.z + (b2.z - a2.z) * k, tx: a2.tx + (b2.tx - a2.tx) * k, ty: a2.ty + (b2.ty - a2.ty) * k, tz: a2.tz + (b2.tz - a2.tz) * k, up: b2.up } : b2 || a2);
        const at = (l) => { const t = l * (lead + main); const [R, tt] = t < lead ? [r0, t0 + t] : [rv, rv.b + (t - lead)];
          // (the camera: still, as it was while they swung waiting for the roll, through the rest of that swing; then the flight's own, eased into over half a second)
          const c = t < lead ? held : mixCam(held, R.cam(tt), ease(clamp01((t - lead) / 0.5)));
          if (c) { this.s.camHold = { ...c, legCam: true }; this.s.snapCamera = true; } return this.vineRecPose(R.sample(tt) || end); };
        const tLand = lead + Math.min(1.2, main * 0.4), r = n - d;
        // the vine has its own counter, apart from the roll's: the vine roll's number until they land, 0 on landing, then the spaces still left from the roll take its place
        const counter = (l) => { const t = l * (lead + main); return t <= tLand ? d : r > 0 && t > tLand + DUR.vinePause * 0.55 / 1000 ? r : 0; };
        legs.push({ ms: (lead + main) * 1000, steps: d, kind: 'swing', counter, stepAt: (l) => (l * (lead + main) > tLand ? d : 0), pose: (l) => { const p = at(l); if (l > 0.98 && this.active) { this.active = null; this.walkTo = null; } return p; } });
        const E = { x: end.x, y: end.y, z: end.z };
        restoreAt = legs.length; // (the next leg: the board's own camera again)
        if (d >= n) legs.push({ ms: 400, steps: 0, kind: 'walk', pose: (l) => lerp3(E, pts[n], l * l * (3 - 2 * l)) }); // (onto their spot on the space)
        else startAt = { i: d, P: E }; // (they run on from where they landed)
        prev = land.idx; track = 'island'; i = d - 1;
        continue;
      }
      if (g.kind === 'swing' && fwd && i === 0 && ev.swing > 0) {
        // the vine roll, as the real game: swinging on while the die rolled, let go near the bottom of a forward swing,
        // land on the far side, cheer (pm001_10), then run the spaces (the rolled ones and any left from before)
        const far = { x: this.sp.swing.far.x, y: this.sp.swing.far.y + 0.05, z: this.sp.swing.far.z }, jp = this.vineJump(P0, far, hanging);
        const yaw = Math.atan2(P1.x - far.x, P1.z - far.z);
        legs.push({ ms: jp.ms, steps: 0, kind: 'swing', pose: jp.pose });
        legs.push({ ms: DUR.vinePause, steps: 0, kind: 'pause', pose: (l) => ({ ...far, fx: { yaw, clip: 'pm001_10', clipF: Math.min(70, l * DUR.vinePause * 0.06) } }) });
        legs.push({ ms: stepMs, steps: 1, kind: 'walk', pose: (l) => lerp3(far, P1, l) });
        prev = cur; track = node.track;
        continue;
      }
      if (ev.mode === 'walk' && g.kind === 'bridge') { // the rope bridge, as the real game walks it (bridgeRun.js), moved onto their own spots at either end
        const R = fwd ? BRIDGE_RUN : BRIDGE_RUN.slice().reverse(), nF = R.length - 1, turn = fwd ? 0 : Math.PI;
        const r0 = R[0], r1 = R[nF], o0 = { x: P0.x - r0[0], y: P0.y - r0[1], z: P0.z - r0[2] }, o1 = { x: P1.x - r1[0], y: P1.y - r1[1], z: P1.z - r1[2] };
        const leg = { ms: (nF / BRIDGE_FPS) * 1000, steps: 1, kind: 'bridge', fwd, span: [sname(track, prev), sname(node.track, cur)], t0: 0 }, rel = { v: false };
        leg.pose = (l) => {
          const f = l * nF, k = Math.min(nF - 1, Math.floor(f)), w = f - k, a = R[k], b = R[k + 1];
          const x = a[0] + (b[0] - a[0]) * w + o0.x + (o1.x - o0.x) * l; let y = a[1] + (b[1] - a[1]) * w + o0.y + (o1.y - o0.y) * l; const z = a[2] + (b[2] - a[2]) * w + o0.z + (o1.z - o0.z) * l;
          const yaw = R[Math.max(1, Math.min(nF, Math.round(f)))][3] * Math.PI / 180 + turn;
          if (l > 0.96 && !rel.v && this.active) { rel.v = true; this.release(); }
          // on the boards their feet are on the bridge where it is now (the real game puts the walker on its curve each
          // frame), eased in over the first and last 5% of it (their own spots are on the ground at either end)
          const on = this.s.bridge && this.s.bridge.surfaceAt(x, z);
          if (on) { const ta = this.s.bridge.alongAt(x, z), e = Math.max(0, Math.min(1, ta / 0.05, (1 - ta) / 0.05)); y += (on.y - y) * e; }
          return { x, y, z, fx: { yaw, snapYaw: true, clip: RUN_CLIP, clipF: ((leg.t0 + l * leg.ms) / 1000) * 60 } };
        };
        legs.push(leg); prev = cur; track = node.track; continue;
      }
      if (ev.mode === 'walk' && PLAIN_RUN.has(g.kind)) { // (the real game runs these like any other step: the traces' step times match realWalk.js to a frame)
        const lg = realLeg([P0, ...legVia(track, prev, cur), P1], [sname(track, prev), sname(node.track, cur)]), pose0 = lg.pose, rel = { v: false };
        lg.pose = (l) => { const p = pose0(l); if (l > 0.96 && !rel.v && this.active) { rel.v = true; this.release(); } return p; };
        legs.push(lg); prev = cur; track = node.track; continue;
      }
      const chain = this.chainFor(prev, cur, P0, P1, i === 0);
      let ms = stepMs + crossMs(g.kind), pose;
      if (g.kind === 'swing') { const sw = this.swingPose(chain, fwd, !!hanging && i === 0, ms); ms = sw.ms; pose = sw.pose; }
      else if (g.kind === 'crates') { if (ev.swim) ms = Math.max(ms, ev.dur - 400); const pp = this.poolPose(chain, fwd, i === 0 ? this.pending : null); pose = pp.pose; if (!ev.swim) ms = Math.max(ms, pp.ms); }
      else pose = chainPose(chain);
      const done = { v: false };
      legs.push({ ms, steps: 1, kind: g.kind, span: [sname(track, prev), sname(node.track, cur)], pose: (l) => { const p = pose(l); if (l > 0.96 && !done.v && this.active) { done.v = true; this.release(); } return p; } });
      prev = cur;
    }
    this.pending = null;
    if (restoreAt >= 0 && legs[restoreAt]) { const lg = legs[restoreAt], pose = lg.pose, done = { v: false }; lg.pose = (l) => { if (!done.v) { done.v = true; this.s.camHold = null; this.s.snapCamera = true; } return pose(l); }; }
    return legs;
  }

  /** A recorded vine pose (replay.js vineRecording) as a leg pose: where they are, turned and animated as recorded; the
   *  vine goes where they hang while they swing on it, and swings on by itself once they let go. */
  /** Where a Mii's hands are now (between its two hand bones, as last drawn), or null before its model is in. */
  handsOf(p) {
    const wp = p.group && p.group.userData && p.group.userData.wp, L = wp && wp.bones && (wp.bones.hook_L_hand || wp.bones.L_hand), R = wp && wp.bones && (wp.bones.hook_R_hand || wp.bones.R_hand);
    if (!L || !R || !L.matrixWorld) return null;
    const a = L.matrixWorld.elements, b = R.matrixWorld.elements;
    const h = { x: (a[12] + b[12]) / 2, y: (a[13] + b[13]) / 2, z: (a[14] + b[14]) / 2 };
    return Number.isFinite(h.x) && Number.isFinite(h.y) ? h : null;
  }

  vineRecPose(smp) {
    const v = this.sp.swing, D = Math.PI / 180, ry = smp.ry * D;
    const fx = { yaw: ry, raw: true, clip: smp.clip, clipF: smp.clipF, face: smp.face, groundY: null };
    const T = this.s.T;
    if ((Math.abs(smp.rx) > 1e-3 || Math.abs(smp.rz) > 1e-3) && T && T.Quaternion) fx.quat = new T.Quaternion().setFromEuler(new T.Euler(smp.rx * D, ry, smp.rz * D, 'ZYX'));
    const th = Math.atan2((smp.x - v.pivot.x) * v.u.x + (smp.z - v.pivot.z) * v.u.z, Math.max(0.1, v.pivot.y - smp.y));
    if (smp.clip === 'pm405_01') { /* (the leap: the vine hangs where it is until their hands reach it) */ }
    else if (/^pm(001_13|434_0[12])$/.test(smp.clip)) { if (!this.swinging) { this.caught = 0; this.ropeHeld = this.ropeTheta; } this.ropeFree = null; this.swinging = true; if (!this.s.pawns || !Object.values(this.s.pawns).some((p) => p && this.handsOf(p))) this.ropeTheta = th; } // (with a Mii's hands to go by, the vine is aimed at them each frame, below; only without them, from where the recording hung)
    else if (this.swinging) { this.swinging = false; const A = Math.max(Math.abs(th), 0.2); this.ropeFree = { t: 0, phase: Math.acos(Math.max(-1, Math.min(1, -th / A))), w: VINE_W, amp: A }; }
    return { x: smp.x, y: smp.y, z: smp.z, fx };
  }

  /**
   * The vine roll's swing and flight: from hanging on (below), or, when nobody was on the vine yet, run to the edge,
   * leap for it (pm405_01) and catch it at the back of its swing (pm001_13) first. `land`: the far side. The vine then
   * swings on by itself and settles. Returns { ms, pose, yaw }.
   */
  vineJump(P0, land, hanging = null) {
    if (hanging) return this.vineJumpFromSwing(land, hanging);
    // (nobody was hanging on yet: run to the edge and leap for it, then the same as below, from the vine's back swing)
    const v = this.sp.swing, yaw = Math.atan2(v.u.x, v.u.z), tRun = flat(P0, v.near) / 9 + 0.05, A = SWING_AMP * 0.8;
    const ph0 = 0, grab = v.hang(-A), run = chainPose([P0, v.near]), rope0 = { th: null };
    const jp = this.vineJumpFromSwing(land, { t: ph0 / VINE_W });
    const parts = [
      [tRun, (t) => { if (rope0.th == null) rope0.th = this.ropeTheta; this.ropeFree = null; this.swinging = true; this.ropeTheta = rope0.th + (-A - rope0.th) * ease(t); return run(t); }],
      [VINE.hang, (t) => { this.swinging = true; this.ropeTheta = -A; return { ...hop(v.near, grab, ease(t), 1.2), fx: { yaw, groundY: v.riverY, clip: 'pm405_01', clipF: t * VINE.hang * 60 } }; }],
      [VINE.swing - VINE.hang, (t) => { this.swinging = true; this.ropeTheta = -A; return { ...grab, fx: { yaw, groundY: v.riverY, clip: 'pm001_13', clipF: Math.min(9, t * 19) } }; }],
      [jp.ms / 1000, jp.pose],
    ];
    return { ms: (tRun + VINE.swing) * 1000 + jp.ms, yaw: jp.yaw, pose: sequence(parts) };
  }

  /**
   * The vine roll when the player has been swinging on the vine while the die rolled: the swing simply carries on, in
   * the real game's rhythm (a second each way, a little higher each time) until it is near the bottom of a forward
   * swing, where they let go (pm405_02) and fly over to the far side (`land`), touching down (pm001_09). Nothing
   * restarts or jumps: the first frame is exactly the hanging pose of the frame before. Returns { ms, pose, yaw }.
   */
  vineJumpFromSwing(land, hanging) {
    const v = this.sp.swing, A = SWING_AMP, W = VINE_W, yaw = Math.atan2(v.u.x, v.u.z);
    const REL = 0.55; // let go just past the bottom of the swing, on the way forward (the real game: 4.69 s, VINE)
    const ph0 = W * hanging.t, rel = Math.PI * REL;
    const phEnd = rel + 2 * Math.PI * Math.ceil((ph0 + 0.5 - rel) / (2 * Math.PI)); // the next let-go point at least a moment away
    const tSwing = (phEnd - ph0) / W, amp = (t) => A * (0.8 + 0.2 * ease(t));        // swings a bit higher towards the end
    const thRel = -amp(1) * Math.cos(phEnd), letGo = v.hang(thRel);
    const d = flat(letGo, land), tFly = 0.45 + d * 0.01, hFly = 2.5 + d * 0.12; // (the real game: 0.6 s from letting go to touching down)
    const tTumble = Math.min(0.45, tFly * 0.45); // the last of the flight: tumbling down onto the far side (pm001_09)
    const parts = [
      [tSwing, (t) => {
        const ph = ph0 + (phEnd - ph0) * t, th = -amp(t) * Math.cos(ph); this.ropeFree = null; this.swinging = true; this.ropeTheta = th;
        return { ...v.hang(th), fx: { yaw, groundY: v.riverY, ...swingClip(ph) } };
      }],
      [tFly, (t) => {
        if (this.swinging) {
          this.swinging = false; this.ropeFree = { t: 0, phase: phEnd, w: W, amp: amp(1) };
          if (this.active) { this.active = null; this.walkTo = null; if (this.s.camHold && !this.s.runHold) this.s.camHold = null; }
        }
        const p = hop(letGo, land, t, hFly), ground = t < 0.25 ? v.riverY : terrainHeight(p.x, p.z) + 0.14, left = (1 - t) * tFly;
        const c = left > tTumble ? { clip: 'pm405_02', clipF: 1 } : { clip: 'pm001_09', clipF: Math.min(29, (tTumble - left) * 60) };
        return { ...p, fx: { yaw, groundY: Math.min(p.y, ground), ...c } };
      }],
    ];
    return { ms: (tSwing + tFly) * 1000, yaw, pose: sequence(parts) };
  }

  /**
   * Across the gorge on the vine, as the real game (VINE, from a trace of it): run to the edge, leap for the vine
   * (pm405_01), hang on (pm001_13), two swings each way (pm434_01 / pm434_02, the vine going with them), let go near the
   * bottom of a forward swing (pm405_02), land on the far side (pm001_09), cheer (pm001_10), and run on. `ms`: the time
   * the leg has; the run up and the run on take what the vine leaves. Returns { ms, pose }.
   */
  swingPose(chain, fwd, hanging, ms = 0) {
    const v = this.sp.swing, A = SWING_AMP, sgn = fwd ? 1 : -1;
    const edgeIn = fwd ? v.near : v.far, edgeOut = fwd ? v.far : v.near, P0 = chain[0], P1 = chain[chain.length - 1];
    const yaw = Math.atan2(v.u.x * sgn, v.u.z * sgn);
    const th = (tau) => -sgn * A * Math.cos(Math.PI * (tau - VINE.back)); // the vine through the crossing (a second each way)
    const tLand = VINE.cheer - 0.1; // touching down on the far side
    const air = (p, tau, extra = {}) => ({ ...p, fx: { yaw, groundY: v.riverY, ...vineClip(tau), ...extra } });
    const runIn = hanging ? 0 : flat(P0, edgeIn), runOut = flat(edgeOut, P1);
    const fixed = (hanging ? VINE.end - VINE.swing + 0.4 : VINE.end);
    const spare = Math.max(0.3, (ms ? ms / 1000 : fixed + (runIn + runOut) / 9 + 0.1) - fixed);
    // (running onto the star and straight into the leap, and on from the far bank, at the real run's speed and clip, as all
    // 28 crossings in the real game's traces: nobody stops on the star)
    const tIn = hanging ? 0 : Math.max(0.05, runIn / RUN_SPEED), tOut = Math.max(0.15, runOut / RUN_SPEED);
    const runTo = (A, B, T) => { const L = chainPose([A, B]), hy = Math.atan2(B.x - A.x, B.z - A.z); return (t) => ({ ...L(t), fx: { yaw: hy + Math.PI, snapYaw: true, clip: RUN_CLIP, clipF: t * T * 60 } }); };
    const start = runTo(P0, edgeIn, tIn), walkOut = runTo(edgeOut, P1, tOut);
    const leave = th(VINE.letGo), letGo = v.hang(leave);
    const parts = [];
    if (hanging) { // already on the vine (it was swinging while the die rolled): ease into the real swing, then on as below
      parts.push([0.4, (t) => { const a = this.ropeTheta + (th(VINE.swing) - this.ropeTheta) * ease(t); this.swinging = true; this.ropeTheta = a; return air(v.hang(a), VINE.hang + t * 0.3); }]);
    } else {
      parts.push([tIn, (t) => { this.ropeFree = null; this.swinging = true; this.ropeTheta += (th(0) - this.ropeTheta) * 0.2; return start(t); }]);
      const reach = flat(edgeIn, v.hang(th(0))); // (the vine hangs nearer one bank: from the far side it is a longer leap)
      parts.push([Math.max(VINE.hang, reach / 20), (t) => { const tau = t * VINE.hang; this.swinging = true; this.ropeTheta = th(tau); return air(hop(edgeIn, v.hang(th(tau)), ease(t), 0.8 + reach * 0.1), tau); }]);
      parts.push([VINE.swing - VINE.hang, (t) => { const tau = VINE.hang + t * (VINE.swing - VINE.hang); this.swinging = true; this.ropeTheta = th(tau); return air(v.hang(th(tau)), tau); }]);
    }
    parts.push([VINE.letGo - VINE.swing, (t) => { const tau = VINE.swing + t * (VINE.letGo - VINE.swing); this.swinging = true; this.ropeTheta = th(tau); return air(v.hang(th(tau)), tau); }]);
    parts.push([tLand - VINE.letGo, (t) => {
      if (this.swinging) { this.swinging = false; this.ropeFree = { t: 0, phase: Math.PI * (VINE.letGo - VINE.back), w: Math.PI, amp: A * sgn }; } // the vine swings on by itself
      const tau = VINE.letGo + t * (tLand - VINE.letGo), d = flat(letGo, edgeOut);
      return air(hop(letGo, edgeOut, t, 2.5 + d * 0.12), tau, { groundY: t < 0.5 ? v.riverY : edgeOut.y });
    }]);
    parts.push([VINE.end - tLand, (t) => { this.swinging = false; const tau = tLand + t * (VINE.end - tLand); return { ...edgeOut, fx: { yaw, ...vineClip(tau) } }; }]);
    parts.push([tOut, (t) => { this.swinging = false; return walkOut(t); }]);
    const total = parts.reduce((a, q) => a + q[0], 0);
    return { ms: total * 1000, pose: sequence(parts) };
  }

  /**
   * Across the pool: hop from one floating crate (or barrel) to the next, as the real game: a hop (pm405_02, in the
   * air) and a moment standing on each (pm011_08), about 0.7 s a crate. If the wrong lane was picked, one breaks under
   * them and it is a swim (pm001_01, as the real game) to the far side. Returns { ms, pose }.
   */
  poolPose(chain, fwd, pending) {
    const c = this.sp.crates, li = pending ? pending.picked : 0, lane = c.lanes[li], P0 = chain[0], P1 = chain[chain.length - 1];
    const order = lane.spots.map((p, k) => ({ p: { x: p.x, y: c.top, z: p.z }, k })); if (!fwd) order.reverse();
    const inB = fwd ? lane.a : lane.b, outB = fwd ? lane.b : lane.a;
    const yaw = Math.atan2(outB.x - inB.x, outB.z - inB.z);
    const jump = (from, to, h) => (t) => ({ ...hop(from, to, t, h), fx: { yaw, groundY: c.water, clip: 'pm405_02', clipF: 1 } });
    const ride = (k) => { const m = this.o && this.o.floaters && this.o.floaters[li] && this.o.floaters[li][k]; if (m && m.userData.bob) m.userData.bob.on = true; return this.floaterBob(li, k); };
    const stand = (at, gy, k) => () => { const dy = k == null ? 0 : ride(k); return { ...at, y: at.y + dy, fx: { yaw, groundY: gy + dy, clip: 'pm011_08' } }; };
    const parts = [[flat(P0, inB) / 12 + 0.1, chainPose([P0, inB])]];
    const bad = pending && !pending.safe ? Math.min(order.length - 1, pending.hit) : -1;
    const fall = this.crateFall = bad >= 0 ? { li, done: false, who: null } : null; // (it gives way the moment they fall, and comes back when they climb out: updateFloaters)
    let at = inB;
    for (let i = 0; i < order.length; i++) {
      const from = at, to = order[i].p, k = order[i].k;
      parts.push([0.4, jump(from, to, 2.2)]);
      at = to;
      if (i === bad) { // crack: this one gives way under the player
        const swimY = c.water - 2.9, sunk = { x: to.x, y: swimY, z: to.z }, shore = { x: outB.x, y: swimY, z: outB.z };
        parts.push([0.2, stand(to, to.y, k)]);
        parts.push([0.35, (t) => { if (!fall.done) { this.breakFloater(li, k); fall.done = true; } return { ...lerp3(to, sunk, t), fx: { yaw, groundY: c.water, clip: 'pm001_01', clipF: t * 20 } }; }]);
        parts.push([flat(sunk, shore) / 7, (t) => { const p = lerp3(sunk, shore, t); p.y += Math.sin(t * 40) * 0.12; return { ...p, fx: { yaw, tilt: 0.3, clip: 'pm001_01', groundY: swimY } }; }]);
        parts.push([0.4, jump(shore, outB, 1.5)]);
        at = null; break;
      }
      parts.push([0.3, stand(to, to.y, k)]);
    }
    if (at) parts.push([0.4, jump(at, outB, 2.2)], [0.2, stand(outB, outB.y)]);
    parts.push([flat(outB, P1) / 12 + 0.1, chainPose([outB, P1])]);
    return { ms: parts.reduce((x, q) => x + q[0], 0) * 1000, pose: sequence(parts) };
  }

  breakFloater(li, k) {
    if (!this.o) return;
    const m = this.o.floaters[li][k];
    if (!m.visible) return;
    m.visible = false; this.burst({ x: m.position.x, y: this.sp.crates.water, z: m.position.z }, 12);
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const s = this.s, sp = this.sp, o = this.o;
    if (this.glints && this.glints.length) this.updateGlints(dt);
    this.updateFloaters(dt);
    // swinging on the vine while the dice roll
    if (this.vine) {
      const pawn = s.pawns[this.vine.slot], v = sp.swing;
      this.vine.t += dt;
      if (this.vine.rec === undefined) this.vine.rec = vineRecording(); // (the real game's: the leap, hanging on, the swings)
    }
    const rv = this.vine && this.vine.rec;
    if (rv) { // the real game's, as recorded: the last swing loops until the roll is in
      const pawn = s.pawns[this.vine.slot], t = this.vine.t, tt = t < rv.b ? t : rv.a + ((t - rv.a) % (rv.b - rv.a)), smp = rv.sample(tt);
      if (pawn && smp) {
        const P = this.vineRecPose(smp);
        pawn.fx = { x: P.x, y: P.y, z: P.z, ...P.fx }; pawn.x = P.x; pawn.y = P.y; pawn.z = P.z; pawn.yaw = pawn.faceYaw = P.fx.yaw;
        const c = rv.cam(Math.min(t, rv.a)); if (c) { s.camHold = { ...c, ease: 0.6 }; s.snapCamera = true; } // (eased into from the board camera as they reach it; then held still while the last swing loops until the roll: a looping recorded camera crept forward and jumped back each loop)
      }
    } else if (this.vine) {
      const pawn = s.pawns[this.vine.slot], v = sp.swing;
      const th = -SWING_AMP * 0.8 * Math.cos(this.vine.t * VINE_W);
      this.ropeTheta = th; this.swinging = true;
      if (pawn) {
        const t = this.vine.t, h = v.hang(th), k = ease(clamp01(t / (VINE.hang + 0.1))), p = k < 1 ? hop(this.vine.from, h, k, 1.6) : h;
        // the real game's clips: the leap (pm405_01), hanging on (pm001_13), then the swings in time with the vine
        const c = t < VINE.hang ? { clip: 'pm405_01', clipF: t * 60 } : t < VINE.swing ? { clip: 'pm001_13', clipF: Math.min(9, (t - VINE.hang) * 60) } : swingClip(t * VINE_W);
        pawn.fx = { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(v.u.x, v.u.z), ...c, groundY: v.riverY };
        pawn.x = p.x; pawn.y = p.y; pawn.z = p.z; // the move that follows starts from the vine
      }
    } else if (!this.swinging && this.ropeFree) { // let go of: it swings on by itself and dies down
      const f = this.ropeFree; f.t += dt;
      this.ropeTheta = -(f.amp || SWING_AMP) * Math.cos(f.phase + f.w * f.t) * Math.exp(-0.55 * f.t);
      if (f.t > 9) this.ropeFree = null;
    } else if (!this.swinging) this.ropeTheta *= Math.max(0, 1 - dt * 2.5);
    let ropeLen = 1;
    if (o && this.swinging) { // (the vine's end goes to where the Mii's hands are: the recorded Mii hung from the real game's vine, so the vine is aimed and stretched to meet the hands instead of the other way round)
      const hold = Object.values(s.pawns || {}).find((p) => p && p.fx && /^pm(001_13|434_0[12])$/.test(p.fx.clip || ''));
      const H = hold && this.handsOf(hold), v = sp.swing;
      if (H) {
        const along = (H.x - v.pivot.x) * v.u.x + (H.z - v.pivot.z) * v.u.z, down = Math.max(0.1, v.pivot.y - H.y), want = Math.atan2(along, down), len = Math.min(1.6, Math.max(0.5, Math.hypot(along, down) / v.L));
        this.caught = (this.caught || 0) + dt; const k = this.caught < 0.25 ? Math.min(1, dt * 12) : 1; // (just caught: the vine comes to their hands over a few frames, not in one)
        this.ropeTheta = (this.ropeHeld == null ? this.ropeTheta : this.ropeHeld) + (want - (this.ropeHeld == null ? this.ropeTheta : this.ropeHeld)) * k; this.ropeHeld = this.ropeTheta;
        this.ropeLenNow = (this.ropeLenNow || 1) + (len - (this.ropeLenNow || 1)) * k; ropeLen = this.ropeLenNow;
      }
    } else { this.ropeHeld = null; this.ropeLenNow = 1; }
    if (o) { o.rope.quaternion.setFromAxisAngle(o.ropeAxis, this.ropeTheta); const k = o.rope.userData.len0 || (o.rope.userData.len0 = o.rope.scale.y || 1); o.rope.scale.y = k * (this.swinging ? ropeLen : 1); }
    // walking up to where the challenge is faced
    if (this.walkTo) {
      const pawn = s.pawns[this.walkTo.slot], to = this.walkTo.to;
      if (pawn) {
        const d = flat(pawn, to), stepLen = Math.min(d, dt * 9);
        if (d > 0.05) { pawn.x += (to.x - pawn.x) / d * stepLen; pawn.z += (to.z - pawn.z) / d * stepLen; pawn.y += (to.y - pawn.y) * Math.min(1, stepLen / d); s.place(pawn); }
      }
    }
    // the spike ball rolling down the whole stretch without stopping, past the players hiding in the tunnel mouth,
    // and over the edge at the end
    if (this.chase && o) this.updateChase(dt);
    if (this.afterChase) { // the ball has gone: hold the last shot a moment, then cut back to the follow camera (unless the count-down took over)
      const h = this.afterChase; h.t -= dt;
      if (this.counting || this.countWaiting || this.chase) this.afterChase = null;
      else if (h.t <= 0) { this.afterChase = null; if (s.camHold === h.hold || !s.camHold) { s.camHold = null; s.runHold = false; s.snapCamera = true; } }
      else if (h.hold) s.camHold = h.hold;
    }
    if (this.jawAnim && o && o.jaws) { // the statue shuts its mouth on the new ball
      const j = this.jawAnim; j.t += dt; o.jaws.pose('close', j.t * JAW_FPS);
      if (j.t >= jawSecs(SPIKE_HEAD, 'close')) { o.jaws.rest(); this.jawAnim = null; }
    }
    this.updateHidden();
    // bits flying about
    for (const d of this.debris) {
      if (d.t > 3.2) continue;
      d.t += dt; d.vy -= 26 * dt;
      d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt;
      if (d.m.position.y < d.floor) { d.m.position.y = d.floor; if (d.vy < -2) { d.vy = -d.vy * 0.38; d.spin *= 0.6; } else d.vy = 0; d.vx *= 0.8; d.vz *= 0.8; }
      else { d.m.rotation.x += d.spin * dt; d.m.rotation.z += d.spin * 0.7 * dt; }
      const k = d.t > 2.4 ? Math.max(0, 1 - (d.t - 2.4) / 0.8) : 1; d.m.scale.set(1.4 * k, 1.4 * k, 1.4 * k);
      if (d.t > 3.2) d.m.visible = false;
    }
    if (this.debris.length && this.debris.every((d) => d.t > 3.2)) this.debris = [];
  }
}
