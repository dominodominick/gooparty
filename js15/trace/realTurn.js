// One whole turn of the real game, copied from its recording frame by frame (assets/board-game-island/real-turn.json, made
// by tools/trace/replay.py): where every Mii is and how each bone stands, the camera, the dice, the dragon wall, the rope
// bridge, and when each thing on the screen comes and goes. Nothing here works anything out: it shows frame i.
// Ours: the Miis' faces and colours, the pictures on the spaces, and the look and words of what is written on the screen.
import { loadModels, makeModel, warmPictures, rawTexture } from './wiiModel.js';
import { diceLook } from './diceLook.js';
import { useMiiClips, miiPoser } from './miiPose.js';
import { app } from '../app.js';
import { PLAYER_COLORS } from '../config.js';
import { MII_NECK } from '../world/miis.js';
import { WP_NECK } from '../world/wpMii.js';

const U = 0.016;                                        // the game's units -> the scene's
const f32 = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); };
let loading = null;
export function loadRealTurn(base = 'assets/board-game-island/') {
  const get = (n) => fetch(base + n).then((r) => { if (!r.ok) throw new Error(`${n} ${r.status}`); return r.json(); });
  loading ||= Promise.all([get('real-turn.json'), get('mii-clips.json'), loadModels(base).then(warmPictures)]).then(([turn, clips]) => { useMiiClips(clips); return turn; });
  return loading;
}

export class RealTurn {
  constructor(scene, data) {
    const T = scene.T; this.s = scene; this.T = T; this.d = data; this.i = 0; this.n = data.n; this.cam = f32(data.cam);
    this.m4 = new T.Matrix4(); this.k = new T.Matrix4().makeScale(U, U, U); this.p = new T.Vector3(); this.q = new T.Quaternion(); this.z = new T.Vector3();
    this.who = Object.entries(data.who).map(([slot, w]) => { const pawn = scene.pawns[slot]; return { pawn, w, m: f32(w.m), pose: miiPoser(T, pawn.group.userData.wp.bones) }; });
    // the board's own moving pieces step aside for the game's
    this.hidden = []; const hide = (o) => { if (o.visible) { o.visible = false; this.hidden.push(o); } };
    const keep = new Set([scene.board.island, scene.board.sky, scene.camera, ...this.who.map((w) => w.pawn.group)]);
    for (const o of scene.scene3d.children) if (!keep.has(o) && !o.isLight) hide(o);
    this.world = new T.Group(); this.world.scale.setScalar(U); scene.scene3d.add(this.world);
    this.flat = new T.Scene(); this.flat.add(new T.HemisphereLight(0xffffff, 0xb0b0b0, 1.0 * scene.LK), this.sun = new T.DirectionalLight(0xffffff, 0.7 * scene.LK)); this.sun.position.set(-250, 1000, 750); // (the game's own lamp for the dice)
    this.flatCam = new T.OrthographicCamera(-426.667, 426.667, 240, -240, 100, 10000); this.flatCam.position.set(0, 1850, 1000); this.flatCam.lookAt(0, 100, 0);
    this.things = []; const own = new Set();
    const inMap = new Set(); scene.board.island.traverse((o) => { if (/^m001_/.test(o.name)) inMap.add(o.name); });
    for (const t of data.things) {
      if (/tornado|m001_52|^glow|dice20/.test(t.m)) continue;                          // (kept in memory, not on the picture; the glow behind the bonus die is an effect: not in yet)
      if (inMap.has(t.m) && !t.c && !/m001_36/.test(t.m)) continue;                    // (part of the island already)
      const m = makeModel(T, t.m); if (!m) continue;
      if (/^op001_dice0/.test(t.m)) diceLook(T, m, (n) => rawTexture(T, n, /[^b]a$/.test(n) ? [2, 2] : [1, 1]));
      own.add(t.m); m.root.matrixAutoUpdate = false; (t.flat ? this.flat : this.world).add(m.root);
      this.things.push({ ...t, model: m, mats: f32(t.m12), at: 0, seen: -1 });
    }
    scene.board.island.traverse((o) => { if (own.has(o.name) || (o.isMesh && o.parent && own.has(o.parent.name))) hide(o); });
    this.canvas = document.createElement('canvas'); this.canvas.width = 1280; this.canvas.height = 720; this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:6'; app.ui.appendChild(this.canvas);
    this.fovWas = [scene.camera.fov, scene.camera.near, scene.camera.far, scene.scene3d.fog.near, scene.scene3d.fog.far, scene.scene3d.fog.color.getHex()];
    this.sunWas = scene.sun.position.clone(); scene.sun.position.set(-250, 1000, 750); // (the game's first lamp, scene s001_00: the shadows measured in four places of the recording fall exactly along it)
    this.skyWas = scene.board.sky.scale.x; scene.board.sky.scale.setScalar(scene.board.scale);            // (the sky at the game's own size)
    scene.camera.fov = 50; scene.camera.near = 0.112; scene.camera.far = 6000; scene.camera.updateProjectionMatrix();
    scene.scene3d.fog.near = 80; scene.scene3d.fog.far = 960; scene.scene3d.fog.color.set(0x96cdff);   // (the game's own haze)
  }

