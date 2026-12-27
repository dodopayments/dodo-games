/**
 * Takes the hub's card pictures, screen footage and link-preview pictures from the real games, played by their
 * test pilots.
 *   npm run pictures -- <slug>   play up to a good moment, take both pictures, then film the next few seconds
 *   npm run pictures -- hub      the hub's still pictures and its link preview
 * Run `npm run dev` first, or set BASE to a running copy of the site. Filming needs ffmpeg.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import { GAMES } from '../src/manifest.ts';
import { type Pilot, Player } from '../tests/e2e/player.ts';

const root = path.resolve(import.meta.dirname, '..');
const images = path.join(root, 'public/assets/images');
const loops = path.join(root, 'public/assets/loops');
const LOOP_SECONDS = 6;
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
  /** How many of those seconds, at the end, nobody plays: a good pilot leaves the scene empty. */
  idle?: number;
  /** Milliseconds between the pilot's moves while filming, where it is too quick to watch. */
  pace?: number;
  /** Title above the action instead of below, where it would cover the dodo. */
  titleOnTop?: boolean;
}

const MOMENTS: Record<string, Moment> = {
  'flappy-dodo': { seconds: 11 },
  'ddos-defense-dodo': { seconds: 63, idle: 6, pace: 900 },
  'payment-invaders-dodo': { seconds: 1.6 },
  'snake-game-dodo': { seconds: 24 },
  'checkout-rush-dodo': { seconds: 7, idle: 7, pace: 1300 },
  'dodo-dash': { seconds: 7, titleOnTop: true },
  'merchant-hero-dodo': { seconds: 9 },
  'fraud-whacker-dodo': { seconds: 24, idle: 2, pace: 650 },
  'revenue-2048-dodo': { seconds: 24 },
  'token-match-dodo': { seconds: 2, pace: 550 },
  'dodo-pong': { seconds: 9 },
  'firewall-breaker-dodo': { seconds: 9 },
  'api-wordle-dodo': { seconds: 6 },
  'ledger-blocks-dodo': { seconds: 14 },
  'currency-blitz-dodo': { seconds: 9, pace: 170 },
  'super-dodo': { seconds: 18 },
};

const logo = `data:image/png;base64,${fs.readFileSync(path.join(images, 'dodo-logo.png')).toString('base64')}`;

/** Puts the game's name over the picture, for previews that appear next to a link. */
async function addTitle(page: Page, title: string, onTop = false): Promise<void> {
  await page.evaluate(
    ({ title, logo, onTop }) => {
      const cover = document.createElement('div');
      cover.id = 'cover';
      const [from, to] = onTop ? ['top', 'bottom'] : ['bottom', 'top'];
      const shade = `linear-gradient(to ${to}, rgb(13 13 13 / 82%), transparent 62%), linear-gradient(to ${from}, rgb(13 13 13 / 62%), transparent 30%)`;
      cover.style.cssText = `position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;justify-content:flex-${onTop ? 'start' : 'end'};padding:${onTop ? 138 : 52}px 60px 52px;background:${shade};color:#f7f7f2`;
      const badge = document.createElement('div');
      badge.style.cssText =
        'position:absolute;top:44px;left:60px;display:flex;gap:16px;align-items:center;font-weight:800;font-size:30px;letter-spacing:-.02em';
      const mark = new Image(64, 64);
      mark.src = logo;
      mark.style.borderRadius = '16px';
      badge.append(mark, 'games.dodopayments.com');
      const heading = document.createElement('div');
      heading.style.cssText = `max-width:900px;font-weight:900;font-size:128px;line-height:.86;letter-spacing:-.05em;text-wrap:balance`;
      heading.textContent = title;
      cover.append(badge, heading);
      document.body.append(cover);
      return mark.decode();
    },
    { title, logo, onTop },
  );
}

/** Makes the pilot wait after each click and key press. */
function slowDown(page: Page, pace: number): void {
  const click = page.mouse.click.bind(page.mouse);
  const release = page.mouse.up.bind(page.mouse);
  const press = page.keyboard.press.bind(page.keyboard);
  page.mouse.click = async (...args) => {
    await click(...args);
    await page.waitForTimeout(pace);
  };
  page.mouse.up = async (...args) => {
    await release(...args);
    await page.waitForTimeout(pace);
  };
  page.keyboard.press = async (...args) => {
    await press(...args);
    await page.waitForTimeout(pace);
  };
}

