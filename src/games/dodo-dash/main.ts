import './style.css';
import { Vector3 } from 'three/webgpu';
import { fieldFor } from '../../engine/field.ts';
import { clamp } from '../../engine/math.ts';
import { pick } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { readNumber, writeBest } from '../../engine/storage.ts';
import { autoplay } from './autoplay.ts';
import { type Controls, createState, type DashEvent, FIELD_H, RULES, type State, step } from './sim.ts';
import { createView } from './view.ts';

const FARTHEST = 'dodo_dodo-dash_bestdistance';
/** Steps between coin texts, so each has faded before the next one starts. */
const COIN_TEXT_GAP = 48;
/** Below this a boulder is wider than any jump, so narrow phones see a wider, smaller course instead. */
const MIN_WIDTH = 10;

const NEAR_MISS = ['Close call!', 'Threaded it!', 'Barely!', 'Slick dodge!', 'Nice hustle!'];
const MILESTONE = ['Settlement cleared!', 'On a roll!', 'Payout secured!', 'Momentum!', 'Streak up!'];
const CRASH = ['Payment declined!', 'Chargeback filed!', 'Wiped out!'];

const JUMP = ['Space', 'ArrowUp', 'KeyW'];
const DUCK = ['ArrowDown', 'KeyS'];

