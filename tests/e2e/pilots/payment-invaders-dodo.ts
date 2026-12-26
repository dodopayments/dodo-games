import { autoplay } from '../../../src/games/payment-invaders-dodo/autoplay.ts';
import { FIELD, SHIP, type Shot, type State } from '../../../src/games/payment-invaders-dodo/sim.ts';
import type { Pilot, Player } from '../player.ts';

/** Close enough to stop steering: the ship covers this much while a key press is on its way. */
const SLACK = 9;

async function steer(player: Player<State>, state: State, target: number): Promise<void> {
  await player.hold('ArrowLeft', state.ship.x - target > SLACK);
  await player.hold('ArrowRight', target - state.ship.x > SLACK);
}

/** The shot that can be met soonest, for a pilot that wants to be hit. */
function nextHit(state: State): Shot | undefined {
  return state.shots
    .filter((shot) => shot.y < SHIP.y + SHIP.h / 2)
    .sort((a, b) => b.y - a.y)
    .find((shot) => {
      const steps = (SHIP.y + SHIP.h / 2 - shot.y) / shot.vy;
      return Math.abs(shot.x + shot.vx * steps - state.ship.x - SHIP.w / 2) < steps * 6 + SHIP.w / 2;
    });
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,
  overFields: ['wave', 'chargebacks', 'fraudsters', 'bugs', 'bosses'],

  play: (player, done) =>
    player.loop(done, async (state) => {
      const plan = autoplay(state);
      await player.hold('Space', plan.fire);
      await steer(player, state, plan.target ?? state.ship.x);
      if (plan.spread) await player.press('z');
      if (plan.shield) await player.press('x');
    }),

  /** One thumb steers and lets go now and then to press a button, because the test can only move one finger. */
  async touch(player, done) {
    const fire = await player.pad('Space');
    const left = await player.target(0);
    const right = await player.target(1);
    const perPixel = (right.x - left.x) / FIELD.w;
    const y = left.y - 120;
    let finger: { x: number; ship: number } | null = null;
    let firing = 0;
    const lift = async () => {
      if (finger || firing > 0) await player.touchEnd();
      finger = null;
      firing = 0;
    };
    await player.loop(done, async (state) => {
      const plan = autoplay(state);
      const target = plan.target ?? state.ship.x;
      if (plan.spread || plan.shield) {
        await lift();
        await player.tapPad(plan.shield ? 'KeyX' : 'KeyZ');
        return;
      }
      if (Math.abs(target - state.ship.x) <= SLACK * 2) {
        if (firing > 0) return;
        await lift();
        await player.touchStart(fire.x, fire.y);
        firing = 1;
        return;
      }
      if (!finger) {
        await lift();
        finger = { x: left.x + state.ship.x * perPixel + 20, ship: state.ship.x };
        await player.touchStart(finger.x, y);
      }
      await player.touchMove(finger.x + (target - finger.ship) * perPixel, y);
    });
    await lift();
  },

  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        const shot = nextHit(state);
        if (!shot) return steer(player, state, (FIELD.w - SHIP.w) / 2);
        const steps = (SHIP.y - shot.y) / shot.vy;
        await steer(player, state, shot.x + shot.vx * steps - SHIP.w / 2);
      },
    ),
};
