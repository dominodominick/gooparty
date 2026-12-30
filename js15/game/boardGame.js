// Turn-by-turn Board Game Island rules. Pure logic: only the host runs it.
// A step of a turn is resolved all at once into a list of "events" that every screen plays back.
//
// A turn is a little state machine:
//   waiting  -> (animations finish) -> rolling | choosing -> (player presses Stop / picks) -> resolve -> waiting ...
// One turn can contain several rolls: the main roll, then e.g. a challenge roll, then a final-challenge roll.
import { FILMS, EDGES } from '../board/filmIndex.js';
import {
  ISLAND, VOLCANO, FINAL_IDX, FINISH_IDX, VOLCANO_SPACE_IDX, VOLCANO_CHALLENGE_IDX, SPIKE_IDX,
  EXIT_POS, isChallenge, nodeAt, trackNodes, gapBetween, CROSSING_KINDS,
} from './boardData.js';

// ---- tunables --------------------------------------------------------------------------
// Dice curve (design doc): everyone except last place gets a 2nd die that leans slightly toward 6.
// 1st place leans the most, each rank after leans less. CURVE_MAX is the lean for 1st place:
// 0 = fair die. At 0.12 a 6 comes up ~18.7% of the time instead of 16.7%.
export const CURVE_MAX = 0.12;
// The 2nd die's material, by minigame rank. Last place gets no 2nd die.
export const TIERS = ['gold', 'platinum', 'silver', 'copper', 'wood'];
export const WIN_ROLL = 6;        // final challenge: needs this or more
export const DRAGON_NEEDS = 4;    // wiki: Dragon Wall needs 4+
export const VOLCANO_NEEDS = 3;   // wiki: Volcano or Not needs 3+
export const SPIKE_START = 5;     // wiki: Spike Ball needs 5+, then 4, 3, 2 after each failure
export const SPIKE_MIN = 2;      // and it stops at 2, as in the game
export const SPIKE_RUNBACK = 11;  // spaces the failing player runs back
export const TORNADO_BACK = [4, 5, 6];  // wiki: the tornado's number die
export const REST_WIN_MOVE = 10;  // wiki: solo player wins the 1vRest minigame -> +10
export const DUEL_MOVE = 7;       // wiki: 1v1 winner +7, loser -7
export const ERUPTION_TURNS = 3;  // wiki: eruption lasts three turns, and stacks
export const LAVA_BACK = 4;       // each active eruption turns spaces into -4
// The eruption cutscene shows meteors hitting three stretches of the island: always the stretch past the volcano-or-not
// pit along the cliff (the one the Wii game shows), and two others picked at random. Island space ranges, first..last.
export const ERUPTION_STRETCHES = [[50, 60], [8, 17], [17, 27], [27, 35], [36, 48], [62, 77]];
const LAVA_SAFE = new Set(['blank', 'start', 'volcano', 'vine', 'dragon', 'crates', 'volcanoOrNot', 'spike', 'final', 'finish']);
// moveTail: after the last step the counter sits at its final number for a moment.
// turnIntro: black fade out, the player's name on black, fade back in (then the dice start).
/** The game's frames (60 a second) as milliseconds. */
export const ms = (frames) => Math.round(frames * 1000 / 60);
/**
 * A turn, in frames, as the real game plays it (measured on the recordings, tools/trace; the same every time):
 * the turn before ends, 3 frames; black in 18; the camera is on the next player; light in 18; the name opens; it closes; the dice.
 */
export const TURN = { out: 3, black: 21, light: 23, lit: 41, name: 42, nameOpen: 48, nameClose: 102, nameGone: 108, dice: 113 };
/** The dice: from the last one lying still to the numbers, and from the numbers to the run (one die, or two or more, whose numbers join first). */
export const ROLL = { still: 28, run: 61, runSum: 112, join: 50 };
/** How long the dice take to lie still, for each recorded throw (throws.json: one die, two dice). */
export const THROWS = { one: [101, 119, 108], two: [139, 138, 127, 113] };
export const RUN_SPEED = 27.5; // (the map's units a frame; a Mii always runs this fast)
export const LAND = 15;        // from arriving on a space to the end of the turn
export const HOP = 'lava.35';  // one throw back by a meteor
export const VINE_SWING = 123; // one swing on the vine, there and back
export const DUR = {
  intro: 9000,          // the start line-up (ours: the real game's rules talk has its host character)
  roundTitle: ms(167),  // (as recorded: black, the whole island, the band with the round's number, black)
  minigame: 2600,       // (minigames are not built yet: a card says so)
};
export const TIMING = {
  npcRoll: 1300,     // a CPU lets the dice spin this long before stopping them
  npcChoose: 1000,
  npcDuel: 2400,     // a CPU picking a 1v1 opponent: long enough to watch its pointer go to a card and click it
  autoStop: 20000,   // if a human never presses Stop, the dice stop themselves
  gap: 60,
};

// ---- dice ------------------------------------------------------------------------------
/** One die. curve > 0 leans toward 6 (weights run from 1-curve up to 1+curve). */
export function rollDie(rng, curve = 0) {
  const w = [1, 2, 3, 4, 5, 6].map((f) => 1 + curve * (f - 3.5) / 2.5);
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < 6; i++) { r -= w[i]; if (r < 0) return i + 1; }
  return 6;
}

// ---- movement --------------------------------------------------------------------------
// Challenge spaces never count as a step. With stopAtChallenges (dice-driven movement) a walk
// stops ON the first challenge it reaches while steps remain; otherwise they are passed freely.
// Nobody can pass the final challenge.
/** A space as the recordings name it: 'I12' (the island), 'V3' (in the volcano). */
export const spaceName = (p) => (p && p.idx != null ? `${p.track === 'volcano' ? 'V' : 'I'}${p.idx}` : null);

