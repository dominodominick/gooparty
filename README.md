# Party Island (working title)

Online party game for 1-6 players (humans + CPUs) with a 3D board. Plain JavaScript modules,
PeerJS for room codes, Three.js for the board. No build step, no server of your own.

## Run it

Serve the folder (browsers block ES modules from `file://`):

    python3 -m http.server 8080      # then open http://localhost:8080

or use VS Code "Live Server". For friends, drag the folder onto Netlify Drop (or GitHub /
Cloudflare Pages) and share the lobby's "Copy invite link". You must be online: PeerJS and
Three.js load from CDNs (pinned versions) in `index.html`.

## v15: new board look (Wii Party style)

The whole board was rebuilt to resemble Wii Party's Board Game Island: a round island with beach, palms,
grass hills and a spiral orange dirt path climbing to a volcano-top temple (treasure room, cheering crowd),
a river with a rope bridge and a sea monster, textured picture tiles (blue/red/star/special), red -4 eruption
tiles, landmark props (statues, UFO, tornado, dino, skull, vine, dragon, crates, volcano), Mii-style pawns,
a lava cave with floating slabs for the volcano area, sky/sea/clouds, a path-following chase camera and a
new minimap. Game rules and HUD are unchanged. Geometry is generated in code (js15/world/*), no assets needed.

## What works now

- Start menu, create/join with a room code, lobby with 6 colored seats, CPUs with a difficulty.
- **3D Board Game Island** with the wiki's real 80-space layout, a separate volcano area, pawns,
  a follow camera, a map showing everyone's position (Leave is bottom-left, banners are at the top), and "spaces to go" per player.
- **Fixed 16:9 stage.** In game scenes everyone sees exactly the same 16:9 view (same field of view,
  same HUD layout), scaled to fit the window with dark bars. Menus stay fluid.
- **3D dice.** On your turn the dice start spinning on their own; press **Stop** (or Space) and they
  bounce, tumble into place and settle. The host picks the result at the moment you press Stop.
  Everyone watches. A CPU stops after a moment; a human who walks away is auto-stopped after 20s.
- **Rank dice**, per the design doc: a standard (white) die on the left, and everyone except last place
  also gets a die on the right: 1st gold, 2nd platinum, 3rd silver, 4th copper, 5th wood. It leans toward 6
  (1st most, each rank less; tune `CURVE_MAX` in `src/game/boardGame.js`). Last place: one die.
  Doubles on the two dice add a third, fair die.
- **All six challenges** (from the wiki):
  - Vine swing: roll, those are bonus spaces, no penalty.
  - Dragon wall: 4+ to pass, otherwise fireball: back 1 space.
  - Crates or barrels: you pick, 50/50; if it breaks you swim across and the leftover spaces are lost.
  - Volcano or Not: 3+ or you're thrown into the volcano.
  - Spike ball: 5+ (then 4, 3, 2 after each failure anywhere); fail = run back 11 spaces, and everyone in
    the ball's path runs back to the space after the volcano challenge.
  - Final challenge: reaching it gives one immediate single-die roll (6 wins). Miss it and you wait there;
    on later rounds your full dice count (total of 6+ wins).
  A dice move stops on a challenge; pass and you continue with the spaces you had left. Challenge spaces
  never count as a step. Moves from special spaces (+4, statues...) pass over them.
- **Turn changes** use a black fade: the screen fades out, shows the next player's name, and fades in on the
  dice. The camera only moves while the screen is black, never mid-turn.
- **Space counter** at the top while a player travels (counts down on each step; shows a minus and turns red for
  moves backwards). Challenge spaces don't count.
- **Doubles:** the two dice land and stay on the table, then the 3rd (white) die spins by itself and has its own Stop.
- **Broken walls:** once the dragon wall (or the spike-ball statue) is broken, it disappears for everyone.
- Volcano trips (in and out): the pawn shrinks, the camera stays a few seconds, then a black fade to the new place.
  Timings are in `DROP` in `src/game/boardGame.js`.
- Throws (statues, dino) last longer: the pawn flies, then holds at its destination while
  the camera catches up, before the next player's turn.
- Spaces implemented: +4/+5/+6, -4, blue/red statues, dinosaur, skull, volcano shout/exit, plus the above.
  Effects never chain, as on the wiki.
- Disconnect = Normal CPU takes the seat; rejoining puts the player back where the CPU left off (even
  mid-roll: the dice are already spinning when they return).
- Right-click doesn't open the browser menu; pointers report a buttons bitmask (1 left, 2 right, 4 middle).
- Lobby has a "Pointer test" button (the networking test screen).

## Not built yet (shown on the board but do nothing)

- The **minigame before every round**. For now the order is random and says so on screen.
  Ties/roll-offs and the round-end screen hang off this.
- Real minigames: the 1vRest and 1v1 spaces use a random placeholder result until they exist. The tornado and UFO use a stop-the-wheel spinner.
- Pause menu, NPC AI per minigame, profile pictures, music, other boards and game modes.

## Assumptions I made (change if wrong)

- Dino: 50/50 between pterodactyl (+10) and T-Rex (back 9 or 4).
- Leaving the volcano (Shout space, or running off the end) puts you on the island's Volcano space.
- Skull / volcano / statue throws are "fly" or "drop" animations; spaces reached by those never trigger.
- Final challenge: the arrival roll is one standard die (6 wins); later rounds use your whole roll, 6+ total.
- Vine swing's roll is *extra* spaces on top of the spaces you had left.
- Spike ball's difficulty is shared by everyone (it eases after any player's failure), per the wiki.
- Dice spin automatically on your turn (no separate "Roll" button first); change in `BoardGame._begin` if you want one.
- Mid-game, nobody new can join except a returning player reclaiming their seat.

## Layout of the code

- `src/game/boardData.js`: the spaces (edit here to change the board). `boardLayout.js`: 3D positions.
- `src/game/boardGame.js`: all board rules. The host resolves a turn into events; screens only play them back.
- `src/scenes/boardScene.js`: the 3D scene + HUD. Art is placeholder low-poly shapes made in code.
- `src/net.js` (PeerJS only), `src/session.js`, `src/game/hostGame.js`: networking and room state.
- Scenes never import each other; `src/main.js` registers them.

## Tests

    npm test

Host rules, board rules (wiki statue distances, every challenge, final-challenge flow, rank dice), 6 full simulated 6-player games, the real
network code over a fake PeerJS (including board turns), and the 3D scene run against a stand-in
for Three.js. **None of this can show how the 3D board looks.** Only a real browser can.

## Known limits

- Host's tab should stay in the foreground; if the host leaves, the room closes.
- If friends can't connect, add a TURN server in `src/config.js`.
- Remote pointers are a bit jittery for non-hosts (they're smoothed from 20 updates per second). Acceptable for now.

## Build 16
- Vine swing: a real tree and rope over a creek; the swing runs until the roll, then swings that many spaces, then walks the rest.
- Dragon wall: a real block wall. Fail = fireball knocks you back; 3+ = three hits and the wall breaks into pieces for everyone.
- Crates/barrels floating on a river; a wrong pick breaks a random one.
- Spiked wall and a real pit: fail and the wall pushes you in; succeed and you cross. Cameras hold during the crossing.
- First six spaces run straight out of the start before the spiral; start gate ahead of the players, who wait in one row.
- Rope bridge between spaces 15 and 16 with no spaces on it; round temple finish; walking limb animation; filled shoulders;
  shadow stays on the ground in the sky; camera cuts instead of spinning when moving backwards.

## Build 17 (fixes to 16)
- Wider creek for the vine swing (longer rope, higher limb); the pawn now really swings and flies across instead of snapping to the landing space.
- The dragon wall (and the spiked wall) go to pieces for real: blocks and head are blasted out, bounce on the ground and fade out slowly.
- The main river no longer reaches inland over the spaces near the temple.
- New crate model; the camera for the crates/barrels picks a bank and height with a clear view.
- Stony ground from the crates river to the last volcano space (the volcano-or-not challenge); paved tiles from there to the temple.


## Build 18: the real Board Game Island map
The hand-built island is gone. The game now runs on the converted Wii Party map in `assets/board-game-island/`
(island.glb, volcano.glb, sky.glb, props.glb, board.json), loaded with `loadBoardGameIsland()` from `wiiBoard.js`
(copied to `js15/world/wiiBoard.js`; `js15/world/islandLoader.js` wraps it).

- **three.js r160** (ES module, from jsDelivr) replaces r128. The page puts it on `window.THREE`.
- **Board**: index 0 is the start area, 1-72 are the map's 72 spaces (same numbers as the map), 73 is the summit.
  The volcano has its 8 spaces (101-108) between the landing spot and the way out; it lets you out at space 44, like the map.
- **Layout data** is generated: `python3 tools/gen_board_map.py` writes `js15/game/boardMap.js` (space positions,
  the waypoints between spaces, hooks, and a coarse height map for the camera) from board.json and island.glb.
- **Challenges** sit where the real path is interrupted: the vine over the gorge (after 6), the stone guardian (after 22),
  the waterfall pool with crates and barrels (after 39), the cave tunnel (after 45), the spiked boulder (after 56).
  They use the map's own props. The rope bridge is between 15 and 16; stairs are walked through the map's waypoints.
- **Single file**: `node tools/bundle.mjs` packs the models into `party-island.html` (about 7 MB), so it still runs from
  a double-click. It needs the internet for three.js and PeerJS. `index.html` (unbundled) needs a web server.
- **Play offline (CPU players)** on the Play screen starts a game without the network.
  In an offline game, while it is your roll: keys 1-6 put you right before the vine, guardian, pool, cave, boulder and
  summit, and 0 steps the camera through each of those places (for trying things out).
- Water: the converted water surface is a grey ripple texture the game tinted at run time; the loader tints it blue.

## Build 19
- Challenge spots are the map's small stars (the tile under each is hidden); stars added at the dragon wall and spike ball.
- The white path markers and the black slabs (unblended soft shadows) are gone.
- The rope bridge has its wooden planks, and players walk across them.
- No extra UFO/whirlwind models beside those spaces.
- Blue statues stand at both blue statue spaces, the red statue at the red one.
- The volcano-teleport tiles (spaces 27 and 66) show a skull; the map draws them as a separate mesh (space 121).
- The dragon wall is the map's dragon prop; the spike statue has its dragon head; the loose spike balls are hidden and the
  one floating by the statue is the one that rolls down and chases players.
- The sky is four times bigger, so the clouds no longer sit over the island; the overview camera flies lower.

## Build 20
- Back to 80 stops: all 72 of the map's tiles are spaces again, and each challenge is its own stop on the map's small
  star between two spaces (vine 7, dragon 24, crates 42, volcano-or-not 49, spike ball 61, final 78). Stars don't count
  as spaces. The space types are the 80-stop layout from build 15, which lines up with the map's statues and teleports.
- The volcano (eruption) space is back at stop 35; there is none before the 1v-Rest by the statues.
- Dragon wall: m001_35l at rest; m001_35 (fire in its mouth) only while it shoots.
- The red statue stands further back so its hands stop short of its space.
- The spike statue no longer wears the dragon head.
- The final challenge is faced from the star in front of the summit gate (m001_60, showing the 6 you need). When someone
  wins, the gate opens and the summit's light rays come on; until then the rays are off.
- The volcano's way-out glow only lights while a player leaves the volcano.
- Only the area the camera is in is drawn, so the volcano's inside no longer shows on the island's horizon.

## Build 21
- Spike ball statue: prop m001_62 stands over the map's number plate (the map only has the plate). Beating it breaks it for good.
- Statues: the big pair of hands lying in front is split off the model and hidden; when a statue throws a player it swings
  up under them.
- Water: the plain water surface is solid again (it was see-through, showing the sky under the map).
- Space tiles are nudged forward in depth so the ground underneath never pokes through.
- Volcano or not, failed: the stone block beside the star (map node m001_36) slides out and shoves the player into the pit;
  they then come falling down into the volcano. (Falling into the volcano from a skull space shows the fall too.)
- Pool: three crates and three barrels, all whole again for every player.
- Spike ball: after chasing players back it rolls on past them (they hop aside) and drops into the pit, then returns to its
  perch. A challenge ending no longer stops it half-way.

## Build 22
- Island viewer: "Island viewer" on the main menu (or open the page with #viewer). It is the game's own board scene with
  nobody playing: free camera (drag to turn, scroll to zoom, right/shift-drag to slide), buttons to jump to every place,
  and buttons that play each set piece (vine swing, dragon fireball and smash, statue throws, volcano push, spike ball
  chase and smash, summit opening). "Reset everything" puts it all back.
- Fixed: returning to the lobby and starting again made the sky grow and broke the spike ball (the board is attached again).

## Build 23
- Spike ball statue: its head is the mossy block inside prop m001_62 (that model's other parts are not used). It now sits
  on top of the map's statue body, facing the star. It goes when the statue is broken.

## Build 24
- Spike ball statue, done properly: the statue is part of the map itself (node m001_50). Its mossy monster head shares a
  mesh with the stone block it sits on, and the converted map had left the head at the island's centre, under the
  ground. The game now splits the head off and puts it back on its block (x -1400, z 0, 175 up), mouth toward the path.
  The spike ball sits inside its jaws, so only a few spikes show through the mouth; the chase rolls it out of the mouth.
  The number plate in front is the map's. Prop m001_62 is no longer used. The head goes when the statue is broken.
- Island viewer: new "Spike statue" close-up; a link ending in #spike-statue (or any place name) opens at that place.

## Build 25
- Leaving the volcano puts you back where you went in: on the skull space you landed on, or, if the stone block pushed
  you into the pit at the volcano-or-not star, on the space just past the pit. (The map's space 44 is only a fallback.)
- The way out of the volcano counts as one step, and the rest of the roll is walked on the island after you come out,
  stopping at challenges as usual and taking the effect of the space you end on. Coming out exactly gives no effect.
  A space effect that carries you out (the +4s inside) carries on the same way.
- "To go" counts and places use the spot you will come out at.

## Build 26
- New HUD in the Wii Party style:
  - Top left: "Left: NN" in the colour of the player the camera is on (spaces to the final challenge).
  - Top right: the turn order as coloured balls, sized to the number of players; the player who is moving shows
    their Mii face, the rest are their colour.
  - Bottom right: the course drawn as a pale line seen from above, starting at the bottom, with a ball per player.
    Players on the same spot share one ball whose colour takes turns. Players in the volcano stay on this map,
    faded, at the spot they will come back out at. While the camera is on someone in the volcano the map shows
    the volcano's path instead.
  - Bottom left: a pause button (or Esc). The menu shows the round, every player's spaces left and die, and
    Resume / Back to lobby / Leave game. Offline the game really stops; online it keeps going for everyone else.
  - The move counter sits at the top centre in big blue numbers (red when going back) and counts down each step.
  - The old player list and the round/leave bar are gone (they are in the pause menu now).

## Build 27
- The move counter is fixed at the top centre of the screen (not over the player) and counts down each step.
  Messages drop below it while it is showing.

## Build 28
- Vine swing redone. The player now stands on the vine star while the vine die rolls (no more hanging on the vine
  during the roll). Then, in one unbroken movement: run to the edge while the vine is drawn back, leap and catch it at
  the top of its swing, swing across like a pendulum, let go while still moving forward and fly through the air to
  land exactly the rolled number of spaces past the star; then walk the spaces that were left. Example: 3 left at
  the star, rolls 6 on the vine: flies 6 spaces, walks 3.
- The counter shows the vine roll plus what was left, ticks down through the flight, then through the walk.
- After the player lets go the vine keeps swinging by itself and slowly settles (no snapping back).
- The camera eases from the gorge view to the player during the flight instead of cutting.
- The Stop button and "Press Stop" message now disappear the moment the dice land.
- Island viewer: the vine demo shows a roll of 4 on the vine with 2 spaces left to walk.

## Build 29
- Back to swinging on the vine while the vine die rolls (the player leaps onto it as the challenge starts).
  When the roll lands, the same swing simply carries on (same rhythm, getting a little higher) until the next forward
  swing; the player lets go on the way up and flies the rolled spaces, then walks the rest. Nothing restarts, so the
  vine no longer jumps backwards first.

## Build 30
- The vine has its own counter: it starts at the vine roll and counts down through the flight. The player then
  stands on the landing spot for about a second, the spaces still left from the dice take the counter's place, and
  the player runs them.
- The "Left" banner counts down on every space the player reaches while moving, not only at the end of the turn.

## Build 31
- Volcano or not: the stone block now slides straight out of the rock face (along its own front face, worked out
  from the map's geometry) instead of diagonally, and shoves the player straight off the ledge into the pit in front.
- Volcano or not: while the die rolls and during the push, the camera stands well back facing the rock face, so the
  block, the number sign and the player in front of it are all in view (as in the Wii game). Once the player has
  dodged or fallen, the camera goes back to normal.

## Build 32
- Island viewer: fixed a start-up crash (the first frame could get a negative time step when the viewer opens
  straight away, which broke the path map's colour cycling and stopped the page). The map dots are guarded too.
- The spike statue's head (and the number plate) are put back whenever the map is attached, so smashing the statue
  in one game or in the viewer's demo no longer leaves it missing afterwards ("Reset everything" brings it back).
- Island viewer: the "Spike statue" close-up looks straight at the head's open mouth.
- Session test: the vine pause is shortened like the other durations (it made the timed test flaky).

## Build 33
- Spike ball chase redone, following the map's own spare copies of the ball (which mark where it goes in the Wii game):
  - The ball rattles in the statue's mouth, shoots out and bounces onto the ledge in front of the statue.
  - It then rolls down the whole stretch, along the path, without ever stopping, behind the player running back.
  - At the bottom the players duck into the tunnel mouth beside the last space; the ball rolls past them, straight
    on over the edge at the end of the ledge and falls away. The players then step back out onto the space.
  - Anyone else on the stretch hops aside as it passes. The ball goes back into the statue's mouth afterwards.

## Build 34
- Spike ball chase: the run back now ends with the player ducking into the tunnel mouth, before the ball arrives
  (the ball's speed is set so it reaches the bottom only after that). The ball rolls past and over the edge.
- The player stays in the tunnel mouth after the ball has gone, and is put back on their space only once the camera
  is on someone else, so you never see them walking back. Anyone already standing on that space ducks in as well.
- Session test: the eruption, minigame and flyover pauses are shortened too (they made the timed test fail now and then).

## Build 35
- Springs: a big spring pops out of the ground under the player, squashes, and bounces them the whole way in one
  jump, then sinks back into the ground. The counter counts down during the jump.
  - + spaces: a blue spring, forward that many spaces.
  - - spaces: a red spring, backward that many spaces.
  - 1v1: if the challenger wins, a green spring bounces them forward and another bounces the opponent backward.
    If the challenger loses (or it is a tie), nothing happens.
  - 1 vs Rest: if the challenger wins, a green spring bounces them forward; nobody else moves. Otherwise nothing.
  - Lava (the eruption's -4) is not a space effect and stays a run back.
- Island viewer: demos for the blue, red and green springs.

## Build 36
- UFO space, using the map's own UFO model (m001_82) and its striped tractor beam (m001_83):
  1. The player stops the UFO wheel; the UFO flies in over them, the beam comes on and they float up into it.
  2. The camera cuts to the player they swap with, and the UFO beams them up too.
  3. The camera cuts to the first player's spot, where the UFO drops the second player off.
  4. The camera cuts to the second player's old spot, where it drops the first player off.
- Island viewer: a "UFO space" place and a "UFO swap" demo; the viewer camera now follows whichever player a demo
  is showing (and cuts when the game cuts).

## Build 37
- Dice: each die now turns to look straight at the camera, so the face it lands on is seen square-on (no top or side
  faces showing). The tornado's red die shows pips (4, 5, 6, 4, 5, 6) instead of numbers.
- After the vine: the player no longer runs with their arms up (a leftover "in the air" state from the leap), and
  the leap itself is higher so it reads as a jump. The long wait after the run is gone: the game was timing the
  flown spaces as if they were walked, plus a gorge crossing.
- The player the camera is on always stands in the middle of their space; anyone sharing it steps aside.
- The camera stands much further back while a player rolls.

## Build 38
- Players walk down the middle of every space and stop in the middle (before, each player had their own spot on the
  side of every space, walked along that line, and then slid to the middle). Players only stand off-centre when
  they share a space, and then whoever the camera is on keeps the middle.

## Build 39
- Statue throws are their own, slower move (about 8 seconds):
  - Blue: the big hands lying in front of the statue wake up with a shiver, rise and come round palms up; the player
    hops on; the hands dip and fling them.
  - Red: the hands wake up, snap shut round the player, shake them and hurl them.
  - The player flies high over the island (about 25+ units up), spinning, slowly enough for the camera to follow,
    and lands on the statue's own platform (the blue / red patterned stone next to the landing space), then walks
    to its edge, steps down and walks onto the space.
- Island viewer: the blue and red statue demos use the real throw.

## Build 40
- Statue throws use the statues' own side hands; the big extra pair of hands lying in front of each statue is taken
  out of the model, so every statue has just the one pair.
  - Blue: the side hands wake up (a shiver), lift off and fly over in front of the player, side by side; the player
    hops up on top of them; they dip and fling the player up, then fly back to the statue's sides.
  - Red: the side hands wake up, fly at the player, clamp them between them, shake them and hurl them, then go back.

## Build 41
- Statue throws remade after the Wii game's (about 13 seconds), with their own cameras:
  1. A wide shot from the path: the player in front, the statue behind them. The statue's side hands wake up, fly
     up out of its sides tumbling, and come down at the player. Blue: they land flat, side by side, in front of the
     player, who steps up onto them. Red: they land either side of the player, clamp them, and lift them up high,
     shaking them.
  2. A cut to a low camera beside the statue as the hands fling the player up.
  3. A cut to a camera high over the island that turns to follow the player across the sky (a much higher arc).
  4. A cut to a camera over the statue's platform: the player lands with a thump, stands a moment, and walks off
     onto the space. The hands go back to the statue's sides.
- Island viewer: set pieces with their own cameras (the statue throws) use them.

## Build 42
- Player shadows lie on whatever is really under the player (a space tile, a slope, a step, a statue's platform,
  the cave floor) and tilt to match its slope: five short rays straight down find the surface. Before, the shadow
  was a flat disc at a fixed height under the feet, so it sank into raised tiles and slopes. It also no longer leans
  with the player, and in the air it falls on the real ground below.

## Build 43
- Smashing the dragon wall (and the spike statue) now plays the real animation in the game, the same as the
  island viewer's demo: the player runs up, hits it three times while it shakes, and it bursts into chips and
  sinks away. The game's "broken" message did not say who broke it, so the scene had no player to animate and
  only waited, then hid the wall.

## Build 152: a text box stays until somebody presses

- **No text box goes away by itself any more.** The game waits, on every screen, until somebody goes on: click the box, or press Space or Enter.
- **Each box belongs to the player whose moment it is**, as in the real game. Only that player can go on; if it belongs to a computer, any player can. The host decides (`BoardGame.next`, `talks`), so it holds online too: everybody's screen goes on together. If the owner leaves, a computer has their seat and anybody can press; if they come back in the middle of a box, anybody can as well, because they do not see it any more.
- **The box is grey**, and only the arrow has the owner's colour. It beats for whoever may press.
- While a box is up the host's clock stands still, so computers do not roll behind it. The frames for which a box stayed up in the recording are left out: nothing moves in them. A title over a box still goes away after 99 frames.
- If a screen cannot fetch a moment and so cannot show its box, it goes on by itself rather than leaving everybody waiting.
- Missing or winning the final challenge with an ordinary roll showed the recorded number over the player's head instead of the one rolled.

## Build 151: even steps, nothing blinks, and text boxes that can be read

- **The jitter was in the copies.** While the recording was made the game now and then stood still for a frame, or got one further than was read: 1,685 times and 193 times in the 69 copied turns. Those frames were copied as if they belonged to the game. Its animations count its steps, so they say which frames are which: `tools/trace/even.py` leaves out the ones on which nothing went on, puts the missing ones between their neighbours, and gives everything read a step early or late back to its own step. What was measured as 124, 125, 130 or 136 frames from landing to the dice is now 120 or 121 nearly everywhere; the vine swings in 120.
- **The flicker was, too:** a number, a title, a box, the strip or a piece of the scenery could not be read for a frame or two, some thousands of times. Filled in from the frames on both sides.
- **Between two recorded frames** the picture now moves on smoothly, so it is as smooth on a screen of 120 or 144 pictures a second as on one of 60.
- **The running camera** was worked out again with the camera and the runner in step, from passes that go together, and it goes by how far along a step they are, so it no longer jumps from one recorded frame to another further on. When somebody stopped, it was somewhere else for one or two frames. Five steps nobody ran in the recording (7, 42, 78 and two in the volcano) are a straight line between their neighbours: those are not copied.
- **Text boxes.** The three that were missing are in: the order of play before the first turn (with everybody's face in the middle of the picture), each bonus die the first time somebody has it, and how to roll the first time a player does. A box explains the vine the first time. In the real game a box stays until somebody presses, and a computer presses after 43 frames; here it stays 90 frames on a computer's turn and 150 on a player's (`READ` in `js15/game/traceClips.js`), while everybody goes on standing there.
- A turn's start had an older recording playing under it and took 0.7 s too long.
- A copied shot that is set down on another space leaves out whatever would stand in its way there (the camera went through the blue statue).
- The number markers over the players' heads are gone: the real game has none, and between the copied moments they only blinked.

## Build 150: what lies between the copied moments, copied too

62 turns of the recording were timed against ours, frame by frame. The moments themselves ran at the right speed; what lay between them did not.

- **The camera while somebody runs** is the real one (`js15/game/runCam.js`, made by `tools/trace/runcam.py`). In the real game it depends on nothing but where they are, and every step from the start to the summit is in the recording (except across the vine and the pool, which are moments of their own). Ours was 100 to 380 units too near or far in places, 5 to 10 degrees too high or low, up to 50 degrees to the side. The roll's shot looks from the recorded side, and goes over into the run's as recorded.
- **No more waiting between things.** Ours paused 0.6 s after every step of a turn; the real game does not.
- **Coming to rest on a plain space:** 15 frames standing, 17 fading out, 6 black, then the next player (`TURN_END`).
- **CPUs** stop the dice 43 frames after they appear, pick crates or barrels after 85 and an opponent after 60, as in the recording. The words at a challenge stay as long as they do on a computer's turn there; only the words of a 1 vs 1 stay longer when it is a player's turn.
- **The vine:** they swing on while they wait to roll (they froze in the air), 121 frames a swing, and let go the first time they are at the back after the die has come down.
- A roll plays at its own recorded length, whichever second die there is. Picking a crate or barrel shows the picked card flash. Thrown back onto another erupted space, they are thrown back again and then sit there dazed, as recorded.
- **A stutter of about a quarter of a second** (in the test browser) at the start of every copied moment is gone: the twelve cheering guests' faces were drawn anew each time.

## Build 149: the board's moments, copied from the real game

(Build 148 was thrown away. This one is made on 147.)

- **What happens on a space is now a copy of a recording of the real game**, frame by frame: the Miis, the cameras, the things that move, the effects, when the words and numbers come and go, the cheering, the fades. 69 stretches were cut out of one full recording. Nearly every spring has its own (fifteen of the seventeen, on the space it was recorded on), and so do the vine, the dragon wall, the crates and the barrels (each of the six that can break, and both safe ways over), volcano or not, the spike ball, the summit, both statue pairs, the dinosaur spaces, the tornado on all four of its spaces and the UFO on three of its four, both skulls, the ! space, the way out of the volcano, the eruption and an erupted space, 1 vs 1 and 1 vs Rest, won and lost.
- **The dice** come out, spin, are thrown and land as recorded, with one die, two, and doubles with the third. They show what was rolled here: the recorded die is turned so that the right side ends up in front. The numbers come together and count as there.
- **Turns** open out of the black with the player's name on a strip, and go to black at the end.
- Text boxes, titles and the Roll prompt are where and when the game has them, in our own words and our own drawing. No hand pointer and no sound.
- The island, water, lava, clouds, haze and the light on the Miis are the game's own the whole time, grey and red while the volcano is erupting.
- **What the game decides has not changed.** `js15/game/traceClips.js` hands the host's events to the copied moments; `tests/traceClips.test.js` plays 60 whole games both ways and checks that everyone ends up on the same spaces.
- Nobody landed there while recording, so the nearest copy is turned and set down on the space: +6 on spaces 38 and 51, the UFO on 40, and 1 vs 1 and 1 vs Rest away from where they were recorded.
- Not in the recording, so not copied exactly: a vine roll of 3 (the nearest one, ending on the right space), and somebody further on when the spike ball comes (they start running when the others come past). A minigame is still a black screen and a random result. The opening is build 147's.
- Several Miis on a spot past a challenge stand apart, where the recording has them (they stood inside each other).
- The copied turns are fetched while everyone is in the lobby (about 25 MB) and unpacked as they are needed. Moments changed in the sequence editor do not show where a copied one plays.
- `js15/trace/stage.js` puts a moment into the game, `realTurn.js` draws it, `gameLook.js` dresses the island. `tools/trace/` reads the recordings (`take.py`, `heads.py`, `crossed.py`), cuts out a stretch (`turn.py`), packs it (`fxpack.py`) and says which frames play when (`clips.json`, `clips.py`).
- `node tools/bundle.mjs` also writes `dist/party-island.html`, one file with every copied moment in it (about 50 MB).

## Build 147: crates that keep breaking, the real bob, and the lost landing cameras

- A wrong pick breaks a crate or barrel every time. After a swim the Mii stayed marked as already across the pool, so in the viewer every later run skipped the pool and nothing broke. A swim now always starts from the near side.
- The one that gives way is the one that comes back, as the Mii climbs out (before, another could be "revived" while the broken one stayed gone until the next turn). In the viewer the swim runs at its recording's length.
- The crates and barrels float as in the real game's code (mr001 `01043570`, `01043940`, `01043a40`): the water under each of the four corners rises and falls 10 units over its own random 30 to 89 frames. The game's rigid body is replaced by a damped spring to those four corners.
- The landings on the summit gate, the volcano, the tornado, the dino, the skull and the statues play the real game's own camera again (`LAND_SHOT`), as the dragon wall and the 1 vs 1 spaces already did. Build 131 had switched them all off. Ordinary spaces still keep the camera where the run stopped.

## Build 146: the crates and barrels

- A wrong pick: the real game's swim (`move.swim`) now ends on the pool's far bank, as recorded. Before, the replay took the crates space itself as the end, so the Mii slid back off the first barrel and swam back to the start.
- The crate or barrel gives way the moment the Mii falls in (the recorded fall, `pm001_01`). It comes back up out of the water when they climb out on the far side, or at the latest at the next turn. Before, it stayed broken until the next player reached the pool.
- The crates and barrels bob and rock on the water all the time, each in its own time, and one stood on dips a little under the player, who rides it. (Not measured from the real game: a gentle float.)

## Build 145: the UFO and tornado wheels

- The wheel sits where the dice do, over the roller's head and clear of them: 280 px across, its bottom where a die's is. Beside the tornado's red die, the wheel takes the left die's place and the die the right one's. Before, the UFO's wheel covered the player.
- While a wheel spins (the UFO, the tornado) the camera uses the roll's shot, as in the real game, where the UFO's face die sits over the player in that shot. The roller turns to face the camera and looks at it.

## Build 144: the roller looks at the camera

- While they roll, the roller looks at the camera again, as the real game turns their head to it (its look-at). The head turns and tips toward the camera, eased in and out over about a quarter of a second.
- Not at the challenges (the vine, the dragon wall, the crates, the volcano-or-not, the spike ball and the summit): there they keep looking ahead. Build 115 had switched this off, and before that it turned the whole body.

## Build 143: no pan between turns; the dice placed as the real game's

- Between turns the camera cuts to the next roller. It no longer blends over from the last roller's held shot: the board camera blends on from a held shot only when that shot is of the same Mii, and a turn start, round start or the opening drops it. The black screen between turns isn't added yet.
- The dice while rolling sit as in the real game (measured from the user's recording, against the roller). The die's middle is 0.47 of the Mii's height over the top of their head and the die is 0.59 of their height across, so it is 0.83 of its old size and higher. Two dice sit 1.2 of the Mii's height apart, middle to middle.

## Build 142: the camera on the 1 vs 1 and 1 vs Rest spaces

- Landing on a 1 vs 1 or 1 vs Rest space, the camera plays the real game's own shot again (`land.mg11`, `land.mgRest`). It cuts in front of the player and closes in on their face, from about 15 to 8 units over 0.4 s, as they turn to it, angry. Build 131 had dropped this with the other landings' cameras.
- On these landings the player's turn ends facing the camera, as the real one does, whichever way they arrived facing.

## Build 141: the camera swing at the dragon wall

- Arriving at the dragon wall, the camera plays the real game's own shot again (the recording `land.dragon`). It cuts out wide, then over about 2.5 s swings round the player to face the wall, where it stays while the die rolls.
- Build 131 had stopped every landing's recorded camera (on ordinary spaces it jumped away from where the run stopped), and this went with them. Only the dragon wall's arrival is exempt (`LAND_SHOT` in replay.js). Our camera stays until the real game's cut (0.04 s in).

## Build 140: the walk up to the dragon wall

- The last step up to the dragon wall (while it stands) is the real game's recorded step again. They run (pm000_04), slow to a walk (pm000_03) as they come up to the wall, and stand (pm011_08) about 0.7 s after setting off. The step is moved onto our own spots.
- Build 114 had dropped this. Its run (realWalk.js) goes straight into the idle at the end of every step. Of all the traced steps, only the one up to the wall walks in like this.

## Build 139: feet on the bridge's boards

- On the rope bridge the Mii's feet follow the bridge itself, where it is that frame, as the real game puts the walker on its curve. They blend in and out over the first and last 5% of its length, where their own spots on the ground take over.
- Before this, the walk was carried across from their spots, which sit about 10 game units under the traced walk, so their feet sank into the boards. Now they stay within a few units of the boards' top all the way across.

## Build 138: the rope bridge bows under the walker

- The rope bridge is the real game's own (`js15/game/ropeBridge.js`, read from the recomp's mr001). It is one Hermite curve from post to post, with its middle handle on a spring. The game lays int(length / 110) − 1 = 10 boards along it, each 10 under the curve and tilted to follow it. Before this build there were 9 invented planks on a made-up sag.
- It stays still until someone walks it. On each footfall (the run clip's frames 14 and 28) the walk kicks the handle down, hardest in the middle, and pulls it along to follow the walker. The bridge bows under them as they cross, keeps moving for one second after they leave, then holds still.
- The traced crossings ride this curve to within about a game unit.

## Build 137: the vine roll's own number

- During the vine roll, the counter shows the vine roll's number on its own, apart from the rest of the roll, while the Mii flies the gorge. It shows 0 on landing, then the spaces still left from the roll take its place and count down as they run on. Builds 50 to 100 worked this way; build 101 had dropped it.

## Build 136: the original leap back

Build 135 bent the recorded leap so the Mii's hands would meet the vine where it hung. That made them zoom down to the bottom of the vine. The bend is gone: the leap plays exactly as recorded again.

What stays from build 135:
- **Before the catch:** the vine hangs still until the Mii grabs it.
- **At the catch:** it comes to their hands over about a quarter of a second, then swings with them.

## Build 135: the vine waits for the Mii; no camera creep after the roll

What changed:
- **After the roll.** The camera had still crept forward through the rest of the swing they were on when the die was rolled: that part played the looping recording's moving camera. It now stays where it was while they waited, until the let-go. From there it eases over half a second into the flight's own camera.
- **The leap.** The vine had jumped to the Mii as soon as the leap began. It now hangs perfectly still during the leap (measured: no movement at all).
  - **Meeting the vine:** the recorded leap is bent a little so the Mii's hands reach the vine's end where it hangs.
  - **Starting to swing:** once they hold it, the vine swings with their hands, and the bend fades out over 0.6 s.
  - **Result:** the jump at the catch is down from 0.78 radians in one frame to about the size of a normal swing frame.

## Build 134: the vine swing's camera and hands

What changed:
1. **The camera while swinging until the roll.** The recorded swing loops until the roll is in, and its recorded camera looped with it. That camera crept forward over each swing and jumped back when the loop started again. The camera now follows the recording up to the start of the loop, then stays put while the swing loops (measured: no camera movement at all while looping).
2. **Holding the vine.** The recorded Mii swung on the real game's vine, whose length and pivot differ slightly from the vine here, so its hands and the vine's end were up to about 2 units apart. Now, every frame of a swing (hanging on until the roll, and the jump across), the vine is aimed at the Mii's hands and stretched (or shortened) to reach them.

## Build 133: onto the vine without stopping, and the vine roll back

Build 132 went too far: it took out the stop at the vine and its roll. They're back, as before: the move stops at the vine, the player swings back and forth on it until they roll, and then the traced jump for that roll carries them across.

The one change, as asked, is getting onto the vine. A Mii no longer stands on the vine's star. The moment its run reaches the star it goes straight up onto the vine (the traced leap, pm405_01), and it swings there until the roll.

Measured in a 4-player game: every arrival at the vine went straight into the leap, with no frame standing on the star. The swing (pm434_01/02) carried on through the dice, then the traced jump.

## Build 131: the camera on the first stretch and when a run ends

I tested this in a game, frame by frame. I found three problems.

1. **The start of a run.** Going from the roll's shot to the running shot, the camera swung round the Mii by about 150 degrees over a second. The two shots are on opposite sides of the Mii, and the one-second blend between them went the long way round. Your recording of the real game shows a cut there instead, so a change between shots on opposite sides (more than 60 degrees apart) is now a cut. Shots on the same side still blend. The blend also now keeps going the way it started, so it can never flip sides half-way.
2. **The end of a run.** On the last frame of the run the camera jumped 7 to 9 units: the running shot is worked out from where the Mii is along the path, and that changed at the end. Now, the moment the run ends, the camera stops where it is, still looking at the Mii, and stays there until the next thing happens: the next turn, the next move or the dice.
3. **Landing on a space.** The landing recordings put their own camera in, from the game they were recorded in: a jump of up to 25 units on a 1 vs Rest space, for example. Landings now keep the stopped camera. Only the recordings' Mii reactions still play.

After the fix, a 90-second test game shows no camera jumps during runs or landings. What's left is the spring recording's own camera cut, and the camera keeping up with the fast vine swing.

## Build 130: the waiting Miis idle out of step

At a turn start everyone waiting had been on the same idle from the same frame, so they all moved together.

Each waiting Mii now gets:
- **Its own idle.** With up to three waiting, it's one each of the three board idles (pm011_08, pm000_16, pm000_17); past three, a random one.
- **Its own start frame,** anywhere in the clip.
- **Its own time to the next idle** (15 to 20 s).

The idle starts afresh at the arrangement, so a Mii already on that idle doesn't carry on in step with the others.

## Build 129: everyone stands on the ground

Build 128 didn't fix the floating, because the height map it used isn't quite the island you see:
- **At the start:** the height map says 0.48 at the start space's centre, but there's no tile there and the grass under it is at 0.40. Miis on the start space floated about 0.08.
- **Everywhere:** every standing Mii had also been lifted 0.05 more, on every space.
- **The second row:** where the Miis waiting to the side stand, the ground drops to about 0.22, so they floated more again.

What changed:
- **Standing heights:** a Mii's soles are at its model's origin, so a standing Mii now goes exactly on the island's visible surface under it. Party Island looks straight down at that point once (`footY` in boardScene.js) and remembers the answer.
- **The gate row and waiting places:** the same goes for the row at the gate and the waiting places beside the start space.
- **After the island loads:** any Mii put down before the island had loaded is moved down onto it once the island is in.

Measured in an 8-player game: every Mii's lowest point is now on the ground under it. Before, they were 0.08 to 0.26 above it.

## Build 128: no floating at the gate or while waiting to the side

The row of Miis at the gate stood at the start space's height. The ground slopes down to either side of the path, so the Miis further out floated above it (by up to about 0.2 units with 8 players). They now stand on the island's own ground height wherever they are, plus the same 0.05 as on a space.

The Miis waiting to the side of the start space get the same fix.

## Build 127: up to 8 players; waving at the gate; more Miis at the start

What changed:
- **Up to 8 players.**
  - Seats 7 and 8 are orange and purple. CPUs 7 and 8 reuse guest Miis, since there are only six.
  - Up to 8 Miis on one space each get a spot of their own; the eight spots round a space were already there and are now tested.
- **The opening's gate shot: waving.** Everyone now plays the real game's wave (pm011_10) all through the slide, each at their own point in the wave, as in your recording.
  - They had been frozen because the wave lives in the second clip file, which hadn't loaded yet. The opening now asks for it as soon as it starts.
  - The cheer afterwards is unchanged: one after another, in the real order.
- **More than 4 at the gate.**
  - The row is now centred on the start for any number of players, so Miis 5 and 6 no longer stand inside Miis 1 and 2.
  - The camera's slide covers the whole row.
  - The wide shot backs off to fit everyone.
  - The name plates go four to a row.
- **More than 4 waiting on the start space.** The first three still wait where the real game puts them. Waiting Miis 4 to 7 stand in a second row 340 out, staggered behind the first, so nobody waits on the path. The real game only has four players, so that second row is my own layout.

## Build 126: the Miis waiting to the side face the centre

In build 125 the Miis waiting to the side of the start space faced away from the centre: I had turned them the wrong way round. They now face the roller in the middle, as in the real game. The smoke test now checks the facing the right way round too.

The opening also now waits, for up to 20 s, for the island to finish loading, so the flight in is never played over a loading screen.

## Build 125: on the start space, everyone who isn't rolling waits to the side

The 2026-12-12 trace shows what the real game does at every turn start on the start space:
1. It first stands everyone as on any other space: the roller on the centre, the others on spots 1, 2 and 3.
2. Two frames later it moves the others off to the left side of the path.

Where they wait:
- **Distance:** 235 game units from the centre.
- **Angles:** the space's facing + 180 + 102.5, 75 and 47.5 degrees, for spots 1, 2 and 3 (27.5 degrees apart).
- **Facing:** each one faces the centre.

It's exactly the same at all four turn starts on the start space in the trace. Party Island had been leaving them on the spots 100 units round the roller.

What changed:
- **In the game:** that is now how the start space works (`waitsAside` / `sideOffset` in `js15/game/realWalk.js`). Spots past 3, for more players, carry on 27.5 degrees apart.
- **Everywhere it's used:** it applies when the game starts, after the opening, at each turn start, and wherever else a Mii's place on the start space is worked out.
- **Other spaces:** they keep the spot rules from build 115.

## Build 124: Miis stand on their real spots during the game, not where a recording put them

Recordings from the real game still decided where a Mii stood during a turn start, a roll, doubles and most landings. Each one put the Mii wherever it had happened to stand in the game it was recorded in. That was usually a different spot from the one the real rules give it here, by up to 1.5 units (95 game units). A short blend then slid the Mii over to it, and later back again.

Deleted:
- **At a turn start:** the turn-start recording no longer moves anyone. The real arrangement (`arrangeForTurn`, build 115) and the board idles (build 116) stand everyone.
- **In the roll, doubles and standing landings:** the recorded position and the step over to it are gone. That covers all 179 roll recordings, all 33 doubles and most landing recordings.

In their place:
- **Clips only:** a recorded Mii that only stands where it is (never more than 0.5 units from where it started: `standsStill` in replay.js) now stays on its own real spot. Only the recording's clips, faces, turning and any hop up and down play there.
- **Facing:** a Mii keeps the facing the real rules gave it, and turns only as much as the recording turns.
- **Spots after a recording:** when a recording that does move a Mii (the UFO, springs) sets them down, they take the spot they're now nearest to as their own (`adoptSpot`), so the next run and the next step aside start from it.

Measured in a computer-only game, from the centre of the space during a roll:
- **Before:** the roller drifted 0 to 1.52 units.
- **Now:** the roller stays at 0.

Still to do: the Miis waiting at the vine still stand where the old code puts them. The vine is next on the challenge list.

## Build 123: feet stay planted

The Miis' feet slid about on the spot in the idles and many other clips. It was easiest to see in the board idle in the animation gallery.

The cause: in most of these clips the hips sway (the board idle moves them 5 game units side to side), and the feet only stay still because the whole body's root moves with them. Party Island had been holding every clip's root in place, so the sway turned into the feet sliding the other way.

What changed:
- **On the board:** clips that only sway now keep their root's movement, as the real game plays them. Only clips that carry the Mii somewhere still have their root held in place (`rootTravels` in `js15/world/clipTable.js`: the root moves more than 12 game units, as in the spring jump or the vine), because the board moves the Mii itself there.
- **The gallery's "In place" switch** follows the same rule.
- **Measured on the board idle:** the feet now move about 0.017 units over two seconds, down from 0.07. What's left comes from the clips' own key data.

## Build 122: the real start of a game and of each round

Built from your screen recording and trace of the real start (2026-12-12, 4 players), and from the game's own scene cameras (`files/mr001/scene/s001_01` and `s001_02`, SCN0, read by the new `tools/wii/scn0.py` and `tools/extract_scene_cams.py`). All the timings are in `js15/game/startTimings.js`.

Deleted:
- Opening straight on the old "everyone cheers" recording. That recording had come from a trace that started part-way through the opening.
- The black "flyover" between rounds and the invented circling camera behind it.
- The "Round N / Order: ... / Random order for now" banner.
- The camera being moved to the first player during the round banner.

In their place, the game now opens like the real one:
1. **The flight in over the start (5.4 s).** This uses the game's own camera path, at the speed and frames the trace shows, fading in from black. The board's name sits at the top and the four players' name plates in the middle.
2. **Everyone at the start gate (5 s).** They stand in a row 100 game units apart, in player order, facing the camera. They wave (pm011_10) and smile while a low camera slides along the row.
3. **A wider shot of them (6 s).** They cheer, a little apart in the real order (pm000_40, then pm000_41), then go back to the board idle. It fades to black, and they're put on their spots on the start space. The real game's host talks over the first 3.5 s of this shot; Party Island has no host, so that part is cut to 1 s.
4. **Every round, the first included: the round's number over the island (3.25 s).** The game's slow circle high over the island plays, with the round's number across the middle. The first player's turn then comes up out of the black.

The board's HUD (order, map, number markers) is hidden during these scenes, as in the real game.

Still not real, because Party Island has no minigames yet:
- The real game's 'Play for Position' minigame for the order of play.
- The results screen.
- The bonus dice it hands out.

The order is still random.

## Build 121: no frozen frame when a run stops

When a Mii finished a run, it stood frozen on the run's last frame for up to a second before going back to its idle. The run was over, but the move went on for the rest of the time the host had allowed. Through all that time the Mii stayed on the run's last frame.

Deleted:
- Holding the run's last frame once the Mii has arrived.
- The old "walk to a stop" and the little bounce in each step that played as the Mii came to rest.

In its place, the real game's ending: the moment the run ends, the board idle (pm011_08) blends in over 0.25 s. A new smoke test fails on the old code and passes now.

## Build 120: a safety net for the map's crash

Now and then the game stopped with "createRadialGradient ... non-finite" while a Mii ran. That error comes from the small map in the corner: a Mii's position had become "not a number" (NaN), so its dot could not be drawn.

What changed:
- **Mii positions:** every frame, any Mii position that is not a number is put back where that Mii last stood, or on its spot if it has none yet. A step aside that had gone wrong is dropped.
- **Console note:** the first three times this happens, a note goes in the console under `window.__badPose`. It records what was playing (event, recording, legs, step aside), so the cause can be found.
- **The map:** it never tries to draw a dot whose position is not a number.

I couldn't make this happen in about 50 full computer-only games with random frame times, or in a long run of the viewer's play-all. So this release guards against the crash and records the cause; it doesn't fix the cause yet.

## Build 119: the turn and roll camera is the board's own

Every turn start (154 recordings), plain roll (143 of 179) and doubles roll (all 33) in the traces has the same camera: the board's turn shot, aimed 160 units over the Mii from 500 units away at 35 degrees. That is the shot boardCamera.js already makes.

Deleted:
- Playing those recordings' cameras. Each one came from a different game, so every hand-over between them needed a patch.
- The held "linger" camera left over at the end of a turn start.
- The 0.5 s ease between a turn start's camera and the roll's camera. It still exists only for the few rolls whose recordings have a different shot.

In their place:
- The board camera's own turn shot runs from the turn start through the roll.
- It then makes the real 1 s blend into the follow shot as the Mii runs off.
- A recording counts as "just the turn shot" when its last camera sits 500 units out at 35 degrees (`turnShotOnly` in replay.js). The Miis' own recorded poses still play.

## Build 118: the rope bridge, as the real game walks it

Deleted: the bridge leg (a straight line through the planks in 0.27 s plus a fixed crossing time). The real game's
walk over the bridge (its `SUSPENSION BRIDGE ACTION`) is the same every time: in the traces, 33 crossings agree to the
unit. So `js15/game/bridgeRun.js` holds that walk frame by frame (186 frames, 3.1 s): the Mii slows right down in the
middle (3 units a frame against the run's 27.5), sags with the bridge and faces straight along it, the run clip playing
all the way. Party Island plays it from the Mii's own spot at one end to their spot at the other (backwards, the same
walk the other way round), and the host times the step by it.

## Build 117: the gate, the stairs, the tunnel, the ledge and the wall are plain runs

The traces show the real game runs these steps like any other: the start's gate, the temple stairs, the cave tunnel, the
spike ball's ledge and the way past the dragon wall (once nothing stops them) take exactly the frames that realWalk.js
gives (58, 58, 37, 45, 30, 45). Deleted: their own legs (straight lines through the map's points, each a fixed 0.27 s plus
a crossing time). They are now the real run, and the host times them the same way. The rope bridge is the one crossing
left that the game does differently (a slow, swaying walk: 3.1 s in the traces, the `SUSPENSION BRIDGE ACTION` in the
code); it keeps its old leg until that is read out.

The board camera knows which step a Mii is on during every leg (the bridge leg made it jump to another space's shot).

## Build 116: the board idles, from the real game's code

Deleted (invented): switching idles every 2 to 9 s, starting each one from its first frame, and blending clips over
0.2 s.

Replaced by mr001 `01030090` and the board Mii's states:
- A new idle every 15 to 20 s while they stand (the time only runs while they are idling): any of `pm011_08`,
  `pm000_16`, `pm000_17` but the one playing, from a random frame of its first second.
- The board Mii's clip changes blend over 0.25 s (`shiftMotion(id, 0, 0.25)` everywhere in its code).
- At the end of a run: `pm011_08`, with the 15 to 20 s count starting again. After stepping aside: any of the idles.
- Faces on the board stay Normal between moments (its states set face 0); the moments' faces are their recordings'.

Next, the board camera: a trace build that logs who sets the camera (see the project notes) is ready in the recomp.

## Build 115: where the Miis stand, from the real game's code

Deleted, all of it invented:
- the start row (the waiting Miis side by side across the path, 2.4 apart);
- space-mates lined up beside the roller (3.4 + 1.9 per Mii off the path, on the flatter side);
- the slow glide into place (and the jump into place behind black);
- Miis turning gradually towards where they walk;
- everyone in the rolling shot turning to look at the camera, with their head tipped up.

Replaced by the real game's rules (mr001 `01033980`, `0102d200`, `0102d420`), checked against the traces:
- **Spots.** Spot 0 is the centre of a space. Spots 1, 2, 3 are 100 game units (1.6 here) out, at the space's own
  facing + 180 + 315, 45, 135 degrees. A Mii keeps its spot: it runs from its spot to the same spot on the next space
  (in the traces, a third of the runs end off-centre).
- **Making room.** When someone starts a step towards a space, the others there take spots 1, 2, 3 in player order (one
  already on its spot stays). They face the new spot, run there in a straight line in 0.1 s with the run clip, and turn
  straight back.
- **The start of a turn.** The roller is put on the centre of their space, facing the space's way (towards the board
  camera); the others go round it, facing the other way. At once, under the turn's cut.
- **The start.** The first player on the start's centre, the others on the spots round it, facing down the path: exactly
  where the traces have them after the game-start scene ((-1429, 6209), (-1571, 6209), (-1571, 6351)).
- **Facing.** A Mii faces only the way the game turns them: a run, a step aside, a set piece, a recording. Nothing turns
  them in between.
- Each space's facing (`js15/game/nodeFacing.js`) is measured from the traces: the way the roller turns to at the start
  of their turn. The game keeps it per path node.

## Build 114: the real game's run, read out of its code

From here on, Party Island moves things the way the real game's code does, not by replaying a recording of one run.
The recomp's translated Board Game Island module (`mr001`) was searched with the traces' caller addresses. Its Mii
mover (the state machine at `0102ec20`, the run at `0102fa60`, the path builder `01035810` and the path follower
`01035bd0`) gives this, all checked against the traces:
- Each step is its own path, from the Mii's spot on one space to its spot on the next, through the map's path points
  in between. The points are joined by Catmull-Rom curves (cubic Hermite, tangents half the chord).
- They run it at one speed, 1650 game units a second (27.5 a frame; the traces show 27.5 on every running frame).
  What is left at the end of a step goes into the next, so the speed never drops between spaces. A plain step is
  0.17 s (10.2 frames; the traces: 10).
- Every frame they face the way they run; no turning.
- The run clip `pm000_04` plays at normal speed, blended in over 0.25 s; on the last space the board idle `pm011_08`.

So the recorded steps are gone, and with them the seams between runs that were recorded on different games. The host
times a walk by the same maths (`js15/game/realWalk.js`). The vine, the crates and the other challenges are as before.

The board camera now blends from the roll's shot even when nothing else asked for a cut. Every leg of a move tells the
camera which step it is on (a bridge leg used to make it jump).

## Build 113: Miis stay put, the vine camera lets go

- After a recording or set piece lets a Mii go (pushed forward or back, a spring, a flight, a knock, a run), the Mii
  is drawn exactly where it was left, then settles the last bit onto its spot. Build 112 kept their position, but the
  Mii's drawn offset beside its position (the step aside for space-mates and the roller's centring) was still left over
  from before the move. They were drawn that far off, then glided back.
- The vine: once the flight lands, the board camera takes over again (blended from the flight's last shot). Build 112
  kept the flight's last shot until the move ended, so the camera stayed stuck while they ran on. After a flight that
  ends the move, they ease onto their spot over 0.4 s (was a 0.2 s slide).

Checked by playing games against a CPU (the vine with a rigged roll, minus 4, dino, statue, UFO, dragon), logging where
every Mii is drawn and the camera each frame: no jump at the end of any moment, and the camera follows after the vine.

## Build 112: a steady camera, and no jump back

The camera:
- On a run, the board camera (the real game's, decoded from the trace) follows every step. Each step's recording was
  made on a different run of the real game, and their cameras jumped 4–5 units from one step to the next.
- From the roll to the run it blends over a second, as the real game goes from the turn shot to the running shot (it was
  a cut).
- After a recorded moment (a spring, the UFO, the dragon, game start...), its last shot stays until the next thing
  happens. Before, the board camera flashed for half a second before the next turn cut in.
- The vine flight's camera no longer sticks after the move (it stayed on through the next landing and the next spring).
- A plain caption between the roll and what it leads to (the tornado's flight, the crates) keeps the roll's shot.
- The roll's shot eases in from the turn's last shot, and the vine's from the board camera, where they are close. The
  roller eases over too instead of popping.

The Miis: when a moment ends (pushed forward or back, a spring, a knock...) they stay where the recording left them. They
used to jump back to where it started, then glide to the space. When a moment starts, they step from where they
stood to where the recording's Mii starts instead of popping.

Checked by playing whole games against a CPU and logging the camera and every Mii each frame. The jumps left are the
recordings' own cuts, the black screens, and the dev tools' teleports.

## Build 111: no captions

All the old text boxes are gone until the final ones are made:
- the banners ("Round 1 / Order... / Random order for now", "Me is rolling", "Me rolled 7", every space's caption, the
  minigame stand-in's, "wins!");
- the round's order on the black screen and the player's name card;
- the "Your turn!" / "CPU 2's turn" line.

The Stop button, the crates/barrels and 1 vs 1 buttons, the spaces-left number, the move counter, the map and the pause
menu stay: they are what you play with. The game still knows each caption (`scene.bannerText`), ready for the new
text boxes.

## Build 110: every turn from the recordings

Everything a Mii does on the board, and the camera with it, now plays from the two traces. The old animations only
come back if the recordings can't load (the single .html file).
- **Running along the board:** every move is played step by step from the real game's runs of those steps: running
  off, running through, and arriving. There are 581 recorded steps, camera included. A step that was never recorded is
  played from the nearest one, turned onto ours. Each step lasts as long as the real one (the host times moves by them).
- **The turn start:** the real turn camera cuts straight to the roller (no black fade any more).
- **The roll:** the roller's pose and the camera while the dice spin, recorded on that space. This includes the dragon
  wall, the summit, the volcano-or-not, the spike ball, the crates while picking, and the wheels. Doubles get the real
  fist pump.
- **Arriving on a space,** until the space does its thing (the look round before a spring, the wait before a statue, a
  dino, a tornado, the UFO, a challenge's roll): recorded for every kind of space.
- **Getting past the volcano-or-not and the spike ball, the wall's first blow, falling into the volcano, the spike
  ball's chase banner, and the spike ball shattering** when the turn is over: all recorded.
- **Inside the volcano:** the game places everything there in the volcano's own frame. The recordings now move it out
  to the volcano, the camera too, so moves, rolls and drops in there are where they should be.
- **Removed:**
  - The made-up flight round the island between rounds (it is black until the next round).
  - The walk to the treasure before the win (the recording walks them in).
  - The "look round" we added before moments.
  - The old sequences: they only play without the recordings, or in the sequence studio.
- **Still ours:** the dice themselves and the wheels (the trace doesn't log them), the lava colour on the spaces, and
  the eruption's smoke and flashes.

## Build 109: the challenges' camera fixed

I played real offline games against a CPU (a script drove them) through every challenge: the vine, the dragon wall
(fireball and smash), the crates (swim and hop), the volcano-or-not (dodge and fall in), the spike ball (chase, pass,
statue smashed) and the summit (miss and win).
- **The camera no longer sticks.** Each challenge holds its own camera while you roll there. When a recorded moment
  (the fireball, the knock-back, the smash, the swim, the hop...) ended, it put that camera back, and nothing let go
  of it again. It stayed on the dragon wall, the pool or the summit through the CPU's turn, the next round and your
  next roll. Now a recording ends on whatever camera the moment itself wanted, so once the challenge lets go the camera
  follows the player again. A test covers this.
- **The grey cubes are gone.** They flew off the fireball, the crates and the statues, and were our own invention.

## Build 108: the vine roll fixed

- **The vine is a stop again, with its roll.** Build 107 dropped the stop, which was wrong. The real game rolls while
  the Mii swings. The second log shows where each recorded swing lands: the vine space plus the roll (1 to 6 spaces
  flown), then a run for whatever was left of the first roll.
- **No more snapping back.** In 107 the recording of the swing flew the Mii as far as the recorded roll had, then
  dropped them back onto our own path, and the roll was lost. Now:
  - While the die spins, the real swing plays and its last whole swing loops.
  - When the roll is in, the recording that flew that many spaces takes over from the same point of its swing: the
    let-go, the flight, the landing on the right space and the cheer, with the real camera.
  - Then they run whatever is left.
  - All six vine rolls are recorded.
- The viewer's "Vine crossing (the real timeline)" entry is gone: nobody crosses the vine without rolling.

## Build 107: the rest of the recordings

The third batch plays straight from the traces of the real game:
- **The vine:** (wrong: build 108 put the stop and its roll back) nobody stopped at it in this build.
- **Crates and barrels that hold:** the hops across, as recorded (10).
- **The eruption** (4 recordings): everyone on the board jumps at it while the camera holds on whoever landed on the
  volcano space, the crater blows, the lava frames come up, then two fixed shots of the island: seven meteors come down
  one at a time onto spaces 51 to 57, then seven onto 34 to 40, each at its own moment and turned as recorded. The Miis
  stay on the board (they are not hidden). The host times it by the recording (about 14 s).
- **1 vs 1 and 1 vs Rest spaces:** landing (Anger, `pm011_06`, then `pm011_12`, with the real camera: 13 and 15
  recordings), and the result back on the board: only that player reacts, a fist pump when they won (11) or head hung
  when they lost (16).
- **The game's start** (10): the camera's own animation on the start space, everyone turned to it, cheering one after
  another, then off to their places.
- **Winning** (3): back on the summit space after the gate breaks, a fist pump, in through the gate and the treasure
  room ending, as recorded.
- **The ! space inside the volcano** (never recorded): assumed to shoot you back out the way the exit does, so it plays
  the exit's recording from the ! space.
- The recordings now hold still where the real game did until the frame it moved (the trace only logs changes), so
  nothing slides between two logged positions.
- New island viewer entries: Game start, 1 vs 1 space, 1 vs Rest space, Minigame won, Minigame lost, ! space. The
  summit win and the eruption play their recordings.
- **Not yet:** the every-turn moments (the roll, doubles, running, the round starting) still play as before.

## Build 106: more set pieces from the recordings

The second batch now plays straight from the traces of the real game (each Mii, the camera, frame by frame):
- **Into the volcano:** shoved in by the volcano-or-not block (9 recordings), thrown in by a skull's red spring (9).
  No more fade to black: the real game shows the fall and cuts to them landing inside, and so does this.
- **Out of the volcano:** shot back out onto the island (13), landing where the real ones landed.
- **Crates and barrels, one breaking:** the hops, the break, the swim (11). Which recording plays goes by which crate
  or barrel gives way (crates 1, 2 and 3, barrels 2 and 3 are recorded).
- **The spike ball:** the fright (4) and the run back (4).
- **Lava:** hit by a falling rock while the volcano erupts (1).
- **The summit:** missing the winning roll (9).
- The host times each of these by its recording. The island viewer has entries for the skull and for coming out of the
  volcano.
- **Still to come:** the vine, the crates and barrels crossed safely, the eruption itself, the 1 vs 1 and 1 vs Rest
  spaces, winning at the summit, and the every-turn moments (rolling, running, the round starting).

## Build 105: the real game's recordings play the set pieces

Every set piece below now plays straight from the traces of the real game (both captures), instead of our own
animation of it: every Mii in it (where they are, how they are turned, which animation, at which frame, their face),
the camera (where it is, where it looks, which way is up, frame by frame) and the moving models (the UFO, the tornado).
The board's spaces are exactly where the real game's are (checked: all 80 island and 10 volcano spaces, zero
difference), so a recording made on the same spaces plays exactly where it was made.
- **How:** `tools/trace_parse.py` and `tools/trace_load.py` read a trace; `tools/extract_recordings.py` picks out every
  moment and writes `mii/clips/recordings.json` (2 MB, fetched the first time; the game plays its own set pieces until
  it is in) and `js15/game/recIndex.js` (bundled: the host times each moment by its recording).
  `js15/scenes/replay.js` plays them over the game's own set piece (which still moves the models we have).
- **Which recording:** the one made on the same spaces (same start and end) if there is one; otherwise the nearest,
  turned and moved onto our start and eased onto our end, the camera with it.
- **Covered (and how many recordings of each):**
  - Springs: blue +4/+5/+6 (81, from every + space but 44 and inside space 1), the -4 (19), the springs after a
    1 vs 1 or a 1 vs Rest (19 forward, 7 back).
  - Statues: blue (23, from 28 and 30), red (5).
  - Dragon wall: the fireball and being knocked back (20 each), smashing it (14). The summit gate kicked open (6).
  - The tornado (17): the real tornado (now the real size: the Mii rides 190 units over its foot), where it goes.
  - The UFO swap (28): the UFO where the real one is; the lander taken up; the other dropped onto the lander's space
    straight after (in the real game you never see them go up); then the lander dropped onto theirs.
  - The dinosaurs: the T-Rex (4, from 33 and 46) and the pterodactyl (3, from 33; the Mii hangs where the real bird
    flew, as we have no pterodactyl model yet).
- The island viewer has T-Rex and pterodactyl entries.
- **Not yet from recordings (next):** the vine, crates and barrels, volcano-or-not, the spike ball, the skull, the
  volcano (erupting, the falling rocks, inside, leaving it), 1 vs 1 and 1 vs Rest, the summit miss and the win, the dice
  and every-turn moments.

## Build 104: the game's own springs

The spring was a homemade coil. It is now the game's own spring, from `files/mr001/option/` on the disc
(`tools/extract_spring.py` writes `js15/world/springData.js`; `js15/world/spring.js` builds and plays it):
- **Two models:** `op001_jump1`, blue, and `op001_jump2`, red. Their colours are the materials' own (TEV colour 1:
  blue 90,186,231, red 236,91,99); the coil has its own texture.
- **Which is used where (from the trace of the real game):** the blue one for every forward bounce, for the springs after
  a 1 vs 1 or a 1 vs Rest (forward and back: there is no green one in the files), and for +4 in the volcano. The red
  one for the -4 spaces only; it is the same spring turned round, so it leans back and throws them over their head.
- **Its own animation (91 frames), timed as the trace:**
  - It is there under the Mii as they hop up onto it (`pm001_15`). They land on its plate, 139 map units up.
  - 0.3 s in, its animation starts and pushes the plate down as they wind up (`pm001_08`); they sink with it.
  - The game holds it pushed down for about 0.27 s, then it fires: they leave it at frame 50, where it throws them.
  - It wobbles back to rest and stands there until the bounce is over, then goes.
  - The spring always faces the way the Mii faces (along the path), as in the real game.
- **The -4 spring is now timed like the other back bounces** (pop up, wind up, flung back, land, get up, head hung): the
  trace shows exactly that. The old -4 timings (a 1.9 s startle, no wind-up) were the skull space's red spring, which
  is a different one (the map's `m001_81`).

## Build 103: the set pieces run on the real game's clock

Build 101/102 laid the trace's clips over our own set pieces, stretched to fit, so the motion, the clips and the
camera drifted apart. Now the set pieces themselves run at the real game's times (`js15/game/realTimings.js`, read
off the trace: when each Mii clip, each map model's clip and each camera cut happens):
- **The camera:**
  - The board camera looks at the Mii with no lag. Its shot follows the path exactly as the Mii runs.
  - Going from the turn shot to the running shot (and back) is a 1-second straight blend, as in the real game.
  - The reaction close-up cuts in **0.23 s after** the reaction starts (it was 0.2 s before: wrong) and holds 2.42 s,
    then cuts back. Measured on 30+ reactions.
  - Recorded cameras now hold still where the real one held still. Before, they slid slowly between two far-apart
    keys, because the trace only logs the camera when it moves.
- **Statues:**
  - Each statue plays its clips at the real 1.2x speed. The blue one waits with its hands out while the Mii hops on.
  - The throw and landing happen at the real times.
  - The flight follows the real path (where the real camera looked, every frame), so the recorded camera keeps the
    Mii in frame.
  - Blue 16.1 s, red 14.8 s.
- **Springs:**
  - The set piece plays every clip and face itself, at the real times: pop up, wind up, fly, then land and cheer, or
    land, get up and hang their head.
  - Flight time goes with the distance: 0.18 s a space forward, 0.2 s back.
  - The close-up comes at the real moment, facing the Mii.
- **Dragon wall and summit gate:** each kick and punch at its real time, the break, and the cut.
- **The fireball:** it fires at 0.86 s and hits at 1.39 s. They are flung back for 0.6 s, land, and sit dazed.
- **The UFO and the crates:** the real landing (pm001_12, pm206_03) and the real sad face after the swim.
- **Sequences:** none of the shipped sequences is stretched any more. Each one starts where its set piece starts.

## Build 102: the trace's animations replace the old ones everywhere

- **Sequences saved in a browser's studio before the trace** (your own edits and recordings) no longer play over the
  traced ones: for every moment the trace covers, the real game's sequence wins. They stay in storage, unused.
  Anything you save in the studio from now on is stamped with the build and plays as before.
- **Every set piece's own animation now uses the trace's clips** (they show where no sequence covers them):
  - Springs: pm001_15 rising, pm001_08 winding up, then pm001_09 flying forward or pm001_11 flying back.
  - Blown back (the fireball): pm001_11 in the air, pm001_12 landing, pm001_05 dazed, pm206_03 up (was pm001_04).
  - Statues: blue waits eager (pm011_09), hops on (pm405_02), stands on the hands (pm011_08), is flung (pm405_09),
    lands (pm001_09) and cheers (pm001_10); red is startled (pm001_03), carried (pm001_02), thrown (pm001_01).
  - UFO: pm001_01 going up, pm001_11 coming down.
  - Standing in any set piece: the board idle pm011_08 (pm000_01 never appears in the real game). A fright: pm001_03.
  - Smashing the spike statue: the dragon wall's real punch and kick (pm301_03 / pm301_05), then the stance.
  - The win: afterwards the winner keeps pm000_11 and smiles; the others keep pm000_15 with Sorrow.
- **Not in the trace, so the nearest traced clip:** the meteor (pm001_03, pm001_11, pm001_12), the tornado
  (pm001_11), the skull drop into the volcano (pm001_11).

## Build 101: the real board camera, and the rest of the trace's animations

**The real board camera** (`js15/game/boardCamera.js`, measured from the trace's camera matrix): every island space has
the designers' own shot (distance, pitch, angle), aimed 160 game units above the Mii (in the air too), easing from
one space's shot to the next over about a second. While the die spins it is the turn shot (500 away at 35°); when a
Mii lands and reacts (pm001_06 with a smile, pm001_07 with sorrow) it cuts to a close-up of their face for ~1.4 s.
Sequences can use these shots ("A board shot" in the studio); the springs and the 1 vs 1 / 1 vs Rest results do.
The Island Viewer has a "Game camera" switch to watch the set pieces through it.

**Movement at the real speed:** about 0.27 s a space (was 0.19 / 0.34).

**The vine, as the real game:** leap for it (pm405_01), hang on (pm001_13), swing in time with the vine
(pm434_01 forward, pm434_02 back, a second each way) while the die rolls, let go near the bottom of a forward swing
(pm405_02), land on the far side (pm001_09), cheer (pm001_10), then run the spaces. (Before, the roll was flown
through the air.) Crossing without stopping plays the trace's whole 6.7 s timeline.

**The crates:** a hop (pm405_02) and a moment standing on each crate (pm011_08); a broken one is a swim (pm001_01).

**More of the trace:**
- Doubles: a fist pump with a smile (pm000_07).
- Volcano or not: startled on arriving (pm001_14 with Surprise), a nervous wait (pm001_18) until the roll; dodging
  it is a smile, then pm001_14 again, then off at a run.
- The summit: the fighting stance (pm301_01) while waiting in front of the gate.
- Getting past the spike ball: a fist pump and a smile (pm001_06).
- The game's start: everyone cheers at the start (pm000_40, pm000_41, with smiles), with the real camera.
- After a 1 vs Rest minigame: the solo player pumps a fist and smiles, or hangs their head.
- New studio moments for all of these. A move that runs a little over the host's estimate is no longer hurried.

## Build 100: the real Board Game Island's own animations, faces and cameras

From a trace of the real game: a hook in the owner's Wii Party recomp logged a whole game of Board Game Island (51
minutes). It logged every clip loaded and played on each Mii, every face set, and every camera position.
`tools/trace_to_sequences.mjs` (with the moments picked out in `tools/trace_moments.json`) turned it into the shipped
sequences in `js15/game/sequences.js`. The project notes (`wii-party-recomp-trace`) say how the trace was made.

**Shipped sequences** (real clips, faces and timings; the real camera where the moment happens on a fixed space):
- The dragon wall smashed (kick, punch, punch, kick, the stance, then Smile and pm001_06). The fireball, and being
  knocked back (pm001_11 with Surprise, pm001_12, pm001_05).
- The summit gate kicked open (6 kicks and punches). Missing it (pm001_07 with Sorrow).
- The spike ball: everyone on the stretch, pm001_03 with Surprise.
- The blue, red and both green springs. The blue and the red statue throws.
- The UFO, up and down. The crates and the swim. The win (winner Smile, pm000_11, pm441_03 / 04; the others
  pm000_08 then pm000_15 with Sorrow).
- New moments: the 1 vs 1 challenge (Anger, pm011_06 then pm011_12, facing you) and its result (the winner Smile and
  pm001_06, the loser Sorrow and pm001_07), and the green spring back (the loser of a 1 vs 1).

**The board itself, as the real game**
- Standing Miis switch between three idles (pm011_08, pm000_16, pm000_17) every few seconds.
- Whoever rolls does pm011_07 while the die spins (pm011_09 at the dragon wall and the summit).
- Moving is a run (pm000_04), slowing to the walk (pm000_03) at the end.
- Chased back by the spike ball: the scared run (pm405_04), then pm001_16 with Sorrow.

The 13 clips this needs beyond the page's own are in `js15/world/boardClips.js` (from `tools/extract_board_clips.mjs`).

Not in this trace, so not done yet: the eruption, the tornado, the dinosaur, the skull and ! spaces, the spike
statue breaking, the vine as a sequence, and the fist pump on a good roll (when it happens is not known yet).

## Build 99: the sequence studio

The sequence editor is now a screen of its own: **Sequence studio**, on the title menu and in the island viewer
(links: `#studio`, `#studio-minigame.duel`; old `#sequence-editor` links still open it).

**Layout**
- Left: every moment, with a search box.
- Middle: the game's 16:9 picture.
- Right: details of whatever is picked.
- Bottom: the timeline.
- The panels can be resized by dragging the bars between them, or hidden. A− / A+ scales everything, and ↺ puts the
  layout back. The layout is remembered.

**Timeline tracks**
- 🎮 Game: the game's own set piece. Play, hold or slow it.
- 🎥 Camera: keyframes. Drag the picture to move the camera (wheel zooms, right-drag slides, W A S D Q E fly), then
  press ◆ Add camera keyframe (K). The camera glides smoothly between keyframes, at an even speed, or cuts. A keyframe
  is kept relative to the space, or follows a Mii. Other keyframes hand back to the game's own camera or the board camera.
- ✨ Effects.
- For every Mii in the moment: 🕺 Animation (any Wii Party clip) and 🙂 Face (the seven Mii faces).

**Editing**
- Double-click a track to add something, drag blocks to move them, drag either edge to trim. Blocks snap to the red
  line and to each other.
- Undo and redo, copy and paste, duplicate.
- The end marker sets the length.
- Changes save in this browser as you go. ⇄ Export gives the text to put them in the game.

**Special spaces are their own moments, with every Mii in them**
- 1 vs 1 space before the minigame (the challenger and the opponent).
- 1 vs Rest space before the minigame (all four).
- The volcano space's eruption: the Miis show while the eruption is held at its start.
- The UFO (both Miis).
- The tornado, the statues, the springs, and the skull / volcano drop.

**Game changes**
- The board's Mii heads are made with the seven faces, so faces play in games too.
- Sequences have a new format: per-Mii tracks and camera keys. Older ones are converted when read.

## Build 98: the faces show

In build 97 the faces could stay on Normal. The page loaded new, but the browser kept its old copy of
`mii/ffl/game-ffl.js`, which makes heads with the normal face only. The Mii renderer's files are now loaded with the
build in their address (`game-ffl.js?v=98`), so a new build always gets them fresh. The gallery sets faces straight on
FFL's model. If a head still lacks a face, the panel says why instead of doing nothing.

## Build 97: Mii faces in the animation gallery

The animation gallery has a dropdown at the top: **Animations** (every clip, as before) or **Expressions (faces)**.
Expressions lists Wii Party's seven Mii faces: Normal, Smile, Anger, Sorrow, Surprise, Blink, Open mouth. Each says
what the game's scripts pair it with. The Mii keeps looping the clip it was on, or idles (pm000_01) if that clip plays
only once. Up/down arrows step through the faces. You can also open the viewer at `#animation-gallery-expressions`.

Where they come from: `mr011.rel` and `mr083.rel` name the faces (`Emo.Normal` ... `Emo.OpenMouth`). Those are the
Wii's seven Mii faces, which are FFL's expressions 0-6. The one surviving script, `scripts/mr011/player.cnut`, sets a face
with `setEmo` beside each motion:
- Smile with pm000_07.
- Surprise with pm001_03 and pm011_08.
- Sorrow with the head-hanging clips.
- Anger with the fighting pose.
- Anger or Sorrow with pm001_07.

Board Game Island's own code (`mr001.rel`) is compiled, so its choices aren't readable.

The gallery's head is made with all seven faces (`head(bytes, renderer, expressions)` and `setFace(head, n)` in
`mii/ffl/game-ffl.js`). Faces need the real head from the `mii/` folder (the website, or the zip run from a server).
Pages without that folder have the stand-in head and say so. The board and the sequence editor don't use faces yet.

## Build 96: the sequence editor

In the island viewer: **Sequence editor** (or open the viewer at `#sequence-editor`, `#sequence-editor-smash.dragon`). Every moment the board plays is listed: landing on each kind of space (its note), every kind of move (walk, springs, the knock-back, tornado, statues, meteors, the vine, swimming, the drop), every challenge's outcomes, the UFO, the eruption, turns and rounds starting, minigames, the win.

- **Record from the game** plays the moment as the game does it now and lays it out on the timeline: the game's own set piece, its camera, and the animations the player (and the others) played, as hatched blocks. Hatched blocks are only shown; edit one (or press Use) and it plays as you set it.
- **Tracks**: *Game (built-in)*: the set piece's own motion and effects, which stretch plays when and how fast (speed 0 holds everything still: a wait). *Player* / *Others*: any Wii Party clip (the game's names or any pm code), from which frame, how fast, how many times, looping or holding, and which way they face (the camera, along or back down the path, or an angle). *Camera*: cut or glide to a captured shot (kept relative to the space the moment starts on, so it fits every space of that kind; or following the player), the game camera, or the set piece's own. *Effects*: the glint (at the player or a wall's hit spot), screen shake, a caption, a fade to black and back, a wall's jolt, stone chips, close-up (no number badges).
- **Play / pause / step / scrub** (click the ruler or a lane; space, arrow keys). Paused, the camera is free: fly it where you want and **Capture shot**. **▾ Hide timeline** (H) shows the whole picture.
- **Save** keeps the sequence in this browser; it plays like that in the viewer and, on the same site, in games. **Export / import** gives all saved sequences as text: send it to have them put in the game for everyone (`js15/game/sequences.js`). The host then waits as long as a sequence plays.
- Built on `js15/scenes/director.js` (plays a sequence over the game's own set piece), `js15/game/moments.js` (every moment, by key), `js15/scenes/seqEditor.js` (the editor), `js15/world/clipTable.js` (every clip by name and by code: the board's pawns can play any of them).

## Build 95

The three walls, as Wii Party plays them:

- **Dragon wall.** While the die rolls the player waits, eager (pm011_09). Passed: they stay on the star and punch the air four times (pm301_03); each time the fist is out (frame 4) a glint in the player's colour bursts on one of the wall's hit spots and the wall jolts. The fourth blows it to pieces while they go into a fighting stance (pm301_01). Then a cut to the way on, behind the star (they turn to the camera), a moment standing, and a cheer (pm001_06) before they walk on. Missed: the fireball as before; when they land, a cut from the wall's side back down the path at them, sitting dazed and getting up.
- **Spike ball statue.** While the die rolls: puzzled (pm011_07). Passed: they go on at once and their space plays out (a minigame and all); once the turn is over, a cut to the statue: it rumbles, the ball in its mouth shatters (the game's own animation) as the head bursts, and the number fades. Missed: as the ball is spat out, everyone on the stretch jumps (pm001_03) together in one shot of the whole stretch; then back to the ball's shots, and they run.
- **Summit gate.** While the die rolls: eager (pm011_09). Passed: six kicks (pm301_05) with the same glints; the sixth blows the gate apart; a cut to the opening (they turn to the camera) and a cheer (pm001_06) before they run up. Missed: the same shot, the gate shut, they turn to the camera, let down (pm001_07).
- The walls' jolts and breaks, and the ball's shattering, are the game's own animations (`m001_35_2`/`_3`, `m001_60_2`/`_3`, `m001_50_2`), sampled by `tools/extract_breaks.py` into `js15/world/breakData.js` and played on the map's own meshes by `js15/world/breakRig.js`. The glint is the board's own hit effect (`e001_00_5`): its pictures are decoded from `files/effect/e001_00.breft` by `tools/extract_glint.py`.
- Timings come from the clips' frames (`SMASH` in `boardGame.js`), so the host waits exactly as long as the scene plays. No number badges in the close-ups.
- pm001_06 is now called `pumped` (a cheer), not `hit`.
- Viewer: new demos "Spike statue passed", "Summit: gate kicked open (win)", "Summit: missed"; the dragon and spike demos show the waiting while the die rolls.

## Build 94

- The animation gallery has a dropdown of every Wii Party board, mode and minigame (by name), showing only the clips that game loads, plus "All animations", the 63 clips in every module's shared code, and the 47 that no module names. The clip being played also says which games load it.
- Where this comes from: each game's program module on the disc (`files/rel/<id>.rel.lz`) names the clip files it loads; the names come from the game's English text (`files/locale/en_US/mess.bin`). Made by `tools/extract_clip_loaders.py` into `js15/world/wpClipLoaders.js`. A module that picks clips some other way (Spin-Off, Swap Meet and Match-Up name none) shows "none named".
- Test fix: the networked-game test now shortens every timing, so it no longer runs out of time (about half the time) when a random game hits a timing added since (the look-around, the tornado).

## Build 93

- Dragon's fireball: the Mii is knocked off their feet onto the space behind (pm001_04), sits there dazed (pm001_05), then gets back up (pm206_03). The move takes 2.2 s (was 1.1 s).
- Red statue: landing on its platform, the Mii is down on their bottom, dazed (pm001_05), then gets up (pm206_03) before walking off. The blue statue is unchanged.
- The getting-up clip was filed with another board's clips (pm206_03); it was found by matching the pose pm001_05 ends in.
- The animation gallery now has all 480 of Wii Party's Mii clips, not just pm000 and pm001, with a search box. The other 418 (pm002 and up: other boards and minigames) are in `mii/clips/more-clips.json` (made by `tools/extract_wp_mii.py --more`) and load when the gallery opens.

## Build 92

- Standing on a spring (blue, red or green) as it winds up, the Mii now plays Wii Party's pm001_08 (`springWind`), timed to end as the spring fires, instead of standing idle. The blue spring keeps its look-around (pm001_02) before that.

## Build 91

- `pm001_02` is no longer called "boardIdle": it is **wonder**, the Mii looking around ("what is about to happen?"). It
  plays for 2 seconds, while the banner shows, before:
  - the UFO picks a player up (both players of the swap, each until they are beamed up);
  - a **blue** spring (+4, +5, +6) throws them ahead (not the red or green springs);
  - the dragon wall's fireball knocks them back;
  - the skull space sends them into the volcano;
  - the ! space sends them out of the volcano;
  - a tornado sweeps them back (the player it sweeps, not the one who rolled).
  The viewer's demos of the dragon fireball, tornado, blue spring and UFO swap play it first too. (`note(..., { wonder })`
  in boardGame.js, `pawn.wonder` in boardScene.js.)

## Build 90

- The island viewer has an **Animation gallery** (its own button, or open the viewer at `#animation-gallery`, or
  `#animation-gallery-pm001_10` for one clip): a separate stage with the first player's Mii and every Mii animation Wii
  Party has for the boards, 62 clips: `pm000_xx` (shared by every board) and `pm001_xx` (Board Game Island's own). Each
  clip in the list shows its length, whether it loops, and which of the game's moments plays it now (purple). Pause,
  slow it down (1x, 0.5x, 0.25x, 0.1x), scrub or step it frame by frame, and turn "in place" off to see the clip move the
  Mii the way it was made. Up/down arrows go through the list. (`tools/extract_wp_mii.py --gallery` writes
  `js15/world/wpMiiAllClips.js`.)

## Build 89

- The Miis are 15% bigger (`PAWN_SCALE` 0.66 -> 0.76), measured against the gameplay video: in Wii Party a Mii standing on
  a space is about 0.55 of the space's width tall (0.56 on the skull space, 0.51 at the start); they were 0.48. Their
  shadows, player numbers and every animation scale with them.

## Build 88

- The island has its real sky: deep blue at the top, paler toward the horizon, with the clouds. The map's sky file has
  two skies on the same dome, the blue one (`m001_05`) and a grey, overcast one (`m001_42`), and both were drawn: the grey
  one, drawn last, covered the blue, so only clouds on grey showed. Now only the blue sky is shown.
- Each Mii's shadow is the Mii's own shape (head, body, arms and legs, moving with every animation) instead of a round
  disc. Every part of the figure is drawn a second time, flattened along the sun's light onto the ground under the player
  (the same ground, and tilt, the round shadow was laid on), in see-through black (`world/miiShadow.js`). A stencil keeps
  one Mii's parts from darkening each other where they overlap, so the shadow is one even shade (the 3D view now asks for
  a stencil buffer). It fades and stays on the ground while a Mii is in the air, as before.

## Build 87

- When a Mii looks up (at the camera, while rolling) the neck no longer looks pinched. Build 86 tipped the head about a
  point at the chin, in front of the neck, so the back of the head sank into the collar. The head now tips about where a
  neck joint would be, inside the head, 14 units above the chin and 2 behind the neck's middle (`HEAD_PIVOT`). Standing,
  the head sits exactly where build 86 put it.

## Build 86

- The Mii's head sits right on the collar, as in Wii Party: it was on the neck bone as it is, which showed a long bare
  neck (FFL's head has its chin at its origin). The head is lowered (`HEAD_DROP`) and tips up to look at the camera about
  a point inside the head (`HEAD_PIVOT`), a little less far than before, so looking up no longer lifts the chin off the
  collar.
- The Miis (head and body, in FFL's shader) are lit from the island's sun: FFL's light is set each frame from where the
  sun is as seen by the camera, mixed half and half with FFL's own light so a face is never in shadow (`lightMiis`).

## Build 85

- Fixed the explorer suit in play: the shirt, shorts and boots came out black with the suit's picture squeezed into a
  thin strip down the middle. The game draws the Miis before the suit's picture has finished loading, and the graphics
  card kept the size of that first, empty picture. The suit's picture now has its real size from the start (read from
  the picture's header, `wpMii.pngSize`), shown in the player's colour until the pockets, belt and boots are painted in.

## Build 84

- The Mii's whole body (skin, suit and trousers) is now drawn with FFL's shader, the same one the Mii's face uses (its
  light, shine and rim light), so the hands, arms, legs and neck are the exact colour of the face and the suit shines the
  same way. The body switches to it as soon as FFL (the Mii renderer) has loaded; where FFL can't load (the single-file
  download) the body keeps its plain lighting. (`wpMii.shadeLikeFace`, `game-ffl.bodyMaterial`: FFL's own "body" and
  "pants" light settings.)

## Build 83

- Every Mii wears Board Game Island's explorer suit, as in Wii Party: the game's own outfit model
  (`files/ch_base/player/pl026.brres`, the "explorer" picture: collar, pockets and buttons, belt and buckle, shorts,
  white socks and brown boots), on the same skeleton, so all the animations still fit.
- The suit is the player's colour, whatever colour the Mii likes: player 1 blue, 2 red, 3 green, 4 yellow, 5 pink,
  6 white. The suit's picture says where the colour shows; the game mixes the two as the Wii does.
- Wii Party has 41 outfits in all (`pl001`-`pl041`: tourist, formal, swimsuit, spacesuit, ski, karate, jockey...);
  `tools/extract_wp_mii.py` takes any of them (`BODY`).

## Build 82

- The Miis are the right size again: with Wii Party's own body they had come out too big. Measured against your
  screenshot of the game (a Mii on the UFO space), the Mii's head is now about a sixth of a space wide, as there
  (`PAWN_SCALE` 0.8 -> 0.66).
- Fix: the trousers showed through the front of the shirt. Some of the body's triangles face the other way (the
  Wii draws both sides), so parts of the shirt were missing and the trousers behind showed; the body is now drawn
  from both sides. Its shading is smoother too: normals are worked out from the shape, keeping the hem and cuffs sharp.

## Build 81

- The players are Wii Party's own Miis: Wii Party's Mii body (from `files/ch_base/player/pl001.brres`: shirt, trousers,
  hands and neck, skinned to its skeleton) with the real Mii head, in the Mii's favourite colour and skin colour, and
  Wii Party's own Mii animations (`files/ch_base/player_motion.branm`, 480 of them; 18 are used on the board so far):
  standing (idle), walking and running in step with the ground, flailing through the air (springs, statue throws,
  fireballs, the UFO), tumbling (the tornado, a meteor, the fall into the volcano), landing, hanging from the vine,
  swimming after the crates, cowering (the spike ball, the meteor coming down), and the winner celebrating. A change
  of animation blends over a fifth of a second. `tools/extract_wp_mii.py` writes the body and the clips to
  `js15/world/wpMiiData.js` (318 KB); `js15/world/wpMii.js` builds and plays them.
- The creator's Wii U body (build 79) is gone.

## Build 80

- Every player is the same height and build on the board, as in Wii Party: a Mii's own height and weight from the
  creator are no longer used in the game.

## Build 79

- The players have the Mii body: the creator's own Wii U Mii body (a skinned mesh on its skeleton, boy and girl), in
  the Mii's favourite colour with grey trousers, the real Mii head on its neck. It stands
  in the creator's idle pose, and every walk, jump, throw and swing turns its shoulders and hips the way the old pawn's
  limbs were turned. The body is packed into the game (`js15/world/miiBodyData.js`, 125 KB), so even the single-file
  download has it (with the simple stand-in head there).
- Fix: the Mii creator was black on the website: the rule that keeps the game's own build folder (`dist/`) out of git
  was also leaving out the creator's `mii/dist/` (its program). Only the game's top-level `/dist/` is ignored now.

## Build 78

- The players are Miis. The start menu has a round button with your Mii's face; it opens the Mii creator (the
  open-source Mii Maker remake you sent, in `mii/`) full screen, straight into the editor with your Mii. Save and you
  are back on the menu with your new face (your name follows your Mii's, unless you typed your own). Your Mii is kept in
  this browser.
- Your Mii goes to everyone in the room with the lobby list, so every player sees every Mii. The lobby shows each
  player's face; the computer players wear the creator's guest Miis.
- On the board each player is their Mii: the real Mii head, drawn by the creator's own Mii renderer (FFL.js), on the
  game's body (which keeps every walk, jump and throw) in the Mii's favourite colour, as tall and as wide as the Mii. The
  turn-order strip shows the real faces. The island viewer's player 1 is your Mii.
- `tools/pack_mii.py` packs the creator into `mii/` so it runs from a published artifact: binary files stored as base64
  text with a small loader, paths made relative, its error reporting turned off, and two fixes (the editor waits for the
  Mii renderer when opened straight on a Mii; saving sends the Mii back even when the music never started). The
  single-file download does not carry the creator (it is about 40 MB): there the button says so and the players keep
  the simple stand-in heads.

## Build 77

- The volcano space plays the Wii game's eruption as a cutscene, with nobody on the board. First the summit: the crater
  rumbles and then blows (the game's own crater animations, `m001_40_3` and `m001_40_2`), with fire, smoke and rocks
  thrown up. Then three shots of the island: always the stretch past the volcano-or-not pit (the one in the game's
  own cutscene) and two more the host picks at random. Meteors (the game's own falling rock, `m001_44`, and its
  animation) come down from the volcano's side onto every special space there, one after another, and each space turns
  red as it is hit. `tools/extract_eruption.py` writes the animations to `js15/world/eruptionData.js`; the meteor the
  map keeps hanging over the summit is no longer shown.
- Landing on a lava (-4) space during an eruption: a meteor hits the player and the blast throws them back, instead of
  the red spring. If they land on another lava space, another meteor hits them, and so on until they land on a space
  that is not lava.
- Viewer: "Volcano erupts" and "Meteor knockback (chain)".

## Build 76

- The players are scaled to match the Wii game: a Mii stands a little under two-thirds of a space-to-space step tall
  (`PAWN_SCALE` = 0.8 in `js15/world/miis.js`, so 2.7 world units head to toe, from 3.35). The player numbers above
  them keep their size, and the vine grip follows the new height.
- Viewer: a page can be opened that plays one set piece over and over (`window.__VIEW_AT = 'play-<name>'`), or every
  set piece in turn (`'play-all'`), with its name in the corner, for checking them all by eye.

## Build 75

- A player standing on a spot past a challenge (past the volcano-or-not pit, or on the crates' far bank) is just
  another player when their turn comes: the camera stays on them (it used to swing over to the volcano-or-not block,
  the "pusher"), no challenge set piece starts, and their first step is an ordinary walk onto the next space (it used
  to be played as the long tunnel crossing they had already made, so they slid slowly onto the space). The game no
  longer adds crossing time for that step either.
- Tests: in `board.test.js` and `boardScene.smoke.test.js` (the step's timing fails on build 74).

## Build 74

- The spot past the volcano-or-not pit, just short of the next space (the map's path point there), works like the
  crates' far bank: it is not a space and does not count. Players pushed into the pit come back out of the volcano
  there, and everyone chased back by the spike ball ends up there (they still duck into the tunnel mouth while the ball
  goes by, then stand on that spot). The game keeps them on the volcano-or-not stop, marked as across, so their next
  roll counts the space after the pit first.
- Viewer: the spike ball chase demo ends there too.
- Tests: in `board.test.js` and `boardScene.smoke.test.js`.

## Build 73

- Crates and barrels: on a wrong pick, which of the three crates (or barrels) breaks is now random (the host rolls it,
  so everyone sees the same one). It used to follow a fixed formula, so it looked like the same one every time.
- Viewer: the "Crates: wrong pick" demo picks a random lane and crate too.
- Test: in `board.test.js` (all three come up).

## Build 72

- Losing the crates and barrels: the player swims to the far bank of the pool and stands there, short of the next
  space. That spot is not a space and does not count: the game keeps them on the crates stop (marked as across), so
  their next roll's first step is the space after the pool. The scene stands them on the bank (the map's own point
  there), including after a resync or a UFO swap.
- Viewer: a "Crates: wrong pick" demo.
- Tests: in `board.test.js` and `boardScene.smoke.test.js`.

## Build 71

- The red frames under every special space are gone. They were the game's eruption overlay (map piece m001_41,
  material mr001m109): red lava squares under each special space that the Wii game shows only while the volcano
  erupts. Here an eruption repaints the spaces themselves, so the overlay is never shown.
- Test: in `boardScene.smoke.test.js`.

## Build 70

- UFO space: pressing Stop no longer makes the wheel vanish. It stays and slows onto the player you swap with. (It was
  cleared away together with the dice, and the UFO has no dice.)
- Tornado space: the wheel never has the player who landed there on it, so you can't blow yourself back. With nobody
  else on the island to pick, nothing happens.
- The tornado is now the game's own: `tools/extract_tornado.py` reads the model and its textures
  (files/mr001/option/op001_tornado.brres) and its three animations (forms, spins, dies away) into
  `js15/world/tornadoData.js`; `js15/world/tornado.js` builds and plays it, with its scrolling streaks and fading layers.
  It forms round the picked player and lifts them up, carries them back along the path riding its top, dies away on
  the space and drops them there. (Its layers are drawn stronger than the game's raw alpha values, which come out as
  a faint wisp with ordinary blending.)
- Viewer: a "Tornado (back 5)" demo.
- Tests: `tests/tornado.test.js`; the wheel, the tornado pool and the carry in `board.test.js` and
  `boardScene.smoke.test.js`.

## Build 69

- The throwing statues now play the game's own animations instead of the hands flying up and tumbling.
  `tools/extract_statues.py` reads the statue models (m001_30 blue, m001_31 red) from the game's map.brres and their
  motions (files/mr001/map/motion/m001_30_1, m001_30_2, m001_31_1) into `js15/world/statueData.js`: which bone each
  vertex of the map's statue mesh is on, and the bones' tracks and show/hide frames. `js15/world/statueRig.js` poses
  the map's own statue meshes from them, 60 frames a second.
- Both statues wake up as before: the body rattles, the side hands jiggle in place, and the eyes and gem light up.
- Blue: its side hands swing round to the front and lie flat for the player, nodding all the while. The player hops
  from the space onto the flat hands, and the nodding stops. A cut to the statue's side: the hands sink with the
  player, then fling them up and over, and they fly across the island to the platform as before.
- Red: it opens its mouth as its hands swing round and grab the player. A cut to the side: it shuts its mouth, lifts
  the player over its head and down behind it, then swings them forward over its head and throws them across the
  island. (The game's own data keeps the mouth open the whole time; here it shuts while lifting.)
- The side shot sits on whichever side of the statue has lower ground, high enough to see over the ruins and platforms.
- Fixed: a player the statue turned upside down stayed upside down in the air after being let go.
- Viewer: the slow motion button has a third setting, very slow.
- Tests: `tests/statues.test.js` (the data, the poses, the nodding, the mouth, the timing), and the throw itself and the
  upright-after-letting-go check in `boardScene.smoke.test.js`.

## Build 68

- The wooden signs have their pictures again: the arrow at the start, the blue 4, and the blue 3 at the volcano push.
  In the game these are a second layer of the sign material (mr001m023), cut from one atlas (mr001_t023b) by each
  sign's second UV set; the converted map had only the wood. `tools/extract_sign_decals.py` reads both from the game's
  map.brres into `js15/world/signDecals.js`; `js15/world/signs.js` draws them over each sign.
- Smashing the spike statue: the sign beside it stays standing; its number fades away to a blank panel (made from the
  panel's own picture with the number painted out) and stays blank for the rest of the game.
- Tests: `tests/signs.test.js`, and the blank fade in `challengeFx.test.js`.

## Build 67

- Red statue: back where the map puts it, over its own shadow by the track (it had been pushed 4.2 back).
- The glints on the statues were two see-through glare cards in front of each statue's face (mr001m031/032); they are
  no longer shown.
- Both statues: the eyes and the gem stay dark until the hands wake up; they light up as the hands start to rattle
  and go dark again once the hands are home (`statueEyes`). Each statue has its own eye material.

## Build 66

- Spike ball chase: at the end the camera no longer rises and looks down into the pit. It holds still, out beyond the
  pit, looking at the lip; the ball rolls over it and drops out of sight, and you never see it disappear in the pit.

## Build 65

- Spike ball chase: the camera now follows the game's own sequence of shots (from the reference video).
  - While the statue spits the ball: a wide shot of the statue from out past the edge of the ledge, the player in front
    of it and the path running off to the right, slowly pushing in (`spikeShots` A0 -> A1).
  - If anyone else is on the stretch: a quick cut to a look from down the path, behind them, back up at the ball on the
    ledge (B); then back to the statue.
  - As the ball comes off the ledge the camera stays on the statue shot and pans with it (C).
  - Then it cuts to the path ahead of the runners, low over it, looking back up at them with the ball behind them, and
    backs away down the path, always ahead of whoever is out in front (D).
  - It stops out beyond the pit; the runners duck into the tunnel mouth at the side, the ball rolls on and drops into
    the pit, and the camera rises and looks down after it (E). It holds there until the number count-down cuts in.

## Build 64

- Smashing the spike statue: the player stops square in front of the statue's face, clear of it and of the number
  pillar beside it, and lunges at it from there (they never go inside it). The head and the number pillar burst apart;
  the stone base stays as a broken stump with chunks of rubble lying in front of it, for the rest of the game
  (`statueSmash`, `statueRubble`; a fresh map stands it up again with `statueStanding`).

## Build 63

- Smashing the spike statue: the player runs up to the statue itself (the head and the stone block it sits on) and
  hits it three times; it shakes, bursts, crumbles and is gone, with the number pillar. The spike ball takes no part in
  it and is never shown (it used to roll out to meet the player and be the thing that got smashed).

## Build 62

- Fix: the spike ball no longer stops before the pit. It was waiting behind the last runner while their move finished on
  the last space (and while they ducked into the tunnel); a player on the last space or ducking in is now out of its way,
  so it rolls straight on, over the edge and in.
- The statue's mouth is empty between chases: the ball only appears as the jaws part to spit it, and is hidden once it
  has dropped into the pit.

## Build 61

- Fix: the spike ball is seen dropping into the pit again. The number count-down was starting as soon as the players had
  hidden, while the ball was still rolling, and cut away before it fell. It now waits for the ball to go over the edge
  and drop in; the chase camera stays put at the edge and watches it fall, then cuts straight to the number.

## Build 60

- Spike ball chase: the camera cuts to the rolling ball and goes along with it, out beside the path, a little behind and
  above, looking on down the path at the players running from it (`ChallengeFX.chaseCamera`). It stays on the ball
  through the end of each run and cuts back to the follow camera once the ball has gone over the edge.
- The number beside the statue stops at 2, as in the game (`SPIKE_MIN = 2`; the painted 1 is gone).
- The count-down cuts to the number and cuts back (no pans), and the change is a 3D ripple: a finely divided copy of the
  round panel whose surface waves out from the middle, the next number showing inside the ring (`rippleFor`).
- Viewer: the spike demo starts again from 5 once the number has reached 2, so the ripple can always be seen.

## Build 59

- Spike statue: it opens its jaws to spit the spike ball and shuts them once the ball has gone, with the game's own jaw
  skeleton and animation (`m001_50_1.branm`, read by `tools/extract_spike_head.py` into `js15/world/spikeHeadData.js`,
  posed by `js15/world/spikeHead.js`). The head now sits exactly where the game's animation puts it (x -1375).
- Map extractors: a vertex drawn with a single bone's own matrix is stored in that bone's space (the statue's upper jaw).
- The spike ball rolls the way it is going all the way down (it turns about the level axis across its path), and it stays
  right behind the hindmost player running from it, then rolls on at full speed once they are out of its way.
- Everyone on the stretch below the statue runs from the ball at the same time (move events marked `with: true` play
  alongside the one before them), and each gets their own spot in the tunnel mouth.
- After a failed roll, the camera pans to the number beside the statue and it fades into the next one down. It now goes
  down to 1 (the map has panels for 5 to 2; the 1 is painted from the 2's picture).
- Viewer: "Second player on the spike stretch" toggle; the spike demo uses the game's camera and shows the number going down.

## Build 58

- Fix: the stray spike balls are gone again (one floating over the pit, one on the path in front of the spike statue).
  Build 57's dragon change dropped the line in `ChallengeFX.attach()` that sets up the spike ball (`mapBall`), which also
  hides the loose copies of the ball the converted map leaves along its old course. New tests in `challengeFx.test.js`
  and the board scene smoke test catch it if it goes missing again.

## Build 57

- Dragon wall: the wall no longer tips. Only the dragon moves, with the game's own skeleton and its own shooting animation
  (`m001_35_4.branm`, read by `tools/extract_dragon.py` into `js15/world/dragonData.js`): the head rears back, the jaws open,
  the fireball in its mouth rises, and it is spat at the player. `js15/world/dragon.js` fits the skeleton onto the map's own
  dragon mesh by vertex position (the map's textures stay) and poses it on the CPU. The resting model keeps showing the wall.
- Viewer: a "Slow motion" toggle under Play (the camera stays where you put it while it is on).
- Tests: `tests/dragon.test.js`.

## Build 56

- Dragon wall: the dragon now spits the fireball that sits in its own mouth (`mr001m011_3` inside `m001_35`) instead of spawning a new orange ball. The ball flies to the player, bursts, and goes back in the mouth.
- The player is knocked back in one arc onto the previous space (`mode: 'knock'`, `DUR.knock`), with no extra hops or walking.

## Build 55

- The birds over the island fly. The converted map had all 30 frozen in mid-air; now they fly the game's own animation,
  `files/mr001/map/motion/m001_08.branm.lz` (6000 frames, looping every 100 seconds, about 400,000 keys).
  - Each bird is two flat wing cards on their own bones (`wing_l_N`, `wing_r_N`) that share a position; birds come in four
    sizes (0.6, 0.85, 1 and 1.2), as in the game.
  - `tools/extract_birds.py` samples the animation 30 times a second (every bird's position, every wing's rotation as a
    quaternion), packs it as gzipped 16-bit deltas and writes `js15/world/birdsData.js` (about 760 KB).
  - `js15/world/birds.js` unpacks it in the browser and plays it on two instanced meshes (left wings, right wings).
    Until it is unpacked, or if it cannot be, the frozen birds stay where they are.
- Tests: `tests/birds.test.js`. Frame 0 matches the map's frozen birds to within 3 map units, and the birds really fly
  (no jumps, wings flap, the loop joins up).

## Build 54

- The long-necked dinosaur is back in the pool by the rope bridge, with its ring of ripples moving with it.
  - The model is the game's own: it is not in the converted map but in the disc's NPC file
    `files/mr001/npc/mr001_03.brres.lz` ("watasy"). `tools/extract_watasy.py` reads it (LZ, BRRES, MDL0, TEX0 readers in
    `tools/wii/`) and writes `js15/world/watasyModel.js`: 346 vertices, 550 triangles and its 128x128 body texture.
  - The motion is the map's own animation, `files/mr001/map/motion/m001_09.branm`, read key by key. It is exact simple
    curves: a circle of radius 550 map units round the pool, one lap every 2000 frames (33 s at 60 frames a second),
    always facing along the circle, bobbing 50 units down and up every 100 frames. `js15/world/watasy.js` plays it.
  - The ripple ring (m001_09, already in the map, frozen where the lap starts) now rides along with it.
  - The game draws it rigid too: its own animation file targets neck bones this model does not have.
  - It is lit by the scene's lights like the players. It stops while an offline game is paused.
- Tests: `tests/watasy.test.js` (the model data, the path, and that the ring in the map sits where the path starts).

## Build 53

- Even faster, even longer strides: 185 ms a space when walking (was 250), 140 ms when hurrying (was 170), one full
  stride every ~5.7 units (was 4.3), with a wider leg and arm swing and more spring.

## Build 52

- Players walk faster and take longer strides: a space now takes 250 ms when walking (was 340) and 170 ms when hurrying
  (was 190). One full stride covers about 4.3 units (was 3), with a bigger leg and arm swing and a little more spring.

## Build 51

- The start menu has a small "← dominodominick.com" button in the top left, back to the main website.

## Build 50

- The water moves, and the black specks are gone. On the Wii the water surface's texture is not a picture of water: it
  holds two grey ripple patterns that the console used to bend other textures, and the blue came from the material. The
  game here drew that texture as it was, tinted blue, so the river, pools, falls and sea were speckled with black.
  - `js15/world/water.js` turns the ripple pattern into a blue water texture (two blues sampled from the real game, nothing
    dark), once for the river and once, half see-through, for the sea round the island.
  - Every water layer now slides: the surface, the light wavy lines, the net of light on the pools and the shore foam. The
    map's UVs run along the flow, so the water runs down the waterfalls (about 410 map units a second for the surface and
    590 for the wave lines) and along the river. The sea drifts slowly. Speeds are in `WATER_FLOW`.
  - The map loader sets it up and gives the map a `tick(dt)`; the board scene and the viewer call it every frame (not
    while an offline game is paused). If the texture cannot be made, the old tinted look is kept and still slides.
- Fixed the floor panel under the star at the summit. Like the crates, its texture is a quarter of the carving, meant to be
  mirrored about the star, and the converted map had lost the matrix (`uv' = (2u - 1, 2v)`), so one corner of the carving
  was stretched over the whole panel. `tools/fix_map_uvs.py` (the crate tool, renamed, now with this rule) bakes it in.
- Tests: `tests/water.test.js` (colours, sliding, and that both moving layers really run DOWN the falls, worked out from
  the map), the panel in `tests/world.test.js`, the scene ticking the map in the smoke test, and the water texture made in
  a real browser canvas from the map's real ripple texture in `tests/hud.browser.test.mjs`.

## Build 49

- Fixed the crate and barrel textures. Their texture is one quarter of a crate face / barrel pattern, meant to be mirrored
  four ways, but the converted map files had lost the texture matrix that does that (double the UVs, shift by one). So each
  face showed the quarter once, stretched: frame and metal corner on one side only, no hoops on the barrels, and the chains
  and their plates in wood colours. `tools/fix_map_uvs.py` (called `fix_crate_uvs.py` in build 49) bakes the matrix into the stored UVs of `props.glb` (crates
  m001_26/27, barrels m001_28/29) and `island.glb` (the chain anchors by the pool). Now crates have frame bars and metal
  corners all round, barrels have metal hoops and rims, and chains and plates are grey metal.
- The tool edits the numbers in place and is safe to run twice. `tests/world.test.js` checks the result.

## Build 48

- The 1v1 card screen now shows the custom pointer (the coloured arrow with your number and name from the
  pointer test) to everyone, the chooser included. Before, the chooser's own screen drew no pointer at all.
  While you pick, it replaces the mouse cursor and starts where your mouse already is; pressing shows the ring.
- The card under the pointer lifts on every screen, the chooser's too.
- A CPU picking a 1v1 opponent now takes about 2.4 seconds (was 1): its pointer looks at one card, moves to
  the card it picks, shows the click ring, and that card is the opponent it challenges. Before, the pointer
  wandered for a second and the pick had nothing to do with where it was.

- New real-browser test, `tests/hud.browser.test.mjs` (`npm run test:browser`, also the last step of `npm test`): it opens the
  real page in headless Chromium with Three.js and the map replaced by stand-ins, and checks what the node tests cannot see:
  that the Stop button, pause button and 1v1 cards really receive mouse clicks, that your own pointer is drawn under your mouse
  on the 1v1 screen (in a scaled, letterboxed window too) and the mouse cursor is hidden there, and that a CPU's pointer ends on
  the card it picks. It saves screenshots to `tests/shots/`. It needs Playwright with Chromium and is skipped when that is missing.
- `main.js` has a small hook for that test (`window.__PARTY_TEST`); nothing sets it in a real game.

## Build 47

- Fix: mouse clicks were blocked during play by the invisible 1v1 cursor layer (added in build 44). The
  catch-all `#ui > * { pointer-events: auto }` rule outranked the layer's `pointer-events: none`, so the
  layer covered the screen and ate clicks on Stop, the UFO/tornado wheel's Stop, the 1v1 cards and the
  pause button (the Space key still worked, which hid it on normal rolls). The catch-all now has no
  specificity (`:where(...)`), so any overlay marked `pointer-events: none` lets clicks through.
- The dev tools panel now stays above the black fade between turns.

## Build 46

- Dev tools fix: the space and challenge buttons were greyed out unless the panel was opened while your
  dice were already spinning, and the panel never updated, so it looked frozen. Now every button can
  always be clicked. While your dice spin, you jump right away; otherwise the panel says it is waiting and
  you jump the moment your dice start spinning on your turn (the chosen button is outlined, with a Cancel).
- New end-to-end test: jumps onto every kind of space and challenge, then plays on to the next turn.

## Build 45

- Dev tools are simpler: press a button while your dice are spinning on your turn and the dice go
  away, you land right on that spot, and the spot does what it normally does (a + space springs you,
  a challenge star starts its challenge, a 1 vs 1 space starts the duel...). The panel closes after a jump.
- Spaces jump to the next one of that kind ahead of you. "Set the next roll" still works as before.

## Build 44
- 1v1 opponent cards: everyone sees the cards now, not only the player choosing. Everyone else sees the chooser's
  pointer (the custom one from the pointer test, in their colour, with their number and name) moving over the
  cards, and the card it is over lifts up. The chooser uses their normal mouse pointer and does not see their own
  custom one. A CPU choosing moves its pointer from card to card before it picks. The cards sit at the same place
  on every screen (js15/game/duelLayout.js), so the pointer is over the same card for everyone.
- Dev tools (offline games only): press ` (or F2), or "Dev tools" in the pause menu.
  - Next roll: set the next die to 1-12 (or random).
  - Land on a space: puts you one space before the next + / - / UFO / tornado / skull / volcano / 1 vs 1 /
    1 vs Rest / blue statue / red statue / dino space and sets your roll to 1.
  - Before a challenge: vine, dragon wall, crates, volcano or not, spike ball, summit.
  - Into the volcano (you come back out where you were), back to the start.
  Placing works during your own roll (dice spinning); then press Stop.
