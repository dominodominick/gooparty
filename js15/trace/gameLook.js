// How the island looks in the real game, all the time (not only while a copied moment plays): the ground, the river and the lava mixed
// as the game mixes them, its haze, the sky at its own size with its two layers of clouds turning, the Miis lit by its own lamps.
// The numbers are the ones realTurn.js uses (read from the game's drawing).
import { gameGround, gameWater } from './ground.js';
import { gameMiis } from './miiLook.js';
import { setLamps } from './wiiModel.js';

const SUN = { island: [-250, 1000, 750], volcano: [-375, 874, -308] };       // (each place's first lamp: the shadows fall along it)
export class GameLook {
  constructor(scene, ground) {
    const T = scene.T, b = scene.board; this.s = scene; this.f = 0; this.miis = [];
    this.parts = [gameGround(T, b.island, ground)]; this.waters = [gameWater(T, b.island, ground), gameWater(T, b.volcano, ground)];
    this.sky = b.sky.scale.x; b.sky.scale.setScalar(b.scale);
    this.clouds = []; b.sky.traverse((o) => {
      if (!o.isMesh || !/^mr001m010/.test(o.material.name)) return;
      const was = o.material, m = o.material = was.clone(); m.map = m.map.clone(); m.map.needsUpdate = true; m.map.matrixAutoUpdate = false; m.fog = false;
      this.clouds.push({ o, was, map: m.map, order: o.renderOrder }); if (/_2/.test(was.name)) o.renderOrder = 55;            // (the lower layer is laid over everything below it)
    });
    const v = scene.camera; this.lens = [v.near, v.far]; v.near = 0.112; v.far = 6000; v.updateProjectionMatrix();
    this.dress(); this.place(scene.ambience || 'island');
  }
  /** The Miis whose heads are in by now (they load a moment later than the island). */
  dress() { for (const d of this.miis) d.dispose(); this.miis = [gameMiis(this.s.T, Object.values(this.s.pawns || {}).filter((p) => p && p.group))]; }
  /** While the volcano has erupted: its grey sky, brown haze and a little red over everything, as the game keeps them till the spaces cool down. */
  erupt(on) {
    this.angry = on; this.tint = on ? [255, 0, 0, 0.125] : null; this.s.board.sky.traverse((o) => { if (o.name === 'm001_42') o.visible = on; if (o.name === 'm001_05') o.visible = !on; }); this.place(this.s.ambience);
  }
  /** That red, over the finished picture. */
  wash(renderer) {
    if (!this.tint || this.s.ambience === 'volcano') return; const T = this.s.T;
    this.film ||= (() => { const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { c: { value: new T.Vector4() } }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform vec4 c; void main() { gl_FragColor = c; }', transparent: true, depthTest: false, depthWrite: false })); m.frustumCulled = false; const q = new T.Scene(); q.add(m); q.m = m; return q; })();
    const [r, g, b, a] = this.tint; this.film.m.material.uniforms.c.value.set(r / 255, g / 255, b / 255, a); renderer.autoClear = false; renderer.render(this.film, this.s.camera); renderer.autoClear = true;
  }
  /** On the island, or inside the volcano. */
  place(where) {
    const s = this.s; setLamps(where === 'volcano' ? 'volcano' : 'island'); s.sun.position.set(...SUN[where === 'volcano' ? 'volcano' : 'island']);
    Object.assign(s.scene3d.fog, { near: 80, far: 960 }); s.scene3d.fog.color.set(this.angry && where !== 'volcano' ? 0xe6c3be : 0x96cdff);
  }
  update(dt) {
    this.f += dt * 60; for (const w of this.waters) w.at(this.f);
    const a = this.f * 0.018 * Math.PI / 180, c = Math.cos(a), n = Math.sin(a);
    for (const { map } of this.clouds) map.matrix.set(c, -n, 0.5 - 0.5 * (c - n), n, c, 0.5 - 0.5 * (n + c), 0, 0, 1);
  }
  dispose() {
    for (const p of [...this.parts, ...this.waters, ...this.miis]) p.dispose();
    for (const c of this.clouds) { c.map.dispose(); c.o.material.dispose(); c.o.material = c.was; c.o.renderOrder = c.order; }
    const v = this.s.camera; [v.near, v.far] = this.lens; v.updateProjectionMatrix(); if (this.s.board) this.s.board.sky.scale.setScalar(this.sky); setLamps('island');
  }
}
