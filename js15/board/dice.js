// The real game's dice, in front of everything, seen flat (no perspective) by their own camera, as the game draws them. They spin at exactly 7
// degrees a frame about two axes; a stop is one of the recorded throws (throws.json), turned so that the right face is up.
import { makeModel } from './wiiModel.js';
import { at } from './film.js';

const D2R = Math.PI / 180, SIZE = 0.8, REST = 250, SIDE = 78;
/** What is on each side of a die: +x, -x, +y, -y, +z, -z. */
const PIPS = [3, 4, 5, 2, 1, 6], BACK = [6, 6, 5, 5, 4, 4], GOOD = [false, true, true, false, false, true];
const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], UPS = [[0, 1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [0, 1, 0], [0, 1, 0]];
/** The bonus dice, best first: the game's three, and ours for a 4th and 5th place in games of more than four. */
const TIER = { gold: ['op001_dice01', 0xffd75e], platinum: ['op001_dice01', 0xe6f2ff], silver: ['op001_dice01', 0xc3c9d2], copper: ['op001_dice01', 0xe09a62], wood: ['op001_dice01', 0xb98a5a] };

export class DiceBox {
  constructor(T) {
    this.T = T; this.scene = new T.Scene(); this.dice = []; this.throws = null;
    const LK = parseInt(T.REVISION, 10) >= 155 ? Math.PI : 1;
    this.scene.add(new T.HemisphereLight(0xffffff, 0xa8a8b0, 0.95 * LK)); const s = new T.DirectionalLight(0xffffff, 0.45 * LK); s.position.set(-0.4, 1, 0.8); this.scene.add(s);
    this.camera = new T.OrthographicCamera(-426.667, 426.667, 240, -240, 100, 10000); this.camera.up.set(0, 0.496, -0.868); this.camera.position.set(0, 1850, 1000); this.camera.lookAt(0, 100, 0);
    this.q = new T.Quaternion(); this.m = new T.Matrix4(); this.e = new T.Euler();
  }
  load(throws, faceUrl) { this.throws = throws; this.faceUrl = faceUrl; }
  clear() { for (const d of this.dice) d.m.dispose(); this.dice = []; }
  render(renderer) { if (!this.dice.length) return; renderer.autoClear = false; renderer.clearDepth(); renderer.render(this.scene, this.camera); renderer.autoClear = true; }

  make(kind, x, i, slots) {
    const T = this.T, name = kind.kind === 'who' ? 'op001_dice20' : kind.kind === 'back' ? 'op001_dice21' : kind.kind === 'dino' ? 'op001_dice10' : kind.kind === 'bonus' ? (TIER[kind.tier] || TIER.gold)[0] : 'op001_dice00';
    const m = makeModel(T, name); if (!m) return null;
    if (kind.kind === 'bonus') for (const p of m.meshes) p.material.color = new T.Color((TIER[kind.tier] || TIER.gold)[1]);
    const d = { m, x, i, kind: kind.kind, f: 0, sign: i % 2 ? -1 : 1, throw: null };
    if (kind.kind === 'who' && slots && slots.length) { // a player's face on every side
      d.sides = AXES.map((_, k) => slots[k % slots.length]);
      m.meshes.forEach((p) => { const k = /b(\d)$/.exec(p.material.name || ''); if (!k || !this.faceUrl) return; const im = new Image(), t = new T.Texture(im); im.onload = () => { t.needsUpdate = true; }; im.src = this.faceUrl(d.sides[Number(k[1]) - 1]); t.flipY = false; if (T.SRGBColorSpace) t.colorSpace = T.SRGBColorSpace; p.material.map = t; p.material.needsUpdate = true; });
    }
    m.root.scale.setScalar(SIZE); this.scene.add(m.root);
    this.dice.push(d); this.turn(d); return d;
  }

  spin(kinds, { slots = null } = {}) {
    this.clear(); if (!this.throws) return;
    const n = kinds.length; kinds.forEach((k, i) => this.make(k, n > 1 ? (i ? SIDE : -SIDE) : 0, i, slots));
  }

  /** The spin: R = Ry(-7t) Rz(45) Rx(-7t) (the second die the other way round). */
  turn(d) {
    const a = -7.02 * d.f * D2R * d.sign; this.e.set(a, a, 45 * D2R * d.sign, 'YZX'); d.m.root.quaternion.setFromEuler(this.e); d.m.root.position.set(d.x, REST, 0);
  }

  /** Stop: each die takes its throw, turned (about itself) so that it ends with its value up. */
  land(list, pick = 0) {
    if (!this.throws) return;
    if (this.dice.length !== list.length) this.spin(list.map((d) => ({ ...d })), { slots: (list.find((d) => d.pool) || {}).pool });
    const set = list.length > 1 ? this.throws.two : this.throws.one, S = set[pick % set.length];
    list.forEach((v, i) => {
      const d = this.dice[i], t = S[i % S.length]; if (!d) return;
      let side = 0;
      if (v.kind === 'who') side = Math.max(0, d.sides ? d.sides.indexOf(v.slot) : 0); else if (v.kind === 'back') side = BACK.indexOf(v.v); else if (v.kind === 'dino') side = GOOD.indexOf(v.good); else side = PIPS.indexOf(v.v);
      const T = this.T, last = new T.Quaternion(...t.q.map((q) => at(q, t.n))).normalize(), up = new T.Vector3(...AXES[side]), top = new T.Vector3(...UPS[side]), want = new T.Matrix4().makeBasis(new T.Vector3().crossVectors(top, up), top, up); // the picture's own right, up and front
      const goal = new T.Matrix4().makeBasis(new T.Vector3(1, 0, 0), new T.Vector3(0, 0, -1), new T.Vector3(0, 1, 0)).multiply(want.transpose()); // ...lie right, away and up
      d.fix = last.clone().invert().multiply(new T.Quaternion().setFromRotationMatrix(goal)); d.from = d.m.root.quaternion.clone(); d.throw = t; d.f = 0;
    });
  }

  update(df) {
    for (const d of this.dice) {
      d.f += df;
      if (!d.throw) { this.turn(d); continue; }
      const t = d.throw, f = Math.min(t.n, d.f), r = d.m.root;
      r.position.set(at(t.x, f) - (t.x[1] ? t.x[1][0] : t.x) + d.x, at(t.y, f), 0);
      this.q.set(...t.q.map((q) => at(q, f))).normalize().multiply(d.fix);
      if (f < 8) r.quaternion.copy(d.from).slerp(this.q, f / 8); else r.quaternion.copy(this.q);
    }
  }
}