  dispose() {
    const s = this.s; s.camera.up.set(0, 1, 0); s.board.sky.scale.setScalar(this.skyWas); s.sun.position.copy(this.sunWas); for (const o of this.hidden) o.visible = true; s.scene3d.remove(this.world); for (const t of this.things) t.model.dispose(); this.canvas.remove();
    for (const w of this.who) { w.pawn.group.matrixAutoUpdate = true; w.pawn.group.rotation.order = 'XYZ'; if (w.pawn.fx) w.pawn.fx = null; }
    [s.camera.fov, s.camera.near, s.camera.far, s.scene3d.fog.near, s.scene3d.fog.far] = this.fovWas; s.scene3d.fog.color.setHex(this.fovWas[5]); s.camera.updateProjectionMatrix();
  }

  /** One cut's last picture, for the frames on which the game lets it fade away over the next shot. */
  before(k) {
    this.shots ||= {}; if (this.shots[k]) return this.shots[k];
    const r = this.s.renderer, c = document.createElement('canvas'); this.pose(k); this.s.lightMiis(); this.render(r);
    c.width = r.domElement.width; c.height = r.domElement.height; c.getContext('2d').drawImage(r.domElement, 0, 0); return (this.shots[k] = c);
  }
  /** Show frame i of the recording. */
  show(i) {
    i = Math.max(0, Math.min(this.n - 1, Math.floor(i))); const x = this.d.mix[i], old = x && this.before(x[0]);
    this.pose(i); this.drawOver(i, old, x && x[1]);
  }
  pose(i) {
    const s = this.s, T = this.T; this.i = i;
    for (const w of this.who) {
      const g = w.pawn.group, a = w.m, o = i * 12; g.visible = true;
      this.m4.set(a[o] * U, a[o + 1] * U, a[o + 2] * U, a[o + 3] * U, a[o + 4] * U, a[o + 5] * U, a[o + 6] * U, a[o + 7] * U, a[o + 8] * U, a[o + 9] * U, a[o + 10] * U, a[o + 11] * U, 0, 0, 0, 1);
      this.m4.decompose(this.p, this.q, this.z); g.position.copy(this.p); g.quaternion.copy(this.q); g.scale.copy(this.z).multiplyScalar(WP_NECK / MII_NECK);
      Object.assign(w.pawn, { x: this.p.x, y: this.p.y, z: this.p.z });
      w.pose(w.w.c[i].map((c) => [this.d.clips[c[0]], c[1], c[2]])); if (w.pawn.head) w.pawn.head.rotation.set(0, 0, 0);
      this.face(w.pawn, w.w.face[i]);
    }
    for (const t of this.things) {
      let on = false, k = 0; for (const [a, b] of t.on) { if (i >= a && i < b) { on = true; k += i - a; break; } k += b - a; }
      if (t.flat) { on = on && this.d.flatOn.some(([a, b, who]) => i >= a && i < b && who.includes(t.m)); t.model.root.visible = on; } else t.model.root.visible = true; // (off the picture: it stays as it was last seen)
      if (!t.flat && !on) { if (/m001_35/.test(t.m)) t.model.root.visible = false; if (t.seen >= 0) continue; k = 0; }
      t.seen = i; const a = t.mats, o = a.length > 12 ? k * 12 : 0;
      t.model.root.matrix.set(a[o], a[o + 1], a[o + 2], a[o + 3], a[o + 4], a[o + 5], a[o + 6], a[o + 7], a[o + 8], a[o + 9], a[o + 10], a[o + 11], 0, 0, 0, 1); t.model.root.matrixWorldNeedsUpdate = true;
      if (t.c) t.model.pose(t.c[k][0], t.c[k][1]); else t.model.pose(null, 0);
    }
    const c = this.cam, o = i * 9, v = s.camera; v.up.set(c[o + 6], c[o + 7], c[o + 8]); v.position.set(c[o] * U, c[o + 1] * U, c[o + 2] * U); v.lookAt(c[o + 3] * U, c[o + 4] * U, c[o + 5] * U); v.updateMatrixWorld();
    for (const t of this.things) if (!t.flat) t.model.face(v);
    void T;
  }