export function walkForward(pos, n, { stopAtChallenges = false, broken = null } = {}) {
  const nodes = trackNodes(pos.track);
  let idx = pos.idx, counted = 0, exited = false, challenge = null;
  const path = [];
  while (counted < n) {
    if (pos.track === 'island' && idx >= FINAL_IDX) break;
    if (idx >= nodes.length - 1) break;
    idx++;
    path.push({ track: pos.track, idx });
    const type = nodes[idx].type;
    if (type === 'exit') { exited = true; break; }
    if (isChallenge(type)) {
      if (stopAtChallenges && !(broken && broken[type])) { challenge = type; break; } // a broken wall is just a free space
    } else counted++;
  }
  return { path, end: { track: pos.track, idx }, exited, challenge, remaining: n - counted };
}

export function walkBack(pos, n) {
  const nodes = trackNodes(pos.track);
  let idx = pos.idx, counted = 0;
  const path = [];
  while (counted < n && idx > 0) {
    idx--;
    path.push({ track: pos.track, idx });
    if (!isChallenge(nodes[idx].type)) counted++;
  }
  return { path, end: { track: pos.track, idx } };
}

/** Spaces left until the final challenge (what the round-end screen will show). */
export function spacesToGo(pos, returnTo = null) {
  let extra = 0, p = pos;
  if (p.track === 'volcano') { extra = VOLCANO.length - 1 - p.idx; p = returnTo || EXIT_POS; }
  let n = 0;
  for (let i = p.idx + 1; i <= FINAL_IDX; i++) if (!isChallenge(ISLAND[i].type)) n++;
  return n + extra;
}

// count = { total, dir }: the number shown at the top while the player travels ("9", then 8, 7...).
/** The recordings name the points inside the volcano by where they are; the far bank of the crates and the way past the volcano-or-not too. */
export const VOLCANO_POINTS = {'~v78': 'V8', '~-999,67': 'V0', '~-800,-599': 'V1', '~829,-559': 'V4', '~739,673': 'V5', '~-542,840': 'V9', '~-360,-933': 'V3', '~263,965': 'V7', '~-603,-798': 'V2', '~521,853': 'V6'};
export const PAST = { '~2690,47': '42+', '~559,1976': '49+' };
/** The steps between two stops: the recorded pieces of the path they are made of ('42+' is the far bank after stop 42). */
export const LEGS = (() => {
  const out = {}, next = {}, name = (q) => VOLCANO_POINTS[q] || PAST[q] || q, stop = (q) => /^V?\d+$/.test(name(q));
  for (const e of Object.keys(EDGES)) { const [a, b] = e.split('>'); (next[a] ||= []).push([b, e]); }
  for (const a of Object.keys(next)) {
    if (!stop(a) && !PAST[a]) continue;
    const go = (at, legs, seen) => { for (const [b, e] of next[at] || []) {
      if (seen.has(b)) continue;
      if (stop(b)) { const k = `${name(a)}>${name(b)}`; if (!out[k] || out[k].length > legs.length + 1) out[k] = [...legs, e]; } else if (legs.length < 5) go(b, [...legs, e], new Set([...seen, b]));
    } };
    go(a, [], new Set([a]));
  }
  return out;
})();
/** A stop's name in the recordings: '12', '42+' (past the crates), 'V3' (in the volcano). */
export const stopName = (p) => (p.track === 'volcano' ? `V${p.idx}` : `${p.idx}${p.across ? '+' : ''}`);
/** Frames to run from one stop to the next: its recorded pieces, else (never recorded on foot) an ordinary space's worth. */
export function stepFrames(a, b) { const L = LEGS[`${stopName(a)}>${stopName(b)}`]; return L ? L.reduce((n, e) => n + EDGES[e], 0) : 10; }

const FWD = (total) => ({ total, dir: 'fwd' });
const note = (slot, text, extra = {}) => ({ t: 'space', slot, text, dur: 0, ...extra });
/** Frames inside some recordings: the final gate's roll is over (a try with the turn's own dice); the box after landing on a minigame space is read; the shot of the ball breaking. */
const FINAL_DONE = 528, FINAL_WON = 511, PICKED = 187, SHATTER_CUT = 14;
/** Where the first swing starts in each vine recording. */
const VINE_AT = { 'vine.1': 133 - 162, 'vine.2': 108 - 61, 'vine.3': 31 - 59, 'vine.4': 105 - 60, 'vine.5': 105 - 58, 'vine.6': 0 - 58 };
/** The recording that arrives at each challenge (up to its dice). */
const ARRIVE = { vine: 'vine.1', dragon: 'dragon.smash', volcanoOrNot: 'volcano.dodge', spike: 'spike.pass' };
const partOf = (name) => FILMS[name] || { n: 60 };

export class BoardGame {
  constructor({ slots, rng, isNpc = () => false }) {
    this.players = [...slots];
    this.rng = rng; this.isNpc = isNpc;
    this.positions = {};
    for (const s of slots) this.positions[s] = { track: 'island', idx: 0 };
    this.round = 0; this.order = []; this.curves = {}; this.tiers = {}; this.turn = 0;
    this.over = false; this.winner = null;
    this.spikeNeeds = SPIKE_START;
    this.eruptions = [];          // active volcano eruptions: { left: turns remaining, fresh }
    this.volcanoReturn = {};      // slot -> the island spot a player in the volcano comes back out at
    this.broken = {};             // walls broken for good: { dragon: true, spike: true }
    this.pendingBreak = null;     // the spike statue, passed this turn: it breaks when the turn is over
    this.phase = 'waiting';       // 'waiting' | 'rolling' | 'choosing'
    this.step = null;             // what the current player must do next (null = a normal main roll)
    this.readyAt = 0; this.phaseAt = 0;
    this.stopRequested = false; this.choice = null;
  }

