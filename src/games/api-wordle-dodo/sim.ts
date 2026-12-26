import { createRng, pick } from '../../engine/rng.ts';
import { dailyWord } from './daily.ts';
import { WORDS } from './words.ts';

export const RULES = {
  guesses: 6,
  letters: 5,
  /** Steps between one block of a row starting to turn and the next. */
  stagger: 6,
  /** Steps until a turning block shows its result, and again until it lies still. */
  half: 12,
} as const;

/** Steps until the last block of a row lies still. */
const ROW_TURN = (RULES.letters - 1) * RULES.stagger + 2 * RULES.half;

export type Mode = 'daily' | 'free';
export type Mark = 'correct' | 'present' | 'absent';

export interface State {
  tick: number;
  mode: Mode;
  /** The day this round was dealt for, which is also the number of the daily puzzle. */
  day: number;
  target: string;
  hard: boolean;
  guesses: string[];
  /** One row of results per guess. */
  marks: Mark[][];
  typed: string;
  phase: 'typing' | 'turning' | 'won' | 'lost';
  /** Steps since the newest row began to turn. */
  turn: number;
}

export type Command =
  { type: 'letter'; letter: string } | { type: 'erase' } | { type: 'submit' } | { type: 'hard' };

export type WordleEvent =
  | { type: 'typed'; row: number; col: number; letter: string }
  | { type: 'erased'; row: number; col: number }
  | { type: 'rejected'; row: number; reason: 'short' | 'unknown' }
  | { type: 'rejected'; row: number; reason: 'hard'; message: string }
  | { type: 'submitted'; row: number }
  /** The round is decided. Sent before the row turns, so a result is saved even if the page closes meanwhile. */
  | { type: 'finished'; won: boolean }
  | { type: 'tile'; row: number; col: number; mark: Mark }
  /** The deciding row lies still. */
  | { type: 'ended'; won: boolean }
  | { type: 'hard'; on: boolean }
  | { type: 'hardLocked' };

export interface Round {
  mode: Mode;
  day: number;
  hard: boolean;
  seed: number;
  /** Word of the round before this one, which free play does not deal again. */
  last?: string;
  /** Set when this daily was already played. `guesses` is empty when they were never saved. */
  done?: { won: boolean; guesses: string[] };
}

export function createRound({ mode, day, hard, seed, last, done }: Round): State {
  const target =
    mode === 'daily'
      ? dailyWord(day)
      : pick(
          createRng(seed),
          WORDS.filter((word) => word !== last),
        );
  const guesses = done?.guesses ?? [];
  return {
    tick: 0,
    mode,
    day,
    target,
    hard,
    guesses,
    marks: guesses.map((guess) => judge(guess, target)),
    typed: done && guesses.length === 0 ? target : '',
    phase: done ? (done.won ? 'won' : 'lost') : 'typing',
    turn: ROW_TURN,
  };
}

/** Exact places first, then the letters left over, so a repeated letter is never marked more often than it occurs. */
export function judge(guess: string, target: string): Mark[] {
  const left: (string | null)[] = [...target];
  const marks: Mark[] = [...guess].map((letter, i) => {
    if (letter !== target[i]) return 'absent';
    left[i] = null;
    return 'correct';
  });
  [...guess].forEach((letter, i) => {
    if (marks[i] === 'correct') return;
    const at = left.indexOf(letter);
    if (at < 0) return;
    marks[i] = 'present';
    left[at] = null;
  });
  return marks;
}

const ordinal = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;

/** Hard mode: every hint shown so far has to be used again. Returns what is wrong with a guess, if anything. */
function hardModeIssue({ guesses, marks }: State, guess: string): string | null {
  const needed = new Map<string, number>();
  for (const [row, old] of guesses.entries()) {
    const found = new Map<string, number>();
    for (const [i, letter] of [...old].entries()) {
      const mark = marks[row]?.[i];
      if (mark === 'correct' && guess[i] !== letter) {
        return `Hard mode: ${ordinal(i + 1)} letter must be ${letter}.`;
      }
      if (mark !== 'absent') found.set(letter, (found.get(letter) ?? 0) + 1);
    }
    for (const [letter, count] of found) needed.set(letter, Math.max(count, needed.get(letter) ?? 0));
  }
  for (const [letter, count] of needed) {
    if (guess.split(letter).length - 1 < count) return `Hard mode: guess must contain ${letter}.`;
  }
  return null;
}

