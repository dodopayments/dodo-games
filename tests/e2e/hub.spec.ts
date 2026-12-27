import { expect, type Page, test } from '@playwright/test';
import { GAMES } from '../../src/manifest.ts';
import { watch } from './watch.ts';

const cards = '.card:visible';

type Spot = Parameters<NonNullable<Window['__dodoHub']>['at']>[0];

async function openHub(page: Page, query = ''): Promise<void> {
  await page.goto(`/?quality=medium${query}`);
  await page.waitForFunction(() => window.__dodoHub?.showing());
  await settled(page);
}

const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => window.__dodoHub?.settled())).toBe(true);
/** Place in the list of the game on the machine's screen. */
const showing = async (page: Page) => {
  const slug = await page.evaluate(() => window.__dodoHub?.showing());
  return GAMES.findIndex((game) => game.slug === slug);
};
const at = (page: Page, spot: Spot) =>
  page.evaluate((name) => window.__dodoHub?.at(name) ?? { x: 0, y: 0 }, spot);
const click = async (page: Page, spot: Spot) => {
  const { x, y } = await at(page, spot);
  await page.mouse.click(x, y);
};
const title = (index: number) => GAMES[(index + GAMES.length) % GAMES.length]?.title ?? '';
const secrets = (page: Page) => page.locator('#secrets');
const COMBO = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
];

