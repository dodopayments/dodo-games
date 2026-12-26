import { type Browser, expect, test } from '@playwright/test';
import { FIELD, RULES, type State } from '../../../src/games/payment-invaders-dodo/sim.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

async function startOnPhone(browser: Browser): Promise<Player<State>> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  await page.goto('/payment-invaders-dodo/?seed=7&quality=medium');
  await expect(page.locator('#start .button--main')).toBeEnabled({ timeout: 30_000 });
  await page.locator('#start .button--main').tap();
  await expect.poll(() => page.evaluate(() => window.__dodo?.phase)).toBe('playing');
  return new Player<State>(page);
}

test('a tap on a pad uses it once', async ({ browser }) => {
  const player = await startOnPhone(browser);
  await player.tapPad('KeyX');
  await player.loop(
    (state) => state.shieldLeft > 0,
    () => {},
  );
  const { tick } = (await player.look()).state;
  // Long enough for the shield to run out and, if the pad were stuck, to go up again.
  await player.loop(
    (state) => state.tick > tick + RULES.shieldSteps + 30,
    () => {},
  );
  const { shieldLeft, shieldEnergy } = (await player.look()).state;
  expect(shieldLeft).toBe(0);
  expect(shieldEnergy).toBeGreaterThan(100 - RULES.shieldCost);
  await player.page.context().close();
});

test('one finger steers while another holds Fire', async ({ browser }) => {
  const player = await startOnPhone(browser);
  const { page } = player;
  const fire = { ...(await player.pad('Space')), id: 1 };
  const [left, right] = [await player.target(0), await player.target(1)];
  const thumb = { x: (left.x + right.x) / 2, y: left.y - 120, id: 2 };
  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove', touchPoints: { x: number; y: number; id: number }[]) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints });

  const before = (await player.look()).state;
  await send('touchStart', [fire]);
  await send('touchStart', [fire, thumb]);
  await send('touchMove', [fire, { ...thumb, x: thumb.x + (right.x - left.x) / 4 }]);
  const wanted = before.ship.x + FIELD.w / 8;
  await player.loop(
    (state) => state.ship.x > wanted || state.tick > before.tick + 240,
    () => {},
  );
  const { ship, bolts } = (await player.look()).state;
  expect(ship.x).toBeGreaterThan(wanted);
  expect(bolts.length).toBeGreaterThan(0);
  await page.context().close();
});
