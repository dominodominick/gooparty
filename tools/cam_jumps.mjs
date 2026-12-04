// Usage: serve the repo (python3 -m http.server 8770), then: [PLAN=plus4,ufo,roll:5] [VINE=5] node tools/cam_jumps.mjs SECONDS; python3 tools/cam_jumps.py
// Plays a real offline game (you + 1 CPU), logs the camera and both Miis every frame (out/frames.json) and where each held camera was set (out/stacks.json).
// real offline game (me + CPU): logs per-frame camera and pawn jumps
import { createRequire } from 'node:module';
import fs from 'node:fs';
fs.mkdirSync('out', { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const SECS = +(process.argv[2] || 150);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 480, height: 270 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
await p.goto(`http://127.0.0.1:8770/__local_game.html`);
await p.waitForFunction(async () => { const { app } = await import('/js15/app.js'); return !!app.scene; }, null, { timeout: 60000, polling: 250 });
await p.evaluate(async () => {
  const { app } = await import('/js15/app.js'); const { Session } = await import('/js15/session.js');
  const s = await Session.createHost({ name: 'Me', key: 'testkey12345', offline: true }); app.setSession(s);
  s.addNpc(); s.startGame('board');
});
for (let i = 0; i < 200; i++) { const ok = await p.evaluate(async () => { const { app } = await import('/js15/app.js'); const s = app.scene; return !!(s && s.board && s.pawns && s.pawns[0]); }); if (ok) break; await p.waitForTimeout(500); }
await p.evaluate(async () => {
  const { app } = await import('/js15/app.js'); const s = app.scene; const proto = Object.getPrototypeOf(s); const up = proto.update;
  window.__F = []; window.__S = {}; let t = 0; let _ch = s.camHold;
  Object.defineProperty(s, 'camHold', { get() { return _ch; }, set(v) { if (window.__SETS && window.__SETS.length < 4000) window.__SETS.push([+t.toFixed(3), v ? (v.__id || 'new') : String(v), new Error().stack.split('\n').slice(2, 5).map((l) => l.trim().replace(/http:\/\/127.0.0.1:8770\/js15\//, '')).join(' | ')]); if (v && typeof v === 'object' && !v.__id) { v.__id = Math.random().toString(36).slice(2, 6); window.__S[v.__id] = new Error().stack.split('\n').slice(2, 7).map((l) => l.trim().replace(/http:\/\/127.0.0.1:8770\/js15\//, '')).join(' | '); } _ch = v; }, configurable: true });
  s.update = function (dt) { up.call(this, dt); t += dt; const c = this.camera.position, h = this.camHold;
    const A = this.anim, I = A && (A.inner || A); let lgInfo = '';
    if (I && I.legs && I.dur) { const u = Math.min(1, (A.t || 0) / (A.dur || I.dur)); let ms = Math.min(1, u / (I.moveFrac || 1)) * I.legsTotal; let j = I.legs.length - 1; for (let i = 0; i < I.legs.length; i++) { if (ms <= I.legs[i].ms) { j = i; break; } ms -= I.legs[i].ms; } lgInfo = ' leg' + j + '/' + I.legs.length + ':' + I.legs[j].kind + ':' + (I.legs[j].ms ? (ms / I.legs[j].ms).toFixed(2) : '-'); }
        const lab = this.anim ? ((e) => e ? e.t + (e.mode ? ':' + e.mode : '') + (e.fx ? ':' + e.fx : '') + (e.land ? ':' + e.land : '') + (e.moment ? ':' + e.moment : '') : 'anim')(this.lastEv) + (this.anim.replayed ? ' REC ' + this.anim.replayed.key : '') + lgInfo : (this.recHold ? 'HOLD ' + this.recHold.h.src : '-');
    window.__F.push([+t.toFixed(3), +dt.toFixed(3), c.x, c.y, c.z, ...[0, 1].map((i) => this.pawns[i] || {x:0,y:0,z:0}).map((q) => { const f = q.group ? q.group.position : q; return [f.x, f.y, f.z]; }).flat(), h ? (h.__id || (h.__id = Math.random().toString(36).slice(2, 6))) : (this.rcName || 'own'), lab]);
  };
});
const PLAN = (process.env.PLAN || '').split(',').filter(Boolean); let lastPlan = 0;
if (process.env.VINE) await p.evaluate(async () => { const { app } = await import('/js15/app.js'); app.scene.s.game.board.rigNext = 7; window.__rig2 = false; window.__SETS = []; });
const T0 = Date.now();
while ((Date.now() - T0) / 1000 < SECS) {
  const ready = await p.evaluate(async () => { const { app } = await import('/js15/app.js'); return app.scene.devReady(); });
  if (ready && PLAN.length && PLAN[0].startsWith('roll:')) { const n = PLAN.shift().slice(5); console.log('rig', n, ((Date.now() - T0) / 1000).toFixed(1)); await p.evaluate(async (n) => { const { app } = await import('/js15/app.js'); app.scene.devDo('roll', n); }, n); }
  if (ready && PLAN.length && Date.now() - lastPlan > 8000) { const k = PLAN.shift(); lastPlan = Date.now(); console.log('jump', k, ((Date.now() - T0) / 1000).toFixed(1)); await p.evaluate(async (k) => { const { app } = await import('/js15/app.js'); app.scene.devDo('land', k); }, k); await p.waitForTimeout(1500); continue; }
  if (process.env.VINE) await p.evaluate(async (n) => { const { app } = await import('/js15/app.js'); const s = app.scene; if (s.fx && s.fx.vine && !window.__rig2) { window.__rig2 = true; s.s.game.board.rigNext = n; } }, Number(process.env.VINE));
  await p.evaluate(async () => { const { app } = await import('/js15/app.js'); const s = app.scene; if (s.canStop()) s.doStop(); if (s.canChoose && s.canChoose()) app.session.choose(0); });
  await p.waitForTimeout(400);
}
const F = await p.evaluate(() => window.__F); fs.writeFileSync('out/sets.json', JSON.stringify(await p.evaluate(() => window.__SETS || []))); fs.writeFileSync('out/stacks.json', JSON.stringify(await p.evaluate(() => window.__S)));
fs.writeFileSync('out/frames.json', JSON.stringify(F));
console.log('frames', F.length, 'errors', errs.length, errs.slice(0, 3));
await b.close();
