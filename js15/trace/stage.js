// The moments copied from the real game, played in our own game. The host says which one (ev.clip: js15/game/traceClips.js); here the
// recorded turn it lies in is shown frame by frame (realTurn.js) with our players in the recorded ones' places, on our board: the
// Miis, the camera, the game's things and effects, the numbers and titles, all together and unbroken until the moment is over.
import { TRACE_CLIPS } from '../game/traceIndex.js';
import { pickClip, rollClip, landClip, talkLong, SWING, BACK_AT } from '../game/traceClips.js';
import { duelCard, duelCardCenter } from '../game/duelLayout.js';
import { VOLCANO_OFFSET } from '../game/boardLayout.js';
import { loadRealTurn, fetchTurn, RealTurn, loadShared } from './realTurn.js';
import { GameLook } from './gameLook.js';
import { boardTurn } from '../scenes/replay.js';

const U = 0.016;
// which of the game's own things belong to a kind of moment (the rest of the board stays ours)
const THINGS = {
  spring: /^op001_jump|^op001_dice/, statue: /^m001_3[01]$/, dino: /^mr001_0[12]$|^op001_(dice1|cloud)/, tornado: /^op001_(tornado|dice2)/, tornado0: /^op001_tornado/,
  ufo: /^m001_8[23]$|^op001_dice2/, skull: /^m001_81$/, shout: /^m001_8|^m001_1[12]$/, leave: /^m001_8|^m001_1[12]$/, eruption: /^m001_4[0-4]$|^op001_dice/, erupted: /^m001_44$|^m001_41$/, eruptedAgain: /^m001_44$|^m001_41$/, eruptedEnd: /^m001_44$|^m001_41$/,
  dragon: /^m001_35|^op001_dice0/, vine: /^m001_20$|^op001_dice0/, von: /^m001_36$|^op001_dice0/, crates: /^m001_2[3-9]$/, spike: /^m001_5[0-2]$|^op001_dice0/, final: /^m001_6[0-2]$|^m001_43$|^op001_dice0/,
  duel: /^$/, duelWon: /^op001_jump/, duelLost: /^$/, rest: /^$/, restWon: /^op001_jump/, restLost: /^$/, roll: /^op001_dice0/, start: /^$/, startDie: /^$/, startFirst: /^$/, spikeBreak: /^m001_5[0-2]$/,
};
const nm = (track, idx) => `${track === 'volcano' ? 'V' : 'I'}${idx}`;

// what our text boxes say before a turn (js15/game/boardGame.js: _talk)
const PLACE = (n) => `${n}${n > 3 ? 'th' : ['st', 'nd', 'rd'][n - 1]}`;
const SAY = {
  done: () => 'The *order of play* is set!',
  order: (s, ev) => { const N = (s.s.board && s.s.board.order || []).map((q) => s.nameOf(q)), L = [`*${N[0]}* goes first,`], rest = N.slice(1).map((n, i, A) => n + (i < A.length - 2 ? ', ' : i === A.length - 2 ? ' and ' : '.')); let l = 'then '; for (const w of rest) { if ((l + w).length > 34) { L.push(l.trimEnd()); l = ''; } l += w; } L.push(l); return N.length > 1 ? L.join('\n') : L[0]; },
  die: (s, ev) => `{me} came in *${PLACE(ev.talk.place)} place*\nand gets a *${ev.talk.tier} die*!`,
  how: () => 'Press *Stop*, or the *space bar*,\nto throw the dice!',
};
const ROLLS = { vine: 'vine', dragon: 'dragon', volcanoOrNot: 'von', spike: 'spike', final: 'final', tornado: 'tornado', ufo: 'ufo' };
const ALWAYS = new Set(TRACE_CLIPS.filter((c) => c.k === 'roll' || /^start/.test(c.k)).map((c) => c.id)), KEEP = 8;   // (every turn has these; and how many others stay unpacked)

const ORDER = [...new Set(TRACE_CLIPS.map((c) => c.id))].sort((a, b) => ALWAYS.has(b) - ALWAYS.has(a));
let early = null;
/** While everyone is still in the lobby: fetch what the copied moments need (some 25 MB), one file after another. */
export const preload = (base = 'assets/board-game-island/') => (early ||= (async () => { await loadShared(base).catch(() => null); for (const id of ORDER) await fetchTurn(id, base).catch(() => null); })());

