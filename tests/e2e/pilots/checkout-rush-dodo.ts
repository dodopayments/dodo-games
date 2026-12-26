import { createPlayer } from '../../../src/games/checkout-rush-dodo/autoplay.ts';
import type { Payment, State } from '../../../src/games/checkout-rush-dodo/sim.ts';
import type { Done, Pilot, Player } from '../player.ts';

const KEYS: Record<Payment, string> = { card: 'a', crypto: 's', qr: 'd', upi: 'f' };
const PADS: Record<Payment, string> = { card: 'KeyA', crypto: 'KeyS', qr: 'KeyD', upi: 'KeyF' };

function serve(player: Player<State>, done: Done<State>, press: (pays: Payment) => Promise<void>) {
  const decide = createPlayer();
  return player.loop(done, async (state) => {
    const pays = decide(state);
    if (pays) await press(pays);
  });
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.served > 0,
  overFields: ['customersProcessed', 'maxStreak'],

  play: (player, done) => serve(player, done, (pays) => player.press(KEYS[pays])),
  touch: (player, done) => serve(player, done, (pays) => player.tapPad(PADS[pays])),

  /** Three wrong answers send a customer away, and three lost customers close the shop. */
  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        const front = state.queue[0];
        if (front) await player.press(front.pays === 'card' ? 's' : 'a');
      },
    ),
};