test('lists every game, with the idea card last', async ({ context, page }) => {
  const seen = await watch(context, page);
  await openHub(page);
  await expect(page.locator('.card')).toHaveCount(GAMES.length);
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
  await expect(page.locator(cards)).toHaveCount(GAMES.length);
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

test('buttons and arrow keys change the game on the machine', async ({ context, page }) => {
  await watch(context, page);
  await openHub(page);
  const first = await showing(page);
  await expect(page.locator('#pick-title')).toHaveText(title(first));
  await expect(page.locator('#pick-tag')).toHaveText("Today's pick");
  await page.locator('#next').click();
  await expect(page.locator('#pick-title')).toHaveText(title(first + 1));
  await expect(page.locator('#pick-tag')).not.toHaveText("Today's pick");
  expect(await showing(page)).toBe((first + 1) % GAMES.length);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#pick-title')).toHaveText(title(first - 1));
  await settled(page);
  expect(await showing(page)).toBe((first + GAMES.length - 1) % GAMES.length);
});

test('the stick, the shuffle button and a swipe change the game, and the screen opens it', async ({
  context,
  page,
}) => {
  await watch(context, page);
  await openHub(page);
  const first = await showing(page);
  const stick = await at(page, 'stick');
  await page.mouse.move(stick.x, stick.y);
  await page.mouse.down();
  await page.mouse.move(stick.x + 50, stick.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#pick-title')).toHaveText(title(first + 1));

  const screen = await at(page, 'screen');
  await page.mouse.move(screen.x, screen.y);
  await page.mouse.down();
  await page.mouse.move(screen.x + 120, screen.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#pick-title')).toHaveText(title(first));

  await click(page, 'shuffle');
  await expect(page.locator('#pick-title')).not.toHaveText(title(first));
  await settled(page);
  const chosen = GAMES[await showing(page)]?.slug ?? '';
  await click(page, 'screen');
  await page.waitForURL(`**/${chosen}/`);
  expect(await page.evaluate(() => localStorage.getItem('dodo_last_played'))).toBe(chosen);
});

test('the play button on the machine opens the game', async ({ context, page }) => {
  await watch(context, page);
  await openHub(page);
  const chosen = GAMES[await showing(page)]?.slug ?? '';
  await click(page, 'play');
  await page.waitForURL(`**/${chosen}/`);
});

test('secrets can be typed: a receipt, the lights and the sign', async ({ context, page }) => {
  const seen = await watch(context, page);
  await openHub(page);
  await expect(secrets(page)).toContainText('hides 4 secrets');
  await page.locator('#search').pressSequentially('coin');
  await expect(page.locator('#receipt')).toBeHidden();
  await page.locator('#search').blur();

  await page.keyboard.type('coin');
  await expect(page.locator('#receipt')).toContainText('1 x Procrastination');
  await page.keyboard.type('coin');
  await expect(page.locator('#receipt')).toContainText('2 x Procrastination');
  await page.keyboard.press('Escape');
  await expect(page.locator('#receipt')).toBeHidden();

  await page.keyboard.type('dodo');
  await expect.poll(() => page.evaluate(() => window.__dodoHub?.lit())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__dodoHub?.lit())).toBe(false);
  await page.keyboard.type('sign');
  await expect.poll(() => page.evaluate(() => window.__dodoHub?.sign())).toBe('Do Games');
  await expect.poll(() => page.evaluate(() => window.__dodoHub?.sign())).toBe('Dodo Games');
  await expect(secrets(page)).toHaveText('3 of 4 secrets found.');
  await page.reload();
  await expect(secrets(page)).toHaveText('3 of 4 secrets found.');
  expect(seen.errors).toEqual([]);
});

test('secrets can be clicked on the machine', async ({ context, page }) => {
  await watch(context, page);
  await openHub(page);
  await click(page, 'coin');
  await expect(page.locator('#receipt')).toBeVisible();
  await page.locator('#receipt button').click();
  await expect(page.locator('#receipt')).toBeHidden();
  await click(page, 'sign');
  await expect(secrets(page)).toHaveText('2 of 4 secrets found.');
  // Nothing is there to catch until the eyes come out.
  await expect
    .poll(async () => {
      await click(page, 'dodo');
      return page.evaluate(() => window.__dodoHub?.lit());
    })
    .toBe(true);
  await expect(secrets(page)).toHaveText('3 of 4 secrets found.');
});

test('the old ten-move code starts a hidden game that can be played, lost, retried and left', async ({
  context,
  page,
}) => {
  await watch(context, page);
  await openHub(page);
  const first = await showing(page);
  for (const key of COMBO) await page.keyboard.press(key);
  const run = () => page.evaluate(() => window.__dodoHub?.runway() ?? null);
  await expect.poll(run).not.toBeNull();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await run())?.y ?? 0).toBeLessThan(0);
  await expect.poll(async () => (await run())?.over, { timeout: 20_000 }).toBe(true);
  await expect
    .poll(async () => {
      await page.keyboard.press('Space');
      return (await run())?.over;
    })
    .toBe(false);
  await page.keyboard.press('Escape');
  await expect.poll(run).toBeNull();
  expect(await showing(page)).toBe(first);
  await expect(secrets(page)).toHaveText('1 of 4 secrets found.');
});

test('the machine rests while the tab is hidden or it is scrolled away', async ({ context, page }) => {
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
    const first = await showing(page);
    const tap = async (spot: Spot) => {
      const { x, y } = await at(page, spot);
      await page.touchscreen.tap(x, y);
    };
    const stick = await at(page, 'stick');
    await page.touchscreen.tap(stick.x + 14, stick.y);
    await expect(page.locator('#pick-title')).toHaveText(title(first + 1));
    await tap('coin');
    await expect(page.locator('#receipt')).toBeVisible();
    await page.locator('#receipt button').tap();
    await expect(page.locator('#receipt')).toBeHidden();
    await page.locator('#pick-play').tap();
    await page.waitForURL(`**/${GAMES[(first + 1) % GAMES.length]?.slug}/`);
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
  await expect(page.locator('.card a')).toHaveCount(GAMES.length);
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

test('describes every game to search engines', async ({ page }) => {
  const html = await (await page.request.get('/')).text();
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((match) =>
    JSON.parse(match[1] ?? ''),
  );
  const list = blocks.find((block) => block['@type'] === 'ItemList');
  expect(list.itemListElement).toHaveLength(GAMES.length);
  for (const entry of list.itemListElement) expect(entry.item['@type']).toBe('VideoGame');
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  for (const game of GAMES) expect(sitemap).toContain(`/${game.slug}/</loc>`);
});
