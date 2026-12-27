import { gameBySlug, type Slug } from '../manifest.ts';
import { type GameAnalytics, gameAnalytics, loadAnalytics } from './analytics.ts';
import { AudioEngine, type Cue, type Song } from './audio.ts';
import { Fx } from './fx.ts';
import { haptics } from './haptics.ts';
import { Input } from './input.ts';
import { createStepper } from './loop.ts';
import { seedFromUrl } from './params.ts';
import { createRng, type Rng } from './rng.ts';
import { type MenuAction, type MenuSpec, Shell } from './shell.ts';
import { type Look, Stage } from './stage.ts';
import { bestScore, saveBestScore, setLastPlayed } from './storage.ts';

/** Where the player is. Rules that wait for a choice (a shop, an upgrade) are phases of the sim, not of this. */
export type Phase = 'menu' | 'playing' | 'paused' | 'over';

export interface GameContext {
  slug: Slug;
  stage: Stage;
  shell: Shell;
  input: Input;
  audio: AudioEngine;
  fx: Fx;
  analytics: GameAnalytics;
  haptics: typeof haptics;
  /** Random numbers for looks only. The rules keep their own generator inside their state. */
  rng: Rng;
  readonly phase: Phase;
  /** Best score on record, including the current run once it has been saved. */
  readonly best: number;
  /** Saves a score right away, for games that do not wait for the end of the run. */
  saveBest(score: number): void;
  /** A list the runtime empties when a run starts, pauses, resumes or ends, so no stale tap acts later. */
  queue<T>(): Queue<T>;
  /** Opens a panel mid-run without stopping the sim. Input to the game stops until `closeDialog`. */
  dialog(spec: MenuSpec): void;
  closeDialog(): void;
  /** Rebuilds the state shown behind the start menu, after an option such as difficulty changed. */
  refresh(): void;
  /** Drops the current run, if any, and starts a new one. */
  restart(): void;
}

export interface Queue<T> {
  push(item: T): void;
  /** Everything pushed since the last call. */
  take(): T[];
}

export interface Result {
  /** Sent to analytics and shown as the final score. */
  score: number;
  /** Extra analytics fields. */
  extra?: Record<string, string | number | boolean>;
  /** Value kept as the best score, when it is not `score` itself. */
  best?: number;
  /** Overrides "did this run beat the old best". */
  newBest?: boolean;
  /** Label of the button that starts another run. `null` leaves it out, for games that bring their own. */
  again?: string | null;
  menu: Omit<MenuSpec, 'id' | 'actions'> & { actions?: MenuAction[] };
}

/** Every state counts its own steps, which is how tests tell a paused game from a running one. */
export interface BaseState {
  tick: number;
}

export interface Game<S extends BaseState, I, E> {
  /** Start menu copy. Leave out to open straight into play. `change` labels the button back to the options. */
  menu?: () => Omit<MenuSpec, 'id' | 'title' | 'actions' | 'big'> & {
    title?: string;
    start?: string;
    change?: string;
  };
  /** Fresh state for a run. */
  create(seed: number): S;
  /** Reads held keys and empties queues. Called once per step. */
  read(): I;
  /** Advances the rules by 1/60 s, changing `state` in place, and reports what happened. */
  step(state: S, input: I): E[];
  /** Plays the game by itself behind the start menu. Without it the menu shows a still opening state. */
  attract?(state: S): I;
  isOver(state: S): boolean;
  /** Draws one frame. Must not change `prev` or `curr`. */
  render(prev: S, curr: S, alpha: number, dt: number): void;
  /** Reacts to a rule event with sound, particles and text. `live` is false behind the start menu. */
  event(event: E, state: S, live: boolean): void;
  hud(state: S): void;
  /** Called when a run starts, after `create`. */
  started?(state: S): void;
  /** Difficulty or mode string for the `game_start` event. */
  mode?(): string;
  /** Called once when a run ends. Also called when `create` returns a finished state, which is not reported. */
  over(state: S): Result;
  /** Seconds between the run ending and the result panel, so the final moment can play out. */
  overDelay?: number;
  /** Set for games without a clock: no pause button, no pause key. */
  untimed?: boolean;
  /** Refit the camera. Runs on resize and whenever a new state is created. */
  layout(state: S): void;
  /** Screen position of things the player points at, for tests that use a real mouse. */
  targets?(state: S): Target[];
}

/** `id` is whatever the sim calls the thing. Positions are CSS pixels. */
export interface Target {
  id: number;
  x: number;
  y: number;
}

export interface GameOptions<S extends BaseState, I, E> {
  slug: Slug;
  look: Look;
  /** `light` uses ink text on the start and result panels, for bright scenes. */
  tone?: 'light' | 'dark';
  song: Song;
  cues?: Record<string, Cue>;
  setup(ctx: GameContext): Game<S, I, E>;
}

