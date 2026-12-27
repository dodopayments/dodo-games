import './style.css';
import { Vector3 } from 'three/webgpu';
import { clamp } from '../../engine/math.ts';
import { range } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { read, write } from '../../engine/storage.ts';
import { createAutoplay } from './autoplay.ts';
import { SKIN } from './bricks.ts';
import {
  type BrickKind,
  buildLayer,
  COURT,
  type Controls,
  createState,
  type FirewallEvent,
  LEVELS,
  levelAt,
  RULES,
  type State,
  step,
} from './sim.ts';
import { createView, POWER } from './view.ts';

const STARS = 'dodo_firewall-breaker-dodo_stars';
const ALL_STARS = LEVELS.length * RULES.maxStars;
/** The layer behind the start menu: it has the widest mix of bricks. */
const SHOWCASE = 7;
/** Pixels a resting mouse must travel to take over from the keyboard again. */
const MOUSE_WAKE = 12;

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];

/** Best rating per level number, as saved since the first version of the game. */
function readStars(): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(read(STARS) ?? '{}');
    if (typeof kept !== 'object' || kept === null) return {};
    return Object.fromEntries(Object.entries(kept).filter((entry) => typeof entry[1] === 'number'));
  } catch {
    // Damaged data reads as "no stars yet", which is what the old game did.
    return {};
  }
}

function saveStars(level: number, stars: number): void {
  const kept = readStars();
  if ((kept[level] ?? 0) < stars) write(STARS, JSON.stringify({ ...kept, [level]: stars }));
}

const totalStars = () => Object.values(readStars()).reduce((sum, stars) => sum + stars, 0);
const starRow = (stars: number) => '★'.repeat(stars) + '☆'.repeat(RULES.maxStars - stars);

const BREAK_SOUND: Record<BrickKind, string> = {
  L: 'glass',
  A: 'glass',
  S: 'plate',
  C: 'plate',
  H: 'glass',
  X: 'boom',
};

