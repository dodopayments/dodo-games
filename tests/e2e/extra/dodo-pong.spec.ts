import { expect, type Page, test } from '@playwright/test';
import { COURT_W, PADDLE_W, type State } from '../../../src/games/dodo-pong/sim.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

const CENTRED = (COURT_W - PADDLE_W) / 2;

async function open(page: Page): Promise<Player<State>> {
  await page.goto('/dodo-pong/?seed=7&quality=medium');
  await expect(page.locator('#start .button--main')).toBeEnabled({ timeout: 30_000 });
  return new Player<State>(page);
}

async function start(page: Page): Promise<void> {
  await page.locator('#start .button--main').click();
  await expect.poll(() => page.evaluate(() => window.__dodo?.phase)).toBe('playing');
}

/** Both ends of the paddle's line on screen, once the camera has glided from the menu into place. */
async function line(player: Player<State>) {
  let before = await player.target(1);
  for (;;) {
    await player.look();
    const right = await player.target(1);
    if (Math.hypot(right.x - before.x, right.y - before.y) < 0.01) {
      return { left: await player.target(0), right };
    }
    before = right;
  }
}

const paddle = async (player: Player<State>) => (await player.look()).state.player.x;

/** Lets the rules run for a number of steps, long enough for unwanted steering to show. */
async function letRun(player: Player<State>, steps: number): Promise<void> {
  const from = (await player.look()).state.tick;
  await player.loop(
    (state) => state.tick >= from + steps,
    () => {},
  );
}

test('plays against the chosen processor and reports it', async ({ context, page }) => {
  await watch(context, page);
  const player = await open(page);
  await page.locator('#start .choice', { hasText: 'Enterprise' }).click();
  await start(page);
  expect((await player.look()).state.level).toBe('enterprise');
  const starts = await page.evaluate(() =>
    (window.dataLayer ?? [])
      .map((entry) => Array.from(entry as ArrayLike<unknown>))
      .filter((entry) => entry[1] === 'game_start')
      .map((entry) => entry[2]),
  );
  expect(starts).toEqual([{ game_name: 'Dodo Pong', difficulty: 'Enterprise' }]);
});

test('a mouse steers without pressing, and gives way to the keys while it rests', async ({
  context,
  page,
}) => {
  await watch(context, page);
  const player = await open(page);
  await start(page);
  const { left, right } = await line(player);
  await page.mouse.move(left.x, left.y);
  await expect.poll(() => paddle(player)).toBeLessThan(0.01);

  await player.hold('ArrowRight', true);
  await expect.poll(() => paddle(player)).toBeCloseTo(COURT_W - PADDLE_W, 6);
  await player.hold('ArrowRight', false);
  await letRun(player, 30);
  expect(await paddle(player)).toBeCloseTo(COURT_W - PADDLE_W, 6);

  await page.mouse.move((left.x + right.x) / 2, left.y);
  await expect.poll(() => paddle(player)).toBeCloseTo(CENTRED, 2);
});

test("a finger steers only from the merchant's part of the table", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  const player = await open(page);
  await start(page);
  const { x, y } = (await line(player)).left;
  await player.touchStart(x, y / 2);
  await letRun(player, 30);
  expect(await paddle(player)).toBeCloseTo(CENTRED, 6);
  await player.touchMove(x, y);
  await expect.poll(() => paddle(player)).toBeLessThan(0.01);
  await player.touchEnd();
  await context.close();
});
