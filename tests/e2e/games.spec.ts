import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { GAMES, type GameEntry, SITE } from '../../src/manifest.ts';
import { type Pilot, Player } from './player.ts';
import { watch } from './watch.ts';

// biome-ignore lint/suspicious/noExplicitAny: each pilot has its own state type, checked in its own file
type AnyPilot = Pilot<any>;

const only = process.env.GAME;
const games = GAMES.filter((game) => !only || game.slug === only);
const legacyKeys: Record<string, string> = {
  'flappy-dodo': 'dodo_best_mrr',
  'ddos-defense-dodo': 'dodo_highscore',
  'payment-invaders-dodo': 'paymentInvadersHighScore',
  'dodo-dash': 'dodo_dash_highscore',
  'merchant-hero-dodo': 'dodoHighscore',
  'fraud-whacker-dodo': 'dodo_fraud_whacker_highscore',
  'revenue-2048-dodo': 'dodo_revenue_2048_highscore',
  'token-match-dodo': 'dodo_token_match_highscore',
  'dodo-pong': 'dodo_pong_highscore',
  'firewall-breaker-dodo': 'dodo_firewall_breaker_highscore',
  'ledger-blocks-dodo': 'dodo_ledger_blocks_highscore',
};

const PHONE = { deviceScaleFactor: 2, hasTouch: true, isMobile: true };

const booted = (page: Page) =>
  page.waitForFunction(() => window.__dodo !== undefined, null, { timeout: 30_000 });
const phase = (page: Page) => page.evaluate(() => window.__dodo?.phase);

async function open(page: Page, game: GameEntry, query = ''): Promise<void> {
  await page.goto(`/${game.slug}/?seed=7&quality=medium${query}`);
  await booted(page);
}

async function start(page: Page, pilot: AnyPilot): Promise<void> {
  if (!pilot.opensPlaying) await page.locator('#start .button--main').click();
  await expect.poll(() => phase(page)).toBe('playing');
}

const events = (page: Page, name: string) =>
  page.evaluate(
    (wanted) =>
      (window.dataLayer ?? [])
        .map((entry) => Array.from(entry as ArrayLike<unknown>))
        .filter((entry) => entry[0] === 'event' && entry[1] === wanted)
        .map((entry) => entry[2] as Record<string, unknown>),
    name,
  );

/** Fails on a blank or single-colour picture. */
async function expectPicture(page: Page): Promise<void> {
  const shot = await page.locator('canvas.stage').screenshot();
  const tones = await page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(64, 36);
    const context = canvas.getContext('2d');
    if (!context) return 0;
    context.drawImage(image, 0, 0, 64, 36);
    const { data: pixels } = context.getImageData(0, 0, 64, 36);
    const seen = new Set<number>();
    for (let i = 0; i < pixels.length; i += 4) {
      seen.add(
        ((pixels[i] ?? 0) >> 4) * 256 + ((pixels[i + 1] ?? 0) >> 4) * 16 + ((pixels[i + 2] ?? 0) >> 4),
      );
    }
    return seen.size;
  }, shot.toString('base64'));
  expect(tones, 'distinct colours in the picture').toBeGreaterThan(12);
}

async function expectFits(page: Page): Promise<void> {
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    height: window.innerHeight,
    area: window.__dodo?.area,
  }));
  expect(layout.scroll, 'no sideways scroll').toBeLessThanOrEqual(layout.width);
  if (!layout.area) throw new Error('The game is not running');
  expect(layout.area.left).toBeGreaterThanOrEqual(-1);
  expect(layout.area.top).toBeGreaterThanOrEqual(-1);
  expect(layout.area.right).toBeLessThanOrEqual(layout.width + 1);
  expect(layout.area.bottom).toBeLessThanOrEqual(layout.height + 1);
}

