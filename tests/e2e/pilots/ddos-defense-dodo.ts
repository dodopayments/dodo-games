import { nextPurchase } from '../../../src/games/ddos-defense-dodo/autoplay.ts';
import type { State } from '../../../src/games/ddos-defense-dodo/sim.ts';
import { byUrgency } from '../../../src/games/ddos-defense-dodo/targeting.ts';
import type { Done, Pilot, Player } from '../player.ts';

type Press = (x: number, y: number) => Promise<void>;

/** Presses one shop button, unhurried, once the panel accepts clicks. */
async function shopping(player: Player<State>, state: State, spend: boolean, press: Press): Promise<void> {
  if (spend && state.tick % 36 !== 0) return;
  const what = spend ? nextPurchase(state) : null;
  const spot = await player.page.evaluate(
    (selector) => {
      const button = document.querySelector<HTMLElement>(`#shop[data-ready] ${selector}:enabled`);
      if (!button) return null;
      button.scrollIntoView({ block: 'nearest' });
      const box = button.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    },
    what ? `[data-offer="${what}"]` : '.button--main',
  );
  if (spot) await press(spot.x, spot.y);
}

/** Bots further out than this are left to walk in, unless the streak is about to run out. */
const REACH = 300;

/** Where the bot that matters most is on screen right now, or null when there is nothing to pop yet. */
async function urgent(player: Player<State>, state: State): Promise<{ x: number; y: number } | null> {
  const reach = state.streakLeft < 1.6 ? Infinity : REACH;
  const id = byUrgency(state).find((bot) => Math.hypot(bot.x, bot.y) < reach)?.id;
  if (id === undefined) return null;
  return player.page.evaluate((wanted) => window.__dodo?.targets().find((t) => t.id === wanted) ?? null, id);
}

const click =
  (player: Player<State>): Press =>
  (x, y) =>
    player.page.mouse.click(x, y);

/** Sweeps the mouse from bot to bot like a hand would, and clicks when it is on one. */
function hunt(player: Player<State>, done: Done<State>): Promise<void> {
  const hand = { x: 640, y: 420 };
  let clicked = 0;
  return player.loop(done, async (state) => {
    if (state.phase === 'shop') return shopping(player, state, true, click(player));
    const goal = await urgent(player, state);
    if (!goal) return;
    hand.x += (goal.x - hand.x) * 0.4;
    hand.y += (goal.y - hand.y) * 0.4;
    await player.page.mouse.move(hand.x, hand.y);
    if (Math.hypot(goal.x - hand.x, goal.y - hand.y) > 9 || state.tick - clicked < 11) return;
    clicked = state.tick;
    await player.page.mouse.click(hand.x, hand.y);
  });
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,
  overFields: ['wave'],

  play: hunt,

  async touch(player, done) {
    let tapped = 0;
    await player.loop(done, async (state) => {
      const tap: Press = (x, y) => player.tap(x, y);
      if (state.phase === 'shop') return shopping(player, state, true, tap);
      if (state.tick - tapped < 11) return;
      const goal = await urgent(player, state);
      if (!goal) return;
      tapped = state.tick;
      await tap(goal.x, goal.y);
    });
  },

  finish: (player) =>
    player.loop(
      () => false,
      (state) => (state.phase === 'shop' ? shopping(player, state, false, click(player)) : undefined),
    ),
};
