import type { CDPSession } from '@playwright/test';
import { crash, createAutoplay } from '../../../src/games/super-dodo/autoplay.ts';
import type { Controls, State } from '../../../src/games/super-dodo/sim.ts';
import type { Pilot, Player } from '../player.ts';

/** Steps between reading the state and the keys that answer it taking effect. */
const LAG = 3;

/** Several fingers on the buttons at once, one for each code. */
export class Thumbs {
  private readonly player: Player<State>;
  private cdp: CDPSession | null = null;
  private down: string[] = [];

  constructor(player: Player<State>) {
    this.player = player;
  }

  async hold(...codes: string[]): Promise<void> {
    const lifted = this.down.filter((code) => !codes.includes(code));
    const more = codes.some((code) => !this.down.includes(code));
    this.down = codes;
    // Lifts the fingers it lists and leaves the others down. A start lists every finger that is down.
    if (lifted.length > 0) await this.send('touchEnd', lifted);
    if (more) await this.send('touchStart', codes);
  }

  private async send(type: 'touchStart' | 'touchEnd', codes: string[]): Promise<void> {
    const { page } = this.player;
    this.cdp ??= await page.context().newCDPSession(page);
    const touchPoints = await Promise.all(
      codes.map(async (code) => ({ ...(await this.player.pad(code)), id: code === 'Space' ? 1 : 0 })),
    );
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }
}

async function press(player: Player<State>, { x, jumps, held }: Controls): Promise<void> {
  await player.hold('ArrowLeft', x < 0);
  await player.hold('ArrowRight', x > 0);
  if (jumps > 0) await player.hold('Space', false);
  await player.hold('Space', held);
}

export const pilot: Pilot<State> = {
  mode: 'checkout-street',
  score: (state) => state.score,
  scored: (state) => state.coins > 0,
  overFields: ['level', 'coins', 'receipts', 'won'],

  play(player, done) {
    const plan = createAutoplay(LAG);
    return player.loop(done, (state) => press(player, plan(state)));
  },

  async touch(player, done) {
    const plan = createAutoplay(LAG);
    const thumbs = new Thumbs(player);
    await player.loop(done, async (state) => {
      const { x, jumps, held } = plan(state);
      const way = x === 0 ? [] : [x < 0 ? 'ArrowLeft' : 'ArrowRight'];
      if (jumps > 0) await thumbs.hold(...way);
      await thumbs.hold(...way, ...(held ? ['Space'] : []));
    });
    await thumbs.hold();
  },

  finish: (player) =>
    player.loop(
      () => false,
      (state) => press(player, crash(state)),
    ),
};
