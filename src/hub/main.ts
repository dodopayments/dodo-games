import { loadAnalytics } from '../engine/analytics.ts';
import type { Insets } from '../engine/fit.ts';
import { reducedMotion } from '../engine/motion.ts';
import { bestScore, lastPlayed, setLastPlayed } from '../engine/storage.ts';
import { GAMES, type GameEntry, type Slug } from '../manifest.ts';
import type { Arcade, Move } from './arcade.ts';
import { setUpBossMode } from './boss.ts';
import { setUpReceipt } from './receipt.ts';
import { Codes, markFound, type Secret, secretsLine } from './secrets.ts';

const NEW_FOR = 90 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}`);
  return element as T;
}

const now = Date.now();
const today = Math.floor(now / DAY) % GAMES.length;

function badge(text: string, className: string): HTMLElement {
  const element = document.createElement('span');
  element.className = `badge ${className}`;
  element.textContent = text;
  return element;
}

/** Plays the game's footage in its card while a mouse rests on it. */
function playOnHover(card: HTMLElement, art: Element, slug: Slug): void {
  let video: HTMLVideoElement | null = null;
  let wait = 0;
  card.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse' || reducedMotion()) return;
    wait = window.setTimeout(() => {
      const next = document.createElement('video');
      next.muted = next.loop = next.playsInline = true;
      next.src = `/assets/loops/${slug}.mp4`;
      next.addEventListener('playing', () => next.classList.add('is-playing'), { once: true });
      next.autoplay = true;
      art.append(next);
      video = next;
    }, 120);
  });
  card.addEventListener('pointerleave', () => {
    clearTimeout(wait);
    video?.remove();
    video = null;
  });
}

function dressCards(): { element: HTMLElement; game: GameEntry }[] {
  const last = lastPlayed();
  return GAMES.map((game) => {
    const element = document.querySelector<HTMLElement>(`.card[data-slug="${game.slug}"]`);
    const art = element?.querySelector('.card__art');
    const facts = element?.querySelector('.card__facts');
    if (!element || !art || !facts) throw new Error(`No card for ${game.slug}`);
    const age = now - Date.parse(game.released);
    if (age >= 0 && age <= NEW_FOR) facts.append(badge('New', 'badge--new'));
    if (last === game.slug) facts.append(badge('Resume', 'badge--resume'));
    const best = bestScore(game.slug);
    if (best > 0) facts.append(badge(`Best ${best.toLocaleString('en-US')}`, 'badge--best'));
    element.addEventListener('click', () => setLastPlayed(game.slug));
    playOnHover(element, art, game.slug);
    return { element, game };
  });
}

function setUpSearch(cards: { element: HTMLElement; game: GameEntry }[]): void {
  const search = byId<HTMLInputElement>('search');
  const genres = [...byId('genres').querySelectorAll('button')];
  let genre = '';
  const apply = () => {
    const words = search.value.trim().toLowerCase();
    let shown = 0;
    for (const { element, game } of cards) {
      const text = `${game.title} ${game.hook} ${game.genre}`.toLowerCase();
      const visible = (!genre || game.genre === genre) && text.includes(words);
      element.hidden = !visible;
      if (visible) shown++;
    }
    byId('idea').hidden = genre !== '' || words !== '';
    byId('empty').hidden = shown > 0;
    byId('count').textContent = shown === 1 ? '1 game' : `${shown} games`;
  };
  search.addEventListener('input', apply);
  for (const button of genres) {
    button.addEventListener('click', () => {
      genre = button.dataset.genre ?? '';
      for (const other of genres) other.setAttribute('aria-pressed', String(other === button));
      apply();
    });
  }
  apply();
}

/** The same condition puts the machine between the words in hub.css. */
const stacked = matchMedia('(width <= 900px) and (orientation: portrait), (width <= 560px)');
const wide = () => !stacked.matches;

/** The part of the first screen that has no words on it: beside them when wide, between them when narrow. */
function freeSpace(): Insets {
  const hero = byId('hero').getBoundingClientRect();
  const words = byId('words').getBoundingClientRect();
  const pick = byId('pick').getBoundingClientRect();
  if (wide()) return { top: 0, right: hero.width * 0.03, bottom: 0, left: words.right - hero.left };
  return { top: words.bottom - hero.top + 8, right: 0, bottom: hero.bottom - pick.top + 4, left: 0 };
}

const MOVES: Record<string, Move> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  a: 'a',
  b: 'b',
};

function setUpMachine(): void {
  let current = today;
  let arcade: Arcade | null = null;
  const codes = new Codes();
  const printReceipt = setUpReceipt(byId('receipt'));
  const play = byId<HTMLAnchorElement>('pick-play');

  const show = (index: number) => {
    current = (index + GAMES.length) % GAMES.length;
    const game = GAMES[current] ?? GAMES[0];
    byId('pick-tag').textContent = current === today ? "Today's pick" : game.genre;
    byId('pick-title').textContent = game.title;
    byId('pick-hook').textContent = game.hook;
    play.href = `/${game.slug}/`;
    play.dataset.slug = game.slug;
    arcade?.showGame(game.slug);
  };
  const shuffle = () => show(current + 1 + Math.floor(Math.random() * (GAMES.length - 1)));

  const secrets: Record<Secret, () => void> = {
    coin: () => {
      arcade?.dropCoin();
      printReceipt();
    },
    dodo: () => arcade?.lightsOn(),
    sign: () => arcade?.breakSign(),
    runway: () => {
      window.scrollTo({ top: 0, behavior: 'instant' });
      arcade?.startRunway();
    },
  };
  const line = byId('secrets');
  line.textContent = secretsLine();
  const reveal = (name: Secret) => {
    // Without the machine only the receipt can appear.
    if (!arcade && name !== 'coin') return;
    secrets[name]();
    markFound(name);
    line.textContent = secretsLine();
  };

  play.addEventListener('click', () => setLastPlayed(play.dataset.slug as Slug));
  for (const [id, by, move] of [
    ['previous', -1, 'left'],
    ['next', 1, 'right'],
  ] as const) {
    byId(id).addEventListener('click', () => {
      arcade?.nudge(move);
      show(current + by);
    });
  }

  const byStick = (move: Move) => {
    if (move === 'left') show(current - 1);
    if (move === 'right') show(current + 1);
  };
  document.addEventListener('keydown', (e) => {
    const busy = e.target instanceof HTMLElement && e.target.closest('input, [role="dialog"]');
    if (busy || e.ctrlKey || e.metaKey || e.altKey || !byId('boss').hidden) return;
    const onControl = e.target instanceof HTMLElement && e.target.closest('a, button');
    if (!(onControl && (e.key === ' ' || e.key === 'Enter')) && arcade?.runwayKey(e.key)) {
      e.preventDefault();
      return;
    }
    const word = e.key.length === 1 ? codes.letter(e.key) : null;
    if (word) reveal(word);
    const move = MOVES[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!move) return;
    arcade?.nudge(move);
    if (codes.move(move)) reveal('runway');
    else byStick(move);
  });
  show(today);

  // The page is complete without the scene, so it waits until everything else has settled.
  const load = async () => {
    try {
      const { createArcade } = await import('./arcade.ts');
      arcade = await createArcade(byId('scene'), {
        free: freeSpace,
        wide,
        onMove: (move) => {
          if (codes.move(move)) reveal('runway');
          else if (move === 'a') play.click();
          else if (move === 'b') shuffle();
          else byStick(move);
        },
        onOpen: () => play.click(),
        onCoin: () => reveal('coin'),
        onDodo: () => reveal('dodo'),
        onSign: () => reveal('sign'),
        onRunwayEnd: () => show(current),
      });
      show(current);
      console.info(
        'You read consoles for fun, so here is the cheat sheet. Type coin, dodo or sign. Then up up down down left right left right B A.',
      );
    } catch (error) {
      console.warn('No 3D on this device, so the still picture stays.', error);
    }
  };
  const whenIdle = () =>
    'requestIdleCallback' in window ? requestIdleCallback(() => void load(), { timeout: 3000 }) : void load();
  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle, { once: true });
}

loadAnalytics();
setUpSearch(dressCards());
setUpMachine();
setUpBossMode(byId('boss-button'), byId('boss'));