export class Stage {
  constructor(scene) { this.s = scene; this.turns = new Map(); this.have = new Set(); this.cur = null; this.last = null; this.failed = false; }

  /** The island is in: dress it as the game does, then fetch the turns one after another, the ones nearest first. */
  async begin(base = 'assets/board-game-island/') {
    this.base = base; const s = this.s, S = await loadShared(base).catch(() => null); if (!S || s.left) return;              // (nothing to be had: the board plays everything its own way)
    this.shared = true;
    s.look = new GameLook(s, S.ground); s.look.dress(); if (s.eruptionCount) s.look.erupt(true);
    for (const id of ORDER) { if (s.left) return; if (await fetchTurn(id, base).catch(() => null)) this.have.add(id); if (ALWAYS.has(id)) await this.fetch(id); } this.all = true;
  }
  /** Unpacks a turn, and lets go of those that have not been wanted for the longest time (each is some megabytes). */
  fetch(id) {
    let t = this.turns.get(id); if (t) { this.turns.delete(id); this.turns.set(id, t); return t.p; }
    t = { data: null }; this.turns.set(id, t); t.p = loadRealTurn(id, this.base).then((d) => (t.data = d)).catch(() => { this.turns.delete(id); return null; });
    const spare = [...this.turns.keys()].filter((k) => !ALWAYS.has(k) && !(this.cur && this.cur.c.id === k)); for (const k of spare.slice(0, Math.max(0, spare.length - KEEP))) this.turns.delete(k);
    return t.p;
  }
  /** What the host just sent, and what may follow from it: unpacked by the time it plays (a roll and a walk come first). */
  soon(events) {
    if (!this.shared) return; const at = new Map();
    for (const e of events) {
      if (e.t === 'move' && e.path && e.path.length) at.set(e.slot, e.path[e.path.length - 1]);
      const p = at.get(e.slot) || this.s.pawns[e.slot], here = p ? nm(p.track, p.idx) : null, want = (k, part, w, l) => { const i = pickClip(k, part, here, w, l); if (i != null) this.fetch(TRACE_CLIPS[i].id); };
      if (e.clip) this.fetch(TRACE_CLIPS[e.clip.i].id);
      if (e.t === 'diceStart' && ROLLS[e.purpose]) want(ROLLS[e.purpose], 'dice');
      if (e.t === 'choiceStart') want(e.slots ? 'duel' : 'crates', 'wait');
      if (e.t === 'choiceStart' && e.slots) { want('duelWon', 'all'); want('duelLost', 'all'); }
      if (e.t === 'space' && e.land === 'mgRest') { want('restWon', 'all'); want('restLost', 'all'); }
    }
  }

  /** The moment an event wants is still being unpacked (or fetched, on a slow line): it waits for it, but not for long. */
  notYet(ev) {
    let c = ev && ev.clip ? TRACE_CLIPS[ev.clip.i] : null; if (!c && ev && ev.t === 'diceStart' && ROLLS[ev.purpose] && !this.cur) c = this.pickFor(ROLLS[ev.purpose], 'dice', ev.slot);
    if (!c || !this.shared) return false; const t = this.turns.get(c.id); if (t && t.data) { this.since = 0; return false; }
    this.fetch(c.id); const now = performance.now(); if (!this.since) this.since = now; if (now - this.since < (this.have.has(c.id) ? 4000 : 6000)) return true; this.since = 0; return false;
  }
  pickFor(k, part, slot) { const p = this.s.pawns[slot], i = pickClip(k, part, p ? nm(p.track, p.idx) : null); return i == null ? null : TRACE_CLIPS[i]; }

