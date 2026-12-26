import type { Slug } from '../manifest.ts';

/** Keys that older versions of a game wrote its best score to. */
const LEGACY_KEYS: Partial<Record<Slug, string[]>> = {
  'flappy-dodo': ['dodo_best_mrr'],
  'ddos-defense-dodo': ['dodo_highscore'],
  'payment-invaders-dodo': ['paymentInvadersHighScore'],
  'dodo-dash': ['dodo_dash_highscore'],
  'merchant-hero-dodo': ['dodoHighscore'],
  'fraud-whacker-dodo': ['dodo_fraud_whacker_highscore'],
  'revenue-2048-dodo': ['dodo_revenue_2048_highscore'],
  'token-match-dodo': ['dodo_token_match_highscore'],
  'dodo-pong': ['dodo_pong_highscore'],
  'firewall-breaker-dodo': ['dodo_firewall_breaker_highscore'],
  'ledger-blocks-dodo': ['dodo_ledger_blocks_highscore'],
};

const LAST_PLAYED = 'dodo_last_played';
const MUTED = 'dodo_audio_muted';

/** Storage can be blocked (private mode, embedded frames). Games must still run, so failures read as "nothing saved". */
export function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Nothing to do: the score just does not persist.
  }
}

export function readNumber(key: string): number {
  const value = Number.parseInt(read(key) ?? '', 10);
  return Number.isFinite(value) ? value : 0;
}

/** Writes only when `value` beats what is stored. Returns the stored best. */
export function writeBest(key: string, value: number): number {
  const best = readNumber(key);
  const next = Math.floor(value);
  if (next <= best) return best;
  write(key, String(next));
  return next;
}

export const highscoreKey = (slug: Slug) => `dodo_${slug}_highscore`;

/**
 * Best score for a game, copying any legacy value into the current key first. Safe to call from the hub.
 * The old key stays, so players keep their score if the site is ever rolled back.
 */
export function bestScore(slug: Slug): number {
  const legacy = LEGACY_KEYS[slug] ?? [];
  const key = highscoreKey(slug);
  for (const old of legacy) writeBest(key, readNumber(old));
  return readNumber(key);
}

export const saveBestScore = (slug: Slug, score: number) => writeBest(highscoreKey(slug), score);

export const lastPlayed = () => read(LAST_PLAYED);
export const setLastPlayed = (slug: Slug) => write(LAST_PLAYED, slug);

export const isMuted = () => read(MUTED) === '1';
export const saveMuted = (muted: boolean) => write(MUTED, muted ? '1' : '0');
