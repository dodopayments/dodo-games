import { WORDS } from './words.ts';

const DAY_MS = 86_400_000;

/** Numbers a calendar day as the player's own clock shows it. Saved streaks and shared results use this number. */
export const dayIndex = (now: Date) =>
  Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);

/** Scatters neighbouring days across the list. Frozen: any change here gives every player a different word. */
function hashDay(day: number): number {
  let h = (day ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function dailyWord(day: number): string {
  const word = WORDS[hashDay(day) % WORDS.length];
  if (!word) throw new Error(`No word for day ${day}`);
  return word;
}