  // ------------------------------------------------------------------------------------------ events
  /** An event the scene is about to play: a copied moment, or null (the scene plays it itself). */
  take(ev) {
    const s = this.s;
    if (ev.held && !this.failed) return { t: 0, dur: 0, end: () => this.settle(ev) };
    if (ev.held) { ev.dur = ev.was; return null; }
    if (ev.clip) {
      const c = TRACE_CLIPS[ev.clip.i], ok = c && this.open(c, ev.clip.part, ev.clip, ev);
      if (!ok) { this.unsaid(ev.clip.holds, ev.clip.me); this.failed = true; ev.dur = ev.was; this.close(); return null; }
      this.failed = false; const P = ev.clip.frames; this.clean(ev); if (ev.left != null) this.star = ev.left; this.span = P; this.stand(P, ev.clip.holds, ev.clip.me); this.go(0); this.wait = false;
      const S = this.sw = ev.clip.swing ? { ...ev.clip.swing, off: this.tau != null ? Math.max(-60, Math.min(60, this.tau - ev.clip.swing.tau)) : 0 } : null, len = S ? S.len : P[1] - P[0]; if (S) this.tau ??= S.tau;
      return { t: 0, dur: ev.dur, step: (u) => { if (S) this.at = P[0] + u * len; else this.go(u); }, end: () => { this.at = S ? P[0] + S.len : P[1] - 1; this.settle(ev); }, traced: c.id };
    }
    this.failed = false;
    if (ev.t === 'turnStart') { this.close(); this.card(ev); return null; }
    if (ev.t === 'diceStart') return this.askRoll(ev);
    if (ev.t === 'choiceStart') { // (straight to the choice, with no landing before it)
      const k = ev.slots ? 'duel' : 'crates', p = s.pawns[ev.slot], here = p && nm(p.track, p.idx), c = TRACE_CLIPS[landClip(k, here, true, 'wait')];
      if (!(this.cur && this.cur.c.k === k) && c && this.open(c, 'wait', { me: ev.slot, at: here, to: null }, ev)) this.clean(ev);
    }
    if (ev.t === 'choiceStart' && ev.left != null) this.star = ev.left;
    if (ev.t === 'choiceStart' && ev.slots && this.cur && this.cur.c.k === 'duel') { this.hold('wait', { noCards: true, cards: () => this.liveCards() }); s.control = { type: 'choose', slot: ev.slot, label: ev.label, options: ev.options, slots: ev.slots, places: ev.places }; s.stopSent = false; return { t: 0, dur: 0 }; }
    if (ev.t === 'choiceStart' && this.cur && this.cur.c.k === 'crates') { this.hold('wait', { noCards: true, cards: () => this.liveCards() }); s.control = { type: 'choose', slot: ev.slot, label: ev.label, options: ev.options }; s.stopSent = false; return { t: 0, dur: 0 }; }
    if (ev.t === 'choiceStop' && this.cur) { s.control = null; s.stopSent = false; s.refreshHud(); return { t: 0, dur: 0 }; }
    if (ev.t === 'diceStop' && this.cur && this.cur.c.k === 'roll') return this.landRoll(ev);
    if (ev.t === 'space' && !ev.fx && !ev.recKey && !ev.land && this.cur) return { t: 0, dur: 0 };     // (a line of text over a moment that is still showing)
    if (ev.t === 'minigame' && this.cur) return null;
    this.close(); return null;
  }
  /** What the board has of its own that must not show over a copied moment. */
  clean(ev) {
    const s = this.s; s.control = null; s.stopSent = false; s.clearDice(); s.clearBanner(); s.recHold = null; s.camHold = null; s.camPreset = null; s.setCounter(null); if (s.fx) s.fx.release(); s.camSlot = ev.clip ? ev.clip.me : ev.slot; s.refreshHud();
  }

