import { Box3, MathUtils, Vector3 } from 'three/webgpu';
import { fitBox } from '../../engine/fit.ts';
import { approach, clamp } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';
import type { Sight } from './scenery.ts';
import { DODO, type State } from './sim.ts';

const FROM = new Vector3(-0.07, 0.17, 1);
/** The stage glides to its goal at this rate. Aiming that much ahead of a moving goal takes the delay out again. */
const GLIDE = 4.5;
const STIFFNESS = 10;
/** Units of play area from top to bottom on a wide screen, on a phone on its side, and behind a menu. */
const TALL = { wide: 8.7, low: 7.5, menu: 6.4 };
/** Units from side to side on an upright phone. */
const NARROW = 9;
/** Room for the buttons on either side of a phone that lies on its side, in CSS pixels. */
const PADS = { left: 154, right: 104 };

/** A value on a spring that never overshoots. */
class Eased {
  at = 0;
  speed = 0;

  jump(to: number): void {
    this.at = to;
    this.speed = 0;
  }

  toward(target: number, dt: number): void {
    const pull = STIFFNESS * STIFFNESS * (target - this.at) - 2 * STIFFNESS * this.speed;
    this.speed += pull * dt;
    this.at += this.speed * dt;
  }

  get goal(): number {
    return reducedMotion() ? this.at : this.at + this.speed / GLIDE;
  }
}

/** Follows the dodo from the side, looking the way it runs. */
export function createCamera(ctx: GameContext) {
  const { stage } = ctx;
  const box = new Box3();
  const x = new Eased();
  const y = new Eased();
  /** Which way it looks, from -1 to 1. */
  let look = 1;
  /** Height of the ground that the picture is set by. */
  let floor = 0;
  let size = { w: 16, h: 9 };
  /** How much of the world the whole screen is wide, buttons and all. */
  let shown = 16;
  let extra = { left: 0, right: 0, bottom: 0 };

  function measure(): void {
    const { insets, viewport } = stage;
    const { width, height } = viewport;
    const upright = width < height;
    // Too little height to stack the lane on top of the buttons, so it goes between them.
    const between = !upright && height < 560 && insets.bottom > 16;
    extra = between ? { ...PADS, bottom: 20 - insets.bottom } : { left: 0, right: 0, bottom: 0 };
    const free = {
      w: width - insets.left - insets.right - extra.left - extra.right,
      h: height - insets.top - insets.bottom - extra.bottom,
    };
    if (upright) {
      const w = ctx.phase === 'menu' ? NARROW * 0.72 : NARROW;
      size = { w, h: (w * free.h) / free.w };
      shown = (w * width) / free.w;
      return;
    }
    const h = ctx.phase === 'menu' ? TALL.menu : height < 560 ? TALL.low : TALL.wide;
    size = { w: (h * free.w) / free.h, h };
    shown = (h * width) / free.h;
  }

  /** Where the dodo should be: left of the middle when it looks right, and low in the picture. */
  function aim({ dodo }: State): { x: number; y: number } {
    const upright = size.w < size.h;
    const lead = Math.min(shown * (upright ? 0.17 : 0.15), 3.4);
    const below = upright ? size.h * 0.33 : size.h * 0.3;
    return { x: dodo.x + look * lead + dodo.vx * 0.2, y: floor - below + size.h / 2 };
  }

  function frame(cx: number, cy: number): Box3 {
    box.min.set(cx - size.w / 2, cy - size.h / 2, -0.4);
    box.max.set(cx + size.w / 2, cy + size.h / 2, 0.4);
    return box;
  }

  return {
    measure,

    /** Cuts to the dodo without gliding there. */
    cut(state: State): void {
      measure();
      look = state.dodo.facing;
      floor = state.dodo.y;
      const to = aim(state);
      x.jump(to.x);
      y.jump(to.y);
      const { insets, viewport } = stage;
      fitBox(stage.camera, frame(x.at, y.at), FROM, viewport, {
        top: insets.top,
        left: insets.left + extra.left,
        right: insets.right + extra.right,
        bottom: insets.bottom + extra.bottom,
      });
      stage.fit(box, FROM, extra);
    },

    follow(state: State, dt: number): void {
      const { dodo, phase } = state;
      look = approach(look, dodo.facing, 2.2, dt);
      const head = size.h * (size.w < size.h ? 0.36 : 0.44);
      if (dodo.grounded) floor = dodo.y;
      else if (phase !== 'hurt') floor = clamp(floor, dodo.y + DODO.h - head, dodo.y + 0.4);
      // A fall into the depths is watched, not followed.
      const to = aim(state);
      if (phase === 'run' || phase === 'bank') {
        x.toward(to.x, Math.min(dt, 0.05));
        y.toward(to.y, Math.min(dt, 0.05));
      }
      stage.fit(frame(x.goal, y.goal), FROM, extra);
    },

    /** What the picture shows of the plane the dodo runs in. */
    sight(time: number): Sight {
      const { position, fov, aspect } = stage.camera;
      const distance = position.z;
      return {
        x: position.x - (FROM.x / FROM.z) * distance,
        y: position.y - (FROM.y / FROM.z) * distance,
        half: distance * Math.tan(MathUtils.degToRad(fov / 2)) * aspect,
        distance,
        time,
      };
    },
  };
}
