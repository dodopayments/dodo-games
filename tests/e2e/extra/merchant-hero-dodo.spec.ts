import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/merchant-hero-dodo/sim.ts';
import { pilot } from '../pilots/merchant-hero-dodo.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

const sent = (page: Page, name: string) =>
  page.evaluate(
    (wanted) =>
      (window.dataLayer ?? [])
        .map((entry) => Array.from(entry as ArrayLike<unknown>))
        .filter((entry) => entry[0] === 'event' && entry[1] === wanted)
        .map((entry) => entry[2]),
    name,
  );

test('clears a wave and picks an upgrade with the keyboard', async ({ context, page }) => {
  const seen = await watch(context, page);
  await page.goto('/merchant-hero-dodo/?seed=7&quality=medium');
  await page.locator('#start .button--main').click();
  await expect.poll(() => page.evaluate(() => window.__dodo?.phase)).toBe('playing');
  const player = new Player<State>(page);
  await pilot.play(player, (state) => state.phase === 'upgrade');
  expect(await sent(page, 'wave_complete')).toEqual([{ game_name: 'Merchant Hero', wave: 1 }]);

  // The guns are usually still held down when the panel opens. That must not press a card.
  await page.keyboard.down('Space');
  await expect(page.locator('#upgrade[data-ready]')).toBeVisible();
  const cards = page.locator('#upgrade .offer');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toBeFocused();
  // Pressing a key that is already down is what a keyboard sends while it repeats.
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(page.locator('#upgrade')).toBeVisible();
  expect((await player.look()).state.wave).toBe(1);

  await page.keyboard.press('ArrowDown');
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#upgrade')).toHaveCount(0);
  await expect
    .poll(async () => (await player.look()).state)
    .toMatchObject({ phase: 'fight', wave: 2, levels: { firerate: 0, spread: 1, shield: 0 } });
  expect(await sent(page, 'power_up_used')).toEqual([
    { game_name: 'Merchant Hero', power_up: 'Multi-Currency' },
  ]);
  expect(seen.errors).toEqual([]);
});
