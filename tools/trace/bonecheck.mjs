// Every bone of every Mii on every frame: ours (js15/trace/miiPose.js) against the recording.
//   node tools/trace/bonecheck.mjs bones.json      (bones.json: tools/trace/bonedump.py)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const T = (await import(path.join(root, 'mii/dist/three.js'))).default, { makeWpBody } = await import(path.join(root, 'js15/world/wpMii.js')), { WP_MII } = await import(path.join(root, 'js15/world/wpMiiData.js')), { useMiiClips, miiPoser } = await import(path.join(root, 'js15/trace/miiPose.js'));
useMiiClips(JSON.parse(fs.readFileSync(path.join(root, 'assets/board-game-island/mii-clips.json'))));
const body = makeWpBody(T, WP_MII), pose = miiPoser(T, body.bones), rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const M = (a) => new T.Matrix4().set(...a, 0, 0, 0, 1), dec = (m) => { const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); m.decompose(p, q, s); return { p, q }; };
const by = {}; let n = 0, sum = 0; const all = [];
for (const r of rows) {
  pose(r.c); body.root.updateMatrixWorld(true);
  const iR = M(r.b.nw4r_root).invert(), iO = body.bones.nw4r_root.matrixWorld.clone().invert(); let e = 0, a = 0, at = '';
  for (const k in r.b) { const o = body.bones[k]; if (!o) continue; const x = dec(iR.clone().multiply(M(r.b[k]))), y = dec(iO.clone().multiply(o.matrixWorld)), d = x.p.distanceTo(y.p), g = x.q.angleTo(y.q) * 57.2958; if (d > e) { e = d; at = k; } a = Math.max(a, g); n++; sum += d; }
  all.push(e); const key = r.c.map((c) => c[0]).join(' + '), q = (by[key] ||= { n: 0, e: 0, a: 0 }); q.n++; if (e > q.e) Object.assign(q, { e, at: `${at} P${r.p} frame ${r.f} ${JSON.stringify(r.c)}` }); q.a = Math.max(q.a, a);
}
all.sort((x, y) => x - y);
console.log(`${rows.length} Miis checked, ${n} bones: average ${(sum / n).toFixed(3)} units off, 99 in 100 Miis' worst bone within ${all[Math.floor(all.length * 0.99)].toFixed(2)}, worst of all ${all.at(-1).toFixed(2)} (a Mii is about 150 units tall)`);
for (const [k, q] of Object.entries(by).sort((x, y) => y[1].e - x[1].e).slice(0, Number(process.argv[3] || 12))) console.log(`  ${q.e.toFixed(2)} units, ${q.a.toFixed(1)} deg  ${k}  x${q.n}  ${q.at}`);
