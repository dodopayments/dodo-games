export const STEP = 1 / 60;
/** After a stall (tab switch, GC, breakpoint) drop time instead of replaying seconds of game at once. */
const MAX_FRAME = 0.1;

export interface LoopHooks {
  /** One fixed 60 Hz simulation step. */
  step(): void;
  /** One drawn frame. `alpha` is how far between the last two steps this frame falls. */
  frame(alpha: number, dt: number): void;
}

/** Turns irregular frame times into fixed steps plus a blend factor. Pure, so it can be tested without a browser. */
export function createStepper(hooks: LoopHooks) {
  let accumulator = 0;
  return {
    advance(rawDt: number, running: boolean): void {
      const dt = Math.min(Math.max(rawDt, 0), MAX_FRAME);
      if (running) {
        accumulator += dt;
        while (accumulator >= STEP) {
          accumulator -= STEP;
          hooks.step();
        }
      }
      hooks.frame(accumulator / STEP, dt);
    },
    reset(): void {
      accumulator = 0;
    },
  };
}