for (const game of games) {
  const pilotFile = path.join(import.meta.dirname, 'pilots', `${game.slug}.ts`);
  if (!fs.existsSync(pilotFile)) throw new Error(`Missing ${pilotFile}`);
  const { pilot }: { pilot: AnyPilot } = await import(pilotFile);

  test.describe(game.slug, () => {
    test('plays a whole run and starts another', async ({ context, page }) => {
      const seen = await watch(context, page);
      await open(page, game);
      await start(page, pilot);
      const player = new Player<ReturnType<typeof JSON.parse>>(page);
      await expectFits(page);

      const starts = await events(page, 'game_start');
      expect(starts).toEqual([{ game_name: game.gameName, difficulty: pilot.mode ?? 'normal' }]);

      await pilot.play(
        player,
        (state, seen) => pilot.scored(state) && seen.sounds >= 4 && seen.particles > 20,
      );
      expect(pilot.scored((await player.look()).state)).toBe(true);
      await expectPicture(page);

      if (!pilot.untimed && (await phase(page)) === 'playing') {
        await page.keyboard.press('KeyP');
        await expect(page.locator('#paused')).toBeVisible();
        const frozen = (await player.look()).state.tick;
        await player.look();
        await player.look();
        expect((await player.look()).state.tick).toBe(frozen);
        await page.locator('#paused .button--main').click();
        await expect.poll(async () => (await player.look()).state.tick).toBeGreaterThan(frozen);
      }

      await pilot.finish(player);
      await expect(page.locator('#over')).toBeVisible({ timeout: 15_000 });
      const { state } = await player.look();
      const score = pilot.score(state);
      const overs = await events(page, 'game_over');
      expect(overs).toHaveLength(1);
      expect(overs[0]).toMatchObject({ game_name: game.gameName, score });
      for (const field of pilot.overFields ?? []) expect(overs[0]).toHaveProperty(field);

      const best = pilot.best?.(state) ?? score;
      expect(await page.evaluate((key) => localStorage.getItem(key), `dodo_${game.slug}_highscore`)).toBe(
        String(best),
      );
      expect(await events(page, 'new_high_score')).toEqual([{ game_name: game.gameName, score: best }]);
      expect(await page.evaluate(() => localStorage.getItem('dodo_last_played'))).toBe(game.slug);

      const heard = await page.evaluate(() => Object.keys(window.__dodo?.cues ?? {}));
      expect(heard.length, `distinct sounds: ${heard.join(', ')}`).toBeGreaterThanOrEqual(4);
      expect(await page.evaluate(() => window.__dodo?.particles ?? 0)).toBeGreaterThan(20);

      if (!pilot.opensPlaying) {
        await page.locator('#over .button--main').click();
        await expect.poll(() => phase(page)).toBe('playing');
        expect((await player.look()).state.tick).toBeLessThan(120);
        expect(await events(page, 'game_start')).toHaveLength(2);
      }
      await page.reload();
      await booted(page);
      expect(await page.evaluate(() => window.__dodo?.best)).toBe(best);
      expect(seen.errors).toEqual([]);
      expect(seen.foreign).toEqual([]);
    });

    test('stops while the tab is hidden', async ({ context, page }) => {
      test.skip(pilot.untimed ?? false, 'nothing moves on its own in this game');
      await watch(context, page);
      await open(page, game);
      await start(page, pilot);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.locator('#paused')).toBeVisible();
      expect(await phase(page)).toBe('paused');
    });

    test('sound, pause and back buttons work during a run', async ({ context, page }) => {
      await watch(context, page);
      await open(page, game);
      await start(page, pilot);
      await page.locator('#mute').click();
      await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
      if (pilot.untimed) return;
      await page.locator('#pause').click();
      await expect(page.locator('#paused')).toBeVisible();
      await page.getByRole('link', { name: 'Back to the arcade' }).click();
      await expect(page).toHaveURL('/');
    });

    test('touch buttons let go when the finger lifts', async ({ browser }) => {
      const context = await browser.newContext({ ...PHONE, viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await watch(context, page);
      await open(page, game);
      if (!pilot.opensPlaying) await page.locator('#start .button--main').tap();
      await expect.poll(() => phase(page)).toBe('playing');
      const player = new Player<ReturnType<typeof JSON.parse>>(page);
      const codes = await page
        .locator('.pad:enabled:visible')
        .evaluateAll((pads) => pads.map((pad) => (pad as HTMLElement).dataset.code ?? ''));
      for (const code of codes) await player.tapPad(code);
      await expect(page.locator('.pad.is-down')).toHaveCount(0);
      await context.close();
    });

    for (const [width, height] of [
      [390, 844],
      [360, 640],
    ] as const) {
      test(`plays by touch at ${width}x${height}`, async ({ browser }) => {
        const context = await browser.newContext({ ...PHONE, viewport: { width, height } });
        const page = await context.newPage();
        const seen = await watch(context, page);
        await open(page, game);
        if (!pilot.opensPlaying) await page.locator('#start .button--main').tap();
        await expect.poll(() => phase(page)).toBe('playing');
        await expectFits(page);
        const density = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('canvas.stage');
          return canvas ? canvas.width / canvas.clientWidth : 0;
        });
        expect(density, 'canvas is drawn at more than one pixel per CSS pixel').toBeGreaterThanOrEqual(1.5);
        const player = new Player<ReturnType<typeof JSON.parse>>(page);
        await pilot.touch(player, pilot.scored);
        expect(pilot.scored((await player.look()).state)).toBe(true);
        expect(seen.errors).toEqual([]);
        await context.close();
      });
    }

    test('stays calm with reduced motion', async ({ browser }) => {
      const context = await browser.newContext({ reducedMotion: 'reduce' });
      const page = await context.newPage();
      await watch(context, page);
      await open(page, game);
      await start(page, pilot);
      const player = new Player<ReturnType<typeof JSON.parse>>(page);
      await pilot.play(player, pilot.scored);
      expect(pilot.scored((await player.look()).state)).toBe(true);
      expect(await page.evaluate(() => [window.__dodo?.particles, window.__dodo?.shakes])).toEqual([0, 0]);
      await context.close();
    });

    test('remembers mute, and mute is silent', async ({ context, page }) => {
      await watch(context, page);
      await open(page, game);
      await page.locator('#mute').click();
      expect(await page.evaluate(() => localStorage.getItem('dodo_audio_muted'))).toBe('1');
      await page.reload();
      await booted(page);
      await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
      await start(page, pilot);
      await pilot.play(new Player<ReturnType<typeof JSON.parse>>(page), pilot.scored);
      expect(await page.evaluate(() => window.__dodo?.cues)).toEqual({});
    });

    if (legacyKeys[game.slug]) {
      test('keeps a best score saved by the old site', async ({ context, page }) => {
        await watch(context, page);
        await page.goto('/robots.txt');
        const old = legacyKeys[game.slug] ?? '';
        await page.evaluate((key) => localStorage.setItem(key, '4321'), old);
        await open(page, game);
        expect(await page.evaluate(() => window.__dodo?.best)).toBe(4321);
        const key = `dodo_${game.slug}_highscore`;
        expect(await page.evaluate((current) => localStorage.getItem(current), key)).toBe('4321');
      });
    }

    test('plays on WebGL 2', async ({ context, page }) => {
      const seen = await watch(context, page);
      await open(page, game, '&renderer=webgl');
      expect(await page.evaluate(() => window.__dodo?.backend)).toBe('webgl');
      await start(page, pilot);
      const player = new Player<ReturnType<typeof JSON.parse>>(page);
      await pilot.play(player, pilot.scored);
      await expectPicture(page);
      expect(seen.errors).toEqual([]);
    });

    test('loads, starts and draws @smoke', async ({ context, page, browserName }) => {
      const seen = await watch(context, page);
      await open(page, game);
      if (browserName === 'chromium') {
        expect(await page.evaluate(() => window.__dodo?.backend)).toBe('webgpu');
      }
      await start(page, pilot);
      const player = new Player<ReturnType<typeof JSON.parse>>(page);
      await pilot.play(player, pilot.scored);
      expect(pilot.scored((await player.look()).state)).toBe(true);
      await expectPicture(page);
      expect(seen.errors).toEqual([]);
    });

    test('has the right title, link preview and structured data', async ({ page }) => {
      const response = await page.request.get(`/${game.slug}/`);
      expect(response.status()).toBe(200);
      await page.route(/\.js$|googletagmanager/, (route) => route.abort());
      await page.goto(`/${game.slug}/`);
      await expect(page).toHaveTitle(`${game.fullTitle} | Dodo Games`);
      const attribute = (selector: string, name: string) => page.locator(selector).getAttribute(name);
      expect(await attribute('link[rel=canonical]', 'href')).toBe(`${SITE}/${game.slug}/`);
      expect(await attribute('meta[property="og:image"]', 'content')).toBe(
        `${SITE}/assets/images/${game.slug}-og.jpg`,
      );
      expect((await page.request.get(`/assets/images/${game.slug}-og.jpg`)).headers()['content-type']).toBe(
        'image/jpeg',
      );
      const schema = JSON.parse(
        (await page.locator('script[type="application/ld+json"]').textContent()) ?? '',
      );
      expect(schema).toMatchObject({ '@type': 'VideoGame', name: game.fullTitle });
    });
  });
}