  /** Someone's turn starts: out of the black, their name on its strip, as the game shows it (over the board's own turn shot). */
  card(ev) {
    const c = TRACE_CLIPS[ev.talk ? ev.talk.i : pickClip('start', 'all', null)]; if (!c || !this.open(c, 'all', { me: ev.slot }, ev)) { this.unsaid(ev.talk && ev.talk.holds, ev.slot); return; } this.stand(c.parts.all, ev.talk && ev.talk.holds, ev.slot); if (ev.talk) this.cur.o.words = ev.talk.say.map((L) => L.map((k) => SAY[k](this.s, ev)));
    const f = document.querySelector('#fade'); if (f) f.style.opacity = '0'; this.s.blackIn = false; this.over = 0; this.wait = false; this.at = c.parts.all[0];
  }
  /** A moment that waits now and then, until somebody has read a text box (traceClips.js: talkHolds; [.., .., .., .., the number of its first sentence]). */
  stand(P, holds, owner) { this.holds = holds || null; this.long = talkLong(P, holds); this.part = P; this.read = null; this.stood = 0; this.owner = owner; this.pressed = (holds || []).map(() => 0); }
  /** This screen cannot show the box (its moment could not be fetched): whoever would have to press here goes straight on, or the game would wait for ever. */
  unsaid(holds, owner) {
    const s = this.s; for (const h of holds || []) for (let q = 0; h[4] != null && q < h[2]; q++) { this.read = { id: h[4] + q, owner }; if (s.mayNext()) s.s.next(h[4] + q); } this.read = null;
  }
  /** Has the host heard that somebody went on from this sentence? */
  said(id) { const s = this.s.s; return id == null || Math.max(s.said ?? -1, (s.board && s.board.said) ?? -1) >= id; }
  /** Where it is when `u` of it (0 to 1) has gone by. */
  go(u) { const x = u * this.long, y = this.along(x); if (y < x && this.s.anim) this.s.anim.t = y / this.long * this.s.anim.dur; }
  /** `x` frames on, the waiting not counted; not beyond a box nobody has pressed at. Gives back how far it got. */
  along(x) {
    const P = this.part; let f = P[0] + x; this.read = null; this.stood = 0;
    for (const [j, [at, on, n, , id]] of (this.holds || []).entries()) {
      if (f < at) break; let k = 0; while (k < n && this.said(id == null ? null : id + k)) k++;
      if (k < n) { this.read = { j, at, k, id: id + k, owner: this.owner, base: this.stood, waited: this.pressed[j] }; this.stood += this.pressed[j]; x -= f - at; f = at; break; }
      this.stood += this.pressed[j] - (on - at); f += on - at;
    }
    this.at = Math.min(P[1] - 1, f); return x;
  }
  /** The dice come out and spin until Stop: at a challenge as it was there, on any other space one of the game's own rolls. */
  askRoll(ev) {
    const s = this.s, kind = ROLLS[ev.purpose];
    const p = s.pawns[ev.slot]; if (!p) return null;
    const ask = () => { s.control = { type: 'roll', slot: ev.slot, dice: ev.dice, label: ev.label, landed: ev.landed, wheel: ev.wheel }; s.stopSent = false; s.camSlot = ev.slot; s.staged = false; s.refreshHud(); return { t: 0, dur: 0 }; };
    if (kind) {
      const here = nm(p.track, p.idx), cur = this.cur && this.cur.c.k === kind && this.cur.c.parts.dice ? this.cur.c : TRACE_CLIPS[landClip(kind, here, true, 'dice')];
      if (!cur || !this.open(cur, 'dice', { me: ev.slot, at: here, to: null, others: ev.wheel ? ev.wheel.slots : null }, ev)) { this.close(); return null; }
      this.clean(ev); this.hold('dice'); return ask();
    }
    const tier = (ev.dice.find((d) => d.kind === 'bonus') || {}).tier, c = TRACE_CLIPS[rollClip(ev.dice, ev)];
    if (!c || !this.open(c, 'dice', { me: ev.slot, tier, dice: ev.landed ? ev.landed.map((d) => d.v) : null }, ev)) { this.close(); return null; }
    s.clearDice(); s.clearBanner(); this.hold('dice'); const a = ask(); s.staged = true; return a;
  }
  /** Stop: the dice are thrown up and come to rest on what was rolled; the numbers come together. */
  landRoll(ev) {
    if (ev.partial) { const c = TRACE_CLIPS[rollClip(ev.dice, ev)]; if (c) this.open(c, 'go', { me: ev.slot }, ev); }          // (doubles: the game's own, with the fist pump)
    const s = this.s, k = this.cur, P = k.c.parts.go; s.control = null; s.stopSent = false; s.refreshHud(); k.o.rolled = ev.dice.map((d) => d.v); k.o.total = ev.total; this.wait = false; this.holds = null; this.at = P[0];
    return { t: 0, dur: ev.dur, step: (u) => { this.at = Math.min(P[1] - 1, P[0] + u * (P[1] - P[0])); }, end: () => { this.at = P[1] - 1; if (!ev.partial) s.staged = false; } };
  }
  /** The cards to pick from, where the game has them; the one pointed at a little larger, as there. */
  liveCards() {
    const s = this.s, c = s.control; if (!c || c.type !== 'choose' || !s.idle) return [];
    const at = (cx, w, big) => { const k = big ? 1.1 : 1; return [cx - w / 2 * k, 240 - w * 0.6667 * k, cx + w / 2 * k, 240 + w * 0.6667 * k, 255]; };
    if (!c.slots) return [235, 405].map((x, i) => [...at(x, 85.5, s.choiceHover === i), 1]);
    const n = c.slots.length, z = duelCard(n); return c.slots.map((slot, i) => [...at(duelCardCenter(i, n).x * 640, z.w / 2, s.duelHover === i), slot == null ? -1 : slot, slot == null ? 0 : c.places[i]]);
  }
  /** Stay in a part until something happens: it plays once, then its last picture goes on by itself. */
  hold(part, more = {}) { const P = this.cur.c.parts[part]; Object.assign(this.cur.o, { noCards: false, cards: null, ...more }); this.wait = P; this.at = P[0]; this.holds = null; this.read = null; }

