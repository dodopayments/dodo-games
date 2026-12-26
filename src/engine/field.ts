import { clamp } from './math.ts';

/** Logical play area, in units where the shorter reference side is fixed by each game. */
export interface Field {
  w: number;
  h: number;
}

/** Tallest phone and widest monitor the play area stretches to. Beyond these the camera shows more scenery instead. */
export const MIN_ASPECT = 0.45;
export const MAX_ASPECT = 16 / 9;

/**
 * Four games have always used the window size as part of their rules. Their field is worked out from the
 * viewport when a run starts and then held, so rotating a phone mid-run cannot change the difficulty.
 */
export function fieldFor(viewport: { width: number; height: number }, height: number): Field {
  const aspect = clamp(viewport.width / viewport.height, MIN_ASPECT, MAX_ASPECT);
  return { w: height * aspect, h: height };
}
