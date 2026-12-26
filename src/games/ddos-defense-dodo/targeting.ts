import { BOTS, type Bot, contactAt, honeypotOf, RULES, type State, speedFactor } from './sim.ts';

/** Seconds until a bot reaches the core. Bots the honeypot has caught never will. */
function arrivesIn(state: State, bot: Bot): number {
  const pot = honeypotOf(state);
  if (pot && Math.hypot(pot.x - bot.x, pot.y - bot.y) < pot.reach) return Infinity;
  const pace = RULES.speed * BOTS[bot.kind].speed * speedFactor(state.levels.limiter);
  return (Math.hypot(bot.x, bot.y) - contactAt(bot.kind)) / pace;
}

/** Bots in the order they need dealing with. A bot that takes several hits has to be started on earlier. */
export function byUrgency(state: State): Bot[] {
  return state.bots
    .map((bot) => ({ bot, due: arrivesIn(state, bot) - bot.hp * 0.25 }))
    .sort((a, b) => a.due - b.due || a.bot.id - b.bot.id)
    .map(({ bot }) => bot);
}

/** The closest bot in the direction of an arrow key, seen from `from`. Null when there is none that way. */
export function neighbour(state: State, from: Bot, dx: number, dy: number): Bot | null {
  let best: Bot | null = null;
  let lowest = Infinity;
  for (const bot of state.bots) {
    if (bot.id === from.id) continue;
    const x = bot.x - from.x;
    const y = bot.y - from.y;
    const ahead = x * dx + y * dy;
    const aside = Math.abs(x * dy) + Math.abs(y * dx);
    if (ahead <= 0 || aside > ahead * 2) continue;
    const cost = ahead + aside * 1.5;
    if (cost >= lowest) continue;
    lowest = cost;
    best = bot;
  }
  return best;
}
