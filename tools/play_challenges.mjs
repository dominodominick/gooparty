// Usage: serve the repo (python3 -m http.server 8770), then
//   node tools/play_challenges.mjs out/ '[["dragon",2],["crates",3,0],["final",6]]'
// Each entry: [challenge, roll to rig, crate path]. Writes out/live.txt (camera, hold, events every tick) and screenshots.
// Plays a real offline game (you + 1 CPU) and goes through each challenge with the dev tools, logging the camera.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const D = process.argv[2] || 'game/';
const plan = JSON.parse(process.argv[3] || '[["vine",3]]');
fs.mkdirSync(D, { recursive: true });
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
await p.goto(`http://127.0.0.1:8770/__local_game.html`);
await p.waitForFunction(async () => { const { app } = await import('/js15/app.js'); return !!app.scene; }, null, { timeout: 60000, polling: 250 });
await p.evaluate(async () => {
  const { app } = await import('/js15/app.js'); const { Session } = await import('/js15/session.js');
  const s = await Session.createHost({ name: 'Me', key: 'testkey12345', offline: true }); app.setSession(s);
  s.addNpc(); s.startGame('board');
});
for (let i = 0; i < 200; i++) { const ok = await p.evaluate(async () => { const { app } = await import('/js15/app.js'); const s = app.scene; return !!(s && s.board && s.pawns && s.pawns[0]); }); if (ok) break; await p.waitForTimeout(500); }
const st = async () => p.evaluate(async () => { try {
  const { app } = await import('/js15/app.js'); const s = app.scene, ss = app.session, g = ss.game.board;
  const P = s.pawns[0], c = s.camera.position, h = s.camHold, ctl = s.control;
  const ban = (app.ui.querySelector('.banner, #banner') || {}).textContent || '';
  return { cam: [c.x, c.y, c.z].map((v) => +v.toFixed(1)), hold: h ? [h.x, h.y, h.z].map((v) => +(+v).toFixed(1)) : null, me: `${P.track}${P.idx}`, meXYZ: [P.x, P.y, P.z].map((v) => +v.toFixed(1)),
    anim: s.anim ? ((e) => e ? e.t + (e.mode ? ':' + e.mode : '') + (e.fx ? ':' + e.fx : '') + (e.land ? ':land.' + e.land : '') + (e.moment ? ':' + e.moment : '') : 'anim')(s.lastEv) + (s.anim.replayed ? ' REC ' + s.anim.replayed.key : ' OWN') : (s.recHold ? 'HOLD ' + s.recHold.h.src : '-'),
    q: s.queue.length, ctl: ctl ? `${ctl.type}:${ctl.slot}${ctl.purpose ? ':' + ctl.purpose : ''}` : null, step: g.step ? `${g.step.kind}:${g.step.purpose || ''}` : null, cur: g.current(), pos: g.positions[0] ? `${g.positions[0].track}${g.positions[0].idx}` : null,
    ban: ban.trim().slice(0, 60), clip: (P.fx && P.fx.clip) || (P.wp && P.wp.clip) || '', canStop: s.canStop(), canChoose: s.canChoose ? s.canChoose() : false, devReady: s.devReady(), fxActive: s.fx.active ? s.fx.active.kind : null };
} catch (e) { return { err: String(e.stack).slice(0, 300) }; } });
const log = []; let T0 = Date.now(), shot = 0;
const tick = async (tag) => { const x = await st(); const t = ((Date.now() - T0) / 1000).toFixed(1); log.push(`${t} [${tag}] ${JSON.stringify(x)}`); fs.appendFileSync(D + 'live.txt', log[log.length - 1] + '\n'); return x; };
const waitFor = async (fn, tag, maxS = 240, shots = false) => {
  const t0 = Date.now();
  while ((Date.now() - t0) / 1000 < maxS) { const x = await tick(tag); if (shots) await p.screenshot({ path: `${D}${tag}_${String(shot++).padStart(3, '0')}.png` }); if (fn(x)) return x; await p.waitForTimeout(shots ? 400 : 700); }
  log.push('TIMEOUT ' + tag); return null;
};
for (const [kind, roll, choose] of plan) {
  const tag = `${kind}${roll}`;
  shot = 0;
  // wait for my dice to spin on a normal roll
  if (!await waitFor((x) => x.devReady, 'wait-' + tag, 400)) break;
  await p.evaluate(async ([kind, roll]) => { const { app } = await import('/js15/app.js'); const s = app.scene; s.s.game.board.rigNext = roll; s.devDo('land', kind); }, [kind, roll]);
  // now play it: stop my dice when they spin, choose option when asked; until it's the CPU's turn and my move is done
  let stopped = 0;
  const t0 = Date.now();
  while ((Date.now() - t0) / 1000 < 90) {
    const x = await tick(tag); await p.screenshot({ path: `${D}${tag}_${String(shot++).padStart(3, '0')}.png` });
    if (x.canStop) { await p.evaluate(async (roll) => { const { app } = await import('/js15/app.js'); const s = app.scene; s.s.game.board.rigNext = roll; s.doStop(); }, roll); stopped++; log.push('  STOP pressed (rig ' + roll + ')'); }
    if (x.canChoose) { await p.evaluate(async (c) => { const { app } = await import('/js15/app.js'); app.session.choose(c); }, choose || 0); log.push('  CHOSE ' + (choose || 0)); }
    if (stopped && x.cur !== 0 && x.q === 0 && x.anim === '-') break;
    await p.waitForTimeout(450);
  }
  // a few seconds into the CPU's turn: is the camera free again?
  for (let k = 0; k < 6; k++) { await tick(tag + '-after'); await p.screenshot({ path: `${D}${tag}_${String(shot++).padStart(3, '0')}.png` }); await p.waitForTimeout(800); }
}
fs.writeFileSync(D + 'log.txt', log.join('\n') + '\nERRORS:\n' + errs.join('\n'));
console.log('done', log.length, 'errors', errs.length);
await b.close();
