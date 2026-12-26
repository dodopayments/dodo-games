import { expect, type Page, test } from '@playwright/test';
import type { State } from '../../../src/games/api-wordle-dodo/sim.ts';
import { Player } from '../player.ts';
import { watch } from '../watch.ts';

const game_name = 'API Wordle Dodo';
/** The daily for this date is #20813 SHIFT, on the old site too. */
const TODAY = new Date(2026, 11, 26, 12);
/** What the old site copies after these three guesses. */
const GUESSES = ['TRADE', 'MONEY', 'SHIFT'];
const SHARED = 'API Wordle Dodo #20813 3/6\n\n🟨⬛⬛⬛⬛\n⬛⬛⬛⬛⬛\n🟩🟩🟩🟩🟩';
/** Saved by the old site after the daily of the day before. */
const RUNNING =
  '{"games":9,"wins":8,"currentStreak":4,"maxStreak":6,"guessDist":[0,1,3,2,1,1],"lastDailyDay":20812,"lastDailyWon":true}';

const open = async (page: Page): Promise<Player<State>> => {
  await page.clock.setFixedTime(TODAY);
  await page.goto('/api-wordle-dodo/?seed=7&quality=medium');
  await expect
    .poll(() => page.evaluate(() => window.__dodo?.phase), { timeout: 30_000 })
    .toMatch(/playing|over/);
  return new Player<State>(page);
};

/** What an earlier visit left behind. */
const saved = (page: Page, stats: string) =>
  page.addInitScript((value) => {
    if (localStorage.getItem('dodo_wordle_stats') === null) localStorage.setItem('dodo_wordle_stats', value);
  }, stats);

const stored = (page: Page, key: string) => page.evaluate((name) => localStorage.getItem(name), key);
const stats = async (page: Page) => JSON.parse((await stored(page, 'dodo_wordle_stats')) ?? '');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

const sent = (page: Page, name: string) =>
  page.evaluate(
    (wanted) =>
      (window.dataLayer ?? [])
        .map((entry) => Array.from(entry as ArrayLike<unknown>))
        .filter((entry) => entry[0] === 'event' && entry[1] === wanted)
        .map((entry) => entry[2]),
    name,
  );

/** Types a word and submits it. */
async function enter(player: Player<State>, word: string): Promise<void> {
  for (const letter of word) await player.press(letter.toLowerCase());
  await player.press('Enter');
}

/** Plays accepted words, waiting for each row to lie still. */
async function guess(player: Player<State>, ...words: string[]): Promise<void> {
  for (const word of words) {
    await enter(player, word);
    await expect.poll(async () => (await player.look()).state.guesses.at(-1)).toBe(word);
    await expect.poll(async () => (await player.look()).state.phase).not.toBe('turning');
  }
}

const board = (state: State) => ({ guesses: state.guesses, marks: state.marks, phase: state.phase });