/** How many blocks of the newest row show their result. */
export const shownTiles = ({ turn }: State) =>
  Math.min(RULES.letters, Math.max(0, Math.floor((turn - RULES.half) / RULES.stagger) + 1));

const RANK: Record<Mark, number> = { absent: 1, present: 2, correct: 3 };

/** Best result seen for each letter so far, for the keyboard. */
export function letterMarks(state: State): Map<string, Mark> {
  const best = new Map<string, Mark>();
  state.guesses.forEach((guess, row) => {
    const shown = row === state.guesses.length - 1 ? shownTiles(state) : RULES.letters;
    for (let i = 0; i < shown; i++) {
      const letter = guess[i] ?? '';
      const mark = state.marks[row]?.[i] ?? 'absent';
      const known = best.get(letter);
      if (!known || RANK[mark] > RANK[known]) best.set(letter, mark);
    }
  });
  return best;
}

export type Tier = 'ace' | 'great' | 'ok';

/** How much of a party a win gets. */
export const tierOf = (guesses: number): Tier => (guesses <= 2 ? 'ace' : guesses <= 4 ? 'great' : 'ok');

const SQUARES: Record<Mark, string> = { correct: '\u{1F7E9}', present: '\u{1F7E8}', absent: '\u2B1B' };

export function shareText({ mode, day, phase, guesses, marks }: State): string {
  const puzzle = mode === 'daily' ? `#${day} ` : '';
  const tries = phase === 'won' ? guesses.length : 'X';
  const rows = marks.map((row) => row.map((mark) => SQUARES[mark]).join(''));
  return [`API Wordle Dodo ${puzzle}${tries}/${RULES.guesses}`, '', ...rows].join('\n');
}

export const isOver = ({ phase }: State) => phase === 'won' || phase === 'lost';

function submit(state: State): WordleEvent[] {
  const guess = state.typed;
  const row = state.guesses.length;
  if (guess.length < RULES.letters) return [{ type: 'rejected', row, reason: 'short' }];
  if (!WORDS.includes(guess)) return [{ type: 'rejected', row, reason: 'unknown' }];
  const message = state.hard ? hardModeIssue(state, guess) : null;
  if (message) return [{ type: 'rejected', row, reason: 'hard', message }];

  state.guesses.push(guess);
  state.marks.push(judge(guess, state.target));
  state.typed = '';
  state.phase = 'turning';
  state.turn = 0;
  const events: WordleEvent[] = [{ type: 'submitted', row }];
  const won = guess === state.target;
  if (won || state.guesses.length === RULES.guesses) events.push({ type: 'finished', won });
  return events;
}

function turnRow(state: State): WordleEvent[] {
  state.turn++;
  const events: WordleEvent[] = [];
  const row = state.guesses.length - 1;
  const col = (state.turn - RULES.half) / RULES.stagger;
  const mark = state.marks[row]?.[col];
  if (mark) events.push({ type: 'tile', row, col, mark });
  if (state.turn < ROW_TURN) return events;
  const won = state.guesses[row] === state.target;
  if (won || state.guesses.length === RULES.guesses) {
    state.phase = won ? 'won' : 'lost';
    events.push({ type: 'ended', won });
  } else {
    state.phase = 'typing';
  }
  return events;
}

function apply(state: State, command: Command): WordleEvent[] {
  if (command.type === 'hard') {
    if (state.guesses.length > 0) return [{ type: 'hardLocked' }];
    state.hard = !state.hard;
    return [{ type: 'hard', on: state.hard }];
  }
  if (state.phase !== 'typing') return [];
  const row = state.guesses.length;
  const length = state.typed.length;
  switch (command.type) {
    case 'letter':
      if (length === RULES.letters) return [];
      state.typed += command.letter;
      return [{ type: 'typed', row, col: length, letter: command.letter }];
    case 'erase':
      if (length === 0) return [];
      state.typed = state.typed.slice(0, -1);
      return [{ type: 'erased', row, col: length - 1 }];
    case 'submit':
      return submit(state);
  }
}

export function step(state: State, commands: Command[]): WordleEvent[] {
  state.tick++;
  const events = state.phase === 'turning' ? turnRow(state) : [];
  for (const command of commands) events.push(...apply(state, command));
  return events;
}
