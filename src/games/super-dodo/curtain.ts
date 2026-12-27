import { clamp, easeInOutCubic } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { el, type Shell } from '../../engine/shell.ts';
import { LEVELS } from './levels.ts';
import type { State } from './sim.ts';

/** Steps before the end of the `bank` phase at which the sim sends `leave`. */
const LEAVE = 26;
const HOLD = 0.2;
const OPEN = 0.5;

/** Hides the cuts: a huge bank card that is swiped across between levels, and a short fade before another try. */
export function createCurtain(shell: Shell) {
  const place = el('strong', {});
  const count = el('span', {});
  const card = el('div', { class: 'swipe' }, el('div', { class: 'swipe__text' }, count, place));
  const fade = el('div', { class: 'fade' });
  const curtain = el('div', { class: 'curtain', 'aria-hidden': 'true' }, fade, card);
  shell.overlay.prepend(curtain);
  /** Seconds since the last cut of each kind. */
  let entered = 9;
  let back = 9;
  let shown = '';

  function draw(slide: number, dark: number): void {
    const calm = reducedMotion();
    const next = `${slide.toFixed(3)} ${dark.toFixed(3)} ${calm}`;
    if (next === shown) return;
    shown = next;
    card.style.visibility = Math.abs(slide) < 1 ? 'visible' : 'hidden';
    card.style.transform = calm ? 'none' : `translateX(${slide * 100}%)`;
    card.style.opacity = calm ? String(1 - Math.abs(slide)) : '1';
    fade.style.opacity = String(dark);
  }

  return {
    /** The next level is there. */
    enter: () => {
      entered = 0;
    },
    respawn: () => {
      back = 0;
    },
    clear: () => {
      entered = back = 9;
    },
    update(state: State, dt: number): void {
      entered += dt;
      back += dt;
      const { phase, wait, level } = state;
      const leaving = phase === 'bank' && wait <= LEAVE && level + 1 < LEVELS.length;
      const to = leaving ? level + 1 : level;
      const name = LEVELS[to]?.name ?? '';
      if (place.textContent !== name) {
        place.textContent = name;
        count.textContent = `Level ${to + 1} of ${LEVELS.length}`;
      }
      const slide = leaving
        ? 1 - easeInOutCubic(clamp((LEAVE - wait) / (LEAVE - 4), 0, 1))
        : -easeInOutCubic(clamp((entered - HOLD) / OPEN, 0, 1));
      const dying = phase === 'hurt' ? clamp((16 - wait) / 14, 0, 1) : 0;
      draw(slide, Math.max(dying, 1 - clamp(back / 0.3, 0, 1)));
    },
  };
}
