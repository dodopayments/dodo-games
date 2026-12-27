import './style.css';
import type { Vector3 } from 'three/webgpu';
import { fieldFor } from '../../engine/field.ts';
import { clamp } from '../../engine/math.ts';
import { pick } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { autoplay } from './autoplay.ts';
import { type Controls, createState, type FlappyEvent, type Remark, type State, step } from './sim.ts';
import { createView } from './view.ts';

const FLAP = ['Space', 'ArrowUp', 'KeyW'];

const LIME_TEXT = '#C6FE1E';
const RED_TEXT = '#FF6B61';

const REMARKS: Record<Exclude<Remark, null>, string[]> = {
  normal: ['Growth hacking', 'Up & to the right', 'Scaling', 'Term sheet'],
  closeCall: ['Burn rate high', 'Bridge round', 'Runway low', 'Due diligence'],
  easy: ['Cash flow +', 'Zen mode', 'Passive income'],
  chargebackWon: ['Dispute won!', 'Fraud blocked'],
  hostileAvoided: ['Hostile dodged', 'Poison pill'],
};
const LEVEL_UP = [
  'Series A raised!',
  'TechCrunch feature!',
  'Acquired competitor',
  'IPO roadshow',
  'Unicorn status!',
  'Hiring spree!',
];
const DEATHS: [title: string, message: string][] = [
  ['Payment declined', 'Payment gateway timeout.'],
  ['Transaction failed', 'Forgot to integrate Dodo Payments?'],
  ['High churn', 'Failed to find product-market fit.'],
  ['Fraud detected', 'High dispute rate detected.'],
  ['API error', "AWS bill couldn't be paid."],
  ['Compliance breach', 'Compliance violation shut you down.'],
  ['Runway out', 'VCs stopped replying to emails.'],
  ['Competition crushed', 'Zuck copied your entire feature set.'],
  ['Hacked', 'Your server was hacked.'],
  ['Stolen trade secrets', 'Your trade secrets were stolen.'],
];

const mrr = (score: number) => `$${score.toLocaleString('en-US')}k MRR`;

