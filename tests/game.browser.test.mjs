// The real page, with the real three.js, island and recordings, in a headless browser: a person plays an offline game.
// Stop and the 1v1 cards really take mouse clicks, moments play, and nothing throws.
// Needs Playwright with Chromium (or Chrome), and a local copy of three.js in __t/ (tests here have no internet): skipped without them.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), skip = (why) => { console.log(`game browser test skipped (${why})`); process.exit(0); };
if (!fs.existsSync(path.join(root, '__t', 'game.html'))) skip('no __t/game.html with a local three.js');
let chromium; for (const from of [import.meta.url, process.env.PLAYWRIGHT_DIR && path.join(process.env.PLAYWRIGHT_DIR, 'x.js')].filter(Boolean)) for (const n of ['playwright', 'playwright-core']) try { chromium ||= createRequire(from)(n).chromium; } catch { /* next */ }
if (!chromium) skip('Playwright is not installed');
const args = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let browser; for (const o of [{ args }, { args, executablePath: '/usr/bin/google-chrome' }]) if (!browser) try { browser = await chromium.launch(o); } catch { /* next */ }
if (!browser) skip('no browser starts');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const page = await browser.newPage({ viewport: { width: 640, height: 400 } }), errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack).slice(0, 400)));
const until = (fn, what, arg) => page.waitForFunction(fn, arg, { timeout: 90000, polling: 50 }).catch(async () => { throw new Error(`timed out waiting for ${what}: ${errors[0] || await page.evaluate(() => { const s = window.app.scene; return JSON.stringify({ ev: s.lastEv, q: s.queue && s.queue.length, ready: s.readyAll }).slice(0, 300); })}`); });
const click = async (sel) => { const b = await page.locator(sel).first().boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; assert.ok(await page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [x, y, sel]), `nothing lies over ${sel}`); await page.mouse.click(x, y); };
try {
  const myFirstRoll = async () => {
    await page.goto(`http://127.0.0.1:${server.address().port}/__t/game.html`);
    await page.click('[data-act=play]'); await page.click('[data-act=offline]'); await page.click('[data-act=add-npc]'); await page.click('[data-act=add-npc]'); await page.click('[data-act=start]');
    await until(() => window.app.sceneName === 'board' && window.app.scene.readyAll, 'the island');
    // whoever is first: the test is about slot 0, so it is their turn
    await page.evaluate(() => { const b = window.app.session.game.board; b.order = [0, ...b.order.filter((x) => x !== 0)]; b.turn = 0; });
    await until(() => window.app.scene.canStop(), 'my dice');
  };
  await myFirstRoll();
  await click('#stop');
  await until(() => window.app.scene.stopSent || !window.app.scene.canStop(), 'Stop to count');
  await until(() => window.app.scene.lastEv && ['diceStop', 'move', 'film'].includes(window.app.scene.lastEv.t), 'the dice to fall');
  assert.deepEqual(errors, [], 'no errors');
  // the 1v1 cards, in a new game
  await myFirstRoll();
  await page.evaluate(() => window.app.scene.devDo('land', 'mg11', '1 vs 1'));
  await until(() => window.app.scene.duelShown, 'the 1v1 cards');
  await click('#duel .pbox[data-card="1"]');
  await until(() => !window.app.scene.duelShown, 'the cards to go away');
  assert.deepEqual(errors, [], 'no errors');
  console.log('game browser test passed');
} catch (e) { fs.mkdirSync(path.join(root, 'tests', 'shots'), { recursive: true }); await page.screenshot({ path: path.join(root, 'tests', 'shots', 'game-failed.png') }).catch(() => {}); throw e; } finally { await browser.close(); server.close(); }
