import type { CDPSession, Page } from '@playwright/test';

export interface Snapshot<S> {
  phase: 'menu' | 'playing' | 'paused' | 'over';
  state: S;
  /** Distinct sounds played so far. */
  sounds: number;
  particles: number;
}

/** Decides from a snapshot whether to stop playing. */
export type Done<S> = (state: S, seen: Snapshot<S>) => boolean;

/** What each game supplies so the shared specs can play it for real. */
export interface Pilot<S> {
  score(state: S): number;
  /** The player has scored by doing something, not just by staying alive. */
  scored(state: S): boolean;
  /** Plays competently with keyboard or mouse until `done` is true or the run ends. */
  play(player: Player<S>, done: Done<S>): Promise<void>;
  /** The same with touch events only. */
  touch(player: Player<S>, done: Done<S>): Promise<void>;
  /** Takes the current run to its end as fast as the rules allow. */
  finish(player: Player<S>): Promise<void>;
  /** The game has no start menu and opens straight into play. */
  opensPlaying?: boolean;
  /** The game has no clock, so there is nothing to pause. */
  untimed?: boolean;
  /** `difficulty` value the first `game_start` event must carry. */
  mode?: string;
  /** Names of the extra fields the `game_over` event must carry. */
  overFields?: string[];
  /** The kept best is not the reported score. Returns the expected best for a finished run. */
  best?(state: S): number;
}

/** Drives a page with real input and reads the game's read-only state. */
export class Player<S> {
  readonly page: Page;
  private readonly held = new Set<string>();
  private cdp: CDPSession | null = null;

  constructor(page: Page) {
    this.page = page;
  }

  /** State right after the next drawn frame. */
  look(): Promise<Snapshot<S>> {
    return this.page.evaluate(
      () =>
        new Promise<Snapshot<never>>((resolve) => {
          requestAnimationFrame(() => {
            const game = window.__dodo;
            if (!game) throw new Error('The game is not running');
            resolve({
              phase: game.phase,
              state: game.state() as never,
              sounds: Object.keys(game.cues).length,
              particles: game.particles,
            });
          });
        }),
    );
  }

  /** Calls `act` once per frame until `done` is true or the run ends. */
  async loop(done: Done<S>, act: (state: S) => Promise<void> | void): Promise<void> {
    for (;;) {
      const seen = await this.look();
      if (seen.phase !== 'playing' || done(seen.state, seen)) break;
      await act(seen.state);
    }
    await this.releaseAll();
  }

  press(key: string): Promise<void> {
    return this.page.keyboard.press(key);
  }

  /** Holds a key down or lets it go. Repeating the same call does nothing. */
  async hold(key: string, down: boolean): Promise<void> {
    if (this.held.has(key) === down) return;
    if (down) {
      this.held.add(key);
      await this.page.keyboard.down(key);
    } else {
      this.held.delete(key);
      await this.page.keyboard.up(key);
    }
  }

  async releaseAll(): Promise<void> {
    for (const key of [...this.held]) await this.hold(key, false);
  }

  private async touchEvent(
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: { x: number; y: number }[],
  ) {
    this.cdp ??= await this.page.context().newCDPSession(this.page);
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  }

  touchStart = (x: number, y: number) => this.touchEvent('touchStart', [{ x, y }]);
  touchMove = (x: number, y: number) => this.touchEvent('touchMove', [{ x, y }]);
  touchEnd = () => this.touchEvent('touchEnd', []);

  async tap(x: number, y: number): Promise<void> {
    await this.touchStart(x, y);
    await this.touchEnd();
  }

  async swipe(direction: 'left' | 'right' | 'up' | 'down', from?: { x: number; y: number }): Promise<void> {
    const size = this.page.viewportSize() ?? { width: 390, height: 844 };
    const { x, y } = from ?? { x: size.width / 2, y: size.height / 2 };
    const dx = direction === 'left' ? -70 : direction === 'right' ? 70 : 0;
    const dy = direction === 'up' ? -70 : direction === 'down' ? 70 : 0;
    await this.touchStart(x, y);
    await this.touchMove(x + dx, y + dy);
    await this.touchEnd();
  }

  /** Screen position of something the game lets the player point at. */
  async target(id: number): Promise<{ x: number; y: number }> {
    const found = await this.page.evaluate(
      (wanted) => window.__dodo?.targets().find((t) => t.id === wanted),
      id,
    );
    if (!found) throw new Error(`Nothing on screen with id ${id}`);
    return found;
  }

  /** Centre of an on-screen control, by its key code. */
  async pad(code: string): Promise<{ x: number; y: number }> {
    const box = await this.page.locator(`[data-code="${code}"]`).boundingBox();
    if (!box) throw new Error(`No on-screen control for ${code}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async tapPad(code: string): Promise<void> {
    const { x, y } = await this.pad(code);
    await this.tap(x, y);
  }
}
