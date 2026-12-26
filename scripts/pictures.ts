/**
 * Takes the hub's card pictures and the link-preview pictures from the real games, played by their test pilots.
 *   npm run pictures -- <slug>   play up to a good moment, then take both pictures
 *   npm run pictures -- hub      the hub's still pictures and its link preview
 * Run `npm run dev` first, or set BASE to a running copy of the site.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import { GAMES } from '../src/manifest.ts';
import { type Pilot, Player } from '../tests/e2e/player.ts';

const root = path.resolve(import.meta.dirname, '..');
const images = path.join(root, 'public/assets/images');
const base = process.env.BASE ?? 'http://localhost:5173';
const name = process.argv[2];
const game = GAMES.find((entry) => entry.slug === name);
if (!game && name !== 'hub') {
  console.error(`Usage: npm run pictures -- <slug|hub>\nGames: ${GAMES.map((g) => g.slug).join(', ')}`);
  process.exit(1);
}

interface Moment {
  /** Into the run. */
  seconds: number;
  /** Nobody plays, where the pilot is so good that the scene stays empty. */
  idle?: boolean;
  /** Title above the action instead of below, where it would cover the dodo. */
  titleOnTop?: boolean;
}

const MOMENTS: Record<string, Moment> = {
  'flappy-dodo': { seconds: 11 },
  'ddos-defense-dodo': { seconds: 13, idle: true },
  'payment-invaders-dodo': { seconds: 1.6 },
  'snake-game-dodo': { seconds: 24 },
  'checkout-rush-dodo': { seconds: 7, idle: true },
  'dodo-dash': { seconds: 7, titleOnTop: true },
  'merchant-hero-dodo': { seconds: 9 },
  'fraud-whacker-dodo': { seconds: 6, idle: true },
  'revenue-2048-dodo': { seconds: 24 },
  'token-match-dodo': { seconds: 2 },
  'dodo-pong': { seconds: 9 },
  'firewall-breaker-dodo': { seconds: 9 },
  'api-wordle-dodo': { seconds: 6 },
  'ledger-blocks-dodo': { seconds: 17 },
};

const logo = `data:image/png;base64,${fs.readFileSync(path.join(images, 'dodo-logo.png')).toString('base64')}`;

/** Covers the page's own controls with a title, for pictures that appear next to a link. */
async function addTitle(page: Page, title: string, dark: boolean, onTop = false): Promise<void> {
  await page.evaluate(
    ({ title, logo, dark, onTop }) => {
      const cover = document.createElement('div');
      cover.id = 'cover';
      const [from, to] = onTop ? ['top', 'bottom'] : ['bottom', 'top'];
      const shade = dark
        ? `linear-gradient(to ${to}, rgb(13 13 13 / 82%), transparent 62%), linear-gradient(to ${from}, rgb(13 13 13 / 62%), transparent 30%)`
        : 'none';
      cover.style.cssText = `position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;justify-content:flex-${onTop ? 'start' : 'end'};padding:${onTop ? 138 : 52}px 60px 52px;background:${shade};color:${dark ? '#f7f7f2' : '#0d0d0d'}`;
      const badge = document.createElement('div');
      badge.style.cssText =
        'position:absolute;top:44px;left:60px;display:flex;gap:16px;align-items:center;font-weight:800;font-size:30px;letter-spacing:-.02em';
      const mark = new Image(64, 64);
      mark.src = logo;
      mark.style.borderRadius = '16px';
      badge.append(mark, 'games.dodopayments.com');
      const heading = document.createElement('div');
      heading.style.cssText = `max-width:${dark ? 900 : 520}px;font-weight:900;font-size:128px;line-height:.86;letter-spacing:-.05em;text-wrap:balance`;
      heading.textContent = title;
      cover.append(badge, heading);
      document.body.append(cover);
      return mark.decode();
    },
    { title, logo, dark, onTop },
  );
}

const css = (hidden: string) => `${hidden} { opacity: 0 !important; }`;
const browser = await chromium.launch({ channel: 'chromium' });

async function open(url: string, width: number, height: number, density: number): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density });
  await page.route(/googletagmanager/, (route) => route.abort());
  await page.goto(`${base}${url}`);
  return page;
}

const moment = MOMENTS[name ?? ''];
if (game) {
  if (!moment) throw new Error(`Pick a moment for ${game.slug} in MOMENTS`);
  const { pilot }: { pilot: Pilot<unknown> } = await import(`../tests/e2e/pilots/${game.slug}.ts`);
  const page = await open(`/${game.slug}/?quality=high&seed=7`, 1200, 630, 2);
  await page.waitForFunction(() => window.__dodo);
  if (!pilot.opensPlaying) await page.locator('#start .button--main').click();
  await page.waitForFunction(() => window.__dodo?.phase === 'playing');
  const end = Date.now() + moment.seconds * 1000;
  if (moment.idle) await page.waitForTimeout(moment.seconds * 1000);
  else await pilot.play(new Player<unknown>(page), () => Date.now() > end);
  await page.addStyleTag({ content: css('.hud, .floats, .toasts, .banner, .controls, .menu') });
  const shot = await page.screenshot();
  await addTitle(page, game.title, true, moment.titleOnTop);
  const preview = await page.screenshot();
  await sharp(shot)
    .resize(960, 504)
    .webp({ quality: 82 })
    .toFile(path.join(images, `${game.slug}.webp`));
  await sharp(preview)
    .resize(1200, 630)
    .jpeg({ quality: 84 })
    .toFile(path.join(images, `${game.slug}-og.jpg`));
} else {
  for (const [file, width, height] of [
    ['hub-ring.webp', 1440, 900],
    ['hub-ring-small.webp', 390, 844],
  ] as const) {
    const page = await open('/?quality=high', width, height, 2);
    await page.waitForFunction(() => window.__dodoHub?.settled());
    await page.addStyleTag({ content: css('.top, .hero__words, .pick') });
    // The live ring starts from the first game, so the still one has to match it.
    while ((await page.evaluate(() => window.__dodoHub?.front())) !== 0) {
      await page.evaluate(() => document.getElementById('next')?.click());
    }
    await page.locator('#scene.is-live').waitFor();
    await page.waitForTimeout(2500);
    const shot = await page.locator('#scene').screenshot();
    await sharp(shot).webp({ quality: 78 }).toFile(path.join(images, file));
  }
  const page = await open('/?quality=high', 1200, 630, 2);
  await page.waitForFunction(() => window.__dodoHub?.settled());
  await page.addStyleTag({
    content: `${css('.top, .hero__words, .pick')} .hero { height: 630px !important; min-height: 0 !important }`,
  });
  await page.waitForTimeout(1500);
  await addTitle(page, 'Dodo Games', false);
  await sharp(await page.screenshot())
    .resize(1200, 630)
    .jpeg({ quality: 86 })
    .toFile(path.join(images, 'dodo-games.jpg'));
}
await browser.close();
