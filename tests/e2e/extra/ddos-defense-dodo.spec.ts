import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/ddos-defense-dodo/sim.ts';
import { byUrgency, neighbour } from '../../../src/games/ddos-defense-dodo/targeting.ts';
import { pilot } from '../pilots/ddos-defense-dodo.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

const game_name = 'Gateway Defender Dodo';
const ARROWS = [
  ['ArrowLeft', -1, 0],
  ['ArrowRight', 1, 0],
  ['ArrowUp', 0, -1],
  ['ArrowDown', 0, 1],
] as const;

const sent = (page: Page, name: string) =>
  page.evaluate(
    (wanted) =>
      (window.dataLayer ?? [])
        .map((entry) => Array.from(entry as ArrayLike<unknown>))
        .filter((entry) => entry[0] === 'event' && entry[1] === wanted)
        .map((entry) => entry[2]),
    name,
  );

const playing = (page: Page) => expect.poll(() => page.evaluate(() => window.__dodo?.phase)).toBe('playing');

async function open(page: Page): Promise<Player<State>> {
  await page.goto('/ddos-defense-dodo/?seed=7&quality=medium');
  await expect(page.locator('#start .button--main')).toBeEnabled({ timeout: 30_000 });
  return new Player<State>(page);
}

test('a firewall bought by clicking costs credits and pops bots by itself', async ({ context, page }) => {
  const seen = await watch(context, page);
  const player = await open(page);
  await page.locator('#start .button--main').click();
  await playing(page);
  await pilot.play(player, (state) => state.phase === 'shop' && state.credits >= 500);
  const before = (await player.look()).state;
  expect(before.levels.firewall).toBe(0);

  const firewall = page.locator('#shop[data-ready] [data-offer="firewall"]');
  await expect(firewall).toContainText('500');
  await firewall.click();
  await expect
    .poll(async () => (await player.look()).state)
    .toMatchObject({
      credits: before.credits - 500,
      levels: { firewall: 1 },
    });
  await expect(page.locator('#credits')).toHaveText((before.credits - 500).toLocaleString('en-US'));
  await expect(firewall).toContainText('775');
  expect(await sent(page, 'power_up_used')).toEqual([{ game_name, power_up: 'Firewall Turret' }]);

  await page.locator('#shop .button--main').click();
  await expect(page.locator('#shop')).toHaveCount(0);
  await player.loop(
    (state) => state.score > before.score,
    () => {},
  );
  expect((await player.look()).state.score).toBeGreaterThan(before.score);
  expect(await page.evaluate(() => window.__dodo?.cues.bolt ?? 0)).toBeGreaterThan(0);
  expect(seen.errors).toEqual([]);
});

test('clears a wave and deploys into the next one with the keyboard alone', async ({ context, page }) => {
  await watch(context, page);
  const player = await open(page);
  await expect(page.locator('#start .button--main')).toBeFocused();
  await player.press('Enter');
  await playing(page);

  await player.loop(
    (state) => state.bots.length >= 2,
    () => {},
  );
  const { state } = await player.look();
  const first = byUrgency(state)[0];
  if (!first) throw new Error('No bot to mark');
  const [arrow, picked] =
    ARROWS.map(([key, dx, dy]) => [key, neighbour(state, first, dx, dy)] as const).find(([, bot]) => bot) ??
    [];
  if (!arrow || !picked) throw new Error('No second bot to mark');
  await player.press(arrow);
  await player.press('Space');
  await expect
    .poll(async () => (await player.look()).state.bots.map(({ id }) => id))
    .not.toContain(picked.id);
  expect((await player.look()).state.bots.map(({ id }) => id)).toContain(first.id);

  await player.loop(
    ({ phase }) => phase === 'shop',
    ({ tick }) => (tick % 12 === 0 ? player.press('Space') : undefined),
  );
  expect((await player.look()).state).toMatchObject({ phase: 'shop', wave: 1, score: 5, health: 100 });
  await expect(page.locator('#shop[data-ready] .button--main')).toBeFocused();
  await player.press('Enter');
  await expect.poll(async () => (await player.look()).state).toMatchObject({ phase: 'wave', wave: 2 });
  expect(await sent(page, 'wave_complete')).toEqual([{ game_name, wave: 1 }]);
});

test('the buttons over the plate work with a mouse during play', async ({ context, page }) => {
  await watch(context, page);
  await open(page);
  await page.locator('#start .button--main').click();
  await playing(page);
  await page.locator('#mute').click();
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#pause').click();
  await expect(page.locator('#paused')).toBeVisible();
});

test('two fingers pop two bots at once', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  const player = await open(page);
  await page.locator('#start .button--main').tap();
  await playing(page);
  const inside = ({ bots, field }: State) =>
    bots.filter(({ x, y }) => Math.abs(x) < field.w / 2 && Math.abs(y) < field.h / 2);
  await player.loop(
    (state) => inside(state).length >= 2,
    () => {},
  );
  const pair = inside((await player.look()).state).slice(0, 2);
  const touchPoints = await Promise.all(
    pair.map(async (bot, id) => ({ ...(await player.target(bot.id)), id })),
  );
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await player.look()).state.score).toBe(2);
  await context.close();
});

test('shares the result on X', async ({ context, page }) => {
  await watch(context, page);
  await context.route('https://twitter.com/**', (route) => route.abort());
  const player = await open(page);
  await page.locator('#start .button--main').click();
  await playing(page);
  await pilot.play(player, pilot.scored);
  await pilot.finish(player);
  await expect(page.locator('#over[data-ready]')).toBeVisible({ timeout: 15_000 });
  const { score, wave } = (await player.look()).state;

  const [request] = await Promise.all([
    context.waitForEvent('request', (r) => r.url().startsWith('https://twitter.com/')),
    page.getByRole('button', { name: 'Share result' }).click(),
  ]);
  const { pathname, searchParams } = new URL(request.url());
  expect(pathname).toBe('/intent/tweet');
  expect(searchParams.get('text')).toBe(
    `I blocked ${score} DDoS bots and survived to wave ${wave} defending the Dodo gateway! \u{1F6E1}\uFE0F #GatewayDefender #DodoPayments`,
  );
  expect(await sent(page, 'share_score')).toEqual([{ game_name, platform: 'twitter' }]);
});
