import { describe, expect, it } from 'vitest';
import { Codes } from './secrets.ts';

const CODE = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'b', 'a'];
const enter = (codes: Codes, moves: string[]) => moves.map((move) => codes.move(move));

describe('Codes', () => {
  it('accepts the ten moves in order, after any other moves', () => {
    expect(enter(new Codes(), ['left', 'up', ...CODE]).at(-1)).toBe(true);
  });

  it('refuses a code with a wrong move in it, and needs the whole code again after a success', () => {
    const codes = new Codes();
    expect(enter(codes, [...CODE.slice(0, 5), 'up', ...CODE.slice(5)])).not.toContain(true);
    expect(enter(codes, CODE).at(-1)).toBe(true);
    expect(codes.move('a')).toBe(false);
  });

  it('spots a word in any case inside other typing', () => {
    const codes = new Codes();
    expect([...'xxCoIn'].map((key) => codes.letter(key)).at(-1)).toBe('coin');
    expect([...'coi'].map((key) => codes.letter(key))).toEqual([null, null, null]);
  });
});
