import { canFlip, type State } from '../../../src/games/token-match-dodo/sim.ts';
import type { Done, Pilot, Player } from '../player.ts';

/** Plays from memory, like a person: it only knows cards it has already seen turned over. */
function memoryPlay(player: Player<State>, done: Done<State>, turn: (card: number) => Promise<void>) {
  const seen = new Map<number, number>();
  return player.loop(done, async (state) => {
    state.cards.forEach((card, i) => {
      if (card.up || card.matched || state.peeking > 0) seen.set(i, card.token);
    });
    const open = state.cards.flatMap((_, i) => (canFlip(state, i) ? [i] : []));
    if (open.length === 0 || state.winIn > 0) return;
    const first = state.turned[0];
    const fresh = open.find((i) => !seen.has(i));
    const twinOf = (card: number) =>
      open.find((i) => i !== card && seen.has(i) && seen.get(i) === seen.get(card));
    const choice =
      first === undefined
        ? (open.find((i) => seen.has(i) && twinOf(i) !== undefined) ?? fresh ?? open[0])
        : (twinOf(first) ?? fresh ?? open[0]);
    if (choice !== undefined) await turn(choice);
  });
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,
  mode: 'Growth',
  overFields: ['difficulty', 'moves'],

  play: (player, done) =>
    memoryPlay(player, done, async (card) => {
      const { x, y } = await player.target(card);
      await player.page.mouse.click(x, y);
    }),

  touch: (player, done) =>
    memoryPlay(player, done, async (card) => {
      const { x, y } = await player.target(card);
      await player.tap(x, y);
    }),

  finish: (player) => pilot.play(player, () => false),
};