  face(p, n) { const cm = p.fflHead && p.fflHead.userData && p.fflHead.userData.charModel; if (!cm || (p.face || 0) === n) return; try { cm.setExpression(n); p.face = n; } catch (e) { /* a head without that face */ } }

  render(renderer) {
    const s = this.s;
    for (const w of this.who) { const g = w.pawn.group; g.updateMatrixWorld(true); if (g.userData.badge) g.userData.badge.visible = false; if (g.userData.shadow) s.placeShadow(w.pawn, g.userData.shadow, false); }
    renderer.autoClear = true; renderer.render(s.scene3d, s.camera); renderer.autoClear = false; renderer.clearDepth(); renderer.render(this.flat, this.flatCam); renderer.autoClear = true;
  }

  /** What is written on the picture: the game's places, sizes, times and see-through; our lettering. (640 x 480 there, 1280 x 720 here.) */
  drawOver(i, old = null, howMuch = 0) {
    const g = this.canvas.getContext('2d'), X = (x) => x * 2, Y = (y) => y * 1.5, u = this.d.ui, font = '"M PLUS Rounded 1c","Arial Rounded MT Bold","Trebuchet MS",sans-serif'; g.clearRect(0, 0, 1280, 720); if (old) { g.globalAlpha = howMuch; g.drawImage(old, 0, 0, 1280, 720); g.globalAlpha = 1; }
    const black = this.d.black && this.d.black[i]; 
    const text = (s, x0, y0, x1, y1, a, edge, fill = '#fff', size = 1) => { const h = (Y(y1) - Y(y0)) * size; g.save(); g.globalAlpha = a / 255; g.font = `900 ${h}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.translate((X(x0) + X(x1)) / 2, (Y(y0) + Y(y1)) / 2 + h * 0.05); g.lineWidth = h * 0.24; g.strokeStyle = edge; g.strokeText(s, 0, 0); g.fillStyle = fill; g.fillText(s, 0, 0); g.restore(); };
    const nm = u.name[i]; if (nm) { const slot = this.d.turnOf.filter(([f]) => f <= i).at(-1)[1], y = Y(nm[1]), h = Y(nm[3]) - y, w = X(nm[2]) - X(nm[0]), G = g.createLinearGradient(X(nm[0]), 0, X(nm[2]), 0), c = PLAYER_COLORS[slot].hex; G.addColorStop(0, c + '00'); G.addColorStop(0.2, c); G.addColorStop(0.8, c); G.addColorStop(1, c + '00'); g.fillStyle = G; g.fillRect(X(nm[0]), y, w, h); if (h > 40) { g.fillStyle = '#fff'; g.font = `800 ${h * 0.6}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.s.nameOf ? this.s.nameOf(slot) : `Player ${slot + 1}`, 640, y + h / 2); } }
    const t = u.title[i]; if (t) text('Challenge!', ...t, '#2b63c9', '#fff', 0.8);
    const N = u.num[i]; if (N) { const say = this.d.says.filter(([f]) => f <= i).at(-1); const seen = []; for (const r of N) if (!seen.some((q) => Math.abs(q[0] + q[2] - r[0] - r[2]) < 8)) seen.push(r); seen.forEach((r, k) => { const v = Array.isArray(say[1]) ? (seen.length > 1 ? say[1][k] : say[1].at(-1)) : say[1]; text(String(v), ...r, say[2] === 'go' ? '#2f9a3c' : '#2b63c9'); }); }
    const S = u.sign[i]; if (S) { const f0 = this.d.signAt, k = Math.min(1, (i - f0) / 14); g.save(); g.globalAlpha = S / 255; g.lineCap = g.lineJoin = 'round'; const P = [[566, 356], [628, 414], [768, 280]], L = [Math.hypot(62, 58), Math.hypot(140, 134)]; let left = (L[0] + L[1]) * k; const Q = [P[0]]; for (let j = 0; j < 2 && left > 0; j++) { const z = Math.min(1, left / L[j]); Q.push([P[j][0] + (P[j + 1][0] - P[j][0]) * z, P[j][1] + (P[j + 1][1] - P[j][1]) * z]); left -= L[j]; } for (const [w, c] of [[52, '#fff'], [34, '#26b832']]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); Q.forEach((q, j) => (j ? g.lineTo(...q) : g.moveTo(...q))); g.stroke(); } g.restore(); }
    if (black) { g.fillStyle = `rgba(0,0,0,${black})`; g.fillRect(0, 0, 1280, 720); }
  }
}
