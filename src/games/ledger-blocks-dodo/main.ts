import './style.css';
import { Vector3 } from 'three/webgpu';
import type { Cue } from '../../engine/audio.ts';
import { startGame } from '../../engine/runtime.ts';
import { createPlayer } from './autoplay.ts';
import { paintOf } from './blocks.ts';
import {
  type Action,
  type BlockEvent,
  COLS,
  type Controls,
  cellAt,
  createState,
  type Kind,
  ROWS,
  type State,
  shapeOf,
  step,
} from './sim.ts';
import { accentOf, createView, worldX, worldY } from './view.ts';

const LEFT = 'ArrowLeft';
const RIGHT = 'ArrowRight';
const DOWN = 'ArrowDown';
/** Pixels a finger may wander in a tap. More than the engine's own taps allow, as in the original. */
const TAP = 14;

/** Wood, enamel, rubber stamp and desk bell. */
const cues: Record<string, Cue> = {
  slide: [{ wave: 'triangle', from: 640, to: 480, length: 0.04, gain: 0.11 }],
  soft: [{ wave: 'triangle', from: 420, to: 330, length: 0.035, gain: 0.08 }],
  turn: [
    { wave: 'triangle', from: 520, to: 780, length: 0.07, gain: 0.12 },
    { wave: 'noise', from: 2600, length: 0.025, gain: 0.05 },
  ],
  store: [
    { wave: 'noise', from: 700, to: 1700, length: 0.12, gain: 0.1 },
    { wave: 'triangle', from: 390, to: 590, at: 0.05, length: 0.1, gain: 0.12 },
  ],
  lock: [
    { wave: 'noise', from: 620, length: 0.06, gain: 0.26, filter: 'lowpass' },
    { wave: 'sine', from: 170, to: 80, length: 0.1, gain: 0.26 },
  ],
  slam: [
    { wave: 'noise', from: 900, length: 0.09, gain: 0.34, filter: 'lowpass' },
    { wave: 'sine', from: 140, to: 44, length: 0.2, gain: 0.46 },
    { wave: 'triangle', from: 1250, to: 900, length: 0.03, gain: 0.05 },
  ],
  stamp: [
    { wave: 'noise', from: 5200, length: 0.1, gain: 0.05, filter: 'highpass' },
    { wave: 'noise', from: 1500, at: 0.11, length: 0.05, gain: 0.34, filter: 'lowpass' },
    { wave: 'sine', from: 230, to: 90, at: 0.11, length: 0.12, gain: 0.34 },
    { wave: 'noise', from: 3000, to: 6400, at: 0.24, length: 0.22, gain: 0.05 },
  ],
  bell: [
    { wave: 'sine', from: 2093, length: 1.1, gain: 0.16 },
    { wave: 'sine', from: 4210, length: 0.7, gain: 0.06 },
    { wave: 'sine', from: 5648, length: 0.35, gain: 0.03 },
    { wave: 'noise', from: 6000, length: 0.02, gain: 0.08, filter: 'highpass' },
  ],
};

