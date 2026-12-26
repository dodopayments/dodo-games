import { type Mode, RULES } from './sim.ts';
import { WORDS } from './words.ts';

/** Shared with the old site. Its shape, field order included, is a contract. */
export const STATS_KEY = 'dodo_wordle_stats';
/** The guesses of the last finished daily, which the old site did not keep. */
export const DAILY_KEY = 'dodo_api-wordle-dodo_daily';

export interface Stats {
  games: number;
  wins: number;
  currentStreak: number;
  maxStreak: number;
  /** Wins by number of guesses, one entry for each of 1 to 6. */
  guessDist: number[];
  lastDailyDay: number | null;
  lastDailyWon: boolean;
}

function parse(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? 'null');
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function whole(value: unknown): number | null {
  const number = Number.parseInt(String(value), 10);
  return Number.isNaN(number) ? null : number;
}

/** Reads anything a version of the game may have saved. What is missing or broken starts from zero. */
export function parseStats(raw: string | null): Stats {
  const saved = parse(raw);
  const field = isRecord(saved) ? saved : {};
  const dist = field.guessDist;
  return {
    games: whole(field.games) ?? 0,
    wins: whole(field.wins) ?? 0,
    currentStreak: whole(field.currentStreak) ?? 0,
    // The oldest version saved nothing but this number.
    maxStreak: (typeof saved === 'number' ? saved : whole(field.maxStreak)) ?? 0,
    guessDist:
      Array.isArray(dist) && dist.length === RULES.guesses
        ? dist.map((count) => whole(count) ?? 0)
        : Array.from({ length: RULES.guesses }, () => 0),
    lastDailyDay: whole(field.lastDailyDay),
    lastDailyWon: Boolean(field.lastDailyWon),
  };
}

/** A missed day ends the streak, which shows as soon as the next daily is opened. */
export function expireStreak(stats: Stats, day: number): Stats {
  const missed = stats.lastDailyDay !== null && day - stats.lastDailyDay > 1;
  return missed ? { ...stats, currentStreak: 0 } : stats;
}

export interface Outcome {
  mode: Mode;
  day: number;
  won: boolean;
  guesses: number;
}

export function recordRound(stats: Stats, { mode, day, won, guesses }: Outcome): Stats {
  const streak = won ? stats.currentStreak + 1 : 0;
  return {
    games: stats.games + 1,
    wins: stats.wins + Number(won),
    currentStreak: streak,
    maxStreak: Math.max(stats.maxStreak, streak),
    guessDist: stats.guessDist.map((count, i) => count + Number(won && i === guesses - 1)),
    lastDailyDay: mode === 'daily' ? day : stats.lastDailyDay,
    lastDailyWon: mode === 'daily' ? won : stats.lastDailyWon,
  };
}

/** Percent of rounds won. */
export const winRate = ({ games, wins }: Stats) => (games > 0 ? Math.round((wins / games) * 100) : 0);

export const dailyRecord = (day: number, guesses: string[]) => JSON.stringify({ day, guesses });

/** Guesses saved for a day. Empty when there are none, or when they cannot be what was played. */
export function parseDaily(raw: string | null, day: number): string[] {
  const saved = parse(raw);
  if (!isRecord(saved) || saved.day !== day || !Array.isArray(saved.guesses)) return [];
  const guesses = saved.guesses.filter((guess): guess is string => WORDS.includes(guess));
  return guesses.length === saved.guesses.length && guesses.length <= RULES.guesses ? guesses : [];
}
