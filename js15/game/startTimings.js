// The start of a game and of each round, timed from the real Board Game Island (the screen recording and the trace of
// 2026-12-12, 4 players). Pure numbers: the host waits these out, the scene plays them (boardScene beginIntro and
// beginRoundIntro). Times in ms from the start of each event.
//
// The game's start (event 'intro'):
//   1. The flight in over the start: the game's scene camera camera_op01 (js15/world/sceneCams.js), from its frame 10 at
//      0.6x speed, fading in from black over 0.8 s. The board's name sits at the top and the players' name plates in
//      the middle. It cuts away at the camera's frame 205.
//   2. Everyone at the start gate, in a row 100 apart (game x -1650, -1550, -1450, -1350 in player order), facing the
//      camera, waving (pm011_10) and smiling. A low camera (eye 2.25 up, 6.4 back) slides along the row at a steady
//      speed from x -1800 to -1289 (game units).
//   3. A wider still shot of them. In the real game the host talks here; Party Island has no host, so the first
//      3.47 s of it are cut to 1 s. Then they cheer, a little apart in the order they stand (pm000_40 with a smile,
//      pm000_41 1.14 s later), and go back to the board idle 4.96 s after the cheer started. The screen fades to black
//      over the last 0.58 s and they are put on their spots on the start space.
// Each round's start (event 'roundStart'):
//   4. A short black, then the slow circle high over the island (camera_in1, from its frame 316 at 0.25x speed), fading
//      in over 0.25 s, with the round's number across the middle from 0.5 s to 2 s in. (The real game then announces
//      its minigame for the order of play; Party Island has no minigames yet, so it fades out to black there, and the
//      first player's turn comes up out of the black.)
export const INTRO = {
  fly: { from: 10, to: 205, speed: 0.6, fadeIn: 800 },           // camera_op01 frames
  gate: { ms: 4970, x0: -1800.4, x1: -1288.7, eye: [140.471, 6679.863], aim: [130, 6280], row: [-1650, -1550, -1450, -1350], z: 6280, y: 40 },
  wide: { idle: 1000, cheerGap: 55, cheer2: 1136, cheerEnd: 4956, fadeOut: 580, eye: [-1500, 145.052, 6854.803], aim: [-1500, 130, 6280] },
};
export const flyMs = () => ((INTRO.fly.to - INTRO.fly.from) / 60 / INTRO.fly.speed) * 1000;
export const wideMs = () => INTRO.wide.idle + INTRO.wide.cheerEnd;
export const INTRO_MS = Math.round(flyMs() + INTRO.gate.ms + wideMs());

export const ROUND = { black: 270, from: 316, speed: 0.25, fadeIn: 250, title: [500, 2000], fadeOut: [2500, 2750], ms: 3250 };
export const ROUND_MS = ROUND.ms;