declare global {
  interface Window {
    /** Read-only view of the running game for tests and screen recordings. It cannot change anything. */
    __dodo?: Readonly<{
      slug: Slug;
      backend: string;
      quality: string;
      phase: Phase;
      best: number;
      cues: Record<string, number>;
      particles: number;
      shakes: number;
      /** The play area on screen, in CSS pixels. */
      area: { left: number; top: number; right: number; bottom: number };
      state: () => unknown;
      targets: () => Target[];
    }>;
    /** Dev server only: stage a rare moment (a boss, a late level) to look at it. Not in production builds. */
    __dodoDev?: { edit(change: (state: never) => void): void; freeze(frozen: boolean): void };
  }
}

const HOME: MenuAction = { label: 'All games', href: '/' };

function failBoot(message: string): void {
  const status = document.querySelector('.boot__status');
  if (!status) return;
  const back = document.createElement('a');
  back.href = '/';
  back.textContent = 'Back to the arcade';
  status.setAttribute('role', 'alert');
  status.replaceChildren(message, ' ', back);
}

/** Boots a game page: renderer, menus, fixed-step loop, pause, scores and analytics. */
export async function startGame<S extends BaseState, I, E>(options: GameOptions<S, I, E>): Promise<void> {
  const { slug } = options;
  loadAnalytics();
  setLastPlayed(slug);
  const host = document.getElementById('game');
  if (!host) throw new Error('The page has no #game element');
  let stage: Stage;
  try {
    stage = await Stage.create(host);
  } catch (error) {
    failBoot(
      'This browser could not start 3D graphics. Try turning on hardware acceleration, or another browser.',
    );
    throw error;
  }
  await run(options, host, stage);
}