void startGame<State, Controls, FirewallEvent>({
  slug: 'firewall-breaker-dodo',
  look: {
    sky: ['#48626F', '#2C3E49'],
    sun: { color: '#FFEFD0', intensity: 2.7, from: [-5.5, 10, 9] },
    ambient: { sky: '#CFE6F5', ground: '#A98F6A', intensity: 0.8 },
    reflections: 0.36,
    vignette: 0.4,
  },
  song: {
    bpm: 116,
    root: 40,
    scale: 'dorian',
    chords: [0, 0, 5, 3],
    bass: [0, null, null, 0, 4, null, 2, null],
    lead: [null, null, 7, null, null, 9, 8, null, 7, null, 4, null, null, null, 6, null],
    leadWave: 'sine',
    kick: 'x...x.x.',
    snare: '....x...',
    hat: 'x.x.x.xx',
    gain: 0.4,
  },
  cues: {
    bat: [
      { wave: 'triangle', from: 240, to: 150, length: 0.1, gain: 0.26 },
      { wave: 'square', from: 960, length: 0.025, gain: 0.05 },
    ],
    glass: [
      { wave: 'noise', from: 5200, to: 2600, length: 0.17, gain: 0.2, filter: 'highpass' },
      { wave: 'sine', from: 2093, length: 0.2, gain: 0.07 },
      { wave: 'sine', from: 3136, length: 0.26, gain: 0.05, at: 0.035 },
    ],
    crack: [
      { wave: 'noise', from: 3400, length: 0.06, gain: 0.24 },
      { wave: 'triangle', from: 880, to: 520, length: 0.09, gain: 0.12 },
    ],
    plate: [
      { wave: 'noise', from: 1300, length: 0.16, gain: 0.3, filter: 'lowpass' },
      { wave: 'square', from: 392, to: 370, length: 0.22, gain: 0.05 },
      { wave: 'triangle', from: 587, length: 0.28, gain: 0.12 },
    ],
    shield: [
      { wave: 'sine', from: 1500, to: 620, length: 0.2, gain: 0.16 },
      { wave: 'noise', from: 6000, length: 0.12, gain: 0.12, filter: 'highpass' },
    ],
    gate: [
      { wave: 'noise', from: 320, length: 0.3, gain: 0.32, filter: 'lowpass' },
      { wave: 'triangle', from: 98, to: 65, length: 0.32, gain: 0.3 },
    ],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const layer = shell.stat('level', 'Layer');
    const combo = shell.stat('combo', 'Combo', { main: true });
    const best = shell.stat('best', 'Best', { extra: true });
    const lives = shell.lives('Shields', 'shield', RULES.lives);

    /** Where the player is pointing, in client pixels, or null while the keys are steering. */
    let pointer: { x: number; y: number } | null = null;
    /** Where the mouse was left when the keys took over. */
    let parked: { x: number; y: number } | null = null;
    const point = (p: { x: number; y: number; touch: boolean }) => {
      if (parked && Math.hypot(p.x - parked.x, p.y - parked.y) < MOUSE_WAKE) return;
      const court = view.courtAt(p.x, p.y);
      if (!court || (p.touch && court.y < COURT.h / 2)) return;
      parked = null;
      pointer = { x: p.x, y: p.y };
    };
    input.onPress(point);
    input.onMove(point);
    input.onRelease((p) => {
      if (p.touch) pointer = null;
    });

    /** Points of the chain reaction under way, shown as one number when it ends. One per brick would pile up. */
    let chained = { points: 0, at: new Vector3() };

    function announceLayer(level: number): void {
      const { name, sub } = levelAt(level);
      audio.play('gate');
      shell.banner(name, `Layer ${level}/${LEVELS.length}: ${sub}`, 1600);
    }

    function broke(event: Extract<FirewallEvent, { type: 'break' }>): void {
      const { brick, combo, points } = event;
      const pitch = 1 + Math.min(combo, 14) * 0.03;
      const at = view.brickAt(brick);
      audio.play(BREAK_SOUND[brick.kind], { pitch, volume: event.chained ? 0.7 : 1 });
      if (combo >= 2 && combo % 3 === 0) audio.play('combo', { pitch });
      const explosive = brick.kind === 'X';
      fx.burst(at, {
        count: explosive ? 34 : 6 + Math.min(combo, 14),
        color: explosive ? ['#FFD23F', '#FF6A3D', '#FFFFFF'] : [SKIN[brick.kind], '#FFFFFF'],
        speed: explosive ? 7.5 : 3.6,
        life: explosive ? 0.6 : 0.45,
        size: explosive ? 0.2 : 0.09,
        glow: explosive ? 1.6 : 0.6,
        spread: 0.2,
      });
      if (explosive) {
        fx.shake(event.chained ? 0.22 : 0.42, 0.22);
        if (!event.chained) fx.hitStop(0.05);
      } else if (combo >= 9 || brick.kind === 'C') fx.shake(0.2, 0.1);
      if (event.chained) chained = { points: chained.points + points, at };
      else if (combo >= 3 || points >= 45) {
        fx.text(at, `+${points}`, { color: SKIN[brick.kind], size: 18 + Math.min(combo, 12) });
      }
    }

    return {
      menu: () => ({
        body: 'Breach 9 layers of fraud firewalls. Chain breaks without touching the paddle to build a multiplier. Critical fraud takes three hits, shields pop first, explosives take their neighbors along, and power-ups drop from broken bricks.',
        start: 'Start breach',
        facts: [
          ...(ctx.best > 0 ? [{ label: 'Best', value: ctx.best.toLocaleString('en-US') }] : []),
          { label: 'Stars', value: `${totalStars()}/${ALL_STARS}` },
        ],
        keys: [
          { keys: ['Mouse'], text: 'Move' },
          { keys: ['←', '→'], text: 'Move by keyboard' },
          { keys: ['P'], text: 'Pause' },
        ],
        touch: 'Slide a finger along the lower half of the court to move the paddle.',
      }),
      create: (seed) => {
        const state = createState(seed);
        if (ctx.phase === 'menu') buildLayer(state, SHOWCASE);
        pointer = parked = null;
        chained.points = 0;
        view.clearMedals();
        view.raise(state);
        return state;
      },
      started: (state) => announceLayer(state.level),
      read: () => {
        const move = input.axis(LEFT, RIGHT);
        if (move !== 0) {
          pointer = null;
          parked = input.pointer && { ...input.pointer };
        }
        // Worked out every step, because the camera may still be gliding into place.
        const court = pointer && view.courtAt(pointer.x, pointer.y);
        return { move, aim: court && clamp(court.x, 0, COURT.w) };
      },
      attract: createAutoplay(),
      step,
      isOver: (state) => state.phase !== 'play',
      overDelay: 1.7,
      layout: view.layout,
      render: view.render,
      targets: () => [0, COURT.w].map((x, id) => ({ id, ...view.laneOnScreen(x) })),
      hud(state) {
        score.set(state.score);
        layer.set(`${state.level}/${LEVELS.length}`);
        best.set(Math.max(ctx.best, state.score));
        lives.set(state.lives);
        combo.set(`x${state.combo}`);
        if (chained.points === 0 || state.chain.length > 0) return;
        fx.text(chained.at, `+${chained.points}`, { color: SKIN.X, size: 30 });
        chained.points = 0;
      },
      event(event, state, live) {
        if (event.type === 'layer') view.raise(state);
        if (event.type === 'paddle') view.paddleHit();
        if (event.type === 'break') view.break(event.brick, event.brick.kind === 'X' ? 9 : 4.5);
        if (event.type === 'shield') view.popShield(event.brick);
        if (event.type === 'shield' || event.type === 'crack') view.knock(event.brick);
        if (!live) return;
        switch (event.type) {
          case 'wall':
            audio.play('tap', { pitch: range(ctx.rng, 0.9, 1.1), volume: 0.5 });
            view.splash(event.x, event.y, '#E8F4FF', 3, 1.8);
            break;
          case 'paddle':
            audio.play('bat');
            if (event.combo >= 2) audio.play('tap', { pitch: 1 + Math.min(event.combo, 12) * 0.04 });
            view.splash(event.x, RULES.paddleY, '#C6FE1E', 6, 2.6);
            haptics.tap();
            break;
          case 'shield':
            audio.play('shield');
            view.splash(event.brick.x + 0.37, event.brick.y + event.brick.h, '#A8D5FF', 8, 3);
            haptics.tap();
            break;
          case 'crack':
            audio.play('crack', { pitch: range(ctx.rng, 0.94, 1.08) });
            view.splash(event.brick.x + 0.37, event.brick.y + event.brick.h, SKIN[event.brick.kind], 6, 2.8);
            break;
          case 'break':
            broke(event);
            break;
          case 'drop':
            audio.play('whoosh', { pitch: 1.3, volume: 0.5 });
            view.splash(event.x, event.y, POWER[event.power].color, 8, 2.2);
            break;
          case 'power': {
            const { label, color } = POWER[event.power];
            audio.play('powerup');
            view.splash(event.x, event.y, color, 32, 5);
            fx.text(view.point(event.x, event.y - 0.7), `${label}!`, { color, size: 26 });
            fx.flash(color, 0.16);
            view.feel('cheer', 0.7);
            haptics.success();
            ctx.analytics.powerUp(label);
            break;
          }
          case 'clear': {
            saveStars(event.level, event.stars);
            view.award(event.stars);
            audio.play('win');
            for (let i = 0; i < event.stars; i++) {
              audio.play('score', { pitch: 1 + i * 0.19, delay: 0.08 + i * 0.13, volume: 0.8 });
            }
            fx.confetti(view.point(COURT.w / 2, COURT.h * 0.42, 1), 60, 5);
            fx.shake(0.3, 0.2);
            view.feel('cheer', 1.1);
            haptics.success();
            ctx.analytics.wave(event.level);
            const total = `${starRow(event.stars)}  ${totalStars()} of ${ALL_STARS} stars`;
            shell.banner(`Layer ${event.level} breached`, total, event.level < LEVELS.length ? 850 : 1600);
            break;
          }
          case 'layer':
            announceLayer(event.level);
            break;
          case 'miss':
            audio.play('fail');
            view.splash(state.paddle.x, COURT.h - 0.2, '#FF4757', 26, 6);
            fx.shake(0.55, 0.3);
            fx.flash('#FF4757', 0.2);
            view.feel('hit', 0.6);
            haptics.fail();
            if (event.left === 0) break;
            shell.announce(`Shield lost. ${event.left} left.`);
            if (event.left === 1) {
              fx.text(view.point(COURT.w / 2, COURT.h * 0.68), 'Last shield!', {
                color: '#FF4757',
                size: 34,
              });
            }
            break;
          case 'won':
            for (const x of [1.4, 3.6, 5.8]) fx.confetti(view.point(x, 5, 1), 50, 6);
            break;
          case 'lost':
            audio.play('gameover', { delay: 0.15 });
            fx.burst(view.point(COURT.w / 2, COURT.h * 0.55), {
              count: 40,
              color: ['#FF4757', '#C9283F', '#AEB7C2'],
              speed: 7,
              life: 0.9,
              size: 0.18,
              gravity: 12,
              spread: 1.6,
            });
            fx.shake(0.9, 0.4);
            break;
        }
      },
      over(state) {
        const won = state.phase === 'won';
        const stars = won ? state.stars : (readStars()[state.level] ?? 0);
        const { name } = levelAt(state.level);
        return {
          score: state.score,
          extra: { level: state.level, best_combo: state.bestCombo },
          menu: {
            title: won ? 'Firewall breached!' : 'Firewall held',
            body: won ? 'All layers breached.' : `Breach report: stopped at layer ${state.level}, ${name}.`,
            score: state.score.toLocaleString('en-US'),
            facts: [
              { label: 'Best combo', value: `x${state.bestCombo}` },
              { label: 'Layer', value: `${state.level}/${LEVELS.length}` },
              { label: 'This layer', value: starRow(stars) },
              { label: 'Stars earned', value: `${totalStars()}/${ALL_STARS}` },
              { label: 'All-time best', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
            ],
          },
        };
      },
    };
  },
});
