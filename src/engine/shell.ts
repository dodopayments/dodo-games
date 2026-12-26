import './shell.css';
import type { AudioEngine } from './audio.ts';
import type { Input } from './input.ts';
import { type IconName, iconSvg } from './labels.ts';

export type Tone = 'plain' | 'good' | 'bad';

type Child = Node | string | null | undefined | false;

/** Small DOM builder. Text always goes in as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === true) node.setAttribute(name, '');
    else if (value !== false && value !== undefined) node.setAttribute(name, value);
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

export interface Stat {
  set(value: string | number): void;
  show(visible: boolean): void;
}

export interface Meter {
  /** 0 to 1. */
  set(value: number, color?: string): void;
  /** For bars that change owner, such as a boss's health. */
  name(label: string): void;
  show(visible: boolean): void;
}

export interface PadSpec {
  /** Key code this button stands in for, so games only ever handle keys. */
  code: string;
  label: string;
  icon?: IconName;
  /** Show the label under the icon as well as to screen readers. */
  text?: boolean;
  /** Fill colour. Ink when left out. */
  color?: string;
}

export interface MenuAction {
  label: string;
  main?: boolean;
  href?: string;
  run?: () => void;
}

export interface Offer {
  id: string;
  title: string;
  text: string;
  price?: string;
  icon: IconName;
  color?: string;
  disabled?: boolean;
}

export interface Choices {
  label: string;
  items: { id: string; label: string; note?: string }[];
  selected: string;
  onChange: (id: string) => void;
}

export interface MenuSpec {
  id: string;
  title: string;
  eyebrow?: string;
  body?: string;
  score?: string;
  facts?: { label: string; value: string }[];
  choices?: Choices;
  offers?: { items: Offer[]; onPick: (id: string) => void };
  actions?: MenuAction[];
  keys?: { keys: string[]; text: string }[];
  touch?: string;
  big?: boolean;
}

/** Ignore taps this soon after a menu opens, so mashing a game key cannot skip the score screen. */
const ARM_MS = 380;

export class Shell {
  readonly root: HTMLElement;
  readonly overlay = el('div', { class: 'overlay' });
  onPause: () => void = () => {};
  /** Called when the free area changes, with the HUD and control heights in CSS pixels. */
  onLayout: (top: number, bottom: number) => void = () => {};
  private readonly stats = el('dl', { class: 'stats' });
  private readonly meters = el('div', { class: 'meters' });
  private readonly badgeBox = el('div', { class: 'badge' });
  private readonly toasts = el('div', { class: 'toasts' });
  /** Holds the touch buttons. A game may put its own controls here: the play area makes room for them. */
  readonly controls = el('div', { class: 'controls' });
  private readonly live = el('div', { class: 'sr-only', 'aria-live': 'polite' });
  private readonly hud: HTMLElement;
  private readonly middle: HTMLElement;
  private readonly pauseButton: HTMLButtonElement;
  private bannerBox: HTMLElement | null = null;
  private menu: HTMLElement | null = null;
  private returnFocus: HTMLElement | null = null;

  constructor(root: HTMLElement, audio: AudioEngine) {
    this.root = root;
    root.classList.add('game');
    const back = el('a', { class: 'round', href: '/', 'aria-label': 'Back to the arcade' }, iconSvg('back'));
    const mute = el('button', { class: 'round', type: 'button', id: 'mute' });
    const drawMute = () => {
      mute.replaceChildren(iconSvg(audio.muted ? 'muted' : 'sound'));
      mute.setAttribute('aria-label', audio.muted ? 'Turn sound on' : 'Turn sound off');
      mute.setAttribute('aria-pressed', String(audio.muted));
    };
    drawMute();
    mute.addEventListener('click', () => {
      audio.setMuted(!audio.muted);
      drawMute();
      mute.blur();
    });
    this.pauseButton = el(
      'button',
      { class: 'round', type: 'button', id: 'pause', 'aria-label': 'Pause', hidden: true },
      iconSvg('pause'),
    );
    this.pauseButton.addEventListener('click', () => this.onPause());
    this.middle = el('div', { class: 'hud__middle' }, this.stats, this.meters, this.badgeBox);
    this.hud = el(
      'header',
      { class: 'hud' },
      el('div', { class: 'hud__side' }, back),
      this.middle,
      el('div', { class: 'hud__side' }, this.pauseButton, mute),
    );
    this.overlay.append(this.hud, this.toasts, this.controls, this.live);
    root.append(this.overlay);
    // The play surface behind takes over every press it sees, and the button would never get its click or release.
    this.overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
    const observer = new ResizeObserver(() => this.layout());
    observer.observe(this.hud);
    observer.observe(this.controls);
  }

