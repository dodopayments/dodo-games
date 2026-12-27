import './style.css';
import { Vector3 } from 'three/webgpu';
import { range } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { autoplay } from './autoplay.ts';
import {
  type CityEvent,
  type Command,
  canRefund,
  createState,
  type Direction,
  labelFor,
  levelOf,
  RULES,
  type State,
  step,
  TOP_LEVEL,
} from './sim.ts';
import { createView, LOOK } from './view.ts';

const MILESTONES: Record<number, string> = { 64: 'First $1K!', 512: '$1M ARR!', 2048: '$1B unicorn!' };

const KEYS: [string, Direction][] = [
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
];

/** The city behind the start menu, tall at the back so every roof shows. */
const SHOWCASE = [2048, 512, 128, 1024, 256, 64, 32, 8, 16, 4, 2, 16, 1, 0, 0, 2];
/** Steps between the moves it plays by itself. */
const DEMO_PACE = 54;

function showcase(seed: number): State {
  const state = createState(seed);
  state.tiles = SHOWCASE.flatMap((value, cell) => (value > 0 ? [{ id: cell + 1, cell, value }] : []));
  state.nextId = SHOWCASE.length + 1;
  state.reached = [...RULES.milestones];
  return state;
}

const tallest = (state: State) => Math.max(...state.tiles.map((tile) => tile.value));

