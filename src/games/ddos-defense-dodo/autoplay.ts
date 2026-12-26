import { type Command, canBuy, type Purchase, type State, type Upgrade } from './sim.ts';
import { byUrgency } from './targeting.ts';

const WISHES: Upgrade[] = ['firewall', 'shield', 'honeypot', 'limiter'];

/** What a sensible player buys next, or null to start the wave. Repairs come first, then whatever is weakest. */
export function nextPurchase(state: State): Purchase | null {
  if (state.health <= 60 && canBuy(state, 'heal')) return 'heal';
  const [wish] = WISHES.filter((what) => canBuy(state, what)).sort(
    (a, b) => state.levels[a] - state.levels[b],
  );
  return wish ?? null;
}

/** Plays behind the start menu: about three pops a second and a short stop at the shop. */
export function autoplay(state: State): Command[] {
  if (state.phase === 'shop') {
    if (state.tick % 40 !== 0) return [];
    const what = nextPurchase(state);
    return [what ? { type: 'buy', what } : { type: 'next' }];
  }
  if (state.tick % 20 !== 0) return [];
  const [bot] = byUrgency(state);
  // Lets bots come close, because the menu camera only sees the middle of the plate.
  return bot && Math.hypot(bot.x, bot.y) < 190 ? [{ type: 'pop', id: bot.id }] : [];
}
