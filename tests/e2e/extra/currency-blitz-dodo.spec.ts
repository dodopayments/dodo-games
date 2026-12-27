import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/currency-blitz-dodo/sim.ts';
import { pilot } from '../pilots/currency-blitz-dodo.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

async function open(page: Page, seed: number): Promise<Player<State>> {
  await page.goto(`/currency-blitz-dodo/?seed=${seed}&quality=medium`);
  await expect(page.locator('#start .button--main')).toBeEnabled({ timeout: 30_000 });
  return new Player<State>(page);
}

const phase = (page: Page) => page.evaluate(() => window.__dodo?.phase);

test('the mode can be chosen and started with the keyboard alone', async ({ context, page }) => {
  await watch(context, page);
  const player = await open(page, 7);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Medium' })).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect.poll(() => phase(page)).toBe('playing');
  expect((await player.look()).state).toMatchObject({ mode: 'medium', typed: '' });
});

test('the daily challenge asks everyone the same, does not leak it, and keeps the day best', async ({
  context,
  page,
}) => {
  await watch(context, page);
  const asked: State['question'][] = [];
  for (const seed of [1, 2]) {
    const player = await open(page, seed);
    await page.locator('#start .choice', { hasText: 'Daily' }).click();
    const demo = (await player.look()).state;
    await page.locator('#start .button--main').click();
    await expect.poll(() => phase(page)).toBe('playing');
    const { state } = await player.look();
    expect(state).toMatchObject({ mode: 'daily', number: 1 });
    expect(demo.rng).not.toEqual(state.rng);
    asked.push(state.question);
    if (seed === 1) await pilot.play(player, (now) => now.correct >= 2);
    await pilot.finish(player);
    await expect(page.locator('#over')).toBeVisible();
  }
  expect(asked[0]).toEqual(asked[1]);
  // The second run scored nothing, so the day's best is still the first one's.
  const best = await page.evaluate(() => localStorage.getItem('dodo_currency-blitz-dodo_daily_best'));
  expect(Number(best)).toBeGreaterThan(0);
  await expect(page.locator('#over')).toContainText(Number(best).toLocaleString('en-US'));
});

test('a phone on its side shows the board above the whole keypad', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  const player = await open(page, 7);
  await page.locator('#start .button--main').tap();
  await expect.poll(() => phase(page)).toBe('playing');
  await expect(page.locator('.pad')).toHaveCount(15);
  const keypad = await page.locator('.controls__group').boundingBox();
  const area = await page.evaluate(() => window.__dodo?.area);
  if (!keypad || !area) throw new Error('The game is not running');
  expect(area.top).toBeGreaterThanOrEqual(0);
  expect(area.bottom).toBeLessThanOrEqual(keypad.y);
  expect(keypad.y + keypad.height).toBeLessThanOrEqual(390);
  await pilot.touch(player, pilot.scored);
  expect((await player.look()).state.correct).toBe(1);
  await context.close();
});

test('a freeze adds time and is used up', async ({ context, page }) => {
  await watch(context, page);
  const player = await open(page, 7);
  await page.locator('#start .button--main').click();
  await expect.poll(() => phase(page)).toBe('playing');
  const { limit } = (await player.look()).state;
  const freeze = page.locator('[data-code="KeyF"]');
  await freeze.click();
  await expect.poll(async () => (await player.look()).state.limit).toBe(limit + 5);
  await expect(freeze).toBeDisabled();
});
