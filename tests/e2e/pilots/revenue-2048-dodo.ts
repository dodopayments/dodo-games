import { autoplay, giveUp } from '../../../src/games/revenue-2048-dodo/autoplay.ts';
import type { Direction, State } from '../../../src/games/revenue-2048-dodo/sim.ts';
import type { Done, Pilot, Player } from '../player.ts';

const KEYS: Record<Direction, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
};
/** Steps between moves, about three and a half a second. Quick hands repeat an easy direction sooner. */
const PACE = { turn: 19, repeat: 14 };

/** Goes on after the $1B panel, once it accepts clicks. */
async function keepGoing(player: Player<State>, touch: boolean): Promise<void> {
  const button = player.page.locator('#win[data-ready] .button--main');
  if ((await button.count()) === 0) return;
  await (touch ? button.tap() : button.click());
}

function think(
  player: Player<State>,
  done: Done<State>,
  touch: boolean,
  act: (direction: Direction) => Promise<void>,
): Promise<void> {
  let movedAt = -PACE.turn;
  let last: Direction | null = null;
  return player.loop(done, async (state) => {
    if (state.phase === 'won') return keepGoing(player, touch);
    const direction = autoplay(state.tiles);
    if (state.tick - movedAt < (direction === last ? PACE.repeat : PACE.turn)) return;
    movedAt = state.tick;
    last = direction;
    await act(direction);
  });
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,

  play: (player, done) => think(player, done, false, (direction) => player.press(KEYS[direction])),
  touch: (player, done) => think(player, done, true, (direction) => player.swipe(direction)),

  /** Fills the board with tiles that do not match. */
  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        if (state.phase === 'won') return keepGoing(player, false);
        if (state.gap <= 1) await player.press(KEYS[giveUp(state.tiles)]);
      },
    ),
};
