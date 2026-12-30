// Where the 1v1 opponent cards sit on the 1280x720 stage: the real game's places (each 171 across, 240 from one to the next, their
// middle in the middle of the picture), closer and smaller when there are more than five. Shared by the screens (which draw the cards
// there) and the host (which moves a CPU chooser's pointer over them), so everyone sees the pointer over the same card.
export const DUEL_Y = 360;
/** Card size and spacing for n cards. */
export function duelCard(n) { const step = Math.min(240, 1240 / n), w = step * 171 / 240; return { w, h: w, step }; }

/** The middle of card i of n, in 0..1 stage coordinates. */
export function duelCardCenter(i, n) { return { x: (640 + (i - (n - 1) / 2) * duelCard(n).step) / 1280, y: DUEL_Y / 720 }; }

/** Which card (0..n-1) a point in 0..1 stage coordinates is over, or -1. */
export function duelCardAt(x, y, n) {
  const z = duelCard(n);
  for (let i = 0; i < n; i++) { const c = duelCardCenter(i, n); if (Math.abs(x - c.x) * 1280 <= z.w / 2 && Math.abs(y - c.y) * 720 <= z.h / 2) return i; }
  return -1;
}
