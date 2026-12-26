import { describe, expect, it } from 'vitest';
import { STEP } from '../../engine/loop.ts';
import { type Command, createState, formatTime, SIZES, type Size, type State, step } from './sim.ts';

const flip = (card: number): Command => ({ type: 'flip', card });
const twin = (state: State, card: number) =>
  state.cards.findIndex((c, i) => i !== card && c.token === state.cards[card]?.token);
const stranger = (state: State, card: number) =>
  state.cards.findIndex((c) => !c.matched && c.token !== state.cards[card]?.token);
const covered = (state: State) => state.cards.findIndex((c) => !c.matched && !c.up);

function wait(state: State, seconds: number) {
  const events = [];
  for (let t = 0; t < seconds; t += STEP) events.push(...step(state, []));
  return events;
}

function matchPair(state: State) {
  const card = covered(state);
  return step(state, [flip(card), flip(twin(state, card))]);
}

function clear(state: State) {
  while (state.pairs < SIZES[state.size].pairs) matchPair(state);
  return wait(state, 1);
}

describe('Token Match rules', () => {
  it.each(Object.keys(SIZES) as Size[])('deals every token exactly twice on %s', (size) => {
    const { cards } = createState(3, size);
    const { cols, rows, pairs } = SIZES[size];
    expect(cards).toHaveLength(cols * rows);
    for (let token = 0; token < pairs; token++) {
      expect(cards.filter((card) => card.token === token)).toHaveLength(2);
    }
  });

  it('multiplies matches by the combo, up to eight', () => {
    const state = createState(1, 'enterprise');
    const points = [];
    for (let i = 0; i < 10; i++) points.push(matchPair(state).find((e) => e.type === 'match')?.points);
    expect(points).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 800, 800]);
    expect(state.bestCombo).toBe(10);
  });

  it('covers a wrong pair after a pause, resets the combo and ignores taps meanwhile', () => {
    const state = createState(1, 'growth');
    matchPair(state);
    const card = covered(state);
    const other = stranger(state, card);
    const events = step(state, [flip(card), flip(other)]);
    expect(events.at(-1)?.type).toBe('mismatch');
    expect(state.combo).toBe(0);
    expect(step(state, [flip(covered(state))])).toEqual([]);
    wait(state, 0.7);
    expect(state.cards[card]?.up).toBe(true);
    wait(state, 0.1);
    expect(state.cards[card]?.up).toBe(false);
    expect(state.moves).toBe(2);
  });

  it('ignores the same card twice', () => {
    const state = createState(1, 'growth');
    step(state, [flip(4), flip(4)]);
    expect(state.moves).toBe(0);
    expect(state.turned).toEqual([4]);
  });

  it('allows one peek, which costs 200 but never goes below zero', () => {
    const state = createState(1, 'growth');
    step(state, [{ type: 'peek' }]);
    expect(state.score).toBe(0);
    expect(step(state, [flip(0)])).toEqual([]);
    wait(state, 1);
    matchPair(state);
    matchPair(state);
    expect(step(state, [{ type: 'peek' }])).toEqual([]);
    expect(state.score).toBe(300);

    const later = createState(1, 'growth');
    matchPair(later);
    matchPair(later);
    step(later, [{ type: 'peek' }]);
    expect(later.score).toBe(100);
  });

  it('adds the time bonus once, shortly after the last pair', () => {
    const quick = createState(1, 'starter');
    const events = clear(quick);
    expect(events).toEqual([{ type: 'won', bonus: 6 * 45 }]);
    expect(quick.score).toBe(100 + 200 + 300 + 400 + 500 + 600 + 270);

    const slow = createState(1, 'starter');
    wait(slow, 20);
    expect(clear(slow)).toEqual([{ type: 'won', bonus: 6 * 45 - 20 * 3 }]);

    const late = createState(1, 'starter');
    late.seconds = 500;
    expect(clear(late)).toEqual([{ type: 'won', bonus: 0 }]);
  });

  it('gives the same deck for the same seed', () => {
    expect(createState(9, 'growth')).toEqual(createState(9, 'growth'));
    expect(createState(9, 'growth').cards).not.toEqual(createState(10, 'growth').cards);
  });

  it('formats the clock', () => {
    expect([0, 59.9, 61, 600].map(formatTime)).toEqual(['00:00', '00:59', '01:01', '10:00']);
  });
});