  private layout(): void {
    const bottom = this.controls.offsetHeight;
    this.root.style.setProperty('--controls-height', `${bottom}px`);
    this.onLayout(this.hud.offsetHeight + 8, bottom);
  }

  /** `extra` stats are hidden on narrow screens. */
  stat(id: string, label: string, options: { main?: boolean; extra?: boolean } = {}): Stat {
    const value = el('dd', { id });
    const box = el('div', { class: 'stat' }, el('dt', {}, label), value);
    box.classList.toggle('stat--main', options.main ?? false);
    box.classList.toggle('stat--extra', options.extra ?? false);
    this.stats.append(box);
    let shown = '';
    return {
      set: (next) => {
        const text = typeof next === 'number' ? next.toLocaleString('en-US') : next;
        if (text === shown) return;
        shown = text;
        value.textContent = text;
        if (!options.main) return;
        value.classList.remove('is-bumped');
        void value.offsetWidth;
        value.classList.add('is-bumped');
      },
      show: (visible) => {
        box.hidden = !visible;
      },
    };
  }

  meter(label: string, color?: string): Meter {
    const fill = el('div', { class: 'meter__fill' });
    const caption = el('span', {}, label);
    const box = el('div', { class: 'meter' }, caption, el('div', { class: 'meter__track' }, fill));
    if (color) fill.style.setProperty('--fill', color);
    this.meters.append(box);
    return {
      set: (value, next) => {
        fill.style.transform = `scaleX(${Math.min(1, Math.max(0, value))})`;
        if (next) fill.style.setProperty('--fill', next);
      },
      name: (next) => {
        if (caption.textContent !== next) caption.textContent = next;
      },
      show: (visible) => {
        box.hidden = !visible;
      },
    };
  }

  /** A row of icons that empties as lives are lost. */
  lives(label: string, icon: IconName, max: number): { set(left: number): void } {
    const icons = Array.from({ length: max }, () => iconSvg(icon));
    const box = el('div', { class: 'lives', role: 'img' }, ...icons);
    this.meters.append(box);
    let shown = -1;
    return {
      set: (left) => {
        if (left === shown) return;
        shown = left;
        box.setAttribute('aria-label', `${label}: ${left}`);
        icons.forEach((svg, i) => {
          svg.classList.toggle('is-lost', i >= left);
        });
      },
    };
  }

  /** The lime tag under the stats, for combos and active power-ups. Empty text hides it. */
  badge(text: string): void {
    if (this.badgeBox.textContent !== text) this.badgeBox.textContent = text;
  }

  toast(text: string, tone: Tone = 'plain'): void {
    if (this.toasts.childElementCount >= 2) this.toasts.firstElementChild?.remove();
    const toast = el('div', { class: `toast toast--${tone}` }, text);
    this.toasts.append(toast);
    this.announce(text);
    setTimeout(() => toast.remove(), 1700);
  }

  banner(title: string, note?: string, ms = 1500): void {
    this.bannerBox?.remove();
    const banner = el('div', { class: 'banner' }, el('strong', {}, title), note && el('span', {}, note));
    this.bannerBox = banner;
    this.overlay.append(banner);
    this.announce(note ? `${title}. ${note}` : title);
    setTimeout(() => banner.remove(), ms);
  }

  /** Text for screen readers only. */
  announce(text: string): void {
    this.live.textContent = text;
  }

