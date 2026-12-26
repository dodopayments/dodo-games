/**
 * Checks one game on its own: lint, types, unit tests, build and browser tests.
 *   npm run game -- <slug>            everything
 *   npm run game -- <slug> --quick    skip the browser tests
 *   npm run game -- <slug> -g touch   extra arguments go to Playwright
 * Build output and server port are per game, so several games can be checked at the same time.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { GAMES } from '../src/manifest.ts';

const root = path.resolve(import.meta.dirname, '..');
const [slug, ...rest] = process.argv.slice(2);
const index = GAMES.findIndex((game) => game.slug === slug);
if (!slug || index < 0) {
  console.error(`Usage: npm run game -- <slug> [--quick]\nGames: ${GAMES.map((g) => g.slug).join(', ')}`);
  process.exit(1);
}
const quick = rest.includes('--quick');
const playwrightArgs = rest.filter((arg) => arg !== '--quick');
const work = path.join(root, '.game', slug);
fs.mkdirSync(work, { recursive: true });

const extraSpec = `tests/e2e/extra/${slug}.spec.ts`;
const sources = [`src/games/${slug}`, `${slug}/index.html`, `tests/e2e/pilots/${slug}.ts`, extraSpec].filter(
  (file) => fs.existsSync(path.join(root, file)),
);
const tsconfig = path.join(work, 'tsconfig.json');
fs.writeFileSync(
  tsconfig,
  JSON.stringify({
    extends: '../../tsconfig.json',
    include: ['src/engine', ...sources.filter((file) => !file.endsWith('.html'))].map((p) => `../../${p}`),
  }),
);

const env = {
  ...process.env,
  GAME: slug,
  OUT_DIR: path.join(work, 'dist'),
  PORT: String(4300 + index),
};

function run(label: string, command: string, args: string[]): void {
  console.log(`\n> ${label}`);
  const { status } = spawnSync('npx', [command, ...args], { cwd: root, env, stdio: 'inherit' });
  if (status !== 0) {
    console.error(`\n${label} failed`);
    process.exit(status ?? 1);
  }
}

run('Types', 'tsc', ['--noEmit', '-p', tsconfig]);
run('Lint', 'biome', ['check', ...sources]);
run('Unit tests', 'vitest', ['run', `src/games/${slug}`]);
run('Build', 'vite', ['build', '--logLevel', 'warn']);
if (!quick) run('Browser tests', 'playwright', ['test', 'games.spec', `extra/${slug}`, ...playwrightArgs]);
console.log(`\n${slug}: all checks passed`);
