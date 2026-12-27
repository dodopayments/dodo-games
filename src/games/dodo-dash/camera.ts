import { Box3, Vector3 } from 'three/webgpu';
import { MAX_ASPECT } from '../../engine/field.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { FIELD_H, GROUND, RULES, type State } from './sim.ts';

const SIDE = new Vector3(-0.16, 0.2, 1);
/** From further behind, the same stretch of track fits a tall screen with everything on it larger. */
const BEHIND = new Vector3(-0.7, 0.36, 1);
const CLOSE_UP = new Vector3(0.34, 0.2, 1);
/** Highest point the dodo reaches on a single jump, less the part that may pass between the HUD boxes. */
const SKY = FIELD_H - GROUND;
/** Size of the duck button, in CSS pixels. */
const PAD = 62;

/** Frames the course. New obstacles start just past the right edge of the screen wherever its shape allows. */
export function createCamera(ctx: GameContext) {
  const { stage } = ctx;
  const box = new Box3();
  let peak = 0;
  let turned = 0;
  let early = false;

  function frame(state: State): void {
    const { w } = state.field;
    const { insets, viewport } = stage;
    const { width, height } = viewport;
    const freeHeight = height - insets.top - insets.bottom;
    if (width < height) {
      // Taller than the course needs, which stands the track low and leaves the spare room to the sky.
      const tall = (0.7 * (w - 1) * freeHeight) / width;
      box.min.set(0.6, 0, -0.6);
      box.max.set(w - 0.7, Math.max(SKY, tall, peak), 0.6);
      stage.fit(box, BEHIND, { right: -insets.right });
      turned = SIDE.x - BEHIND.x;
      early = false;
      return;
    }
    turned = 0;
    const low = width / height > MAX_ASPECT;
    // Too little height to stack the course on top of the duck button, so it goes beside it.
    const beside = low && insets.bottom > PAD;
    const extra = beside ? { right: PAD + 8, bottom: -PAD } : { right: -insets.right };
    const top = Math.max(beside ? SKY - 0.8 : SKY, peak);
    const freeWidth = width - insets.left - insets.right - extra.right;
    const reach = (top * freeWidth) / (freeHeight + (beside ? PAD : 0));
    box.min.set(0, 0, -0.6);
    box.max.set(low ? Math.max(w - 0.9, reach) : w - 0.9, top, 0.6);
    early = box.max.x > w - 0.6;
    stage.fit(box, SIDE, extra);
  }

  return {
    /** How far the view is turned to the right of the usual one: sideways distance per unit of depth. */
    get turned() {
      return turned;
    },
    /** The screen is wider than the course, so the place where obstacles start is in the picture. */
    get early() {
      return early;
    },

    layout(state: State): void {
      peak = 0;
      if (ctx.phase !== 'menu') {
        frame(state);
        return;
      }
      box.min.set(state.dodo.x - 1.6, 0, -1);
      box.max.set(state.dodo.x + 3.6, 3.2, 1);
      stage.fit(box, CLOSE_UP);
      turned = 0;
      early = false;
    },

    /** A held double jump goes far above the usual view, so the camera backs off until the dodo is down again. */
    follow(state: State): void {
      if (ctx.phase === 'menu') return;
      const { dodo } = state;
      let next = 0;
      if (dodo.jumps === 2) {
        const climbs = dodo.vy > 0 && !reducedMotion();
        const climb = climbs ? dodo.vy ** 2 / (2 * RULES.gravity * RULES.gravityHeld) : 0;
        next = dodo.y + climb + 0.7;
      }
      if (next < SKY) next = 0;
      if (next === peak) return;
      peak = next;
      frame(state);
    },
  };
}
