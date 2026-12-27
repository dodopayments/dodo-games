import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES } from '../src/manifest.ts';

const root = path.resolve(import.meta.dirname, '..');
const file = (name: string) => path.join(root, name);

/** The manifest is the list of games. These are the places it cannot fill in by itself. */
describe.each(GAMES.map((game) => [game.slug, game] as const))('%s', (slug, game) => {
  it('has a page', () => {
    const pages = [`${slug}/index.html`, `public/${slug}/index.html`];
    expect(pages.filter((page) => fs.existsSync(file(page)))).toHaveLength(1);
  });

  it('has a small card picture and a link-preview picture', () => {
    expect(fs.statSync(file(`public/assets/images/${slug}.webp`)).size).toBeLessThan(100_000);
    expect(fs.existsSync(file(`public/assets/images/${slug}-og.jpg`))).toBe(true);
  });

  it('has footage for the screen on the home page', () => {
    expect(fs.statSync(file(`public/assets/loops/${slug}.mp4`)).size).toBeLessThan(1_000_000);
  });

  it('is listed in the README', () => {
    const readme = fs.readFileSync(file('README.md'), 'utf8');
    expect(readme).toContain(`[${game.title}](https://games.dodopayments.com/${slug}/)`);
  });
});
