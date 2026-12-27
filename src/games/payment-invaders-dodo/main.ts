import './style.css';
import { clamp } from '../../engine/math.ts';
import { pick } from '../../engine/rng.ts';
import { type Result, startGame } from '../../engine/runtime.ts';
import { autoplay } from './autoplay.ts';
import { bossName } from './bosses.ts';
import { cues, MARCH_PITCH, song } from './cues.ts';
import { threat } from './guides.ts';
import { SHIELD_COLOR, SPREAD_COLOR } from './ship.ts';
import {
  type Achievement,
  type Controls,
  createState,
  ENEMIES,
  type EnemyKind,
  FIELD,
  type InvaderEvent,
  isBossWave,
  marchBeat,
  type PickupKind,
  RULES,
  SHIP,
  type State,
  step,
} from './sim.ts';
import { createView, PICKUP_COLOR } from './view.ts';

const SLOGANS = [
  'Encrypted with 256-bit AES!',
  'PCI DSS Level 1 compliant!',
  '99.99% uptime guaranteed!',
  'Real-time fraud detection!',
  'Instant payment processing!',
  '200+ countries supported!',
  '2FA enabled successfully!',
  'KYC verification complete!',
  'Premium security active!',
  'Zero-tolerance fraud policy!',
];

const DEFEATS = [
  'Your payment system has been compromised!',
  'The fraudsters have won this round...',
  'Gateway offline! Time to reboot!',
  'Security breach detected!',
  'Transaction failed! Try again?',
];

/** These names go to analytics as they are. */
const PICKUP_NAMES: Record<PickupKind, string> = {
  ssl: 'SSL Certificate',
  encryption: 'Encryption Key',
  compliance: 'Compliance Boost',
  life: 'Extra Gateway',
};

const PICKUP_EFFECTS: Record<PickupKind, string> = {
  ssl: '+50 PCI shield',
  encryption: '+40 KYC spread',
  compliance: 'Combo +1',
  life: '+1 life',
};

const ACHIEVEMENT_TEXT: Record<Achievement, string> = {
  firstBlood: 'First Blood: destroy your first threat',
  fraudHunter: 'Fraud Hunter: destroy 10 fraudsters',
  bossSlayer: 'Boss Slayer: defeat a Mega Breach',
  comboMaster: 'Combo Master: reach 5x combo',
  wave10: 'Gateway Defender: reach wave 10',
  score10k: 'High Roller: score 10,000 points',
};

const SPARKS: Record<EnemyKind, string> = {
  chargeback: '#FF4757',
  fraudster: '#FF8A1F',
  bug: '#FFD02E',
  shielded: '#A06BFF',
  boss: '#FF6FB5',
};

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];

