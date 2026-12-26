import { el, type Shell } from '../../engine/shell.ts';
import type { Command, Mark, Mode } from './sim.ts';

const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

interface Handlers {
  key(command: Command): void;
  mode(mode: Mode): void;
  hard(): void;
  stats(): void;
}

/** The on-screen keyboard and the round's options. They sit where other games have their touch buttons. */
export function createControls(shell: Shell, on: Handlers) {
  const keys = new Map<string, HTMLButtonElement>();

  // Pressing a button with the mouse must not focus it, or Enter would press it again instead of submitting.
  shell.controls.addEventListener('mousedown', (e) => e.preventDefault());
  shell.controls.addEventListener('contextmenu', (e) => e.preventDefault());

  function key(code: string, label: string, name: string, command: Command): HTMLButtonElement {
    const cap = el('span', {}, label);
    const button = el('button', { class: 'key', type: 'button', 'data-code': code, 'aria-label': name }, cap);
    button.addEventListener('pointerdown', (e) => {
      if (e.button === 0) on.key(command);
    });
    // Without a pointer: Enter or Space on a focused key, or a screen reader.
    button.addEventListener('click', (e) => {
      if (e.detail === 0) on.key(command);
    });
    keys.set(code, button);
    return button;
  }

  const rows = ROWS.map((letters) =>
    el(
      'div',
      { class: 'keyboard__row' },
      ...[...letters].map((letter) => key(`Key${letter}`, letter, letter, { type: 'letter', letter })),
    ),
  );
  const enter = key('Enter', 'Enter', 'Enter', { type: 'submit' });
  const erase = key('Backspace', '\u232B', 'Backspace', { type: 'erase' });
  enter.classList.add('key--wide');
  erase.classList.add('key--wide', 'key--erase');
  rows[2]?.prepend(enter);
  rows[2]?.append(erase);

  function option(label: string, run: () => void): HTMLButtonElement {
    const button = el('button', { class: 'option', type: 'button' }, label);
    button.addEventListener('click', () => {
      run();
      button.blur();
    });
    return button;
  }
  const modes: Record<Mode, HTMLButtonElement> = {
    daily: option('Daily', () => on.mode('daily')),
    free: option('Free play', () => on.mode('free')),
  };
  const hard = option('Hard', on.hard);
  hard.setAttribute('aria-label', 'Hard mode');
  const stats = option('Stats', on.stats);

  shell.controls.classList.add('controls--always', 'writing');
  shell.controls.append(
    el('div', { class: 'options', role: 'group', 'aria-label': 'Game mode' }, modes.daily, modes.free),
    el('div', { class: 'keyboard', role: 'group', 'aria-label': 'Keyboard' }, ...rows),
    el('div', { class: 'options options--right' }, hard, stats),
  );

  return {
    /** Colours the letters by what is known about them. */
    mark(known: ReadonlyMap<string, Mark>): void {
      for (const letter of ROWS.join('')) {
        const button = keys.get(`Key${letter}`);
        const mark = known.get(letter);
        if (!button || button.dataset.mark === mark) continue;
        if (mark) button.dataset.mark = mark;
        else delete button.dataset.mark;
        button.setAttribute('aria-label', mark ? `${letter}, ${mark}` : letter);
      }
    },
    /** Dips a key, for typing on a real keyboard. */
    dip(code: string): void {
      const button = keys.get(code);
      if (!button) return;
      button.classList.remove('is-hit');
      void button.offsetWidth;
      button.classList.add('is-hit');
    },
    show(mode: Mode, isHard: boolean): void {
      modes.daily.setAttribute('aria-pressed', String(mode === 'daily'));
      modes.free.setAttribute('aria-pressed', String(mode === 'free'));
      hard.setAttribute('aria-pressed', String(isHard));
    },
  };
}