void startGame<State, Controls, DashEvent>({
  slug: 'dodo-dash',
  look: {
    sky: ['#5FA8E8', '#FFD9A0'],
    fog: { color: '#FFD9A0', near: 34, far: 118 },
    sun: { color: '#FFE0AE', intensity: 3.1, from: [-6, 20, 14] },
    ambient: { sky: '#BFE0FF', ground: '#D98E55', intensity: 0.95 },
    vignette: 0.2,
  },
  song: {
    bpm: 138,
    root: 38,
    scale: 'dorian',
    chords: [0, 0, 3, 4],
    bass: [0, null, 0, 4, null, 0, 2, null],
    lead: [7, null, 9, null, 11, 9, null, 7, null, 6, 7, null, 4, null, null, null],
    kick: 'x..xx...',
    snare: '....x...',
    hat: 'x.xxx.xx',
    gain: 0.42,
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const distance = shell.stat('distance', 'Distance');
    const coins = shell.stat('coins', 'Coins');
    const best = shell.stat('best', 'Best', { extra: true });

    const jumps = ctx.queue<true>();
    let pointerJump = false;
    let pointerDuck = false;
    let fallen = 0;
    input.onKey(JUMP, () => jumps.push(true));
    input.onPress(() => {
      jumps.push(true);
      pointerJump = true;
      pointerDuck = false;
      fallen = 0;
    });
    input.onDrag((p) => {
      fallen = Math.max(0, fallen + p.dy);
      if (fallen < 30) return;
      pointerDuck = true;
      pointerJump = false;
    });
    input.onRelease(() => {
      pointerJump = pointerDuck = false;
    });
    shell.pads(input, [[], [{ code: 'ArrowDown', label: 'Duck', icon: 'down', text: true }]]);

    const at = new Vector3();
    const overhead = (state: State, up: number) => at.set(state.field.w / 2, up, 0);
    let title = '';
    /** Coin points not shown as text yet: a row of coins adds up instead of piling texts on one another. */
    let unshown = 0;
    let shownAt = -COIN_TEXT_GAP;

    return {
      menu: () => ({
        body: 'Hop the cacti and boulders, duck the flying invoices, and ride the speed ramp past every 500 m.',
        start: 'Start running',
        facts:
          ctx.best > 0
            ? [
                { label: 'Best', value: ctx.best.toLocaleString('en-US') },
                { label: 'Farthest', value: `${readNumber(FARTHEST)} m` },
              ]
            : [],
        keys: [
          { keys: ['Space'], text: 'Jump, hold for higher' },
          { keys: ['↓'], text: 'Duck' },
        ],
        touch: 'Tap to jump, hold for higher. Swipe down to duck.',
      }),
      create: (seed) => {
        const field = fieldFor(ctx.stage.viewport, FIELD_H);
        return createState(seed, { ...field, w: Math.max(MIN_WIDTH, field.w) });
      },
      read: () => {
        const touchHeld = input.touching;
        return {
          jumps: jumps.take().length,
          jumpHeld: input.down(...JUMP) || (touchHeld && pointerJump),
          duck: input.down(...DUCK) || (touchHeld && pointerDuck),
        };
      },
      started() {
        unshown = 0;
        shownAt = -COIN_TEXT_GAP;
      },
      attract: autoplay,
      step,
      isOver: (state) => state.phase === 'crashed',
      layout: view.layout,
      render: view.render,
      hud(state) {
        score.set(Math.floor(state.score));
        distance.set(`${Math.floor(state.distance)} m`);
        coins.set(state.coins);
        best.set(Math.max(ctx.best, Math.floor(state.score)));
        shell.badge(state.magnet > 0 ? 'Coin magnet' : state.doubleJump ? 'Double jump' : '');
        if (unshown === 0 || state.tick < shownAt + COIN_TEXT_GAP) return;
        const dodo = view.dodoAt(state);
        // Below the dodo: close calls are praised above it, and what comes next is in front.
        fx.text(dodo.setY(dodo.y - 1.3), `+${unshown}`, { color: '#FFD766', size: 18 });
        unshown = 0;
        shownAt = state.tick;
      },
      event(event, state, live) {
        if (event.type === 'land') view.bounce(0.9);
        if (event.type === 'jump') view.bounce(-0.7);
        if (!live) return;
        const dodo = view.dodoAt(state);
        switch (event.type) {
          case 'jump':
            audio.play('whoosh', { pitch: event.second ? 1.25 : 1 });
            fx.burst(dodo, {
              count: 7,
              color: event.second ? '#C6FE1E' : '#F3CE98',
              speed: 2.4,
              life: 0.4,
              size: 0.16,
            });
            haptics.tap();
            break;
          case 'land':
            audio.play('tap', { volume: 0.6 });
            fx.burst(at.set(dodo.x, 0.1, 0), {
              count: 9,
              color: '#F3CE98',
              speed: 2.6,
              life: 0.45,
              size: 0.18,
              toward: [0, 1.2, 0],
            });
            fx.shake(0.16, 0.12);
            break;
          case 'nearMiss':
            audio.play('combo', { pitch: clamp(1 + state.combo * 0.04, 1, 1.6) });
            fx.burst(dodo, { count: 16, color: ['#C6FE1E', '#FFFFFF'], speed: 5, life: 0.5, glow: 1 });
            fx.text(dodo.setY(dodo.y + 1.2), `${pick(ctx.rng, NEAR_MISS)} +${RULES.nearMiss}`, {
              color: '#C6FE1E',
            });
            fx.shake(0.22, 0.2);
            haptics.tap();
            break;
          case 'coin':
            audio.play('coin', { pitch: clamp(1 + state.coins * 0.005, 1, 1.4) });
            fx.burst(at.set(event.x, event.y, 0), {
              count: 8,
              color: '#FFD766',
              speed: 3.4,
              life: 0.4,
              size: 0.1,
              glow: 1.2,
            });
            unshown += RULES.coin;
            break;
          case 'magnet':
            audio.play('powerup');
            fx.burst(at.set(event.x, event.y, 0), {
              count: 30,
              color: ['#FFB020', '#FF4757'],
              speed: 6,
              glow: 1,
            });
            fx.text(at.setY(event.y + 0.7), 'Coin magnet!', { color: '#FFB020', size: 24 });
            fx.flash('#FFB020', 0.25);
            haptics.success();
            break;
          case 'milestone':
            audio.play('win');
            fx.confetti(overhead(state, 5.5), 60, 6);
            shell.banner(`${event.metres} m`, pick(ctx.rng, MILESTONE));
            fx.shake(0.3, 0.2);
            haptics.success();
            break;
          case 'doubleJump':
            audio.play('powerup', { delay: 0.35 });
            shell.toast('Double jump unlocked: jump again in the air', 'good');
            break;
          case 'crash':
            title = pick(ctx.rng, CRASH);
            audio.play('hit');
            audio.play('gameover', { delay: 0.17 });
            fx.burst(dodo, {
              count: 46,
              color: ['#FF4757', '#C6FE1E', '#F3CE98'],
              speed: 8,
              life: 0.9,
              size: 0.2,
              gravity: 14,
            });
            fx.shake(0.95, 0.5);
            fx.hitStop(0.09);
            fx.flash('#FF4757', 0.3);
            haptics.fail();
            break;
        }
      },
      over(state) {
        const metres = Math.floor(state.distance);
        const farthest = writeBest(FARTHEST, metres);
        const final = Math.floor(state.score);
        return {
          score: final,
          extra: { distance: metres, coins: state.coins },
          menu: {
            title,
            score: final.toLocaleString('en-US'),
            facts: [
              { label: 'Distance', value: `${metres} m` },
              { label: 'Coins', value: String(state.coins) },
              { label: 'Best', value: Math.max(ctx.best, final).toLocaleString('en-US') },
              { label: 'Farthest', value: `${farthest} m` },
            ],
          },
        };
      },
    };
  },
});
