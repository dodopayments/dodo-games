import {
  chooseUpgrade,
  crashCourse,
  type Plan,
  plan,
} from '../../../src/games/merchant-hero-dodo/autoplay.ts';
import { RULES, type State } from '../../../src/games/merchant-hero-dodo/sim.ts';
import type { Pilot, Player } from '../player.ts';

/** Close enough to stop steering: the ship covers this much while a key press is on its way. */
const SLACK = 0.3;

/** The upgrade card to press, once the panel reacts. */
const upgradeCard = (player: Player<State>, state: State) =>
  player.page.locator(`#upgrade[data-ready] [data-offer="${chooseUpgrade(state)}"]`);

async function pickByKeyboard(player: Player<State>, state: State): Promise<void> {
  await player.releaseAll();
  const card = upgradeCard(player, state);
  if (!(await card.isVisible())) return;
  if (await card.evaluate((button) => button === document.activeElement)) await player.press('Enter');
  else await player.press('ArrowDown');
}

async function steer(player: Player<State>, { ship }: State, { x, y }: Plan): Promise<void> {
  await player.hold('ArrowUp', y - ship.y > SLACK);
  await player.hold('ArrowDown', ship.y - y > SLACK);
  await player.hold('ArrowRight', x - ship.x > SLACK * 1.5);
  await player.hold('ArrowLeft', ship.x - x > SLACK * 1.5);
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,

  play: (player, done) =>
    player.loop(done, async (state) => {
      if (state.phase === 'upgrade') return pickByKeyboard(player, state);
      const next = plan(state);
      await player.hold('Space', true);
      await steer(player, state, next);
      if (next.shield) await player.press('Shift');
    }),

  async touch(player, done) {
    let down = false;
    const lift = async () => {
      if (down) await player.touchEnd();
      down = false;
    };
    await player.loop(done, async (state) => {
      if (state.phase === 'upgrade') {
        await lift();
        const card = upgradeCard(player, state);
        if (await card.isVisible()) await card.tap();
        return;
      }
      const next = plan(state);
      if (!state.autoFire || next.shield) {
        await lift();
        await player.tapPad(state.autoFire ? 'ShiftLeft' : 'KeyF');
        return;
      }
      const near = await player.target(0);
      const far = await player.target(1);
      const { field } = state;
      const x = near.x + ((far.x - near.x) * next.x) / (field.w * RULES.shipReach);
      const y = near.y + ((far.y - near.y) * next.y) / field.h;
      await (down ? player.touchMove(x, y) : player.touchStart(x, y));
      down = true;
    });
    await lift();
  },

  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        if (state.phase === 'upgrade') return pickByKeyboard(player, state);
        if (state.autoFire) await player.press('f');
        await steer(player, state, crashCourse(state));
      },
    ),
};