  // ------------------------------------------------------------------------------------------ one moment
  open(c, part, clip, ev) {
    const s = this.s, T = this.turns.get(c.id), d = T && T.data; if (!d || !s.look) { if (this.shared) this.fetch(c.id); return false; }
    if (this.cur && this.cur.c !== c && this.cur.c.grab && c.k === 'vine' && this.tau != null) this.tau -= this.cur.c.grab;        // (counted from getting hold of it)
    if (this.cur && this.cur.c === c && part !== 'back' && this.cur.part0 === (c.k === 'roll') && this.cur.me === clip.me && (clip.other == null || this.cur.other === clip.other)) { this.tell(clip); return true; }
    this.close(true);
    const me = clip.me, other = clip.other ?? null, map = part === 'back' ? { [c.other]: me } : { [c.me]: me }; if (other != null && c.other != null) map[c.other] = other;
    const all = Object.keys(s.pawns).map(Number), others = clip.others && clip.others.length ? clip.others : other != null ? [other] : all.filter((q) => q !== me);
    const o = {
      map, me, others, use: THINGS[c.k], hud: false, flat: c.k === 'roll' || /^start/.test(c.k), title: /^start/.test(c.k), noCards: false, inside: (i) => { let v = 0; for (const [f, on] of c.inside || []) if (f <= i) v = on; return !!v; },
      at: (i) => this.where(i), num: (v, k, n, i) => this.number(v, k, n, i), die: (x, n) => this.dieShows(x, n), join: (i) => c.k === 'roll' && !!c.sum && i >= c.sum, crossAt: null, sky: /^erupt/.test(c.k), panel: c.k === 'spike',
    };
    this.cur = { c, o, me, other, part, part0: c.k === 'roll' }; this.tell(clip); this.places(c, clip);
    if (this.toAt) o.crossAt = [this.toAt[0] === 'V' ? 'volcano' : 'island', Number(this.toAt.slice(1))];
    // the others who are chased back with them: each as the one who was recorded on (or nearest to) their space
    const pair = []; if (clip.runners && c.runners) { const L = clip.runners.slice(); for (const [rec, from] of c.runners) { const n = (x) => Math.abs(Number(x.slice(1)) - Number(from.slice(1))); L.sort((a, b) => n(a[1]) - n(b[1])); const q = L.shift(); if (!q) break; map[rec] = q[0]; pair.push([rec, from, q[1]]); } }
    this.cur.rt = new RealTurn(s, d, o); s.traced = this; if (c.k === 'vine' && (clip.part === 'land' || this.tau == null)) this.tau = clip.part === 'land' ? 0 : 100;
    for (const [rec, from, ours] of pair) if (from !== ours) { const w = this.cur.rt.who.find((q) => q.rec === rec), p = s.pos.island[Number(ours.slice(1))]; let best = 0, bd = Infinity; for (let i = c.chase; i < c.n; i++) { const dx = w.m[i * 12 + 3] * U - p.x, dz = w.m[i * 12 + 11] * U - p.z, q = dx * dx + dz * dz; if (q < bd) { bd = q; best = i; } } w.hold = best; }
    return true;
  }
  tell(clip) { const o = this.cur.o; if (clip.left !== undefined) o.left = clip.left; if (clip.roll) { o.rolled = clip.roll; o.total = clip.total; } if (clip.dice) o.landed = clip.dice; if (clip.part === 'go') { o.noCards = false; o.cards = null; } if (clip.to || clip.back || clip.otherAt) { this.places(this.cur.c, clip); } }

