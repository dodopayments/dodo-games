import { Box3, Vector3 } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { clamp, damp } from '../../engine/math.ts';
import { part, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { createChain } from './chain.ts';
import { createGarden, KERB } from './garden.ts';
import { cellX, cellZ, createGround } from './ground.ts';
import { createPickups } from './pickups.ts';
import { type Cell, RULES, type State } from './sim.ts';

const EDGE = RULES.grid / 2 + KERB.wide;
/** Space for the stats plus the badge under them, kept even while the badge is empty so the grid never jumps. */
const HUD_HEIGHT = 100;
/** Half the width of the area shown when the camera moves in on a crash. */
const CLOSE_UP = 5;
/** A phone held sideways, where style.css puts the arrows and the badge beside the grid. */
const SIDEWAYS = matchMedia('(max-height: 560px) and (orientation: landscape)');

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const ground = createGround();
  const chain = createChain(ctx.rng);
  const pickups = createPickups();
  const garden = createGarden();
  stage.scene.add(ground.group, chain.group, pickups.group, garden.group);
  const mark = part(
    torus(0.78, 0.075),
    clay('#F0203A', { rough: 0.4, glow: '#FF2A3F', glowStrength: 0.35 }),
    { turn: [Math.PI / 2, 0, 0], shadow: false },
    stage.scene,
  );
  mark.visible = false;

  const box = new Box3();
  const at = new Vector3();
  const mood = { cheer: 0 };
  let tall: boolean | null = null;
  let time = 0;
  let sparkIn = 0;

  function layout(state: State): void {
    const { width, height } = stage.viewport;
    if (tall !== height > width) {
      tall = height > width;
      garden.arrange(tall);
      stage.shadowArea(new Vector3(0, 0, tall ? 0 : -1), 20);
    }
    const room = SIDEWAYS.matches
      ? { right: ctx.shell.controls.firstElementChild?.clientWidth }
      : { top: Math.max(0, HUD_HEIGHT - stage.insets.top) };
    if (ctx.phase === 'menu') {
      box.min.set(-EDGE, 0, -EDGE);
      box.max.set(EDGE, 1.5, EDGE);
      stage.fit(box, tall ? new Vector3(-0.2, 1, 0.75) : new Vector3(-0.3, 0.78, 0.8));
    } else if (state.death && !reducedMotion()) {
      const limit = EDGE - CLOSE_UP;
      const x = clamp(cellX(state.death.x), -limit, limit);
      const z = clamp(cellZ(state.death.y), -limit, limit);
      box.min.set(x - CLOSE_UP, 0, z - CLOSE_UP);
      box.max.set(x + CLOSE_UP, 1, z + CLOSE_UP);
      stage.fit(box, new Vector3(0, 1, 0.75), room);
    } else {
      box.min.set(-EDGE, 0, -EDGE);
      box.max.set(EDGE, 0.5, EDGE);
      stage.fit(box, new Vector3(0, 1, tall ? 0.44 : 0.56), room);
    }
  }

  return {
    layout,

    /** World position just above a cell. */
    above: (cell: Cell, height = 0.5) => at.set(cellX(cell.x), height, cellZ(cell.y)),
    /** Text that rises from a cell. Smaller and further up on phones, where it would cover the head. */
    say(cell: Cell, message: string, color: string, size: number) {
      at.set(cellX(cell.x), 1.2, cellZ(cell.y) - (tall ? 1.6 : 0));
      fx.text(at, message, { color, size: size * (tall ? 0.76 : 1) });
    },
    /** The half of the grid the head is not in, for big text. */
    clearSpot: (head: Cell) => at.set(0, 1, cellZ(head.y) < 0 ? 6 : -4),
    /** Over the far hedge, for confetti. */
    overHedge: () => at.set(0, 1.4, -EDGE - 0.6),

    reset() {
      chain.reset();
      mark.visible = false;
      mood.cheer = 0;
    },

    swallow(golden: boolean) {
      chain.swallow(golden);
      if (golden) mood.cheer = 1.4;
    },

    levelUp(head: Cell) {
      ground.ripple(head);
      mood.cheer = 2;
    },

    crash(state: State, hit: Cell) {
      chain.scatter(state);
      mark.visible = true;
      const rim = RULES.grid / 2;
      mark.position.set(clamp(cellX(hit.x), -rim, rim), 0.5, clamp(cellZ(hit.y), -rim, rim));
      layout(state);
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      time += dt;
      ground.update(curr, dt);
      chain.render(prev, curr, alpha, dt);
      pickups.update(curr, dt);

      const { dodo } = garden;
      mood.cheer = Math.max(0, mood.cheer - dt);
      dodo.pose = curr.death ? 'hit' : mood.cheer > 0 ? 'cheer' : 'idle';
      dodo.pace = dodo.pose === 'cheer' ? 2.2 : 1.1;
      const look = Math.atan2(dodo.position.z - chain.head.z, chain.head.x - dodo.position.x);
      const off = Math.atan2(Math.sin(look - dodo.rotation.y), Math.cos(look - dodo.rotation.y));
      dodo.rotation.y += off * damp(3, dt);
      garden.update(dt);

      if (mark.visible && !reducedMotion()) mark.scale.setScalar(1 + Math.sin(time * 7) * 0.09);
      if (curr.shield <= 0 || curr.death || ctx.phase === 'paused') return;
      sparkIn -= dt;
      if (sparkIn > 0) return;
      sparkIn = 0.05;
      fx.burst(at.set(chain.head.x, 0.35, chain.head.z), {
        count: 1,
        color: ['#4DA3FF', '#D6EBFF'],
        speed: 1.2,
        life: 0.55,
        size: 0.16,
        spread: 0.3,
        glow: 0.8,
      });
    },
  };
}