/** Films the game's canvas, without the page's own controls, while `play` keeps the run going. */
async function film(page: Page, file: string, play: (until: number) => Promise<void>): Promise<void> {
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('The game has no canvas');
    const recorder = new MediaRecorder(canvas.captureStream(60), {
      mimeType: 'video/webm;codecs=vp9',
      videoBitsPerSecond: 24_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const finished = new Promise<string>((resolve) => {
      recorder.onstop = async () => {
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        resolve(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
      };
    });
    recorder.start();
    Object.assign(window, {
      stopFilming: async () => {
        recorder.stop();
        return btoa(await finished);
      },
    });
  });
  await play(Date.now() + (LOOP_SECONDS + 0.5) * 1000);
  const data = await page.evaluate(() =>
    (window as unknown as { stopFilming(): Promise<string> }).stopFilming(),
  );
  const raw = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dodo-film-')), 'raw.webm');
  fs.writeFileSync(raw, Buffer.from(data, 'base64'));
  const encode =
    '-an -vf scale=960:540:flags=lanczos,fps=30,format=yuv420p -c:v libx264 -profile:v main -preset veryslow -crf 28 -maxrate 1100k -bufsize 1100k -movflags +faststart';
  const trim = ['-ss', '0.2', '-t', String(LOOP_SECONDS)];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, ...trim, ...encode.split(' '), file], {
    stdio: 'inherit',
  });
}

const css = (hidden: string) => `${hidden} { opacity: 0 !important; }`;
const browser = await chromium.launch({ channel: 'chromium' });

async function open(
  url: string,
  width: number,
  height: number,
  density: number,
  without?: RegExp,
): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density });
  await page.route(/googletagmanager/, (route) => route.abort());
  if (without) await page.route(without, (route) => route.abort());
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
  const { seconds, idle = 0, pace } = moment;
  const end = Date.now() + (seconds - idle) * 1000;
  await pilot.play(new Player<unknown>(page), () => Date.now() > end);
  await page.waitForTimeout(idle * 1000);
  await page.addStyleTag({ content: css('.hud, .floats, .toasts, .banner, .controls, .menu') });
  const shot = await page.screenshot();
  await addTitle(page, game.title, moment.titleOnTop);
  const preview = await page.screenshot();
  await sharp(shot)
    .resize(960, 504)
    .webp({ quality: 82 })
    .toFile(path.join(images, `${game.slug}.webp`));
  await sharp(preview)
    .resize(1200, 630)
    .jpeg({ quality: 84 })
    .toFile(path.join(images, `${game.slug}-og.jpg`));

  // A fresh run at the screen's own shape, joined a little before the pictured moment.
  const wide = await open(`/${game.slug}/?quality=high&seed=7`, 1280, 720, 1);
  await wide.waitForFunction(() => window.__dodo);
  if (!pilot.opensPlaying) await wide.locator('#start .button--main').click();
  await wide.waitForFunction(() => window.__dodo?.phase === 'playing');
  const player = new Player<unknown>(wide);
  const keepPlaying = (until: number) => pilot.play(player, () => Date.now() > until);
  const leadIn = Math.max(1, seconds - 3);
  const played = Math.min(leadIn, seconds - idle);
  await keepPlaying(Date.now() + played * 1000);
  await wide.waitForTimeout((leadIn - played) * 1000);
  if (pace) slowDown(wide, pace);
  await film(wide, path.join(loops, `${game.slug}.mp4`), keepPlaying);
} else {
  const bare = `${css('.top, .hero__words, .pick, .hero__poster')} .pick::before { display: none }`;
  /** The machine at rest, before it has been told which game to show. */
  const machine = async (width: number, height: number, density: number) => {
    const page = await open(
      '/?quality=high',
      width,
      height,
      density,
      /\/assets\/images\/[a-z0-9-]+-dodo\.webp|dodo-dash\.webp|dodo-pong\.webp/,
    );
    await page.locator('#scene.is-live').waitFor();
    await page.addStyleTag({ content: bare });
    await page.waitForTimeout(1500);
    return page;
  };
  for (const [file, width, height] of [
    ['hub.webp', 1440, 900],
    ['hub-small.webp', 390, 844],
  ] as const) {
    const page = await machine(width, height, 2);
    const shot = await page.locator('#scene').screenshot();
    await sharp(shot).webp({ quality: 80 }).toFile(path.join(images, file));
  }
  // The page's own headline beside the machine makes the link preview.
  const page = await open('/?quality=high', 1200, 630, 2);
  await page.waitForFunction(() => window.__dodoHub?.settled());
  await page.addStyleTag({
    content: `${css('.top__links, .hero__words p, .pick')} .hero { height: 630px !important; min-height: 0 !important }`,
  });
  await page.waitForTimeout(1500);
  await sharp(await page.screenshot())
    .resize(1200, 630)
    .jpeg({ quality: 86 })
    .toFile(path.join(images, 'dodo-games.jpg'));
}
await browser.close();
