import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/super-dodo/sim.ts';
import { pilot, Thumbs } from '../pilots/super-dodo.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

const UNLOCKED = 'dodo_super-dodo_unlocked';

async function open(page: Page): Promise<Player<State>> {
  await page.goto('/super-dodo/?seed=7&quality=medium');
  await expect(page.locator('#start .button--main')).toBeEnabled({ timeout: 30_000 });
  return new Player<State>(page);
}

async function start(page: Page): Promise<void> {
  await page.locator('#start .button--main').click();
  await expect.poll(() => page.evaluate(() => window.__dodo?.phase)).toBe('playing');
}

test('banks the first level, carries on, and offers the second level from then on', async ({
  context,
  page,
}) => {
  const seen = await watch(context, page);
  const player = await open(page);
  await expect(page.locator('#start .choice')).toHaveCount(0);
  await start(page);
  await pilot.play(player, (state) => state.phase === 'bank');
  const banked = (await player.look()).state;
  expect(banked).toMatchObject({ level: 0, settled: 1 });
  expect(await page.evaluate((key) => localStorage.getItem(key), UNLOCKED)).toBe('2');

  await player.loop(
    (state) => state.level === 1,
    () => {},
  );
  const { state } = await player.look();
  expect(state).toMatchObject({ phase: 'run', lives: banked.lives, checkpoint: false });
  expect(state.score).toBeGreaterThanOrEqual(banked.score);

  await page.reload();
  await expect(page.locator('#start .choice')).toHaveText([/Checkout Street/, /The Vault/]);
  expect(seen.errors).toEqual([]);
});

test('starts at the level that was picked, and says so', async ({ context, page }) => {
  await watch(context, page);
  await context.addInitScript((key) => localStorage.setItem(key, '3'), UNLOCKED);
  const player = await open(page);
  await expect(page.locator('#start .choice')).toHaveCount(3);
  await page.locator('#start .choice', { hasText: 'Settlement Heights' }).click();
  await start(page);
  expect((await player.look()).state).toMatchObject({ level: 2, score: 0, lives: 3 });
  const starts = await page.evaluate(() =>
    (window.dataLayer ?? [])
      .map((entry) => Array.from(entry as ArrayLike<unknown>))
      .filter((entry) => entry[1] === 'game_start')
      .map((entry) => entry[2]),
  );
  expect(starts).toEqual([{ game_name: 'Super Dodo', difficulty: 'settlement-heights' }]);
});

test('one thumb runs while the other jumps on a phone on its side', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  const player = await open(page);
  await start(page);
  await expect(page.locator('.pad')).toHaveCount(3);
  for (const pad of await page.locator('.pad').all()) await expect(pad).toBeInViewport({ ratio: 1 });

  const thumbs = new Thumbs(player);
  /** The dodo in the first frame in which this holds. */
  const when = async (done: (dodo: State['dodo']) => boolean) => {
    await player.loop(
      ({ dodo }) => done(dodo),
      () => {},
    );
    return (await player.look()).state.dodo;
  };
  await thumbs.hold('ArrowRight');
  await when(({ vx }) => vx > 6);
  await thumbs.hold('ArrowRight', 'Space');
  expect(await when(({ gliding }) => gliding)).toMatchObject({ grounded: false, facing: 1 });
  // Lifting one thumb must not lift the other.
  await thumbs.hold('ArrowRight');
  await expect(page.locator('.pad.is-down')).toHaveAttribute('data-code', 'ArrowRight');
  expect((await when(({ grounded }) => grounded)).vx).toBeGreaterThan(6);
  await thumbs.hold();
  await when(({ vx }) => vx === 0);
  await expect(page.locator('.pad.is-down')).toHaveCount(0);
  await context.close();
});
