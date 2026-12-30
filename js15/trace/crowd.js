// The twelve Miis who cheer at the sides of the picture: the game's small Mii, its cheer, where each stands and which frame of
// the cheer it is at, all as recorded. Who they are is ours: the guest Miis, in their favourite colours.
import { makeModel } from './wiiModel.js';
import { GUEST_MIIS, parseMii, FAVORITE_COLORS, SKIN_COLORS } from '../world/miic.js';

const f32 = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); };

export class Crowd {
  constructor(scene, who) {
    const T = scene.T; this.on = false; this.scene = new T.Scene(); const F = scene.miiRenderer;
    this.scene.add(new T.HemisphereLight(0xffffff, 0xb0b0b0, 1.0 * scene.LK));
    this.cam = new T.OrthographicCamera(-426.667, 426.667, 240, -240, 1, 2000); this.cam.position.set(0, 0, 500);
    const pics = [];
    this.who = who.map((w, k) => {
      const mii = parseMii(GUEST_MIIS[k % 12 % GUEST_MIIS.length]), m = makeModel(T, 'np001_01', { lit: true }), hands = ['L', 'R'].map((s) => { const h = makeModel(T, 'np001_hand', { lit: true }); m.bone(`hook_${s}_hand`).add(h.root); return h; });
      const paint = (x) => { for (const o of x.meshes) { const n = o.material.name, c = n === 'wear00' ? FAVORITE_COLORS[mii.favoriteColor] : n === 'skin00' ? SKIN_COLORS[mii.skin] || SKIN_COLORS[0] : null; if (n === 'miiface') continue; if (F && F.bodyMaterial) o.material = F.bodyMaterial(n === 'pants' ? { color: '#181814', pants: true } : { color: c }); else if (c) o.material.color.set(c); } };
      paint(m); hands.forEach(paint);
      // the head: a picture of the Mii's smiling face on a small square, as in the game
      const j = k % 12 % GUEST_MIIS.length + (w.c ? 100 : 0), face = m.meshes.find((o) => o.material.name === 'miiface'); face.visible = false;
      if (F) { pics[j] ||= new T.TextureLoader().load(F.faceIcon(mii.ffl, 256, { face: w.c ? 3 : 1, fov: 9.8762, y: 34.5 })); pics[j].colorSpace = T.SRGBColorSpace; pics[j].flipY = false; face.material = new T.MeshBasicMaterial({ name: 'face', map: pics[j], transparent: true, alphaTest: 0.02, depthWrite: false }); face.visible = true; }
      m.root.matrixAutoUpdate = false; this.scene.add(m.root); return { m, hands, c: w.c || 'np001_01_1', on: w.on, at: f32(w.m), f: f32(w.f) };
    });
    this.pics = pics;
  }
  show(i) {
    this.on = false;
    for (const w of this.who) {
      const k = i - w.on[0], v = i >= w.on[0] && i < w.on[1]; w.m.root.visible = v; if (!v) continue; this.on = true;
      w.m.root.matrix.set(...w.at.subarray(k * 12, k * 12 + 12), 0, 0, 0, 1); w.m.root.matrixWorldNeedsUpdate = true; w.m.pose(w.c, w.f[k]);
    }
  }
  dispose() { for (const w of this.who) { w.m.dispose(); w.hands.forEach((h) => h.dispose()); } this.pics.forEach((p) => p && p.dispose()); }
}