void startGame<State, Controls, FlappyEvent>({
  slug: 'flappy-dodo',
  look: {
    sky: ['#4FA9EC', '#FFE6C2'],
    fog: { color: '#FFE6C2', near: 12.5, far: 62 },
    sun: { color: '#FFE9C4', intensity: 3.2, from: [-5, 13, 11] },
    ambient: { sky: '#4FA9EC', ground: '#B9CF9A', intensity: 1 },
    reflections: 0.42,
    vignette: 0.18,
  },
  song: {
    bpm: 122,
    root: 41,
    scale: 'lydian',
    chords: [0, 4, 5, 3],
    bass: [0, null, null, 0, 4, null, 2, null],
    lead: [7, 9, null, 11, null, 9, 7, null, 4, null, 7, null, 9, null, null, null],
    leadWave: 'sine',
    kick: 'x...x...',
    snare: '..x...x.',
    hat: 'x.xx.xx.',
    gain: 0.4,
  },
  cues: {
    flap: [
      { wave: 'sine', from: 300, to: 500, length: 0.15, gain: 0.2 },
      { wave: 'noise', from: 700, to: 1700, length: 0.11, gain: 0.12 },
    ],
    levelup: [
      { wave: 'triangle', from: 440, to: 880, length: 0.14, gain: 0.14 },
      { wave: 'triangle', from: 880, to: 1760, at: 0.1, length: 0.34, gain: 0.14 },
      { wave: 'sine', from: 1320, at: 0.24, length: 0.3, gain: 0.07 },
    ],
    closecall: [{ wave: 'triangle', from: 400, to: 300, length: 0.2, gain: 0.2 }],
    chomp: [
      { wave: 'sawtooth', from: 100, length: 0.1, gain: 0.09 },
      { wave: 'square', from: 210, to: 130, length: 0.05, gain: 0.05 },
    ],
    alarm: [
      { wave: 'square', from: 620, length: 0.09, gain: 0.06 },
      { wave: 'square', from: 470, at: 0.12, length: 0.12, gain: 0.06 },
    ],
    thunder: [
      { wave: 'noise', from: 2400, to: 300, length: 0.16, gain: 0.22, filter: 'lowpass' },
      { wave: 'noise', from: 260, to: 70, at: 0.08, length: 1.1, gain: 0.34, filter: 'lowpass' },
    ],
    crash: [
      { wave: 'sawtooth', from: 200, to: 20, length: 0.5, gain: 0.26 },
      { wave: 'noise', from: 1100, length: 0.14, gain: 0.3, filter: 'lowpass' },
    ],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const best = shell.stat('best', 'Best');
    const flaps = ctx.queue<true>();
    input.onKey(FLAP, () => flaps.push(true));
    input.onPress(() => flaps.push(true));

    /** Floating text by the dodo, shrunk where it would be wider than a phone. */
    const say = (at: Vector3, text: string, color: string, size: number) => {
      const width = ctx.stage.viewport.width - 32;
      fx.text(at, text, { color, size: Math.min(size, (width * 1.7) / text.length) });
    };

    return {
      menu: () => ({
        body: 'Avoid churn. Build MRR. Every pipe adds $1k, and every five bring a storm that makes the next ones tighter.',
        start: 'Start scaling',
        facts: ctx.best > 0 ? [{ label: 'Best', value: mrr(ctx.best) }] : [],
        keys: [{ keys: ['Space'], text: 'Flap' }],
        touch: 'Tap anywhere to flap.',
      }),
      create: (seed) => {
        const { viewport } = ctx.stage;
        return createState(seed, fieldFor(viewport, clamp(viewport.height, 600, 900)));
      },
      read: () => ({ flap: flaps.take().length > 0 }),
      attract: autoplay,
      step,
      isOver: (state) => state.phase === 'crashed',
      overDelay: 1.1,
      layout: view.layout,
      started: view.started,
      render: view.render,
      hud(state) {
        score.set(mrr(state.score));
        best.set(`$${Math.max(ctx.best, state.score).toLocaleString('en-US')}k`);
      },
      event(event, state, live) {
        if (event.type === 'flap') view.flap();
        if (event.type === 'crash') view.hit();
        if (!live) return;
        const dodo = view.dodoAt(state);
        switch (event.type) {
          case 'flap':
            audio.play('flap', { pitch: 0.96 + (state.tick % 5) * 0.02 });
            fx.burst(dodo.setY(dodo.y - 0.15), {
              count: 6,
              color: [LIME_TEXT, '#EDFFB8'],
              speed: 0.9,
              life: 0.45,
              size: 0.1,
              toward: [-2.6, -1.4, 0],
              gravity: 3,
              glow: 0.3,
            });
            haptics.tap();
            break;
          case 'warn': {
            const mouth = view.pipeAt(state, event.pipe);
            audio.play('alarm');
            shell.announce('Chargeback ahead');
            if (mouth) say(mouth, 'Chargeback!', RED_TEXT, 28);
            break;
          }
          case 'bite':
            audio.play('chomp');
            break;
          case 'levelUp':
            audio.play('levelup');
            shell.announce(`Level up: ${mrr(state.score)}`);
            say(dodo.clone().setY(dodo.y + 1.4), pick(ctx.rng, LEVEL_UP), '#FFFFFF', 38);
            fx.confetti(dodo, 34, 2.6);
            haptics.success();
            break;
          case 'pass': {
            audio.play('score', { pitch: 1 + (state.score % 5) * 0.05 });
            const { remark } = event;
            const close = remark === 'closeCall';
            fx.burst(dodo, {
              count: close ? 14 : 8,
              color: close ? ['#8FE3FF', '#FFFFFF'] : [LIME_TEXT, '#FFFFFF'],
              speed: close ? 3.4 : 2.2,
              life: 0.45,
              size: 0.09,
              gravity: close ? 9 : 0,
              glow: close ? 0.1 : 0.8,
            });
            if (close) {
              audio.play('closecall');
              haptics.tap();
            }
            if (remark) {
              say(dodo.setY(dodo.y + 0.85), pick(ctx.rng, REMARKS[remark]), close ? RED_TEXT : LIME_TEXT, 24);
            }
            break;
          }
          case 'crash':
            audio.play('crash');
            audio.play('gameover', { delay: 0.25 });
            fx.burst(dodo, {
              count: 40,
              color: [LIME_TEXT, '#FFFFFF', '#FF4757'],
              speed: 5,
              life: 0.9,
              size: 0.13,
              gravity: 9,
            });
            fx.shake(0.95, 0.3);
            fx.hitStop(0.09);
            fx.flash('#FF4757', 0.28);
            haptics.fail();
            break;
        }
      },
      over(state) {
        const [title, body] = pick(ctx.rng, DEATHS);
        return {
          score: state.score,
          again: 'Pivot & restart',
          menu: {
            title,
            body,
            score: mrr(state.score),
            facts: [{ label: 'All-time high', value: mrr(Math.max(ctx.best, state.score)) }],
          },
        };
      },
    };
  },
});
