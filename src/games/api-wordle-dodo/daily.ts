import { WORDS } from './words.ts';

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