  current() { return this.order[this.turn]; }

  /** Begin the game. Returns the opening events. */
  start(now) { // the real game's opening (startTimings.js), then the first round's title
    const intro = { t: 'intro', order: [...this.players], dur: DUR.intro };
    const ev = this._startRound(now);
    this.readyAt += DUR.intro;
    return [intro, ...ev];
  }

  // Placeholder: the real game runs a 4-player minigame here and ranks by result.
  // For now the ranking is random so the rest of the round can be built and tested.
  _startRound(now) {
    this.round++;
    const order = [...this.players];
    for (let i = order.length - 1; i > 0; i--) { // Fisher-Yates with the host's seeded rng
      const j = Math.floor(this.rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    this.order = order; this.turn = 0; this.curves = {}; this.tiers = {}; this.step = null;
    const n = order.length;
    order.forEach((slot, k) => { // k = 0 for 1st place
      const has = k < n - 1; // last place: one normal die only
      this.curves[slot] = has ? CURVE_MAX * (n - 1 - k) / (n - 1) : null;
      this.tiers[slot] = has ? TIERS[Math.min(k, TIERS.length - 1)] : null;
    });
    this.phase = 'waiting';
    this.readyAt = now + DUR.roundTitle + TIMING.gap;
    return [{ t: 'roundStart', round: this.round, order: [...order], curves: { ...this.curves }, tiers: { ...this.tiers }, dur: DUR.roundTitle }]; // (the round's title over the island: startTimings.js)
  }

  // ---- what to show the player right now ----
  _diceKinds() {
    const slot = this.current();
    if (this.step?.kind === 'extra') return [{ kind: 'extra' }]; // doubles: the 3rd die spins by itself
    if (this.step?.kind === 'wheel') return this.step.purpose === 'tornado' ? [{ kind: 'who' }, { kind: 'back' }] : [{ kind: 'who' }]; // the die with the others' faces, and the tornado's red number die
    if (this.step?.kind === 'dino') return [{ kind: 'dino' }];
    const kinds = [{ kind: 'base' }];
    if (this.step?.kind !== 'single' && this.tiers[slot]) kinds.push({ kind: 'bonus', tier: this.tiers[slot] });
    return kinds;
  }

  _label() {
    const s = this.step;
    if (s?.kind === 'extra') return 'Doubles! Stop the bonus die';
    if (s?.kind === 'wheel') return s.purpose === 'tornado' ? 'Tornado! Stop the dice' : 'UFO! Stop the die';
    if (s?.kind === 'dino') return 'A dinosaur! Stop the die';
    if (!s) return this._atFinal(this.current()) ? `Final challenge! Roll ${WIN_ROLL} or more to win` : '';
    switch (s.purpose) {
      case 'final': return `Final challenge! Roll a ${WIN_ROLL} to win`;
      case 'vine': return 'Vine swing! Roll for bonus spaces';
      case 'dragon': return `Dragon wall! Roll ${DRAGON_NEEDS} or more`;
      case 'volcanoOrNot': return `Roll ${VOLCANO_NEEDS} or more to avoid the volcano`;
      case 'spike': return `Spike ball! Roll ${this.spikeNeeds} or more`;
      case 'crates': return 'Crates or barrels? Pick a path';
      case 'duel': return '1 vs 1! Pick who to challenge';
      case 'tornado': return 'Tornado! Stop the wheel and the die';
      case 'ufo': return 'UFO! Stop the wheel';
      default: return '';
    }
  }

  /** Tornado / UFO: the wheel the player must stop. `slots` = a slice per candidate. */
  _wheelInfo() {
    const st = this.step;
    return st?.kind === 'wheel' ? { wheel: { purpose: st.purpose, slots: [...st.pool] } } : {};
  }

  /** 1st, 2nd... by how close each player is to the final challenge (ties share a place). */
  _places() {
    const left = {};
    for (const s of this.players) left[s] = spacesToGo(this.positions[s], this.volcanoReturn[s]);
    const out = {};
    for (const s of this.players) out[s] = 1 + this.players.filter((o) => left[o] < left[s]).length;
    return out;
  }

  /** Crates/barrels, or (1v1 space) the other players to pick from. `slots` maps each button to a player. */
  _choiceOptions() {
    const o = this.step?.options;
    if (!o) return { options: ['Crates', 'Barrels'] };
    const pl = this._places(); // 1v1: boxes sorted by place, then the "?" box that lets the game pick
    return { options: [...o.map(String), '?'], slots: [...o, null], places: [...o.map((q) => pl[q]), null] };
  }

  _atFinal(slot) { const p = this.positions[slot]; return p.track === 'island' && p.idx === FINAL_IDX; }

  /** What the current player's screen should be asking for (also lets a returning player catch up). */
  _control() {
    const slot = this.current();
    if (this.phase === 'rolling') {
      const extra = this.step?.kind === 'extra';
      return { type: 'roll', slot, dice: this._diceKinds(), label: this._label(), add: extra, landed: extra ? this.step.dice : undefined, ...this._wheelInfo() };
    }
    if (this.phase === 'choosing') return { type: 'choose', slot, label: this._label(), ...this._choiceOptions() };
    return null;
  }

  snapshot() {
    const positions = {};
    for (const s of this.players) positions[s] = { ...this.positions[s] };
    return {
      round: this.round, order: [...this.order], curves: { ...this.curves }, tiers: { ...this.tiers }, positions,
      turn: this.turn, current: this.over ? null : this.current(), over: this.over, winner: this.winner,
      phase: this.phase, control: this.over ? null : this._control(), spikeNeeds: this.spikeNeeds, broken: { ...this.broken }, eruptions: this.eruptions.length,
      volcanoReturn: Object.fromEntries(Object.entries(this.volcanoReturn).map(([k, v]) => [k, { ...v }])),
    };
  }

  // ---- input from players ----
  /** A human pressed Stop on the spinning dice. */
  requestStop(slot) {
    if (this.over || this.phase !== 'rolling' || slot !== this.current()) return false;
    this.stopRequested = true;
    return true;
  }

  /** A human picked crates (0) or barrels (1). */
  requestChoice(slot, option) {
    const n = this.step?.purpose === 'duel' ? this.step.options.length + 1 : 2;
    if (this.over || this.phase !== 'choosing' || slot !== this.current() || !Number.isInteger(option) || option < 0 || option >= n) return false;
    this.choice = option;
    return true;
  }

  /** Called ~60x/second by the host. Returns { events, board } when something happened. */
  update(now) {
    if (this.over) return null;
    const cur = this.current(), npc = this.isNpc(cur);
    if (this.phase === 'waiting') return now >= this.readyAt ? this._begin(now) : null;
    if (this.phase === 'rolling') {
      if (this.stopRequested || (npc && now >= this.phaseAt + TIMING.npcRoll) || now >= this.phaseAt + TIMING.autoStop) {
        this.rolledAt = now;
        return this._resolveRoll(now);
      }
    } else if (this.phase === 'choosing') {
      const think = this.step && this.step.purpose === 'duel' ? TIMING.npcDuel : TIMING.npcChoose;
      if (this.choice != null || (npc && now >= this.phaseAt + think) || now >= this.phaseAt + TIMING.autoStop) {
        return this._resolveChoice(now);
      }
    }
    return null;
  }

  /** Dice start spinning (or the crates/barrels choice appears). Nothing is decided yet. */
  _begin(now) {
    const slot = this.current();
    this.stopRequested = false; this.choice = null;
    const events = [];
    this.phaseAt = now;
    if (!this.step) { // a brand-new turn: black fade, the player's name, then the dice
      const intro = ms(TURN.dice);
      events.push({ t: 'turnStart', slot, dur: intro });
      this.phaseAt = now + intro; // CPU / auto-stop timers count from when the dice appear
    }
    if (this.step?.kind === 'choice') {
      this.phase = 'choosing';
      events.push({ t: 'choiceStart', slot, label: this._label(), ...this._choiceOptions(), dur: 0 });
    } else {
      this.phase = 'rolling';
      const extra = this.step?.kind === 'extra';
      events.push({
        t: 'diceStart', slot, dice: this._diceKinds(), label: this._label(), dur: 0, ...this._wheelInfo(),
        ...(extra ? { add: true, landed: this.step.dice } : {}),
      });
    }
    return { events, board: this.snapshot() };
  }

  _resolveRoll(now) {
    const slot = this.current(), events = [];
    this.stopRequested = false;
    const kind = this.step?.kind;
    const endTurn = kind === 'wheel' ? this._resolveWheel(slot, events)
      : kind === 'dino' ? this._resolveDino(slot, events)
      : kind === 'single' ? this._resolveSingle(slot, events)
      : kind === 'extra' ? this._resolveExtra(slot, events) : this._resolveMove(slot, events);
    return this._commit(now, events, endTurn);
  }

  _resolveChoice(now) {
    const slot = this.current(), events = [], step = this.step;
    if (step.purpose === 'duel') { // 1v1 space: the opponent was picked
      const random = this.choice === step.options.length; // the "?" box
      // CPUs pick any real opponent: the card their pointer went to (npcPick, set by the host) when there is one
      const hint = this.choice == null && Number.isInteger(this.npcPick) && this.npcPick >= 0 && this.npcPick < step.options.length ? this.npcPick : null;
      const idx = hint != null ? hint : this.choice == null || random ? Math.floor(this.rng() * step.options.length) : this.choice;
      this.choice = null; this.step = null; this.npcPick = null;
      events.push({ t: 'choiceStop', slot, picked: idx, dur: 0 });
      if (random) events.push(note(slot, `The game picks {${step.options[idx]}}!`));
      this._duel(slot, step.options[idx], events);
      return this._commit(now, events, this._afterEffects(slot));
    }
    const picked = this.choice ?? Math.floor(this.rng() * 2);
    this.choice = null;
    const safe = Math.floor(this.rng() * 2); // the safe path is decided only now, so nobody can peek
    const hit = Math.min(2, Math.floor(this.rng() * 3)); // which of the three crates (or barrels) gives way, if it is the wrong path
    events.push({ t: 'choiceStop', slot, picked, dur: 0 }); // screens remove the Crates/Barrels buttons
    let endTurn;
    if (picked === safe) {
      const made = `${picked ? 'barrels' : 'crates'}.made`;
      this._film(events, made, slot, { from: FILMS[made].pick, ends: { [slot]: { ...this.positions[slot], across: true } }, text: 'Safe! You hop across.' });
      this.positions[slot] = { ...this.positions[slot], across: true };
      endTurn = this._pass(slot, step.remaining, events);
    } else {
      // wiki: leftover spaces become 0. They swim to the far bank and stand there, short of the next space: that spot is
      // not a space and does not count (the next roll's first step is the space after the pool)
      const at = this.positions[slot];
      const name = `${picked ? 'barrels' : 'crates'}.break${hit + 1}`;
      this._film(events, name, slot, { from: FILMS[name].pick, ends: { [slot]: { ...at, across: true } }, text: 'Crack! It breaks, and you swim across.' });
      this.positions[slot] = { ...at, across: true };
      endTurn = true;
    }
    return this._commit(now, events, endTurn);
  }

  /** Finish this step: either the turn is over (next player / next round) or the same player continues. */
  _commit(now, events, endTurn) {
    if (endTurn && this.pendingBreak) { // the spike statue: once the turn has played out (a minigame and all), it breaks
      this._film(events, 'spike.shatter', this.pendingBreak.slot, { broke: 'spike', from: SHATTER_CUT });
      this.pendingBreak = null;
    }
    if (!this.over && endTurn) {
      this.step = null;
      const before = this.eruptions.length; // eruptions wear off after three other turns
      for (const e of this.eruptions) { if (e.fresh) e.fresh = false; else e.left--; }
      this.eruptions = this.eruptions.filter((e) => e.left > 0);
      if (this.eruptions.length !== before) events.push({ t: 'eruption', active: this.eruptions.length, dur: 0 });
      this.turn++;
      if (this.turn >= this.order.length) { // everyone has gone: the next round's title over the island (startTimings.js)
        events.push(...this._startRound(now));
      }
    }
    this.phase = 'waiting';
    this.readyAt = now + events.reduce((a, e) => a + (e.dur || 0), 0) + TIMING.gap;
    return { events, board: this.snapshot() };
  }

  /**
   * Dev tools (offline games): during your own main roll, skip the dice and put you straight on a spot, which then
   * works as if you had landed there (a space's effect, a challenge starting, the summit). Returns a turn result.
   */
  devJump(slot, at, now) {
    if (this.over || this.phase !== 'rolling' || this.current() !== slot || this.step) return null;
    const events = [{ t: 'devJump', slot, to: { ...at }, dur: 700 }];
    const from = { ...this.positions[slot] };
    this.stopRequested = false; this.rigNext = null;
    this.positions[slot] = { ...at };
    let endTurn = true;
    if (at.track === 'volcano') { this.volcanoReturn[slot] = from.track === 'island' ? from : (this.volcanoReturn[slot] || EXIT_POS); }
    else {
      const type = ISLAND[at.idx] && ISLAND[at.idx].type;
      if (isChallenge(type) && !this.broken[type] && type !== 'final') {
        this.step = type === 'crates' ? { kind: 'choice', purpose: 'crates', remaining: 0 } : { kind: 'single', purpose: type, remaining: 0 };
        endTurn = false;
      } else if (at.idx > 0) endTurn = this._after(slot, 'landed', events);
    }
    return this._commit(now, events, endTurn);
  }

  /** The dice are stopped: which recorded throw they take, and how long until the player sets off (or, on a double, the third die). */
  _land(ev) {
    const two = ev.dice.length > 1, L = two ? THROWS.two : THROWS.one, pick = Math.floor(this.rng() * L.length) % L.length;
    const after = ev.partial ? ROLL.still : ROLL.still + (two || ev.add ? ROLL.runSum : ROLL.run);
    return { t: 'diceStop', ...ev, throw: pick, still: L[pick], dur: ms(L[pick] + after) };
  }

  /**
   * One recorded moment (films.json), from frame `from` to its end (or `to`): who is in it, where everyone ends up, what the box says.
   * `dice`: Stop has just been pressed, so it goes on from there (its dice land by themselves).
   */
  _film(events, name, slot, { from = 0, to = null, cast = [], ends = {}, text = '', broke = null, dice = null, wait = 0, ...extra } = {}) {
    const n = to == null ? partOf(name).n : to;
    events.push({ t: 'film', name, slot, from, to: n, cast, ends, text, wait, starts: Object.fromEntries([slot, ...cast].map((q) => [q, { ...this.positions[q] }])), ...(broke ? { broke } : {}), ...(dice ? { dice } : {}), dur: ms(n - from + wait), ...extra });
  }

  /** Arriving somewhere that asks for a roll: its moment up to where the dice appear. It goes on (or stands still) while they spin. */
  _filmIn(events, name, slot, text) {
    const d = partOf(name).dice;
    this._film(events, name, slot, { to: d[0], text, hold: d[1] });
    this.step.film = name; this.step.on = d[0];
  }

  /** ...and what happens once Stop is pressed: the moment of what was rolled, from its own press on. */
  _filmOut(events, name, slot, v, opts = {}) {
    const d = partOf(name).dice; let wait = 0;
    if (/^vine/.test(name)) { // the swing goes on until it is where the real one was at that point
      const held = Math.round(Math.max(0, (this.rolledAt ?? this.phaseAt) - this.phaseAt) * 0.06), phase = VINE_AT['vine.1'] + held, want = VINE_AT[name] - partOf(name).dice[0] + d[1];
      wait = (((want - phase) % VINE_SWING) + VINE_SWING) % VINE_SWING;
    }
    this._film(events, name, slot, { from: d[1], dice: [].concat(v), wait, still: d[2] - d[1], ...opts });
  }

  // ---- the main roll (standard die + the rank die). Doubles: a 3rd fair die spins and is stopped separately ----
  _resolveMove(slot, events) {
    const tier = this.tiers[slot], curve = this.curves[slot];
    if (this.rigNext != null) { // dev tools (offline only): the next roll is set; one plain die (or two for more than 6), no doubles
      const n = this.rigNext; this.rigNext = null;
      const dice = n <= 6 ? [{ v: n, kind: 'base' }] : [{ v: 6, kind: 'base' }, { v: n - 6, kind: 'bonus', tier: tier || 'silver' }];
      events.push(this._land({ slot, dice, total: n, doubles: false }));
      return this._useTotal(slot, n, events);
    }
    const dice = [{ v: rollDie(this.rng, 0), kind: 'base' }];
    if (tier) dice.push({ v: rollDie(this.rng, curve), kind: 'bonus', tier });
    const sum = dice.reduce((a, d) => a + d.v, 0);
    if (dice.length === 2 && dice[0].v === dice[1].v) {
      events.push(this._land({ slot, dice, total: sum, doubles: true, partial: true }));
      this.step = { kind: 'extra', carried: sum, dice };
      return false; // same player: the bonus die spins next
    }
    events.push(this._land({ slot, dice, total: sum, doubles: false }));
    return this._useTotal(slot, sum, events);
  }

  _resolveExtra(slot, events) {
    const carried = this.step.carried, d = rollDie(this.rng, 0);
    const total = carried + d;
    events.push(this._land({ slot, dice: [{ v: d, kind: 'extra' }], total, doubles: true, add: true }));
    this.step = null;
    return this._useTotal(slot, total, events);
  }

  /** The dice are done: spend the total (an attempt at the final challenge, or a walk). */
  _useTotal(slot, total, events) {
    if (this._atFinal(slot)) { // already waiting at the final challenge: these dice are the attempt
      if (total >= WIN_ROLL) this._win(slot, events, FINAL_WON);
      else this._film(events, 'final.miss', slot, { from: FINAL_DONE, text: `Needs ${WIN_ROLL} or more. Rolled ${total}.` });
      return true;
    }
    return this._after(slot, this._walkMain(slot, total, events), events);
  }

  /** The dinosaur's die: half its faces show the pterodactyl, half the T-Rex. */
  _resolveDino(slot, events) {
    const st = this.step, pos = { ...this.positions[slot] }, good = this.rng() < 0.5; this.step = null;
    const to = (good ? walkForward(pos, st.good) : walkBack(pos, st.bad)).end;
    this._filmOut(events, `dino.${good ? 'good' : 'bad'}.${pos.idx}`, slot, [{ kind: 'dino', good }], { ends: { [slot]: to }, text: good ? 'The pterodactyl carries you ahead!' : `A T-Rex! Run back ${st.bad} spaces!` });
    this.positions[slot] = to;
    return this._afterEffects(slot);
  }

  /** Stop pressed on the tornado / UFO wheel: the wheel (and the tornado's die) land together. */
  _resolveWheel(slot, events) {
    const step = this.step, pool = step.pool;
    this.step = null;
    const victim = pool[Math.floor(this.rng() * pool.length)];
    if (step.purpose === 'tornado') {
      const n = TORNADO_BACK[Math.floor(this.rng() * 3) % 3], vp = { ...this.positions[victim] }, to = walkBack(vp, n).end;
      this._filmOut(events, this._own('tornado', slot), slot, [{ kind: 'who', slot: victim, pool }, { kind: 'back', v: n }], { cast: [victim], ends: { [victim]: to }, text: `{${victim}} is swept back ${n} spaces!`, count: n });
      this.positions[victim] = to;
    } else {
      const a = { ...this.positions[slot] }, b = { ...this.positions[victim] };
      this._filmOut(events, this._own('ufo', slot), slot, [{ kind: 'who', slot: victim, pool }], { cast: [victim], ends: { [slot]: b, [victim]: a }, text: `You swap places with {${victim}}!` });
      this.positions[slot] = b; this.positions[victim] = a;
    }
    return this._afterEffects(slot);
  }

  // ---- single-die rolls: challenges and the first final-challenge attempt ----
  _resolveSingle(slot, events) {
    const step = this.step, d = this.rigNext != null ? Math.max(1, Math.min(6, this.rigNext)) : rollDie(this.rng, 0);
    this.rigNext = null;
    const pos = { ...this.positions[slot] }, die = [{ kind: 'base', v: d }];
    switch (step.purpose) {
      case 'final':
        if (d >= WIN_ROLL) this._win(slot, events, null, die);
        else this._filmOut(events, 'final.miss', slot, die, { text: `Needs a ${WIN_ROLL}. Rolled ${d}. Try again next round!` });
        return true;
      case 'vine': { // wiki: no penalty; the roll is extra spaces
        const w = walkForward(pos, d);
        this._filmOut(events, `vine.${d}`, slot, die, { ends: { [slot]: w.end }, text: `Vine swing! +${d} spaces` });
        this.positions[slot] = { ...w.end };
        return this._pass(slot, step.remaining, events);
      }
      case 'dragon':
        if (d >= DRAGON_NEEDS) {
          this.broken.dragon = true; // (gone for everyone from now on)
          this._filmOut(events, 'dragon.smash', slot, die, { broke: 'dragon', text: 'The dragon wall breaks!' });
          return this._pass(slot, step.remaining, events);
        }
        { const to = walkBack(pos, 1).end; this._filmOut(events, 'dragon.fire', slot, die, { ends: { [slot]: to }, text: 'Fireball! Back one space.' }); this.positions[slot] = to; }
        return true;
      case 'volcanoOrNot':
        if (d >= VOLCANO_NEEDS) { this._filmOut(events, 'volcano.dodge', slot, die, { text: 'You dodge the volcano!' }); return this._pass(slot, step.remaining, events); }
        this._filmOut(events, 'volcano.fall', slot, die, { ends: { [slot]: { track: 'volcano', idx: 0 } }, text: 'Into the volcano!' });
        this.volcanoReturn[slot] = { track: 'island', idx: VOLCANO_CHALLENGE_IDX, across: true }; // they come back out past the pit, short of the next space (not a space)
        this.positions[slot] = { track: 'volcano', idx: 0 };
        return true;
      case 'spike': {
        if (d >= this.spikeNeeds) { // they go on at once; the ball breaks once everything this turn has played out
          this._filmOut(events, 'spike.pass', slot, die, { text: 'You get past the spike ball!' });
          this.broken.spike = true; this.pendingBreak = { challenge: 'spike', slot };
          return this._pass(slot, step.remaining, events);
        }
        const was = this.spikeNeeds;
        this.spikeNeeds = Math.max(SPIKE_MIN, this.spikeNeeds - 1); // easier for the next attempt
        // everyone who runs from it ends past the space after the volcano challenge, on the spot just short of it (not a space)
        const bank = { track: 'island', idx: VOLCANO_CHALLENGE_IDX, across: true }, safe = VOLCANO_CHALLENGE_IDX + 1;
        const on = this.players.filter((o) => { const p = this.positions[o]; return o !== slot && p.track === 'island' && p.idx > safe && p.idx < SPIKE_IDX; });
        this._filmOut(events, 'spike.chase', slot, die, { cast: on, ends: Object.fromEntries([slot, ...on].map((o) => [o, { ...bank }])), text: 'The spike ball chases you back!', needs: this.spikeNeeds, was });
        for (const o of [slot, ...on]) this.positions[o] = { ...bank };
        return true;
      }
      default: return true;
    }
  }

  // ---- shared helpers ----
  /** The recording made on the very space someone is on, or the one that can be set down anywhere. */
  _own(kind, slot) { const n = `${kind}.${this.positions[slot].idx}`; return kind === 'ufo' ? (n !== 'ufo.57' && FILMS[n] ? n : 'ufo.16') : 'tornado.36.5'; }

  _win(slot, events, from = null, die = null) {
    const ends = { [slot]: { track: 'island', idx: FINISH_IDX } };
    if (die) this._filmOut(events, 'final.win', slot, die, { broke: 'final', ends }); else this._film(events, 'final.win', slot, { from, broke: 'final', ends });
    this.positions[slot] = { track: 'island', idx: FINISH_IDX };
    events.push({ t: 'win', slot, dur: 0 });
    this.over = true; this.winner = slot;
  }

  /** Dice-driven walk: stops at the first challenge it reaches. Returns 'challenge' | 'exited' | 'landed'. */
  _walkMain(slot, n, events) {
    const w = walkForward(this.positions[slot], n, { stopAtChallenges: true, broken: this.broken });
    this._moveTo(slot, w, 'walk', events, FWD(n), false, true);
    if (w.exited && w.remaining > 1) return this._walkMain(slot, w.remaining - 1, events); // out of the volcano (the way out is one step): the rest of the roll is walked on the island
    if (w.challenge) {
      this.step = w.challenge === 'crates'
        ? { kind: 'choice', purpose: 'crates', remaining: w.remaining }
        : { kind: 'single', purpose: w.challenge, remaining: w.remaining };
      if (w.challenge === 'crates') this._film(events, 'crates.made', slot, { to: FILMS['crates.made'].pick, text: this._label(), hold: FILMS['crates.made'].pick });
      else this._filmIn(events, ARRIVE[w.challenge], slot, this._label());
      return 'challenge';
    }
    return w.exited ? 'exited' : 'landed';
  }

  /** Passed a challenge: keep walking with the spaces that were left. */
  _pass(slot, n, events) {
    this.step = null;
    return this._after(slot, this._walkMain(slot, n, events), events);
  }

  /** After any walk: apply the landing space, and start the final challenge if we just arrived there.
   *  Returns true if the turn is over, false if the same player keeps going. */
  _after(slot, outcome, events) {
    if (outcome === 'challenge') return false;
    if (outcome === 'landed' && this._landing(slot, { ...this.positions[slot] }, events)) return false; // a choice (1v1 opponent) is pending
    if (!this.over && this._atFinal(slot)) { // arrived: one immediate roll of a single die
      this.step = { kind: 'single', purpose: 'final' };
      this._filmIn(events, 'final.miss', slot, this._label());
      return false;
    }
    return true;
  }

  /** Record a finished run, and handle leaving the volcano. */
  _moveTo(slot, w, mode, events, count, follow = false, dice = false) {
    const start = { ...this.positions[slot] };
    if (w.path.length) {
      let at = start, n = 0; const steps = w.path.map((p) => { const f = stepFrames(at, p); at = p; n += f; return f; });
      events.push({ t: 'move', slot, mode: 'walk', path: w.path, start, steps, dur: ms(n + (w.challenge ? 0 : LAND)), ...(count ? { count } : {}) });
    }
    this.positions[slot] = { ...w.end };
    if (w.exited) this._outOfVolcano(slot, events); // (spaces left over, the way out counts as one, are walked on the island by the caller)
  }

  /** Out of the volcano, at the spot they went in (past the pit for the volcano-or-not star). */
  _outOfVolcano(slot, events, name = 'inside.exit') {
    const back = this.volcanoReturn[slot] || EXIT_POS;
    delete this.volcanoReturn[slot];
    this._film(events, name, slot, { ends: { [slot]: { ...back } }, text: 'Back to the island!' });
    this.positions[slot] = { ...back };
  }

  /** The turn's follow-up after an effect that does not need a die: the final challenge may be next. Returns true if the turn is over. */
  _afterEffects(slot) {
    if (!this.over && this._atFinal(slot)) { this.step = { kind: 'single', purpose: 'final' }; return false; }
    return true;
  }

  /** Placeholder for the 1v1 minigame (none are built yet): 45% win, 45% lose, 10% tie. */
  _duel(slot, opp, events) {
    events.push({ t: 'minigame', kind: 'duel', slot, opp, dur: DUR.minigame });
    const r = this.rng();
    if (r < 0.45) {
      this._jump(events, 'rest.win', slot, walkForward(this.positions[slot], DUEL_MOVE).end, `{${slot}} wins! +${DUEL_MOVE}, and {${opp}} goes back ${DUEL_MOVE}`);
      this._jump(events, 'spring.22', opp, walkBack(this.positions[opp], DUEL_MOVE).end, '', { swap: { op001_jump2: 'op001_jump1' } });
    } else this._film(events, 'duel.back', slot, { text: r < 0.9 ? `{${opp}} wins. Nothing happens.` : 'A tie! Nothing happens.' });
  }

  /** A moment that ends with the player somewhere else. */
  _jump(events, name, slot, to, text, opts = {}) {
    this._film(events, name, slot, { ends: { [slot]: { ...to } }, text, ...opts });
    this.positions[slot] = { ...to };
  }

  /** What happens when a die roll ends on a space. Effects never chain (wiki: "not cumulative").
   *  Returns true when the space needs the player to choose something first (1v1 opponent). */
  _landing(slot, end, events) {
    const node = nodeAt(end), pos = { ...end }, V = end.track === 'volcano';
    const say = (text) => events.push(note(slot, text));
    const onIsland = (s) => this.positions[s].track === 'island';

    if (!V && this.eruptions.length && !LAVA_SAFE.has(node.type)) {
      // a meteor knocks them back 4; landing on another space the eruption changed, another one does, until they land somewhere
      // safe. (The volcano space is one more of them, and cannot erupt again meanwhile.)
      for (let k = 0; k < 40; k++) {
        const at = this.positions[slot];
        this._jump(events, HOP, slot, walkBack(at, LAVA_BACK).end, `-${LAVA_BACK}`, { count: -LAVA_BACK });
        const p = this.positions[slot];
        if (p.idx === 0 || LAVA_SAFE.has(nodeAt(p).type)) break;
      }
      return false;
    }

    switch (node.type) {
      case 'plus4': case 'plus5': case 'plus6': {
        const n = Number(node.type.slice(4)), w = walkForward(pos, n);
        this._jump(events, V ? `inside.${pos.idx}` : `spring.${pos.idx}`, slot, w.end, `+${n}!`, { count: n });
        if (w.exited) this._outOfVolcano(slot, events);
        break;
      }
      case 'minus4': this._jump(events, `spring.${pos.idx}`, slot, walkBack(pos, 4).end, '-4', { count: -4 }); break;
      case 'statueBlue': this._jump(events, `statue.${pos.idx}`, slot, walkForward(pos, node.arg).end, 'The blue statue throws you ahead!'); break;
      case 'statueRed': this._jump(events, `statue.${pos.idx}`, slot, walkBack(pos, node.arg).end, 'The red statue throws you back!'); break;
      case 'dino': // the die shows a pterodactyl (+10) or a T-Rex (back)
        this.step = { kind: 'dino', good: 10, bad: node.arg, purpose: 'dino' };
        this._filmIn(events, `dino.good.${pos.idx}`, slot, 'A dinosaur! Stop the die');
        return true;
      case 'skull': this.volcanoReturn[slot] = { ...pos }; this._jump(events, `skull.${pos.idx}`, slot, { track: 'volcano', idx: 0 }, 'Skull! Down into the volcano...'); break; // they come back out on this skull
      case 'shout': this._outOfVolcano(slot, events, 'inside.shout'); break;
      case 'tornado': { // wiki: a player die and a -4/-5/-6 die. Nobody in the volcano or on the start space is touched.
        const pool = this.players.filter((s) => s !== slot && onIsland(s) && this.positions[s].idx > 0); // never yourself
        if (!pool.length) { this._film(events, 'tornado.21.0', slot, { text: 'The tornado has nobody to blow back.' }); break; }
        this.step = { kind: 'wheel', purpose: 'tornado', pool };
        this._filmIn(events, this._own('tornado', slot), slot, 'Tornado! Stop the dice');
        return true; // the player stops the two dice
      }
      case 'ufo': { // wiki: swap with a random other player. Not the volcano, not the same space.
        const pool = this.players.filter((s) => s !== slot && onIsland(s) && this.positions[s].idx !== end.idx);
        if (!pool.length) { say('UFO! Nobody to swap with.'); break; }
        this.step = { kind: 'wheel', purpose: 'ufo', pool };
        this._filmIn(events, this._own('ufo', slot), slot, 'UFO! Stop the die');
        return true;
      }
      case 'volcano': // every special space outside the volcano becomes -4 for three turns
        this.eruptions = [{ left: ERUPTION_TURNS, fresh: true }];
        this._film(events, 'eruption.35', slot, { text: 'The volcano erupts!', erupts: true });
        break;
      case 'mgRest': { // placeholder minigame: the solo player wins with probability 1 / players
        this._film(events, 'duel.pick', slot, { to: PICKED, text: `1 vs Rest! {${slot}} plays alone against everyone else` });
        events.push({ t: 'minigame', kind: 'rest', slot, dur: DUR.minigame });
        if (this.rng() < 1 / this.players.length) this._jump(events, 'rest.win', slot, walkForward(pos, REST_WIN_MOVE).end, `{${slot}} wins! +${REST_WIN_MOVE}`);
        else this._film(events, 'rest.lose', slot, { text: 'The rest win. Nothing happens.' });
        break;
      }
      case 'mg11': { // the roller picks an opponent who is not in the volcano
        const pool = this.players.filter((s) => s !== slot && onIsland(s));
        if (!pool.length) { say('1 vs 1! Nobody to challenge.'); break; }
        const pl = this._places();
        this._film(events, 'duel.pick', slot, { to: PICKED, text: '1 vs 1! Pick who to challenge', hold: PICKED });
        this.step = { kind: 'choice', purpose: 'duel', options: [...pool].sort((x, y) => pl[x] - pl[y] || x - y) };
        return true;
      }
      default: break;
    }
    return false;
  }
}
