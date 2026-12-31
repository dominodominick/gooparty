// The game (or the island viewer) as one page and a few big files beside it, for hosts that take only so many files (the artifacts).
// Usage: node tools/bundle.mjs && node tools/pack_page.mjs   ->   dist/page/{game,viewer}/index.html, dist/page/packs/moments-N.bin
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), A = path.join(root, 'assets/board-game-island'), out = path.join(root, 'dist/page');
const always = [...fs.readFileSync(path.join(root, 'js15/game/traceIndex.js'), 'utf8').matchAll(/"id":"([^"]+)","k":"(?:roll|start\w*)"/g)].map((m) => m[1]);   // (every turn needs these: the first file)
const bins = fs.readdirSync(path.join(A, 'turns')).filter((f) => f.endsWith('.bin')).sort((a, b) => always.includes(b.split('.')[0]) - always.includes(a.split('.')[0]) || (a < b ? -1 : 1)).map((f) => `turns/${f}`);
const where = {}, packs = []; let cur = [], size = 0;
const close = () => { if (cur.length) { packs.push(Buffer.concat(cur)); cur = []; size = 0; } };
for (const n of ['mii-clips.json', 'ground.json', 'crowd.json', 'models.json', 'turns/index.json', ...bins]) { const b = fs.readFileSync(path.join(A, n)); if (size + b.length > 8e6) close(); where[n] = [`moments-${packs.length + 1}.bin`, size, size + b.length]; cur.push(b); size += b.length; }
close(); for (const d of ['game', 'viewer', 'packs']) fs.mkdirSync(path.join(out, d), { recursive: true });
packs.forEach((b, i) => fs.writeFileSync(path.join(out, 'packs', `moments-${i + 1}.bin`), b));
const page = fs.readFileSync(path.join(root, 'dist/page.html'), 'utf8'), mark = '<script>window.__BOARD_ASSETS'; if (!page.includes(mark)) throw new Error('not the page expected');
const put = (more) => page.replace(mark, () => `<script>window.__TURN_PACKS = ${JSON.stringify(where)};${more}</script>\n${mark}`);
fs.writeFileSync(path.join(out, 'game/index.html'), put('')); fs.writeFileSync(path.join(out, 'viewer/index.html'), put(' window.__START_VIEWER = true;'));
console.log(`dist/page written: ${packs.length} files of copied moments, ${packs.map((b) => (b.length / 1e6).toFixed(1)).join(' + ')} MB`);
