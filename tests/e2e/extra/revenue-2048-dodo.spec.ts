import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/revenue-2048-dodo/sim.ts';
import { pilot } from '../pilots/revenue-2048-dodo.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

const board = (state: State) => state.tiles.map(({ cell, value }) => `${cell}:${value}`).sort();
const savedBest = (page: Page) =>
  page.evaluate(() => Number(localStorage.getItem('dodo_revenue-2048-dodo_highscore')));

async function start(page: Page): Promise<Player<State>> {
  await page.goto('/revenue-2048-dodo/?seed=7&quality=medium');
  await page.locator('#start .button--main').click();
  await expect.poll(() => page.evaluate(() => window.__dodo?.phase)).toBe('playing');
  return new Player<State>(page);
}

test('saves the best on every move and refunds one move per run', async ({ context, page }) => {
  const seen = await watch(context, page);
  const player = await start(page);
  const refund = page.locator('[data-code="KeyU"]');
  await expect(refund).toBeDisabled();
  await expect(refund).toHaveText('Refund 1');

  // Stops right after a scoring move, with the board from before it still in the state.
  await pilot.play(player, (state) => state.score > (state.undo?.score ?? state.score));
  const { state: scored } = await player.look();
  expect(await savedBest(page)).toBe(scored.score);

  await refund.click();
  await expect.poll(async () => (await player.look()).state.refunds).toBe(0);
  const { state: refunded } = await player.look();
  expect(refunded.score).toBe(scored.undo?.score);
  expect(board(refunded)).toEqual(board({ ...scored, tiles: scored.undo?.tiles ?? [] }));
  expect(await savedBest(page)).toBe(scored.score);
  await expect(refund).toHaveText('Refund 0');

  await pilot.play(player, (state) => state.score > refunded.score);
  const { state: later } = await player.look();
  await expect(refund).toBeDisabled();
  await player.press('u');
  await player.look();
  expect((await player.look()).state.score).toBe(later.score);
  expect(seen.errors).toEqual([]);
});

test('plays one move per swipe with the mouse, however long it is', async ({ context, page }) => {
  await watch(context, page);
  const player = await start(page);
  const drag = async (dx: number, dy: number) => {
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await page.mouse.move(640 + dx, 360 + dy, { steps: 12 });
    await page.mouse.up();
  };
  for (const [dx, dy] of [
    [240, 0],
    [0, 240],
    [-240, 0],
    [0, -240],
  ] as const) {
    const { nextId } = (await player.look()).state;
    await drag(dx, dy);
    // Every move brings exactly one new tile. A second one would still be waiting in the buffer.
    await expect.poll(async () => (await player.look()).state).toMatchObject({ gap: 0, buffered: null });
    expect((await player.look()).state.nextId - nextId).toBeLessThanOrEqual(1);
  }
  expect((await player.look()).state.nextId).toBeGreaterThan(4);
});
