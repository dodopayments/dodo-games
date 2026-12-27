import './style.css';
import { Vector3 } from 'three/webgpu';
import { reducedMotion } from '../../engine/motion.ts';
import { startGame } from '../../engine/runtime.ts';
import { readNumber, writeBest } from '../../engine/storage.ts';
import { createPlayer } from './autoplay.ts';
import {
  charge,
  createState,
  multiplier,
  PAYMENTS,
  type Payment,
  RULES,
  type RushEvent,
  type State,
  step,
} from './sim.ts';
import { TENDER } from './tender.ts';
import { createView, LIGHT } from './view.ts';

const BEST_COMBO = 'dodo_checkout-rush-dodo_bestcombo';
const STAGES = ['Open hours', 'Lunch rush', 'Rush hour', 'Peak rush', 'Meltdown'];
const GOLD = '#FFC629';
const RED = '#FF4757';

const money = (amount: number) => `$${amount.toLocaleString('en-US')}`;

void startGame<State, Payment[], RushEvent>({
  slug: 'checkout-rush-dodo',
  tone: 'light',
  look: {
    sky: ['#8CCBEA', '#FBEBCB'],
    fog: { color: '#FBE9C8', near: 26, far: 74 },
    sun: { color: '#FFE2B4', intensity: 2.7, from: [-6, 11, 9] },
    ambient: { ...LIGHT, ground: '#D79A6B' },
    reflections: 0.3,
    bloom: { strength: 0.35 },
    vignette: 0.22,
  },
  song: {
    bpm: 116,
    root: 43,
    scale: 'major',
    chords: [0, 5, 1, 4],
    bass: [0, null, 4, null, 2, null, 4, 5],
    lead: [7, null, 9, 11, null, 9, null, 7, null, 4, null, 7, 6, null, null, null],
    leadWave: 'triangle',
    kick: 'x...x...',
    snare: '..x...x.',
    hat: 'x.xxx.xx',
    gain: 0.38,
  },
  cues: {
    // The till: a latch, the drawer rolling out and two bells.
    till: [
      { wave: 'noise', from: 2600, length: 0.04, gain: 0.2, filter: 'highpass' },
      { wave: 'noise', from: 500, to: 900, at: 0.02, length: 0.12, gain: 0.12, filter: 'bandpass' },
      { wave: 'triangle', from: 1568, at: 0.04, length: 0.22, gain: 0.15 },
      { wave: 'triangle', from: 2093, at: 0.1, length: 0.34, gain: 0.13 },
    ],
    // The little bell over the shop door.
    door: [
      { wave: 'sine', from: 1319, length: 0.16, gain: 0.05 },
      { wave: 'sine', from: 1047, at: 0.09, length: 0.24, gain: 0.05 },
    ],
    declined: [
      { wave: 'square', from: 196, length: 0.1, gain: 0.09 },
      { wave: 'square', from: 147, at: 0.12, length: 0.18, gain: 0.1 },
    ],
    settle: [523, 659, 784, 1047, 1319, 1568].map((from, i) => ({
      wave: 'triangle',
      from,
      at: i * 0.055,
      length: 0.5 - i * 0.03,
      gain: 0.14,
    })),
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const revenue = shell.stat('score', 'Revenue', { main: true });
    const shift = shell.stat('shift', 'Shift');
    const best = shell.stat('best', 'Best', { extra: true });
    const gateway = shell.lives('Gateway', 'heart', RULES.lives);
    const settlement = shell.meter('Instant Settlement', GOLD);
    const answers = ctx.queue<Payment>();

    const buttons = shell.pads(
      input,
      [
        PAYMENTS.map((pays) => {
          const { keys, label, icon, color } = TENDER[pays];
          return { code: keys[0] ?? '', label, icon, color, text: true };
        }),
      ],
      { always: true },
    );
    const padFor = (pays: Payment) => buttons.get(TENDER[pays].keys[0] ?? '');
    for (const pays of PAYMENTS) {
      const pad = padFor(pays);
      if (pad) pad.dataset.key = TENDER[pays].keys[0]?.slice(-1) ?? '';
      input.onKey(TENDER[pays].keys, () => {
        answers.push(pays);
        haptics.tap();
        if (reducedMotion()) return;
        pad?.animate([{ transform: 'scale(0.92)', filter: 'brightness(1.18)' }, {}], 140);
      });
    }

    const at = new Vector3();
    let attract = createPlayer();
    let announced = 0;

    const overTill = () => view.tillAt(at).setY(2.75);

    function sparks(count: number): void {
      fx.burst(view.tillAt(at), {
        count,
        color: ['#FFC53D', '#FFE08A'],
        speed: 2.6,
        life: 0.75,
        size: 0.13,
        gravity: 13,
        toward: [0, 5.2, 1],
        spread: 0.3,
        glow: 0.35,
      });
    }

    return {
      menu: () => ({
        body: "The queue is filling up. Read the front customer's payment method and hit the matching button before their patience runs out. VIPs pay triple. Ten in a row settles the whole queue.",
        start: 'Open the shop',
        facts:
          ctx.best > 0
            ? [
                { label: 'Best', value: money(ctx.best) },
                { label: 'Best combo', value: String(readNumber(BEST_COMBO)) },
              ]
            : [],
        keys: [
          { keys: ['A', '1'], text: 'Card' },
          { keys: ['S', '2'], text: 'Crypto' },
          { keys: ['D', '3'], text: 'QR Pay' },
          { keys: ['F', '4'], text: 'UPI, unlocks at 30 s' },
        ],
        touch: 'Tap the button that matches what the front customer is holding up.',
      }),
      create: (seed) => {
        attract = createPlayer();
        announced = 0;
        padFor('upi')?.classList.remove('is-new');
        view.reset();
        return createState(seed);
      },
      read: () => answers.take(),
      attract(state) {
        const pays = attract(state);
        return pays ? [pays] : [];
      },
      step,
      isOver: (state) => state.phase === 'closed',
      overDelay: 1.3,
      layout: view.layout,
      render: view.render,
      hud(state) {
        revenue.set(money(state.score));
        shift.set(STAGES[state.stage] ?? '');
        best.set(money(Math.max(ctx.best, state.score)));
        gateway.set(state.lives);
        settlement.set(charge(state.combo) / RULES.settleCombo);
        const times = multiplier(state.combo);
        shell.badge(state.combo >= 2 ? `Combo ${state.combo}${times > 1 ? `, x${times}` : ''}` : '');
        const upi = padFor('upi');
        if (upi) upi.hidden = !state.upi;
        const front = state.queue[0];
        if (ctx.phase !== 'playing' || !front || front.id === announced) return;
        announced = front.id;
        shell.announce(`${front.vip ? 'VIP, ' : ''}${TENDER[front.pays].label}`);
      },
      event(event, state, live) {
        if (event.type === 'serve') view.served(event.id, event.vip ? 5 : 2);
        if (event.type === 'decline') view.declined(event.id);
        if (event.type === 'settle') view.settled(event.ids);
        if (!live) return;
        switch (event.type) {
          case 'arrive':
            audio.play(event.vip ? 'combo' : 'door');
            if (!event.vip) break;
            fx.burst(view.tenderAt(event.id, at), { count: 14, color: GOLD, speed: 3.4, glow: 0.8 });
            fx.text(at.setY(at.y + 1), 'VIP', { color: GOLD, size: 26 });
            break;
          case 'serve': {
            const { combo } = state;
            audio.play('till', { pitch: 1 + (Math.min(combo, 12) - 1) * 0.035 });
            if (combo === 4 || combo === 8) audio.play('powerup', { volume: 0.6, delay: 0.06 });
            view.tenderAt(event.id, at);
            fx.burst(at, {
              count: 10 + Math.min(combo, 12) + (event.vip ? 12 : 0),
              color: event.vip ? [GOLD, '#FFFFFF'] : ['#C6FE1E', '#FFFFFF'],
              speed: 4,
              life: 0.55,
              glow: 0.6,
            });
            fx.text(overTill(), `+${money(event.points)}`, {
              color: event.vip ? GOLD : '#C6FE1E',
              size: event.vip ? 38 : 24 + Math.min(combo, 10),
            });
            if (event.vip) haptics.success();
            break;
          }
          case 'decline':
            audio.play('declined');
            view.tenderAt(event.id, at);
            fx.burst(at, { count: 12, color: RED, speed: 3.6, life: 0.45, glow: 0.4 });
            // When it was one wrong answer too many, the loss is the news.
            if (state.queue.some((customer) => customer.id === event.id))
              fx.text(view.chestAt(event.id, at), 'Declined', { color: RED, size: 28 });
            fx.shake(0.32, 0.16);
            haptics.fail();
            break;
          case 'lose':
            audio.play('fail', { pitch: 0.6 });
            audio.play('hit', { volume: 0.7 });
            view.tenderAt(event.id, at);
            fx.burst(at, { count: 26, color: [RED, '#5B1A1F'], speed: 5.5, life: 0.7, gravity: 8 });
            view.chestAt(event.id, at).x -= 1.1;
            fx.text(at, '-1 gateway', { color: RED, size: 30 });
            fx.flash(RED, 0.24);
            fx.shake(0.55, 0.26);
            haptics.fail();
            shell.announce(`Customer lost. ${state.lives} left`);
            break;
          case 'settle':
            ctx.analytics.powerUp('Instant Settlement');
            audio.play('settle', { delay: 0.05 });
            audio.play('powerup');
            audio.play('whoosh');
            for (const id of event.ids) fx.confetti(view.tenderAt(id, at), 20, 2.6);
            sparks(50);
            fx.confetti(overTill(), 50, 3.4);
            fx.flash('#FFD98A', 0.5);
            shell.banner(
              'Instant Settlement!',
              event.ids.length > 0 ? `Queue cleared, +${money(event.points)}` : 'Nobody left waiting',
              1300,
            );
            haptics.success();
            break;
          case 'upi': {
            ctx.analytics.powerUp('UPI Unlocked');
            audio.play('powerup');
            audio.play('win', { delay: 0.12, volume: 0.7 });
            const { color } = TENDER.upi;
            fx.burst(view.tillAt(at), { count: 60, color: [color, '#FFFFFF'], speed: 6, life: 1, glow: 0.8 });
            fx.flash(color, 0.35);
            padFor('upi')?.classList.add('is-new');
            shell.banner('UPI enabled', 'New payment rail online', 1700);
            haptics.success();
            break;
          }
          case 'stage':
            audio.play('combo', { pitch: 0.75 + event.stage * 0.08 });
            shell.toast(`${STAGES[event.stage]}: queue heating up`, event.stage >= 3 ? 'bad' : 'plain');
            break;
          case 'crowded':
            audio.play('tick', { volume: 0.6 });
            break;
          case 'closed':
            audio.play('gameover', { delay: 0.15 });
            fx.burst(view.tillAt(at), { count: 30, color: RED, speed: 6, gravity: 9 });
            fx.shake(0.8, 0.35);
            break;
        }
      },
      over(state) {
        const combo = writeBest(BEST_COMBO, state.bestCombo);
        return {
          score: state.score,
          extra: { customersProcessed: state.served, maxStreak: state.bestCombo },
          again: 'Open again',
          menu: {
            eyebrow: state.score > ctx.best ? undefined : 'Market closed',
            title: 'Shift over',
            score: money(state.score),
            facts: [
              { label: 'Customers served', value: String(state.served) },
              { label: 'Best combo', value: String(state.bestCombo) },
              { label: 'All-time best', value: money(Math.max(ctx.best, state.score)) },
              { label: 'All-time combo', value: String(combo) },
            ],
          },
        };
      },
    };
  },
});