test('shares the old text, and a finished daily comes back without counting twice', async ({
  context,
  page,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const seen = await watch(context, page);
  await saved(page, RUNNING);
  const player = await open(page);
  await expect(page.locator('#streak')).toHaveText('4');
  await guess(player, ...GUESSES);
  await expect(page.locator('#over[data-ready]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#over')).toContainText('SHIFT');
  const { state: finished } = await player.look();

  await button(page, 'Share result').click();
  await expect(page.locator('.toast')).toHaveText('Copied to the clipboard');
  expect(await copied(page)).toBe(SHARED);
  expect(await sent(page, 'share_score')).toEqual([{ game_name, platform: 'clipboard' }]);
  expect(await sent(page, 'game_over')).toEqual([
    { game_name, score: 3, won: true, mode: 'daily', streak: 5 },
  ]);
  expect(await sent(page, 'new_high_score')).toEqual([{ game_name, score: 6 }]);

  const recorded = await stored(page, 'dodo_wordle_stats');
  expect(recorded).toBe(
    '{"games":10,"wins":9,"currentStreak":5,"maxStreak":6,"guessDist":[0,1,4,2,1,1],"lastDailyDay":20813,"lastDailyWon":true}',
  );
  expect(await stored(page, 'dodo_api-wordle-dodo_highscore')).toBe('6');

  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.reload();
  await expect(page.locator('#over[data-ready]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#over')).toContainText('Come back tomorrow');
  expect(board((await player.look()).state)).toEqual(board(finished));
  await expect(page.locator('#streak')).toHaveText('5');
  expect(await stored(page, 'dodo_wordle_stats')).toBe(recorded);
  expect(await sent(page, 'game_over')).toEqual([]);
  await button(page, 'Share result').click();
  await expect.poll(() => copied(page)).toBe(SHARED);
  expect(seen.errors).toEqual([]);
});

test('a daily finished on the old site stays finished and keeps the streak', async ({ context, page }) => {
  await watch(context, page);
  const played = RUNNING.replace('20812', '20813');
  await saved(page, played);
  const player = await open(page);
  await expect(page.locator('#over')).toContainText('Daily solved!');
  await expect(page.locator('#over')).toContainText('SHIFT');
  await expect(button(page, 'Share result')).toHaveCount(0);
  await expect(page.locator('#streak')).toHaveText('4');
  expect((await player.look()).state).toMatchObject({ phase: 'won', guesses: [] });
  expect(await stored(page, 'dodo_wordle_stats')).toBe(played);
});

test('hard mode refuses a guess that drops a hint, and locks after the first guess', async ({
  context,
  page,
}) => {
  await watch(context, page);
  const player = await open(page);
  const hard = button(page, 'Hard mode');
  await hard.click();
  await expect(hard).toHaveAttribute('aria-pressed', 'true');

  await guess(player, 'TRADE');
  await enter(player, 'MONEY');
  await expect(page.locator('.toast--bad')).toHaveText('Hard mode: guess must contain T.');
  expect((await player.look()).state).toMatchObject({ guesses: ['TRADE'], typed: 'MONEY', hard: true });

  await hard.click();
  await expect(page.locator('.toast--bad').last()).toHaveText('Hard mode locks after your first guess');
  await expect(hard).toHaveAttribute('aria-pressed', 'true');

  for (let i = 0; i < 5; i++) await player.press('Backspace');
  await guess(player, 'STOCK');
  expect((await player.look()).state.guesses).toEqual(['TRADE', 'STOCK']);
});

test('free play deals a new word every time and counts in the statistics', async ({ context, page }) => {
  await watch(context, page);
  const player = await open(page);
  const words = [(await player.look()).state.target];
  await button(page, 'Free play').click();
  for (let round = 0; round < 2; round++) {
    await expect
      .poll(async () => (await player.look()).state)
      .toMatchObject({ mode: 'free', phase: 'typing', guesses: [] });
    const { target } = (await player.look()).state;
    expect(target).not.toBe(words.at(-1));
    words.push(target);
    await guess(player, target);
    await expect(page.locator('#over[data-ready]')).toBeVisible({ timeout: 15_000 });
    await button(page, 'New word').click();
  }
  await expect.poll(async () => (await sent(page, 'game_start')).length).toBe(4);
  expect(await sent(page, 'game_start')).toEqual(
    ['daily', 'free', 'free', 'free'].map((difficulty) => ({ game_name, difficulty })),
  );
  // The daily is still open: only finishing it sets its day.
  expect(await stats(page)).toMatchObject({ games: 2, guessDist: [2, 0, 0, 0, 0, 0], lastDailyDay: null });

  await button(page, 'Stats').click();
  await expect(page.locator('#stats .wins li').first()).toHaveText('12');
  await page.keyboard.press('Escape');
  await expect(page.locator('#stats')).toHaveCount(0);
  await button(page, 'Daily').click();
  await expect
    .poll(async () => (await player.look()).state)
    .toMatchObject({ mode: 'daily', phase: 'typing', target: words[0] });
});

test('the on-screen keyboard shows what is known and is big enough at 360 px', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await watch(context, page);
  const player = await open(page);
  const key = (letter: string) => page.locator(`[data-code="Key${letter}"]`);
  for (const letter of 'STOCK') await player.tapPad(`Key${letter}`);
  await player.tapPad('Backspace');
  expect((await player.look()).state.typed).toBe('STOC');
  await player.tapPad('KeyK');
  await player.tapPad('Enter');
  await expect(key('K')).toHaveAttribute('aria-label', 'K, absent');
  await expect(key('S')).toHaveAttribute('data-mark', 'correct');
  await expect(key('T')).toHaveAttribute('data-mark', 'present');
  await expect(key('A')).not.toHaveAttribute('data-mark');
  for (const box of await Promise.all(['Q', 'P', 'Z'].map((letter) => key(letter).boundingBox()))) {
    expect(box?.width).toBeGreaterThanOrEqual(34);
    expect(box?.height).toBeGreaterThanOrEqual(42);
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  }
  await context.close();
});
