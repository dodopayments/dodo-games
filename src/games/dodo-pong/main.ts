import './style.css';
import { clamp, lerp } from '../../engine/math.ts';
import { pick, range } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { readNumber, writeBest } from '../../engine/storage.ts';
import { autoplay } from './autoplay.ts';
import { GOLD, POWER_COLORS } from './models.ts';
import {
  COURT_W,
  type Controls,
  createState,
  isMatchPoint,
  LEVELS,
  type Level,
  multiplier,
  type PongEvent,
  type PowerUp,
  RULES,
  type State,
  step,
} from './sim.ts';
import { createView } from './view.ts';

const BEST_RALLY = 'dodo_dodo-pong_bestrally';

const SCORED = [
  'Transaction approved!',
  'Settlement cleared!',
  'Instant payout!',
  'Funds captured!',
  'Routing optimized!',
];
const CONCEDED = ['Payment declined!', 'Processing…', 'Chargeback filed!', 'Retry queued…'];

const MOODS: Record<Level, string> = { starter: 'Relaxed', growth: 'Balanced', enterprise: 'Ruthless' };

/** `label` is also the name sent to analytics. */
const POWER_UPS: Record<PowerUp, { label: string; effect: string }> = {
  multiball: { label: 'Batch Settlement', effect: 'Multi-ball: only the last ball out counts' },
  extend: { label: 'Limit Increase', effect: 'Wider paddle' },
  curve: { label: 'Smart Routing', effect: 'Curve shot' },
};

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];