  /** Touch buttons, one array per side. `always` also shows them to mouse users. */
  pads(
    input: Input,
    groups: PadSpec[][],
    options: { always?: boolean } = {},
  ): Map<string, HTMLButtonElement> {
    const buttons = new Map<string, HTMLButtonElement>();
    this.controls.classList.toggle('controls--always', options.always ?? false);
    for (const specs of groups) {
      const side = el('div', { class: 'controls__group' });
      for (const spec of specs) {
        const pad = el(
          'button',
          { class: 'pad', type: 'button', 'aria-label': spec.label, 'data-code': spec.code },
          spec.icon && iconSvg(spec.icon),
          (spec.text || !spec.icon) && spec.label,
        );
        if (spec.color) pad.style.setProperty('--pad', spec.color);
        const lift = () => {
          pad.classList.remove('is-down');
          input.release(spec.code);
        };
        pad.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          pad.setPointerCapture(e.pointerId);
          pad.classList.add('is-down');
          input.press(spec.code);
        });
        pad.addEventListener('pointerup', lift);
        pad.addEventListener('pointercancel', lift);
        pad.addEventListener('contextmenu', (e) => e.preventDefault());
        buttons.set(spec.code, pad);
        side.append(pad);
      }
      this.controls.append(side);
    }
    return buttons;
  }

  setPhase(phase: 'menu' | 'playing' | 'paused' | 'over', untimed: boolean): void {
    this.pauseButton.hidden = phase !== 'playing' || untimed;
    this.controls.style.visibility = phase === 'playing' ? 'visible' : 'hidden';
    this.middle.style.visibility = phase === 'menu' ? 'hidden' : 'visible';
  }

  get menuOpen(): boolean {
    return this.menu !== null;
  }

  /** Size of the open menu, so the scene can slide out from behind it. */
  menuSize(): { width: number; height: number } {
    return { width: this.menu?.offsetWidth ?? 0, height: this.menu?.offsetHeight ?? 0 };
  }

  /** Opening a panel that is already open (same `id`) updates it in place, for shops that stay up. */
  openMenu(spec: MenuSpec): void {
    const update = this.menu?.id === spec.id;
    this.closeMenu();
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const titleId = `${spec.id}-title`;
    const armed: HTMLButtonElement[] = [];
    const arm = (button: HTMLButtonElement) => {
      button.disabled = true;
      armed.push(button);
      return button;
    };

    const actions = (spec.actions ?? []).map((action) => {
      const className = action.main ? 'button button--main' : 'button';
      if (action.href) return el('a', { class: className, href: action.href }, action.label);
      const button = arm(el('button', { class: className, type: 'button' }, action.label));
      button.addEventListener('click', () => action.run?.());
      return button;
    });

    const offers = spec.offers?.items.map((offer) => {
      const button = el(
        'button',
        { class: 'offer', type: 'button', 'data-offer': offer.id },
        el('span', { class: 'offer__icon' }, iconSvg(offer.icon)),
        el('strong', {}, offer.title),
        el('span', { class: 'offer__price' }, offer.price ?? ''),
        el('span', { class: 'offer__text' }, offer.text),
      );
      if (offer.color) button.style.setProperty('--offer', offer.color);
      if (offer.disabled) button.disabled = true;
      else arm(button);
      button.addEventListener('click', () => spec.offers?.onPick(offer.id));
      return button;
    });

    const choices = spec.choices;
    const choiceBox =
      choices &&
      el(
        'fieldset',
        { class: 'choices' },
        el('legend', {}, choices.label),
        ...choices.items.map((item) => {
          const radio = el('input', { type: 'radio', name: spec.id, value: item.id });
          radio.checked = item.id === choices.selected;
          radio.addEventListener('change', () => choices.onChange(item.id));
          return el(
            'label',
            { class: 'choice' },
            radio,
            el('span', {}, item.label, item.note && el('small', {}, item.note)),
          );
        }),
      );

    const heading = spec.big ? 'h1' : 'h2';
    const titleClass = spec.big ? 'menu__title' : 'menu__title menu__title--small';
    const menu = el(
      'section',
      { class: 'menu', id: spec.id, role: 'dialog', 'aria-labelledby': titleId },
      spec.eyebrow && el('p', { class: 'menu__eyebrow' }, spec.eyebrow),
      el(heading, { class: titleClass, id: titleId }, spec.title),
      spec.score && el('p', { class: 'menu__score' }, spec.score),
      spec.body && el('p', { class: 'menu__body' }, spec.body),
      spec.facts &&
        spec.facts.length > 0 &&
        el(
          'dl',
          { class: 'menu__facts' },
          ...spec.facts.map((fact) => el('div', {}, el('dt', {}, fact.label), el('dd', {}, fact.value))),
        ),
      choiceBox,
      offers && el('div', { class: 'offers' }, ...offers),
      actions.length > 0 && el('div', { class: 'menu__actions' }, ...actions),
      spec.keys &&
        el(
          'ul',
          { class: 'keys only-keys', 'aria-label': 'Controls' },
          ...spec.keys.map((k) => el('li', {}, ...k.keys.map((key) => el('kbd', {}, key)), k.text)),
        ),
      spec.touch && el('p', { class: 'menu__body only-touch' }, spec.touch),
    );
    this.menu = menu;
    this.root.append(menu);
    if (update) menu.style.animation = 'none';
    const ready = () => {
      if (this.menu !== menu) return;
      for (const button of armed) button.disabled = false;
      menu.dataset.ready = 'true';
      const first = menu.querySelector<HTMLElement>('.button--main, .offer:not(:disabled), .button');
      first?.focus({ preventScroll: true, focusVisible: !matchMedia('(pointer: coarse)').matches });
    };
    if (update) ready();
    else setTimeout(ready, ARM_MS);
  }

  closeMenu(): void {
    if (!this.menu) return;
    this.menu.remove();
    this.menu = null;
    // Focus on a HUD button would make Space press it instead of playing.
    if (this.returnFocus && !this.returnFocus.closest('.menu')) this.returnFocus.blur();
    this.returnFocus = null;
  }
}