void startGame<State, Command[], CityEvent>({
  slug: 'revenue-2048-dodo',
  look: {
    ...LOOK,
    reflections: 0.32,
    bloom: { strength: 0.35 },
    vignette: 0.22,
  },
  song: {
    bpm: 92,
    root: 43,
    scale: 'lydian',
    chords: [0, 4, 5, 3],
    bass: [0, null, null, 4, null, null, 2, null],
    lead: [null, null, 9, null, 7, null, null, 11, null, 9, null, null, 6, null, 4, null],
    leadWave: 'sine',
    kick: 'x...x...',
    hat: '..x...xx',
    gain: 0.36,
  },
  cues: {
    slide: [
      { wave: 'noise', from: 520, to: 260, length: 0.13, gain: 0.2, filter: 'lowpass' },
      { wave: 'sine', from: 150, to: 95, length: 0.1, gain: 0.14 },
    ],
    build: [
      { wave: 'sine', from: 190, to: 70, length: 0.13, gain: 0.3 },
      { wave: 'triangle', from: 523, length: 0.09, gain: 0.16, at: 0.02 },
      { wave: 'triangle', from: 784, length: 0.2, gain: 0.13, at: 0.07 },
    ],
    pop: [{ wave: 'sine', from: 260, to: 540, length: 0.07, gain: 0.1 }],
    stuck: [{ wave: 'sine', from: 120, to: 70, length: 0.1, gain: 0.24 }],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const best = shell.stat('best', 'Best');
    const commands = ctx.queue<Command>();
    const move = (direction: Direction) => commands.push({ type: 'move', direction });

    for (const [code, direction] of KEYS) input.onKey(code, () => move(direction), { repeat: true });
    // One move per swipe, however long the finger travels.
    let armed = false;
    input.onPress(() => {
      armed = true;
    });
    input.onSwipe((direction) => {
      if (armed) move(direction);
      armed = false;
    });
    input.onKey('KeyU', () => commands.push({ type: 'refund' }));
    const pads = shell.pads(input, [[{ code: 'KeyU', label: 'Refund', icon: 'rotate', text: true }]], {
      always: true,
    });
    const refundPad = pads.get('KeyU');
    const refundText = refundPad?.lastChild;
    // The icon turns clockwise, and undo reads better the other way round.
    refundPad?.querySelector('svg')?.style.setProperty('transform', 'scaleX(-1)');

    let blockedAt = 0;

    function openWin(): void {
      ctx.dialog({
        id: 'win',
        eyebrow: 'Unicorn status',
        title: '$1B achieved',
        body: 'You scaled a revenue tile all the way to a billion. Keep compounding for a high score, or start a fresh raise.',
        actions: [
          {
            label: 'Keep scaling',
            main: true,
            run() {
              ctx.closeDialog();
              commands.push({ type: 'keepGoing' });
            },
          },
          { label: 'New game', run: () => ctx.restart() },
        ],
      });
    }

    return {
      menu: () => ({
        body: 'Merge matching revenue tiles from $1 toward a $1B unicorn. Chain merges for combo bonuses, and bank one refund per run when a move goes sideways.',
        start: 'Start scaling',
        keys: [
          { keys: ['←', '→', '↑', '↓'], text: 'Slide' },
          { keys: ['U'], text: 'Refund one move' },
        ],
        touch: 'Swipe to slide the blocks.',
      }),
      create(seed) {
        view.clear();
        blockedAt = 0;
        return ctx.phase === 'menu' ? showcase(seed) : createState(seed);
      },
      read: () => commands.take(),
      attract: (state) =>
        state.tick % DEMO_PACE === 0 ? [{ type: 'move', direction: autoplay(state.tiles) }] : [],
      step,
      isOver: (state) => state.phase === 'over',
      overDelay: 1.3,
      layout: view.layout,
      render: view.render,
      hud(state) {
        score.set(state.score);
        best.set(Math.max(ctx.best, state.score));
        const { merges, bonus, left } = state.combo;
        shell.badge(left > 0 ? `Combo x${merges} +${bonus.toLocaleString('en-US')}` : '');
        if (!refundPad || !refundText) return;
        refundPad.disabled = !canRefund(state);
        const label = `Refund ${state.refunds}`;
        if (refundText.textContent === label) return;
        refundText.textContent = label;
        refundPad.setAttribute('aria-label', `Refund one move, ${state.refunds} left`);
      },
      event(event, state, live) {
        if (event.type === 'moved') view.moved(event.merges);
        if (event.type === 'refund') view.refunded();
        if (!live) return;
        switch (event.type) {
          case 'moved': {
            ctx.saveBest(state.score);
            audio.play('slide', { pitch: range(ctx.rng, 0.94, 1.1) });
            audio.play('pop', { delay: 0.12 });
            const top = Math.max(0, ...event.merges.map((merge) => merge.value));
            if (top === 0) break;
            audio.play('build', { pitch: 0.7 + (levelOf(top) / TOP_LEVEL) * 0.9, delay: 0.08 });
            shell.announce(`Built ${labelFor(top)}. Score ${state.score}`);
            if (event.merges.length < 2) haptics.tap();
            break;
          }
          case 'blocked':
            view.nudge(event.direction);
            if (state.tick - blockedAt > 14) audio.play('stuck');
            blockedAt = state.tick;
            break;
          case 'combo':
            audio.play('combo', { pitch: 1 + Math.min(event.merges, 5) * 0.08, delay: 0.14 });
            view.cheer(0.7);
            if (event.merges >= 3) fx.shake(0.12 * event.merges, 0.1);
            haptics.success();
            break;
          case 'milestone':
            audio.play('win', { delay: 0.1 });
            fx.shake(0.5, 0.12);
            view.milestone(event.cell, event.value);
            view.cheer(1.8);
            shell.banner(MILESTONES[event.value] ?? '', undefined, 1100);
            haptics.success();
            break;
          case 'won':
            for (const x of [-2, 0, 2]) fx.confetti(new Vector3(x, 1.4, 0), 40, 4);
            openWin();
            break;
          case 'refund':
            audio.play('whoosh');
            shell.announce(`Move refunded. Score ${state.score}`);
            haptics.tap();
            break;
          case 'over':
            audio.play('gameover', { delay: 0.25 });
            fx.shake(0.7, 0.22);
            haptics.fail();
            break;
        }
      },
      over: (state) => ({
        score: state.score,
        menu: {
          title: 'No more moves',
          body: 'Runway depleted.',
          score: state.score.toLocaleString('en-US'),
          facts: [
            { label: 'All-time best', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
            { label: 'Tallest block', value: labelFor(tallest(state)) },
          ],
        },
      }),
    };
  },
});
