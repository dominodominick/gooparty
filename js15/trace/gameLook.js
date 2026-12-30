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
  /** On the island, or inside the volcano. */
  place(where) {
    const s = this.s; setLamps(where === 'volcano' ? 'volcano' : 'island'); s.sun.position.set(...SUN[where === 'volcano' ? 'volcano' : 'island']);
    Object.assign(s.scene3d.fog, { near: 80, far: 960 }); s.scene3d.fog.color.set(where === 'volcano' ? 0x96cdff : 0x96cdff);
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
