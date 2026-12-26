import { expect, type Page, test } from '@playwright/test';
import { GAMES } from '../../src/manifest.ts';
import { watch } from './watch.ts';

const cards = '.card:visible';

async function openHub(page: Page, query = ''): Promise<void> {
  await page.goto(`/?quality=medium${query}`);
  await page.waitForFunction(() => window.__dodoHub !== undefined);
  await settled(page);
}

const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => window.__dodoHub?.settled())).toBe(true);
const front = (page: Page) => page.evaluate(() => window.__dodoHub?.front() ?? -1);
const at = (page: Page, index: number) =>
  page.evaluate((i) => window.__dodoHub?.at(i) ?? { x: 0, y: 0 }, index);
const title = (index: number) => GAMES[(index + GAMES.length) % GAMES.length]?.title ?? '';

test('lists every game, with the idea card last', async ({ context, page }) => {
  const seen = await watch(context, page);
  await openHub(page);
  await expect(page.locator('.card')).toHaveCount(14);
  await expect(page.locator('#grid > li').last()).toHaveAttribute('id', 'idea');
  await expect(page.locator('#idea a')).toHaveAttribute('href', /discord\.gg\/bYqAp4ayYh/);
  for (const image of await page.locator('.card img').all()) {
    expect(Number(await image.getAttribute('width'))).toBeGreaterThan(0);
    expect(Number(await image.getAttribute('height'))).toBeGreaterThan(0);
  }
  expect(seen.errors).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test('every card leads to its own game', async ({ page }) => {
  for (const game of GAMES) {
    for (const url of [`/${game.slug}/`, `/${game.slug}`]) {
      const response = await page.request.get(url);
      expect(response.status(), url).toBe(200);
      expect(await response.text()).toContain(`<title>${game.fullTitle} | Dodo Games</title>`);
    }
  }
  const missing = await page.request.get('/no-such-game/');
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain('No game here');
});

test('search and genre narrow the list together', async ({ context, page }) => {
  await watch(context, page);
  await page.goto('/');
  await page.fill('#search', 'pong');
  await expect(page.locator(cards)).toHaveCount(1);
  await expect(page.locator(cards)).toContainText('Dodo Pong');
  await expect(page.locator('#idea')).toBeHidden();
  await page.locator('#genres button[data-genre="Word"]').click();
  await expect(page.locator(cards)).toHaveCount(0);
  await expect(page.locator('#empty')).toBeVisible();
  await page.fill('#search', '');
  for (const genre of ['Action', 'Arcade', 'Puzzle', 'Word']) {
    const button = page.locator(`#genres button[data-genre="${genre}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const count = GAMES.filter((game) => game.genre === genre).length;
    await expect(page.locator(cards)).toHaveCount(count);
    await expect(page.locator('#count')).toHaveText(count === 1 ? '1 game' : `${count} games`);
  }
  await page.locator('#genres button[data-genre=""]').click();
  await expect(page.locator(cards)).toHaveCount(14);
  await expect(page.locator('#idea')).toBeVisible();
});

test('shows saved bests, including ones from the old site, and what was played last', async ({
  context,
  page,
}) => {
  await watch(context, page);
  await page.goto('/robots.txt');
  await page.evaluate(() => {
    localStorage.setItem('dodo_best_mrr', '4321');
    localStorage.setItem('dodo_dodo-pong_highscore', '77');
    localStorage.setItem('dodo_last_played', 'dodo-pong');
  });
  await page.goto('/');
  const card = (slug: string) => page.locator(`.card[data-slug="${slug}"]`);
  await expect(card('flappy-dodo').locator('.badge--best')).toHaveText('Best 4,321');
  await expect(card('dodo-pong').locator('.badge--best')).toHaveText('Best 77');
  await expect(card('dodo-pong').locator('.badge--resume')).toBeVisible();
  await expect(page.locator('.badge--resume')).toHaveCount(1);
  await expect(card('dodo-dash').locator('.badge--best')).toHaveCount(0);
});

test('buttons and arrow keys turn the ring', async ({ context, page }) => {
  await watch(context, page);
  await openHub(page);
  const first = await front(page);
  await expect(page.locator('#pick-title')).toHaveText(title(first));
  await expect(page.locator('#pick-tag')).toBeVisible();
  await page.locator('#next').click();
  await expect(page.locator('#pick-title')).toHaveText(title(first + 1));
  await expect(page.locator('#pick-tag')).toBeHidden();
  expect(await front(page)).toBe((first + 1) % 14);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#pick-title')).toHaveText(title(first - 1));
  await settled(page);
  expect(await front(page)).toBe((first + 13) % 14);
});

test('a drag spins the ring, a click picks a game, a second click opens it', async ({ context, page }) => {
  await watch(context, page);
  await openHub(page);
  const first = await front(page);
  const start = await at(page, first);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 160, start.y, { steps: 8 });
  await page.mouse.move(start.x - 320, start.y, { steps: 8 });
  await page.mouse.up();
  await settled(page);
  const dragged = await front(page);
  expect(dragged).not.toBe(first);
  await expect(page.locator('#pick-title')).toHaveText(title(dragged));

  const side = (dragged + 1) % 14;
  const beside = await at(page, side);
  await page.mouse.click(beside.x, beside.y);
  await expect(page.locator('#pick-title')).toHaveText(title(side));
  await settled(page);
  expect(await front(page)).toBe(side);

  const chosen = await at(page, side);
  await page.mouse.click(chosen.x, chosen.y);
  await page.waitForURL(`**/${GAMES[side]?.slug}/`);
  expect(await page.evaluate(() => localStorage.getItem('dodo_last_played'))).toBe(GAMES[side]?.slug);
});

test('the ring rests while the tab is hidden or it is scrolled away', async ({ context, page }) => {
  await watch(context, page);
  await openHub(page);
  const frames = () => page.evaluate(() => window.__dodoHub?.frames() ?? 0);
  const someFrames = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let left = 12;
          const tick = () => (--left ? requestAnimationFrame(tick) : resolve());
          requestAnimationFrame(tick);
        }),
    );
  const moving = await frames();
  await expect.poll(frames).toBeGreaterThan(moving);
  await page.locator('.foot').scrollIntoViewIfNeeded();
  await expect
    .poll(async () => {
      const before = await frames();
      await someFrames();
      return (await frames()) - before;
    })
    .toBe(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const parked = await frames();
  await expect.poll(frames).toBeGreaterThan(parked);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await someFrames();
  const hidden = await frames();
  await someFrames();
  expect(await frames()).toBe(hidden);
});

test('Boss Mode hides everything behind a spreadsheet', async ({ context, page }) => {
  await watch(context, page);
  await page.goto('/');
  await page.locator('#boss-button').click();
  await expect(page.locator('#boss')).toBeVisible();
  await expect(page).toHaveTitle(/Excel/);
  await page.locator('#boss').dblclick();
  await expect(page.locator('#boss')).toBeHidden();
  await expect(page).toHaveTitle(/Dodo Games/);
  await page.locator('#boss-button').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#boss')).toBeHidden();
  const toggles = await page.evaluate(() =>
    (window.dataLayer ?? [])
      .map((entry) => Array.from(entry as ArrayLike<unknown>))
      .filter((entry) => entry[1] === 'boss_mode_toggle')
      .map((entry) => entry[2]),
  );
  expect(toggles).toEqual([
    { activated: true },
    { activated: false },
    { activated: true },
    { activated: false },
  ]);
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
] as const) {
  test(`fits and works by touch at ${width}x${height}`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const seen = await watch(context, page);
    await openHub(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.locator('#pick-play')).toBeInViewport({ ratio: 1 });
    const side = ((await front(page)) + 1) % 14;
    const { x, y } = await at(page, side);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('#pick-title')).toHaveText(title(side));
    await page.locator('#pick-play').tap();
    await page.waitForURL(`**/${GAMES[side]?.slug}/`);
    expect(seen.errors).toEqual([]);
    await context.close();
  });
}

test('works without a GPU: the still picture stays and the games are reachable', async ({
  context,
  page,
}) => {
  const seen = await watch(context, page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: undefined });
    HTMLCanvasElement.prototype.getContext = () => null;
    OffscreenCanvas.prototype.getContext = () => null as never;
  });
  const failed = page.waitForEvent('console', (message) => message.text().includes('still picture stays'));
  await page.goto('/');
  await failed;
  await expect(page.locator('.hero__poster')).toBeVisible();
  await page.locator('#next').click();
  const name = await page.locator('#pick-title').textContent();
  const slug = GAMES.find((game) => game.title === name)?.slug;
  await expect(page.locator('#pick-play')).toHaveAttribute('href', `/${slug}/`);
  expect(seen.errors.filter((text) => !/WebGL|context/i.test(text))).toEqual([]);
});

test('works without scripts', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.card a')).toHaveCount(14);
  await expect(page.locator('.hero__poster')).toBeVisible();
  await context.close();
});

test('loads and draws @smoke', async ({ context, page }) => {
  const seen = await watch(context, page);
  await openHub(page);
  await page.locator('#next').click();
  await settled(page);
  expect(seen.errors).toEqual([]);
});

test('describes all 14 games to search engines', async ({ page }) => {
  const html = await (await page.request.get('/')).text();
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((match) =>
    JSON.parse(match[1] ?? ''),
  );
  const list = blocks.find((block) => block['@type'] === 'ItemList');
  expect(list.itemListElement).toHaveLength(14);
  for (const entry of list.itemListElement) expect(entry.item['@type']).toBe('VideoGame');
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  for (const game of GAMES) expect(sitemap).toContain(`/${game.slug}/</loc>`);
});
