import type { Result } from '../../engine/runtime.ts';
import { el, type MenuSpec } from '../../engine/shell.ts';
import { type State, tierOf } from './sim.ts';
import { type Stats, winRate } from './stats.ts';
import { definitionOf } from './words.ts';

export const puzzleName = ({ mode, day }: State) => (mode === 'daily' ? `Daily #${day}` : 'Free play');

/** `replayed` is a daily that was already finished when it was opened. */
export function resultMenu(state: State, replayed: boolean): Omit<Result['menu'], 'actions'> {
  const won = state.phase === 'won';
  const tries = state.guesses.length;
  const definition = definitionOf(state.target);
  const term = `${state.mode === 'daily' ? "Today's term" : 'The term'}: ${definition.charAt(0).toLowerCase()}${definition.slice(1)}`;
  if (replayed) {
    return {
      eyebrow: 'Come back tomorrow',
      title: won ? 'Daily solved!' : 'Daily done',
      score: state.target,
      body: `You already played today's daily. Try free play for more.\n${term}`,
    };
  }
  if (won) {
    return {
      eyebrow: tierOf(tries) === 'ace' ? 'Flawless' : 'Settled',
      title: 'Payment API solved!',
      score: state.target,
      body: `You cracked it in ${tries} ${tries === 1 ? 'try' : 'tries'}.\n${term}`,
    };
  }
  return {
    eyebrow: 'Batch failed',
    title: 'Request failed!',
    score: state.target,
    body: `Out of tries. Better luck next batch.\n${term}`,
  };
}

export const statsMenu = (state: State, stats: Stats): MenuSpec => ({
  id: 'stats',
  eyebrow: puzzleName(state),
  title: 'Statistics',
  body: 'Raised lime blocks are in the right place, amber ones belong elsewhere, sunken grey ones are not in the word.',
  facts: [
    { label: 'Games', value: String(stats.games) },
    { label: 'Won', value: `${winRate(stats)}%` },
    { label: 'Streak', value: String(stats.currentStreak) },
    { label: 'Max', value: String(stats.maxStreak) },
  ],
});

/** Wins by number of guesses, as bars. `latest` marks the round just won, counted from 0. */
export function winsChart(wins: readonly number[], latest: number): HTMLElement {
  const most = Math.max(1, ...wins);
  return el(
    'ol',
    { class: 'wins', 'aria-label': 'Wins by number of guesses' },
    ...wins.map((count, i) => {
      const bar = el('span', {}, String(count));
      bar.style.setProperty('--share', String(count / most));
      return el('li', { class: i === latest ? 'is-latest' : undefined }, String(i + 1), bar);
    }),
  );
}
