import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bestScore, highscoreKey, saveBestScore } from './storage.ts';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

describe('bestScore', () => {
  it('copies a legacy value into the current key and leaves the old one for a rollback', () => {
    store.set('dodo_best_mrr', '42');
    expect(bestScore('flappy-dodo')).toBe(42);
    expect(store.get(highscoreKey('flappy-dodo'))).toBe('42');
    expect(store.get('dodo_best_mrr')).toBe('42');
  });

  it('keeps the higher of the legacy and current values', () => {
    store.set('dodo_dash_highscore', '100');
    store.set(highscoreKey('dodo-dash'), '900');
    expect(bestScore('dodo-dash')).toBe(900);
  });

  it('treats unreadable values as no score', () => {
    store.set(highscoreKey('dodo-pong'), 'not a number');
    expect(bestScore('dodo-pong')).toBe(0);
  });
});

describe('saveBestScore', () => {
  it('never lowers a stored best', () => {
    saveBestScore('snake-game-dodo', 500);
    expect(saveBestScore('snake-game-dodo', 200)).toBe(500);
    expect(store.get(highscoreKey('snake-game-dodo'))).toBe('500');
  });

  it('survives storage being blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(saveBestScore('dodo-dash', 10)).toBe(10);
  });
});