async function run<S extends BaseState, I, E>(
  options: GameOptions<S, I, E>,
  host: HTMLElement,
  stage: Stage,
): Promise<void> {
  const { slug } = options;
  const entry = gameBySlug(slug);
  if (options.tone) host.dataset.tone = options.tone;
  const audio = new AudioEngine();
  if (options.cues) audio.define(options.cues);
  audio.setSong(options.song);
  const shell = new Shell(host, audio);
  const input = new Input(host);
  const fx = new Fx(stage, shell.overlay);
  const analytics = gameAnalytics(slug);
  stage.setLook(options.look);

  const seed = seedFromUrl();
  const newSeed = () => seed ?? Math.floor(Math.random() * 2 ** 32);
  const queues: unknown[][] = [];
  let phase: Phase = 'menu';
  let best = bestScore(slug);
  let bestAtStart = best;
  let overIn = 0;
  let pendingResult: Result | null = null;
  let renderLost = false;
  let prev: S;
  let curr: S;

  const context: GameContext = {
    slug,
    stage,
    shell,
    input,
    audio,
    fx,
    analytics,
    haptics,
    rng: createRng(newSeed() ^ 0x5eed),
    get phase() {
      return phase;
    },
    get best() {
      return best;
    },
    saveBest(score) {
      best = saveBestScore(slug, score);
    },
    queue<T>() {
      const items: T[] = [];
      queues.push(items);
      return { push: (item: T) => void items.push(item), take: () => items.splice(0) };
    },
    dialog(spec) {
      openPanel(spec);
      input.active = false;
      input.clear();
    },
    closeDialog() {
      closePanel();
      input.active = phase === 'playing';
    },
    refresh() {
      if (phase === 'menu') reset();
    },
    restart: () => begin(),
  };
  const game = options.setup(context);

  /** Slides the scene towards the part of the screen the panel leaves free. */
  function makeRoom(): void {
    if (!shell.menuOpen) {
      stage.slide = { x: 0, y: 0 };
      return;
    }
    const panel = shell.menuSize();
    const { width, height } = stage.viewport;
    stage.slide =
      panel.width < width * 0.8
        ? { x: panel.width * 0.42, y: 0 }
        : { x: 0, y: -Math.min(panel.height, height * 0.8) * 0.42 };
  }

  function openPanel(spec: MenuSpec): void {
    shell.openMenu(spec);
    makeRoom();
  }

  function closePanel(): void {
    shell.closeMenu();
    makeRoom();
  }

  function reset(): void {
    curr = game.create(newSeed());
    prev = structuredClone(curr);
    stepper.reset();
    game.layout(curr);
    game.hud(curr);
  }

  function enter(next: Phase): void {
    phase = next;
    input.active = next === 'playing';
    input.clear();
    for (const queue of queues) queue.length = 0;
    shell.setPhase(next, game.untimed ?? false);
  }

  function showMenu(): void {
    enter('menu');
    audio.duckMusic();
    shell.badge('');
    reset();
    const { start, change: _change, ...menu } = game.menu?.() ?? {};
    const facts = best > 0 ? [{ label: 'Best', value: best.toLocaleString('en-US') }] : [];
    openPanel({
      title: entry.title,
      body: entry.hook,
      facts,
      ...menu,
      id: 'start',
      big: true,
      actions: [{ label: start ?? 'Play', main: true, run: begin }, HOME],
    });
  }

  function begin(): void {
    closePanel();
    pendingResult = null;
    bestAtStart = best;
    enter('playing');
    reset();
    overIn = game.overDelay ?? 0.9;
    audio.playMusic();
    analytics.start(game.mode?.());
    game.started?.(curr);
    if (!game.isOver(curr)) return;
    enter('over');
    overIn = 0;
    pendingResult = game.over(curr);
  }

  function pause(): void {
    if (phase !== 'playing' || shell.menuOpen || game.untimed) return;
    enter('paused');
    audio.duckMusic();
    openPanel({
      id: 'paused',
      title: 'Paused',
      actions: [
        { label: 'Resume', main: true, run: resume },
        { label: 'Restart', run: begin },
        ...(game.menu ? [{ label: 'Quit run', run: showMenu }] : [HOME]),
      ],
    });
  }

  function resume(): void {
    closePanel();
    enter('playing');
    audio.playMusic();
  }

  function finish(): void {
    enter('over');
    audio.duckMusic();
    const result = game.over(curr);
    const kept = result.best ?? result.score;
    best = saveBestScore(slug, kept);
    const beaten = result.newBest ?? kept > bestAtStart;
    analytics.over(result.score, result.extra);
    if (beaten) analytics.highScore(kept);
    pendingResult = {
      ...result,
      menu: { ...result.menu, eyebrow: result.menu.eyebrow ?? (beaten ? 'New best' : undefined) },
    };
  }

  function showResult({ menu, again = 'Play again' }: Result): void {
    const options = game.menu?.();
    openPanel({
      ...menu,
      id: 'over',
      actions: [
        ...(again === null ? [] : [{ label: again, main: true, run: begin }]),
        ...(menu.actions ?? []),
        ...(options?.choices ? [{ label: options.change ?? 'Change options', run: showMenu }] : []),
        HOME,
      ],
    });
  }

  const stepper = createStepper({
    step() {
      prev = structuredClone(curr);
      const live = phase !== 'menu';
      const events = game.step(curr, !live && game.attract ? game.attract(curr) : game.read());
      for (const event of events) game.event(event, curr, live);
      if (!game.isOver(curr)) return;
      if (phase === 'menu') reset();
      else if (phase === 'playing') finish();
    },
    frame(alpha, dt) {
      fx.update(dt);
      game.render(prev, curr, alpha, dt);
      if (phase === 'playing' || phase === 'over') game.hud(curr);
      stage.render(dt, fx.shakeOffset);
    },
  });

  shell.onPause = pause;
  shell.onLayout = (top, bottom) => {
    stage.insets = { top, right: 16, bottom: Math.max(16, bottom + 8), left: 16 };
    game.layout(curr);
  };
  stage.onResize = () => {
    makeRoom();
    game.layout(curr);
  };
  stage.renderer.onDeviceLost = () => {
    renderLost = true;
    openPanel({
      id: 'lost',
      title: 'Graphics stopped',
      body: 'Your device reset its graphics. Reload to keep playing. Your best score is saved.',
      actions: [{ label: 'Reload', main: true, run: () => location.reload() }],
    });
  };
  window.addEventListener('keydown', (e) => {
    if ((e.code !== 'Escape' && e.code !== 'KeyP') || e.repeat || e.metaKey || e.ctrlKey) return;
    if (phase === 'playing') pause();
    else if (phase === 'paused') resume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });

  window.__dodo = Object.freeze({
    slug,
    backend: stage.backend,
    get quality() {
      return stage.quality;
    },
    get phase() {
      return phase;
    },
    get best() {
      return best;
    },
    get cues() {
      return Object.fromEntries(audio.played);
    },
    get particles() {
      return fx.emitted;
    },
    get shakes() {
      return fx.shakes;
    },
    get area() {
      return stage.playArea();
    },
    state: () => structuredClone(curr),
    targets: () => game.targets?.(curr) ?? [],
  });

  let held = false;
  if (import.meta.env.DEV) {
    window.__dodoDev = {
      edit(change) {
        change(curr as never);
        prev = structuredClone(curr);
      },
      freeze(frozen) {
        held = frozen;
      },
    };
  }

  curr = game.create(newSeed());
  prev = structuredClone(curr);
  game.layout(curr);
  game.render(prev, curr, 0, 0);
  await stage.warmUp();
  if (game.menu) showMenu();
  else begin();

  let last = performance.now();
  stage.renderer.setAnimationLoop((now: number) => {
    if (renderLost) return;
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    const moving =
      phase === 'playing' || phase === 'over' || (phase === 'menu' && game.attract !== undefined);
    stepper.advance(dt, moving && !fx.frozen && !held);
    if (!pendingResult) return;
    overIn -= Math.min(dt, 0.1);
    if (overIn > 0) return;
    const result = pendingResult;
    pendingResult = null;
    showResult(result);
  });
  const boot = document.getElementById('boot');
  boot?.classList.add('is-done');
  boot?.addEventListener('transitionend', () => boot.remove());
}