void startGame<State, Controls, BlockEvent>({
  slug: 'ledger-blocks-dodo',
  look: {
    sky: ['#1B0F0A', '#120906'],
    sun: { color: '#FFE2B8', intensity: 2.9, from: [-7, 13, 20] },
    ambient: { sky: '#FFE6C4', ground: '#5A2E18', intensity: 0.8 },
    reflections: 0.42,
    bloom: { strength: 0.35, radius: 0.6 },
    vignette: 0.42,
  },
  // A slow waltz of a clock: the hat is its tick, the melody somebody humming over the accounts.
  song: {
    bpm: 88,
    root: 41,
    scale: 'dorian',
    chords: [0, 3, 0, 4, 5, 3, 1, 4],
    bass: [0, null, null, 4, null, null, 2, null],
    lead: [null, null, 7, null, 9, null, 8, 7, null, 4, null, null, 6, null, null, null],
    leadWave: 'sine',
    hat: 'x...x...',
    gain: 0.5,
  },
  cues,
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Settled', { main: true });
    const level = shell.stat('level', 'Level');
    const lines = shell.stat('lines', 'Lines');
    const best = shell.stat('best', 'Best', { extra: true });

    const presses = ctx.queue<Action>();
    const keys: [string | string[], Action][] = [
      [LEFT, 'left'],
      [RIGHT, 'right'],
      [DOWN, 'down'],
      [['ArrowUp', 'KeyX'], 'turn'],
      ['Space', 'drop'],
      [['KeyC', 'ShiftLeft', 'ShiftRight'], 'hold'],
    ];
    for (const [codes, action] of keys) input.onKey(codes, () => presses.push(action));
    shell.pads(input, [
      [
        { code: LEFT, label: 'Move left', icon: 'left' },
        { code: RIGHT, label: 'Move right', icon: 'right' },
        { code: DOWN, label: 'Soft drop', icon: 'down' },
      ],
      [
        { code: 'KeyC', label: 'Hold', icon: 'hold', text: true },
        { code: 'ArrowUp', label: 'Rotate', icon: 'rotate' },
        { code: 'Space', label: 'Hard drop', icon: 'drop', color: '#C6FE1E' },
      ],
    ]);

    /** A finger on the well. `spent` once the piece it was moving has landed, so it cannot drop the next one. */
    const finger = { startX: 0, startY: 0, x: 0, y: 0, since: 0, moved: false, spent: false };
    const columnWidth = () => Math.max(20, view.columnPixels());
    input.onPress(({ x, y }) => {
      Object.assign(finger, {
        startX: x,
        startY: y,
        x,
        y,
        since: performance.now(),
        moved: false,
        spent: false,
      });
    });
    input.onDrag(({ x, y }) => {
      const width = columnWidth();
      while (Math.abs(x - finger.x) >= width) {
        const way = Math.sign(x - finger.x);
        presses.push(way < 0 ? 'left' : 'right');
        finger.x += way * width;
        finger.moved = true;
      }
      const downwards = Math.abs(y - finger.startY) > Math.abs(x - finger.startX);
      if (!finger.spent && downwards && y - finger.y >= width * 1.1) {
        presses.push('down');
        finger.y = y;
        finger.moved = true;
      }
    });
    input.onRelease(({ x, y }) => {
      const across = Math.abs(x - finger.startX);
      const down = y - finger.startY;
      const quick = performance.now() - finger.since < 260;
      if (!finger.moved && across < TAP && Math.abs(down) < TAP) presses.push('turn');
      else if (!finger.spent && quick && down > columnWidth() * 3.5 && down > across) presses.push('drop');
    });

    const demo = createPlayer(9);
    /** The start menu shows a ledger somebody is already working on. */
    const underWay = (seed: number) => {
      const state = createState(seed);
      while (state.piece.id < 14 && state.phase !== 'over') {
        const action = demo(state);
        step(state, { presses: action ? [action] : [], left: false, right: false, down: false });
      }
      return state;
    };
    /** Working it out keeps a phone busy for a while, and the menu asks twice while the page loads. */
    let opening: State | null = null;
    const at = new Vector3();
    let clicked = 0;
    /** A held key moves a piece faster than separate clicks can be heard. */
    const click = (cue: string, pitch: number) => {
      const now = performance.now();
      if (now - clicked <= 45) return;
      clicked = now;
      audio.play(cue, { pitch });
    };
    /** Coloured chips pushed out from under the slip that covers a row. */
    const chips = (state: State, rows: number[]) => {
      for (const row of rows) {
        for (let col = 0; col < COLS; col++) {
          const cell = cellAt(state.board, col, row);
          // They start behind the slip and fly up, so the stamp stays readable.
          fx.burst(at.set(worldX(col), worldY(row) + 0.4, 0.3), {
            count: 3,
            color: paintOf(Math.max(0, cell - 1) as Kind).body,
            speed: 2.2,
            life: 0.7,
            size: 0.2,
            gravity: 15,
            toward: [0, 6.5, 0.4],
          });
        }
      }
    };
    const dust = (event: Extract<BlockEvent, { type: 'lock' }>) => {
      const { piece, hard } = event;
      const { w, h } = shapeOf(piece.kind, piece.turn);
      const bottom = ROWS - piece.y - h;
      for (const side of [-1, 1]) {
        fx.burst(at.set(piece.x + w / 2 - COLS / 2 + (side * w) / 2, bottom + 0.1, 0.6), {
          count: hard ? 5 : 2,
          color: ['#F6E3B8', paintOf(piece.kind).body],
          speed: hard ? 2.6 : 1.4,
          life: 0.4,
          size: 0.13,
          toward: [side * (hard ? 2.4 : 1), 1.2, 1],
          gravity: 6,
        });
      }
    };

    return {
      menu: () => ({
        body: 'Fit transaction blocks into the ledger and fill whole rows to settle them. Land four rows at once to settle the batch.',
        start: 'Start settling',
        keys: [
          { keys: ['←', '→'], text: 'Move' },
          { keys: ['↑'], text: 'Rotate' },
          { keys: ['↓'], text: 'Soft drop' },
          { keys: ['Space'], text: 'Hard drop' },
          { keys: ['C'], text: 'Hold' },
        ],
        touch: 'Drag to move, tap to rotate, swipe down to drop.',
      }),
      create(seed) {
        if (ctx.phase !== 'menu') return createState(seed);
        opening ??= underWay(seed);
        return structuredClone(opening);
      },
      read: () => ({
        presses: presses.take(),
        left: input.down(LEFT),
        right: input.down(RIGHT),
        down: input.down(DOWN),
      }),
      attract(state) {
        const action = demo(state);
        return { presses: action ? [action] : [], left: false, right: false, down: false };
      },
      step,
      isOver: (state) => state.phase === 'over',
      overDelay: 1.25,
      layout: view.layout,
      render: view.render,
      hud(state) {
        score.set(state.score);
        level.set(state.level);
        lines.set(state.lines);
        best.set(Math.max(ctx.best, state.score));
        shell.badge(state.combo >= 2 ? `Batch x${state.combo}` : '');
      },
      event(event, state, live) {
        view.react(event);
        if (!live) return;
        switch (event.type) {
          case 'slide':
            click('slide', event.way > 0 ? 1.04 : 1);
            break;
          case 'soft':
            click('soft', 1);
            break;
          case 'turn':
            audio.play('turn');
            break;
          case 'hold':
            audio.play('store');
            break;
          case 'drop':
            haptics.tap();
            break;
          case 'lock':
            finger.spent = true;
            audio.play(event.hard ? 'slam' : 'lock');
            dust(event);
            break;
          case 'clear': {
            const count = event.rows.length;
            const middle = event.rows.reduce((sum, row) => sum + worldY(row), 0) / count;
            audio.play('stamp', { pitch: 1 + (count - 1) * 0.06 });
            audio.play('combo', { pitch: 1 + (count - 1) * 0.14 + Math.min(state.combo - 1, 6) * 0.06 });
            chips(state, event.rows);
            fx.text(at.set(0, middle + count / 2 + 0.6, 1), `+${event.points.toLocaleString('en-US')}`, {
              color: '#C6FE1E',
              size: 22 + count * 4,
            });
            if (count === 3) fx.shake(0.3, 0.2);
            if (count < 4) shell.announce(`${count} settled`);
            break;
          }
          case 'batch':
            audio.play('win', { delay: 0.12 });
            audio.play('bell', { delay: 0.12 });
            for (const x of [-3, 3]) fx.confetti(at.set(x, 8, 1.4), 40, 7);
            fx.shake(0.5, 0.3);
            fx.flash('#FFD58A', 0.22);
            haptics.success();
            shell.announce('Batch settled');
            ctx.analytics.powerUp('Batch Settlement');
            break;
          case 'level': {
            const color = accentOf(event.level);
            // In the half of the well without the cleared rows, whose points and stamp it would cover.
            const high = state.rows.some((row) => row < ROWS / 2);
            audio.play('powerup', { delay: 0.2 });
            fx.text(at.set(0, high ? 5 : 15, 1), `Level ${event.level}`, { color, size: 40 });
            fx.burst(at.set(0, -0.5, 1.4), {
              count: 24,
              color: [color, '#FFFFFF'],
              speed: 4,
              spread: 4,
              life: 0.7,
              glow: 0.8,
              toward: [0, 3, 0],
            });
            ctx.analytics.wave(event.level);
            break;
          }
          case 'collapse':
            haptics.success();
            if (!event.clean) break;
            audio.play('bell', { pitch: 1.5, delay: 0.1 });
            fx.text(at.set(0, 11, 1), 'Clean ledger!', { color: '#FFE08A', size: 36 });
            fx.confetti(at.set(0, 12, 1.4), 70, 9);
            shell.announce('Clean ledger');
            break;
          case 'warning':
            audio.play('tick', { pitch: 1.5, volume: 0.5 });
            break;
          case 'over':
            audio.play('slam');
            audio.play('gameover', { delay: 0.2 });
            fx.burst(at.set(0, 19, 1.5), {
              count: 34,
              color: ['#FF4757', '#F6E3B8', '#D8A23C'],
              speed: 7,
              life: 1,
              size: 0.26,
              gravity: 18,
            });
            fx.shake(0.65, 0.4);
            haptics.fail();
            break;
        }
      },
      over: (state) => ({
        score: state.score,
        again: 'New ledger',
        menu: {
          title: 'Batch overflow',
          score: state.score.toLocaleString('en-US'),
          facts: [
            { label: 'Level', value: String(state.level) },
            { label: 'Lines cleared', value: String(state.lines) },
            { label: 'All-time best', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
          ],
        },
      }),
    };
  },
});
