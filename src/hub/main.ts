import { loadAnalytics } from '../engine/analytics.ts';
import type { Insets } from '../engine/fit.ts';
import { bestScore, lastPlayed, setLastPlayed } from '../engine/storage.ts';
import { GAMES, type GameEntry, type Slug } from '../manifest.ts';
import { setUpBossMode } from './boss.ts';
import type { Ring } from './ring.ts';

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

function dressCards(): { element: HTMLElement; game: GameEntry }[] {
  const last = lastPlayed();
  return GAMES.map((game) => {
    const element = document.querySelector<HTMLElement>(`.card[data-slug="${game.slug}"]`);
    const art = element?.querySelector('.card__art');
    const facts = element?.querySelector('.card__facts');
    if (!element || !art || !facts) throw new Error(`No card for ${game.slug}`);
    const age = now - Date.parse(game.released);
    if (age >= 0 && age <= NEW_FOR) art.append(badge('New', 'badge--new'));
    if (last === game.slug) art.append(badge('Resume', 'badge--resume'));
    const best = bestScore(game.slug);
    if (best > 0) facts.append(badge(`Best ${best.toLocaleString('en-US')}`, 'badge--best'));
    element.addEventListener('click', () => setLastPlayed(game.slug));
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

/** The part of the first screen that has no words on it: beside them when wide, between them when narrow. */
function freeSpace(): Insets {
  const hero = byId('hero').getBoundingClientRect();
  const words = byId('words').getBoundingClientRect();
  const pick = byId('pick').getBoundingClientRect();
  if (hero.width > 900) {
    return { top: hero.height * 0.12, right: 0, bottom: hero.height * 0.04, left: words.right - hero.left };
  }
  return { top: words.bottom - hero.top + 8, right: 0, bottom: hero.bottom - pick.top + 4, left: 0 };
}

function setUpPick(): void {
  let current = today;
  let ring: Ring | null = null;
  const play = byId<HTMLAnchorElement>('pick-play');
  const show = (index: number) => {
    current = (index + GAMES.length) % GAMES.length;
    const game = GAMES[current] ?? GAMES[0];
    byId('pick-tag').style.visibility = current === today ? 'visible' : 'hidden';
    byId('pick-title').textContent = game.title;
    byId('pick-hook').textContent = game.hook;
    play.href = `/${game.slug}/`;
    play.dataset.slug = game.slug;
  };
  const step = (by: number) => {
    show(current + by);
    ring?.turnTo(current);
  };
  play.addEventListener('click', () => setLastPlayed(play.dataset.slug as Slug));
  byId('previous').addEventListener('click', () => step(-1));
  byId('next').addEventListener('click', () => step(1));
  byId('hero').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else return;
    e.preventDefault();
  });
  show(today);

  // The page is complete without the scene, so it waits until everything else has settled.
  const load = async () => {
    try {
      const { createRing } = await import('./ring.ts');
      ring = await createRing(byId('scene'), { free: freeSpace, onTurn: show, onOpen: () => play.click() });
      ring.turnTo(current);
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
setUpPick();
setUpBossMode(byId('boss-button'), byId('boss'));
