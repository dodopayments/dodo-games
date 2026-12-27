import type { Key, State } from './sim.ts';

/** The next key somebody who knows the answer would press, or null while there is nothing to answer. */
export function nextKey(state: State): Key | null {
  if (state.phase !== 'ask') return null;
  const answer = state.question.answer.toFixed(state.question.decimals);
  if (state.typed === answer) return 'submit';
  if (!answer.startsWith(state.typed)) return 'clear';
  return answer[state.typed.length] as Key;
}