void startGame<State, Controls, InvaderEvent>({
  slug: 'payment-invaders-dodo',
  look: {
    sky: ['#0B1C52', '#123C86'],
    sun: { color: '#FFE3B4', intensity: 3.5, from: [-10, 13, 8] },
    ambient: { sky: '#B9D4FF', ground: '#2E6FD0', intensity: 1.35 },
    reflections: 0.3,
    bloom: { strength: 0.42, radius: 0.45 },
    vignette: 0.28,
  },
  song,
  cues,
  setup(ctx) {
    const { shell, input, audio, fx, haptics, stage } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const wave = shell.stat('wave', 'Wave');
    const combo = shell.stat('combo', 'Combo');
    const lives = shell.lives('Lives', 'heart', RULES.maxLives);
    const spread = shell.meter('KYC spread', SPREAD_COLOR);
    const shield = shell.meter('PCI shield', SHIELD_COLOR);
    const boss = shell.meter('Mega Breach', '#FF4757');

    const presses = { fire: ctx.queue<true>(), spread: ctx.queue<true>(), shield: ctx.queue<true>() };
    input.onKey('Space', () => presses.fire.push(true));
    input.onKey('KeyZ', () => presses.spread.push(true));
    input.onKey('KeyX', () => presses.shield.push(true));
    const pads = shell.pads(input, [
      [],
      [
        { code: 'KeyZ', label: 'Spread', icon: 'star', text: true, color: SPREAD_COLOR },
        { code: 'KeyX', label: 'Shield', icon: 'shield', text: true, color: SHIELD_COLOR },
        { code: 'Space', label: 'Fire', icon: 'bolt', text: true, color: '#C6FE1E' },
      ],
    ]);

    /** Dragging moves the ship as far as the finger moved, so the finger never has to cover it. */
    let grip: { pointer: number; ship: number } | null = null;
    let target: number | null = null;
    let shipX = 0;
    input.onPress((p) => {
      const pointer = view.fieldX(p.x);
      grip = pointer === null ? null : { pointer, ship: shipX };
      target = null;
    });
    input.onDrag((p) => {
      const pointer = view.fieldX(p.x);
      if (!grip || pointer === null) return;
      target = clamp(grip.ship + pointer - grip.pointer, 0, FIELD.w - SHIP.w);
      // A finger that overshoots a side takes hold again there, so turning round works at once.
      grip = { pointer, ship: target };
    });

    let defeat = '';

    function announceWave(state: State): void {
      const isBoss = isBossWave(state.wave);
      if (isBoss) {
        shell.banner(bossName(state.wave), 'Mega breach detected!', 1700);
        audio.play('alarm');
        fx.shake(0.45, 0.3);
      } else {
        shell.banner(`Wave ${state.wave}`, pick(ctx.rng, SLOGANS), 1300);
      }
      audio.setIntensity(isBoss ? 1 : state.wave === 1 ? 0.5 : 0.8);
    }

    function hurt(state: State): void {
      const at = view.shipSpot(state);
      const over = state.phase === 'over';
      audio.play('boom');
      fx.burst(at, {
        count: over ? 60 : 30,
        color: ['#C6FE1E', '#FFFFFF', '#FF8A1F'],
        speed: over ? 9 : 6,
        life: over ? 1.4 : 0.8,
        size: 0.2,
        glow: 0.6,
      });
      fx.shake(over ? 1 : 0.75, 0.45);
      fx.flash('#FF4757', 0.32);
      fx.hitStop(over ? 0.14 : 0.07);
      haptics.fail();
      if (over) {
        view.crashed();
        audio.play('gameover', { delay: 0.35 });
        defeat = pick(ctx.rng, DEFEATS);
        return;
      }
      audio.play('fail');
      fx.burst(view.gateSpot(state.lives + 1), { count: 18, color: ['#C6FE1E', '#E8ECF6'], speed: 4 });
      fx.text(view.shipSpot(state, 1.8), 'Gateway lost!', { color: '#FF7A92', size: 22 });
      shell.announce(`Hit. ${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left`);
    }

    function show(event: InvaderEvent, state: State): void {
      if (event.type === 'wave') view.arrive();
      else if (event.type === 'drop') view.drop();
      else if (event.type === 'fire') view.fired(0.6);
      else if (event.type === 'spread') view.fired(1.3);
      else if (event.type === 'absorb') view.absorbed();
      else if (event.type === 'guard') view.bounced(event.id);
      else if (event.type === 'graze') view.grazed(state, event.id);
      else if (event.type === 'kill') view.broken(state, event.enemy);
    }

    function killed(event: InvaderEvent & { type: 'kill' }, state: State): void {
      const { kind } = event.enemy;
      const times = event.points / ENEMIES[kind].score;
      const at = view.spot(event.x, event.y);
      const isBoss = kind === 'boss';
      fx.burst(at, {
        count: isBoss ? 70 : 9,
        color: [SPARKS[kind], '#FFFFFF'],
        speed: isBoss ? 11 : 5,
        life: isBoss ? 1.2 : 0.4,
        size: isBoss ? 0.24 : 0.11,
        glow: 1.4,
      });
      fx.text(at.setY(1.5), `+${event.points.toLocaleString('en-US')}`, {
        color: times > 1.4 ? '#C6FE1E' : '#FFFFFF',
        size: (isBoss ? 40 : 16 + Math.min(times, 5) * 1.6) * (stage.viewport.width < 600 ? 0.75 : 1),
      });
      haptics.tap();
      if (!isBoss) {
        audio.play('shatter', { pitch: 0.9 + Math.min(state.combo, 5) * 0.11 });
        return;
      }
      audio.play('boom');
      audio.play('win', { delay: 0.25 });
      fx.confetti(at, 70, 8);
      fx.shake(0.85, 0.5);
      fx.flash('#FFFFFF', 0.45);
      fx.hitStop(0.12);
    }

    return {
      menu: () => ({
        eyebrow: 'Powered by DodoPay Security',
        body: 'Defend your payment gateway from waves of chargebacks, fraudsters and downtime bugs.',
        start: 'Initialize gateway',
        keys: [
          { keys: ['←', '→'], text: 'Move, or drag' },
          { keys: ['Space'], text: '2FA laser' },
          { keys: ['Z'], text: 'KYC spread' },
          { keys: ['X'], text: 'PCI shield' },
        ],
        touch: 'Drag anywhere to move. Hold Fire. Spread shots get round front shields.',
      }),
      create: (seed) => {
        view.reset();
        return createState(seed);
      },
      started: announceWave,
      read: () => ({
        move: input.axis(LEFT, RIGHT),
        // Not on release: a pause or a lost window ends a drag without one, and the ship would keep going back.
        target: input.touching ? target : null,
        fire: presses.fire.take().length > 0 || input.down('Space'),
        spread: presses.spread.take().length > 0 || input.down('KeyZ'),
        shield: presses.shield.take().length > 0 || input.down('KeyX'),
      }),
      // Clear of the menu text.
      attract: (state) => autoplay(state, 240, 520),
      step,
      isOver: (state) => state.phase === 'over',
      overDelay: 1.7,
      layout: view.layout,
      render(prev, curr, alpha, dt) {
        shipX = curr.ship.x;
        view.render(prev, curr, alpha, dt);
      },
      targets: () => [
        { id: 0, ...view.onScreen(0, SHIP.y + SHIP.h / 2) },
        { id: 1, ...view.onScreen(FIELD.w, SHIP.y + SHIP.h / 2) },
      ],
      hud(state) {
        score.set(state.score);
        wave.set(state.wave);
        combo.set(`x${state.combo.toFixed(1)}`);
        lives.set(state.lives);
        spread.set(state.spreadEnergy / 100);
        shield.set(state.shieldEnergy / 100);
        const enemy = state.enemies.find((e) => e.kind === 'boss');
        boss.show(enemy !== undefined);
        if (enemy) {
          boss.name(bossName(state.wave));
          boss.set(enemy.health / ENEMIES.boss.health);
        }
        pads.get('KeyZ')?.classList.toggle('is-empty', state.spreadEnergy < RULES.spreadCost);
        pads.get('KeyX')?.classList.toggle('is-empty', state.shieldEnergy < RULES.shieldCost);
      },
      event(event, state, live) {
        show(event, state);
        if (!live) return;
        switch (event.type) {
          case 'march': {
            const pitch = MARCH_PITCH[Math.floor(marchBeat(state)) % 4] ?? 1;
            audio.play('march', { pitch, volume: 0.55 + threat(state) * 0.45 });
            break;
          }
          case 'fire':
            audio.play('laser');
            break;
          case 'spread':
            audio.play('spread');
            fx.burst(view.shipSpot(state).setZ(view.spot(0, SHIP.y).z - 0.6), {
              count: 10,
              color: ['#FF8A1F', '#FFD27A'],
              speed: 3,
              life: 0.3,
              toward: [0, 0, -4],
              glow: 1.4,
            });
            break;
          case 'shield':
            audio.play('shieldUp');
            fx.burst(view.shipSpot(state), { count: 14, color: SHIELD_COLOR, speed: 4, life: 0.5, glow: 1 });
            break;
          case 'absorb':
            audio.play('absorb');
            fx.burst(view.spot(event.x, event.y), {
              count: 9,
              color: SHIELD_COLOR,
              speed: 4,
              life: 0.4,
              glow: 1,
            });
            break;
          case 'guard':
            audio.play('clang');
            fx.burst(view.spot(event.x, event.y), {
              count: 6,
              color: '#8FFFF0',
              speed: 4,
              life: 0.3,
              glow: 1.2,
            });
            break;
          case 'graze':
            audio.play('chip', { pitch: event.kind === 'boss' ? 0.7 : 1 });
            break;
          case 'kill':
            killed(event, state);
            break;
          case 'shoot':
            audio.play(event.kind === 'boss' ? 'volley' : 'spit');
            break;
          case 'charge':
            audio.play('charge');
            break;
          case 'hurt':
            hurt(state);
            break;
          case 'breach':
            hurt(state);
            // In the middle, because at a side it would run off a phone.
            fx.text(view.spot(FIELD.w / 2, event.y - 60, 1.6), 'Gateway breached!', {
              color: '#FF7A92',
              size: 30,
            });
            break;
          case 'pickup': {
            const name = PICKUP_NAMES[event.kind];
            const color = PICKUP_COLOR[event.kind];
            audio.play('powerup');
            fx.burst(view.shipSpot(state), { count: 24, color: [color, '#FFFFFF'], speed: 5, glow: 1 });
            fx.text(view.shipSpot(state, 1.9), `${name}!`, { color, size: 24 });
            shell.toast(`${name} acquired: ${PICKUP_EFFECTS[event.kind]}`);
            ctx.analytics.powerUp(name);
            break;
          }
          case 'wave':
            ctx.analytics.wave(state.wave);
            audio.play('waveClear');
            fx.confetti(view.spot(FIELD.w / 2, 330, 1), 30, 6);
            announceWave(state);
            break;
          case 'achievement':
            shell.toast(ACHIEVEMENT_TEXT[event.id], 'good');
            haptics.success();
            break;
        }
      },
      over(state): Result {
        const { chargebacks, fraudsters, bugs, bosses } = state.kills;
        return {
          score: state.score,
          extra: { wave: state.wave, chargebacks, fraudsters, bugs, bosses },
          again: 'Reboot gateway',
          menu: {
            title: 'System compromised',
            score: state.score.toLocaleString('en-US'),
            body: defeat,
            facts: [
              { label: 'Best', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
              { label: 'Wave reached', value: String(state.wave) },
              { label: 'Chargebacks', value: String(chargebacks) },
              { label: 'Fraudsters', value: String(fraudsters) },
              { label: 'Bugs', value: String(bugs) },
              { label: 'Bosses', value: String(bosses) },
            ],
          },
        };
      },
    };
  },
});
