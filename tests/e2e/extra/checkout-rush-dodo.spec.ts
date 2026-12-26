import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/checkout-rush-dodo/sim.ts';
import { pilot } from '../pilots/checkout-rush-dodo.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

async function open(page: Page): Promise<Player<State>> {
  await page.goto('/checkout-rush-dodo/?seed=7&quality=medium');
  await expect(page.locator('#start .button--main')).toBeEnabled({ timeout: 30_000 });
  return new Player<State>(page);
}

const sent = (page: Page, name: string) =>
  page.evaluate(
    (wanted) =>
      (window.dataLayer ?? [])
        .map((entry) => Array.from(entry as ArrayLike<unknown>))
        .filter((entry) => entry[1] === wanted)
        .map((entry) => entry[2] as Record<string, unknown>),
    name,
  );

test('unlocks the UPI button after 30 seconds and keeps the best combo', async ({ context, page }) => {
  test.setTimeout(120_000);
  await watch(context, page);
  const player = await open(page);
  await page.locator('#start .button--main').click();
  const upi = page.locator('[data-code="KeyF"]');
  await expect(page.locator('[data-code="KeyD"]')).toBeVisible();
  await expect(upi).toBeHidden();

  await pilot.play(player, (state) => state.upi);
  await expect(upi).toBeVisible();
  await pilot.play(player, (state) => state.queue[0]?.pays === 'upi');
  const before = (await player.look()).state;
  expect(before.queue[0]?.pays).toBe('upi');
  await player.press('4');
  await expect.poll(async () => (await player.look()).state.served).toBeGreaterThan(before.served);

  const powerUps = await sent(page, 'power_up_used');
  expect(powerUps).toContainEqual({ game_name: 'Checkout Rush', power_up: 'UPI Unlocked' });
  expect(powerUps).toContainEqual({ game_name: 'Checkout Rush', power_up: 'Instant Settlement' });

  await pilot.finish(player);
  await expect(page.locator('#over')).toBeVisible({ timeout: 15_000 });
  const { state } = await player.look();
  expect(state.bestCombo).toBeGreaterThanOrEqual(10);
  expect(await page.evaluate(() => localStorage.getItem('dodo_checkout-rush-dodo_bestcombo'))).toBe(
    String(state.bestCombo),
  );
  expect(await sent(page, 'game_over')).toEqual([
    {
      game_name: 'Checkout Rush',
      score: state.score,
      customersProcessed: state.served,
      maxStreak: state.bestCombo,
    },
  ]);
});

test('a payment button lets go after a quick tap', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  const player = await open(page);
  await page.locator('#start .button--main').tap();
  await expect.poll(async () => (await player.look()).phase).toBe('playing');
  const front = (await player.look()).state.queue[0]?.pays;
  await player.tapPad(front === 'card' ? 'KeyA' : front === 'crypto' ? 'KeyS' : 'KeyD');
  await expect.poll(async () => (await player.look()).state.served).toBe(1);
  await expect(page.locator('.pad.is-down')).toHaveCount(0);
  await context.close();
});