  /** Which space there is which space here; a moment that was recorded somewhere else is turned and set down on ours. */
  places(c, clip) {
    const s = this.s, P = (n) => (n === clip.to && /^(leave|shout)$/.test(c.k) && n !== c.to && s.farBank(Number(n.slice(1)))) || (n && s.pos[n[0] === 'V' ? 'volcano' : 'island'][Number(n.slice(1))]) || null;   // (back out of the volcano past a challenge: beside the space)
    this.toAt = clip.to && c.to && !clip.back ? clip.to : clip.to || null;
    const L = this.anchors = []; const add = (rec, ours, recTo, oursTo, who) => { if (rec && ours && P(rec) && P(ours)) L.push({ rec, ours, same: rec === ours && (!recTo || !oursTo || recTo === oursTo), a: P(rec), b: P(ours), a2: P(recTo), b2: P(oursTo), rot: rec === ours ? 0 : boardTurn(s, rec, ours), who }); };
    const at = clip.at || nm(s.pawns[clip.me].track, s.pawns[clip.me].idx);
    if (c.k === 'ufo') { add(c.at, at); const q = clip.other != null && s.pawns[clip.other]; add(c.otherAt, clip.otherAt || (q ? nm(q.track, q.idx) : null)); }
    else if (clip.part === 'back') add(c.otherAt, at, c.otherTo, clip.to, c.other);
    else if (c.k === 'tornado') { add(c.at, at); if (clip.back) add(c.otherAt, clip.back, c.otherTo, clip.to, c.other); }
    else if (/^(leave|shout|skull|von)$/.test(c.k)) { add(c.at, at); if (c.to && c.to[0] !== c.at[0]) add(c.to, clip.to); }
    else add(c.at, at, c.to, clip.to, c.me);
    this.move = L.every((q) => q.same) ? null : new Map();
  }
  where(i) {
    const k = this.cur, s = this.s, T = s.T, rt = k.rt || null, inside = k.o.inside(i); this.X ||= new T.Matrix4(); this.X2 ||= new T.Matrix4(); const X = this.X.identity(); let any = false;
    if (this.move && rt !== null) {
      // (each shot belongs to one place: the one its camera looks at)
      const cuts = [0, ...(k.c.cuts || [])], f = cuts.filter((q) => q <= i).at(-1), g = cuts.find((q) => q > i) ?? k.c.n; let A = this.move.get(f);
      if (!A) { const cam = rt.cam, m = Math.min(k.c.n - 1, (f + g) >> 1) * 9, L = this.anchors.filter((q) => (q.rec[0] === 'V') === k.o.inside((f + g) >> 1)), d = (q) => Math.min(...[q.a, q.a2].filter(Boolean).map((p) => Math.hypot(p.x - (inside ? VOLCANO_OFFSET.x : 0) - cam[m + 3] * U, p.z - cam[m + 5] * U))); A = L.sort((x, y) => d(x) - d(y))[0] || this.anchors[0]; this.move.set(f, A); }
      if (A && !A.same) {
        const off = A.rec[0] === 'V' ? VOLCANO_OFFSET.x : 0, offB = A.ours[0] === 'V' && inside ? VOLCANO_OFFSET.x : 0;
        X.makeTranslation(A.b.x - offB, A.b.y, A.b.z).multiply(this.X2.makeRotationY(A.rot)).multiply(this.X2.makeTranslation(-(A.a.x - off), -A.a.y, -A.a.z)); any = true;
        if (A.a2 && A.b2) { // (it ends on our space, not where theirs would fall: drawn over as they go)
          const w = rt.d.who[A.who], m = (A.f ||= rt.who.find((q) => q.rec === A.who)?.m); if (m) { const o = i * 12, x = m[o + 3] * U, z = m[o + 11] * U, ax = A.a.x - off, az = A.a.z, bx = A.a2.x - off, bz = A.a2.z, L2 = (bx - ax) ** 2 + (bz - az) ** 2, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L2 || 1))), v = new T.Vector3(bx, A.a2.y, bz).applyMatrix4(X), q = t * t * (3 - 2 * t); X.premultiply(this.X2.makeTranslation((A.b2.x - offB - v.x) * q, (A.b2.y - v.y) * q, (A.b2.z - v.z) * q)); }
        }
      }
    }
    if (inside) { X.premultiply(this.X2.makeTranslation(VOLCANO_OFFSET.x, VOLCANO_OFFSET.y, VOLCANO_OFFSET.z)); any = true; }
    return any ? X : null;
  }

  /** The numbers on the picture: what was rolled here in place of what was rolled there; a count goes on as it was. */
  number(v, k, n, i) {
    const c = this.cur.c, o = this.cur.o; if (c.k === 'leave') return o.left ?? null; if (c.k === 'crates' && i < (c.win ? c.n : c.cuts.find((q) => q > c.parts.go[0]))) return this.star ?? v;                                     // (what is left of the roll, on the star)
    if (c.k === 'roll' && c.dice === 3 && n > 1 && !(c.sum && i >= c.sum)) return o.landed ? o.landed[k] : v; if (!o.rolled) return v;
    if (c.k === 'tornado' && c.by && o.total && i >= c.parts.go[0] && v <= c.by) return v === c.by ? o.total : Math.max(1, Math.round(v * o.total / c.by));
    if (c.k === 'roll') return c.sum && i >= c.sum ? (n > 1 && k ? null : o.total) : n > 1 ? (o.rolled[k] ?? v) : o.rolled[0];
    if (c.roll && v === c.roll && (!c.counts || i < c.counts)) return o.rolled[0];
    if (c.rest && i >= c.rest) return n > 1 && k ? null : o.left;                                       // (what is left to walk)
    return v;
  }
  /** What a die shows: the base die lies on the left (or alone), the bonus die on the right. */
  dieShows(x, n) {
    const c = this.cur.c, o = this.cur.o; if (c.k === 'roll' && c.dice === 3 && x !== 0) return o.landed ? o.landed[x > 0 ? 1 : 0] : null;
    if (!o.rolled) return null; return c.k === 'roll' && c.dice === 2 ? o.rolled[x > 0 ? 1 : 0] ?? null : o.rolled[0] ?? null;
  }

  // ------------------------------------------------------------------------------------------ every frame
  /** After the board has moved its own: put the copied moment's picture together. */
  show(dt) {
    const k = this.cur; if (!k) return; const rt = k.rt, busy = !!this.s.anim; k.idle = busy ? 0 : (k.idle || 0) + dt * 60;
    if (this.wait) { const [a, b] = this.wait, t = (this.waited = this.waitKey === this.wait ? this.waited + dt * 60 : 0); this.waitKey = this.wait; const last = b - 1; rt.stay = Math.max(0, t - (last - a)); this.at = Math.min(last, a + t); }
    else { this.waitKey = null; rt.stay = k.idle; } rt.spin = this.wait || !busy ? rt.stay : 0;
    if (this.read) this.pressed[this.read.j] += dt * 60;
    if (/^start/.test(k.c.k)) { this.over = this.along(this.over + dt * 60); if (this.read && this.s.anim) this.s.anim.t = this.over / this.long * this.s.anim.dur; rt.stay = 0; }
    if (this.holds && !this.wait && busy) { rt.stay = this.stood; rt.stood = true; } else rt.stood = false; k.o.read = this.holds ? this.read : null; k.o.holds = this.holds; this.s.showNext();
    rt.show(...this.swinging(dt)); this.hud(k, Math.floor(this.at)); for (const w of rt.who) if (!k.o.flat && !(w.hold && this.at < w.hold)) w.pawn.traced = true;
  }
  /** On the vine they swing on and on (traceClips.js: SWING); when the die has come down they let go the next time they are at the back.
   *  [the frame for everything on the board, the frame for the die and all that is written]. */
  swinging(dt) {
    const c = this.cur.c, V = c.vine; if (c.k !== 'vine' || !V) { if (c.k !== 'roll') this.tau = null; return [this.at]; }
    const [L, up, gone, back] = V, S = this.sw, loop = (r) => { while (r > back) r -= SWING; return r; };
    if (!S) { const P = c.parts.land; if (this.part === P && !this.wait) this.tau = this.at - P[0]; else this.tau += dt * 60; return [L + loop(this.tau), this.at]; }
    const t = this.at - c.parts.go[0]; this.tau = null; const tau = S.tau + t + S.off * Math.max(0, 1 - t / 30); let r = back - (S.back - tau); while (r + SWING <= back && r < BACK_AT - 1) r += SWING;
    const i = L + Math.max(0, r), flat = t < gone - up + 2 ? L + up + t : Math.max(L + gone + 2, i); return [i, flat];
  }
  /** The strip, the map and the count of spaces left: there when the game has them there. */
  hud(k, i) {
    const u = k.rt.d.ui, ui = this.ui ||= ['#left', '#order', '.wp-map'].map((q) => document.querySelector('#ui ' + q) || document.querySelector(q)), on = [u.left, u.order, u.map].map((L) => !!(L && (L[i] || L[i - 1] || L[i - 2] || L[i - 3])));
    ui.forEach((el, j) => { if (el) el.style.visibility = (k.o.flat && !/^start/.test(k.c.k)) || on[j] ? '' : 'hidden'; });
  }
  /** Already all black (a copied turn ends that way). */
  get black() { const k = this.cur, v = k && !k.o.flat && k.rt.d.black && k.rt.d.black[Math.floor(this.at)]; return !!(v && v[0] > 0.9); }
  get camera() { return !!(this.cur && !this.cur.o.flat); }
  draw(renderer) { this.cur.rt.render(renderer); }

  // ------------------------------------------------------------------------------------------ and after
  /** What an event does to the board, once its moment has been seen. */
  settle(ev) {
    const s = this.s, p = s.pawns[ev.slot];
    if (ev.t === 'move' && p) { const L = ev.stopShort && ev.to ? ev.to : ev.path[ev.path.length - 1]; (this.moved ||= new Map()).set(ev.slot, L); p.track = L.track; p.idx = L.idx; p.across = !!L.across; p.liveAt = null; p.scale = 1; }
    if (ev.t === 'ufo' && ev.phase === 'down' && p) { (this.moved ||= new Map()).set(ev.slot, ev.to); p.track = ev.to.track; p.idx = ev.to.idx; p.across = !!ev.to.across; p.liveAt = null; }
    if (ev.t === 'broken') s.markBroken(ev.challenge);
    if (ev.t === 'eruption') s.setEruption(ev.active);
    if (ev.t === 'space' && ev.fx === 'spikeCount' && s.fx) s.fx.showSpikeNumber(ev.to);
    if (ev.t === 'win') { s.camSlot = ev.slot; if (p) p.cheer = 'pm000_11'; s.openSummit(); }
  }
  /** The moment is over: our board takes them from where they stand now. */
  close(keep = false) {
    this.read = null; this.s.showNext(); const k = this.cur; if (!k) return; const s = this.s, rt = k.rt, last = rt.aim && !k.o.flat ? { x: s.camera.position.x, y: s.camera.position.y, z: s.camera.position.z, ...{ tx: rt.aim.x, ty: rt.aim.y, tz: rt.aim.z } } : null, black = rt.d.black && rt.d.black[Math.floor(this.at)], T = s.T;
    const stand = rt.who.map((w) => { const g = w.pawn.group, e = new T.Euler().setFromQuaternion(g.quaternion, 'YXZ'); return { p: w.pawn, x: g.position.x, y: g.position.y, z: g.position.z, yaw: e.y, seen: g.visible }; });
    this.cur = null; s.traced = null; rt.dispose();
    for (const q of stand) { const p = q.p; p.traced = false; if (k.o.flat) continue; p.fx = null; p.hop = null; p.scale = 1; p.groundY = null; p.group.rotation.set(0, q.yaw, 0); const c = s.restCentre(p); if (q.seen && Math.hypot(q.x - c.x, q.z - c.z) < 2.6) { p.x = q.x; p.y = q.y; p.z = q.z; s.adoptSpot(p); } else s.snapPawn(p, p); p.yaw = p.faceYaw = q.yaw; s.place(p); }
    for (const [slot, L] of this.moved || []) { const p = s.pawns[slot]; if (p && !stand.some((q) => q.p === p)) s.snapPawn(p, L); } this.moved = null;
    for (const el of this.ui || []) if (el) el.style.visibility = ''; this.ui = null; this.wait = null;
    if (!k.o.flat) { s.setAmbience(s.pawns[k.me].track); s.snapCamera = true; if (last && !keep) { s.rcFrom = last; s.rcFromSlot = k.me; } if (black && black[0] > 0.9) s.blackIn = true; }
    s.setBadges(true);
  }
  dispose() { if (this.cur) this.close(); if (this.s.look) { this.s.look.dispose(); this.s.look = null; } }
}