void startGame<State, Controls, PongEvent>({
  slug: 'dodo-pong',
  look: {
    sky: ['#1A2238', '#0E1322'],
    fog: { color: '#141B2E', near: 26, far: 74 },
    sun: { color: '#FFF0D2', intensity: 3.1, from: [-5, 17, 7] },
    ambient: { sky: '#C5D6FF', ground: '#8A3A2E', intensity: 0.85 },
    reflections: 0.35,
    vignette: 0.5,
  },
  song: {
    bpm: 116,
    root: 40,
    scale: 'pentatonic',
    chords: [0, 0, 2, 1],
    bass: [0, null, null, 0, null, 3, null, null],
    lead: [5, null, null, 7, null, null, 8, null, null, 7, null, null, 5, null, 4, null],
    leadWave: 'sine',
    kick: 'x...x...',
    snare: '....x..x',
    hat: '..x...x.',
    gain: 0.34,
  },
  cues: {
    /** Rubber on ball: a hollow knock with a click on top. */
    pock: [
      { wave: 'sine', from: 1180, to: 760, length: 0.07, gain: 0.34 },
      { wave: 'noise', from: 3400, length: 0.025, gain: 0.2, filter: 'bandpass' },
    ],
    bounce: [
      { wave: 'sine', from: 820, to: 590, length: 0.05, gain: 0.16 },
      { wave: 'noise', from: 2200, length: 0.015, gain: 0.08, filter: 'bandpass' },
    ],
    guard: [
      { wave: 'triangle', from: 1760, to: 1500, length: 0.09, gain: 0.1 },
      { wave: 'noise', from: 5200, length: 0.03, gain: 0.07, filter: 'highpass' },
    ],
    applause: [
      { wave: 'noise', from: 1500, to: 2300, length: 0.9, gain: 0.13, filter: 'bandpass' },
      { wave: 'noise', from: 3600, at: 0.08, length: 0.7, gain: 0.06, filter: 'bandpass' },
    ],
    groan: [{ wave: 'noise', from: 620, to: 330, length: 0.6, gain: 0.16, filter: 'bandpass' }],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const merchant = shell.stat('score', 'Merchant', { main: true });
    const processor = shell.stat('processor', 'Processor');
    const rally = shell.stat('rally', 'Rally');
    const best = shell.stat('best', 'Best', { extra: true });
    const power = shell.meter('Power-up');
    let level: Level = 'growth';

    let aim: { x: number; touch: boolean } | null = null;
    // Fires for every movement, pressed or not, so a mouse steers without holding its button.
    const steer = (p: { x: number; y: number; touch: boolean }) => {
      if (p.touch && p.y < view.nearPart()) return;
      const { left, right } = view.line();
      const share = (p.x - left.x) / (right.x - left.x);
      aim = { x: clamp(share, 0, 1) * COURT_W, touch: p.touch };
    };
    input.onPress(steer);
    input.onMove(steer);

    return {
      menu: () => ({
        body: 'Bounce the payment between merchant and processor. Rally to grow your multiplier, punch the ball through power-ups, and settle first to 11.',
        start: 'Start match',
        change: 'Change processor',
        facts:
          ctx.best > 0
            ? [
                { label: 'Best', value: String(ctx.best) },
                { label: 'Longest rally', value: String(readNumber(BEST_RALLY)) },
              ]
            : [],
        choices: {
          label: 'Choose your processor',
          selected: level,
          items: (Object.keys(LEVELS) as Level[]).map((id) => ({
            id,
            label: LEVELS[id].label,
            note: MOODS[id],
          })),
          onChange: (id) => {
            level = id as Level;
            audio.play('tap');
            ctx.refresh();
          },
        },
        keys: [
          { keys: ['←', '→'], text: 'or' },
          { keys: ['A', 'D'], text: 'Move' },
          { keys: ['Mouse'], text: 'Steer' },
          { keys: ['P'], text: 'Pause' },
        ],
        touch: 'Drag along your end of the table to move the paddle.',
      }),
      create(seed) {
        aim = null;
        view.reset();
        return createState(seed, level);
      },
      read() {
        const axis = input.axis(LEFT, RIGHT);
        // A lifted finger lets go of the paddle, and a key takes over from a mouse that is only resting there.
        if (aim && !input.touching && (aim.touch || axis !== 0)) aim = null;
        return { axis, aim: aim?.x ?? null };
      },
      attract: autoplay,
      step,
      isOver: (state) => state.phase === 'over',
      overDelay: 1.7,
      layout: view.layout,
      render: view.render,
      mode: () => LEVELS[level].label,
      /** The two ends of the line the paddle moves along. */
      targets() {
        const { left, right } = view.line();
        return [
          { id: 0, x: left.x, y: left.y },
          { id: 1, x: right.x, y: right.y },
        ];
      },
      hud(state) {
        merchant.set(state.player.score);
        processor.set(state.ai.score);
        rally.set(state.rally);
        best.set(Math.max(ctx.best, state.player.score));
        power.show(state.active !== null);
        if (state.active) {
          power.name(POWER_UPS[state.active.kind].label);
          power.set(state.active.left / RULES.powerUpSeconds, POWER_COLORS[state.active.kind]);
        }
        audio.setIntensity(state.phase === 'over' ? 0 : state.rally >= 4 ? 1 : 0.5);
      },
      event(event, state, live) {
        if (event.type === 'hit') view.hit(event.side);
        if (event.type === 'point') view.point(event.side);
        if (event.type === 'out') view.drop(event.x, event.y, event.vx, event.vy);
        if (!live) return;
        switch (event.type) {
          case 'tick':
            audio.play('tick');
            break;
          case 'serve':
            audio.play('whoosh', { volume: 0.6 });
            break;
          case 'hit': {
            const mine = event.side === 'player';
            const pitch = 1 + clamp(state.rally, 0, 14) * 0.05;
            audio.play('pock', { pitch: mine ? pitch : pitch * 0.84 });
            if (state.rally % 3 === 0) audio.play('combo', { pitch, volume: 0.7 });
            const spot = view.spot(event.x, event.y);
            fx.burst(spot, {
              count: 8 + Math.min(state.rally, 12),
              color: mine ? ['#C6FE1E', '#FFFFFF'] : ['#C9CFDA', '#FFFFFF'],
              speed: 3.6,
              life: 0.4,
              size: 0.11,
              glow: mine ? 0.8 : 0.2,
            });
            if (state.rally % 4 === 0) {
              // Kept off the edge of the court, where a phone would cut it short.
              const label = view.spot(lerp(COURT_W / 2, event.x, 0.6), event.y, 1.1);
              fx.text(label, `Rally x${state.rally} · ${multiplier(state.rally)}x`, { color: GOLD });
            }
            if (mine) haptics.tap();
            break;
          }
          case 'wall':
            audio.play('guard', { pitch: range(ctx.rng, 0.9, 1.1) });
            fx.burst(view.ballSpot(event.x, event.y, event.vy), {
              count: 5,
              color: '#FFFFFF',
              speed: 2.4,
              life: 0.3,
              size: 0.08,
              glow: 0.6,
            });
            break;
          case 'powerUp': {
            const { label, effect } = POWER_UPS[event.kind];
            const color = POWER_COLORS[event.kind];
            audio.play('powerup');
            fx.burst(view.spot(event.x, event.y, 0.8), {
              count: 36,
              color: [color, '#FFFFFF'],
              speed: 5.5,
              life: 0.7,
              glow: 1,
            });
            fx.text(view.spot(COURT_W / 2, event.y, 1.5), `${label}!`, { color, size: 28 });
            fx.flash(color, 0.2);
            shell.toast(effect);
            haptics.success();
            ctx.analytics.powerUp(label);
            break;
          }
          case 'point': {
            const won = event.side === 'player';
            const matchPoint = state.phase === 'serve' && isMatchPoint(state);
            // The match point banner lies over the far half of the table.
            const spot = view.spot(COURT_W / 2, won || matchPoint ? 0.62 : 0.38, 0.6);
            if (won) {
              audio.play('score');
              audio.play('applause');
              fx.confetti(spot, 26, 4);
              haptics.success();
            } else {
              audio.play('fail');
              audio.play('groan');
            }
            fx.text(spot, pick(ctx.rng, won ? SCORED : CONCEDED), {
              color: won ? '#C6FE1E' : '#FF4757',
              size: 30,
            });
            const score = `Merchant ${state.player.score}, processor ${state.ai.score}`;
            if (matchPoint) shell.banner('Match point', score, 1000);
            else shell.announce(score);
            break;
          }
          case 'over':
            view.layout(state);
            if (event.winner === 'player') {
              audio.play('win', { delay: 0.25 });
              for (const x of [0.1, 0.34, 0.58]) fx.confetti(view.spot(x, 0.5, 1), 40, 5);
              haptics.success();
            } else {
              audio.play('gameover', { delay: 0.25 });
              fx.burst(view.spot(COURT_W / 2, 0.3, 0.6), {
                count: 32,
                color: ['#FF4757', '#FFB020'],
                speed: 7,
                gravity: 9,
                size: 0.18,
              });
              fx.shake(0.8, 0.35);
              haptics.fail();
            }
            break;
        }
      },
      over(state) {
        const { player, ai } = state;
        writeBest(BEST_RALLY, state.bestRally);
        const won = player.score > ai.score;
        return {
          score: player.score,
          extra: { difficulty: LEVELS[state.level].label, ai_score: ai.score },
          menu: {
            title: won ? 'Merchant wins!' : 'Processor wins!',
            score: `${player.score} : ${ai.score}`,
            body: won ? 'Settlement complete.' : 'Batch failed.',
            facts: [
              { label: 'Longest rally', value: String(state.bestRally) },
              { label: 'Settled', value: `$${state.settled.toLocaleString('en-US')}` },
              { label: 'Best', value: String(Math.max(ctx.best, player.score)) },
            ],
          },
        };
      },
    };
  },
});
