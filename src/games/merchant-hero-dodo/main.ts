import './style.css';
import { Vector3 } from 'three/webgpu';
import { fieldFor } from '../../engine/field.ts';
import type { IconName } from '../../engine/labels.ts';
import { LIME } from '../../engine/materials.ts';
import { pointerOnPlane, toScreen } from '../../engine/project.ts';
import { chance, pick, range } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { autoplay } from './autoplay.ts';
import {
  type Controls,
  createState,
  type EnemyKind,
  FIELD_H,
  type HeroEvent,
  isBossWave,
  RULES,
  type State,
  shieldMax,
  step,
  type UpgradeKey,
  waveName,
} from './sim.ts';
import { createView } from './view.ts';

const UPGRADES: { id: UpgradeKey; name: string; text: string; icon: IconName; color: string }[] = [
  {
    id: 'firerate',
    name: 'Instant Settlement',
    text: 'Faster fire rate. Settle threats the instant they appear.',
    icon: 'bolt',
    color: LIME,
  },
  {
    id: 'spread',
    name: 'Multi-Currency',
    text: 'Add an extra spread bolt to every shot you fire.',
    icon: 'coin',
    color: '#4DA3FF',
  },
  {
    id: 'shield',
    name: 'PCI Vault',
    text: 'Bigger, longer-lasting KYC shield capacity.',
    icon: 'vault',
    color: '#C77DFF',
  },
];

const KILL_QUIPS = [
  'Fraudster vaporized!',
  'Chargeback denied!',
  'Clean flow!',
  'Payment authorized!',
  'KYC compliant!',
  'Uptime stable!',
];

const DEBRIS: Record<EnemyKind, string[]> = {
  comet: ['#FF4757', '#FF8A3D', '#FFD36A'],
  phantom: ['#B65CFF', '#6A1FB8', '#F1E6FF'],
  drone: ['#FFC22E', '#2A2C36', '#FF5A4D'],
};

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const UP = ['ArrowUp', 'KeyW'];
const DOWN = ['ArrowDown', 'KeyS'];
const SHIELD = ['ShiftLeft', 'ShiftRight'];
const AUTO_FIRE = 'KeyF';
const TO_CAMERA = new Vector3(0, 0, 1);

const dollars = (amount: number) => `$${amount.toLocaleString('en-US')}`;

void startGame<State, Controls, HeroEvent>({
  slug: 'merchant-hero-dodo',
  look: {
    sky: ['#1C1B5E', '#17607A'],
    fog: { color: '#22487C', near: 18, far: 86 },
    sun: { color: '#FFE9CC', intensity: 3.3, from: [-9, 13, 12] },
    ambient: { sky: '#A9B8FF', ground: '#F0A07A', intensity: 1.15 },
    reflections: 0.4,
    bloom: { strength: 0.5, radius: 0.5 },
    vignette: 0.3,
  },
  song: {
    bpm: 124,
    root: 40,
    scale: 'lydian',
    chords: [0, 0, 4, 1],
    bass: [0, 0, null, 0, 4, null, 0, 2],
    lead: [7, null, 11, null, 9, null, null, 8, null, 7, null, 4, null, null, 6, null],
    leadWave: 'triangle',
    kick: 'x...x..x',
    snare: '..x...x.',
    hat: 'xxxxxxxx',
    gain: 0.4,
  },
  cues: {
    laser: [
      { wave: 'square', from: 1150, to: 320, length: 0.09, gain: 0.045 },
      { wave: 'sine', from: 1700, to: 500, length: 0.07, gain: 0.06 },
    ],
    ping: [{ wave: 'triangle', from: 640, to: 420, length: 0.05, gain: 0.1 }],
    pop: [
      { wave: 'noise', from: 1500, to: 300, length: 0.22, gain: 0.26, filter: 'lowpass' },
      { wave: 'triangle', from: 260, to: 70, length: 0.2, gain: 0.22 },
    ],
    shield: [
      { wave: 'sine', from: 260, to: 780, length: 0.32, gain: 0.18 },
      { wave: 'triangle', from: 520, to: 1040, length: 0.36, gain: 0.08, at: 0.05 },
    ],
    alarm: [
      { wave: 'square', from: 740, length: 0.09, gain: 0.08 },
      { wave: 'square', from: 740, length: 0.09, gain: 0.08, at: 0.17 },
      { wave: 'sawtooth', from: 150, to: 620, length: 0.8, gain: 0.07 },
    ],
    volley: [
      { wave: 'sawtooth', from: 420, to: 90, length: 0.24, gain: 0.16 },
      { wave: 'noise', from: 1100, to: 260, length: 0.26, gain: 0.24, filter: 'lowpass' },
    ],
    arrival: [
      { wave: 'sawtooth', from: 98, length: 0.5, gain: 0.16 },
      { wave: 'sawtooth', from: 92, length: 0.9, gain: 0.16, at: 0.42 },
      { wave: 'sine', from: 55, to: 41, length: 1.2, gain: 0.34 },
    ],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics, stage } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Volume', { main: true });
    const wave = shell.stat('wave', 'Wave');
    const sector = shell.stat('wave-name', 'Now facing');
    const hull = shell.meter('Hull');
    const shield = shell.meter('KYC shield', '#4DA3FF');
    const bossBar = shell.meter('', '#FF4757');

    const presses = ctx.queue<true>();
    const shields = ctx.queue<true>();
    const toggles = ctx.queue<true>();
    const picks = ctx.queue<UpgradeKey>();
    input.onPress(() => presses.push(true));
    input.onKey(SHIELD, () => shields.push(true));
    input.onKey(AUTO_FIRE, () => toggles.push(true));
    const pads = shell.pads(input, [
      [{ code: 'ShiftLeft', label: 'Shield', icon: 'shield', text: true }],
      [{ code: AUTO_FIRE, label: 'Auto-fire', icon: 'bolt', text: true }],
    ]);
    const shieldPad = pads.get('ShiftLeft');
    const autoPad = pads.get(AUTO_FIRE);

    // The upgrade panel opens while the guns are still held down. Repeats of a held key must not press a card,
    // and the steering keys should move between the cards.
    window.addEventListener(
      'keydown',
      (e) => {
        const cards = [...document.querySelectorAll<HTMLButtonElement>('#upgrade .offer')];
        if (cards.length === 0) return;
        const move = Number([...RIGHT, ...DOWN].includes(e.code)) - Number([...LEFT, ...UP].includes(e.code));
        if (e.repeat || move !== 0) e.preventDefault();
        if (e.repeat || move === 0) return;
        const now = cards.findIndex((card) => card.matches(':focus'));
        cards[(now + move + cards.length) % cards.length]?.focus();
      },
      true,
    );

    /** Height of one line of floating text in world units, so that two of them never touch on a small screen. */
    const textLine = ({ field }: State) => {
      const { top, bottom } = stage.playArea();
      return Math.max(0.75, (26 * field.h) / (bottom - top));
    };

    const at = new Vector3();
    const shipAt = (state: State) => at.set(state.ship.x, state.ship.y, 0.2);

    function offerUpgrades({ levels, wave: cleared }: State): void {
      ctx.dialog({
        id: 'upgrade',
        eyebrow: `Wave ${cleared} cleared`,
        title: 'Upgrade your gateway',
        body: 'Deploy one infrastructure upgrade before the next wave hits.',
        offers: {
          items: UPGRADES.map(({ id, name, text, icon, color }) => ({
            id,
            title: name,
            text,
            icon,
            color,
            price: levels[id] < RULES.maxLevel ? `Level ${levels[id]} to ${levels[id] + 1}` : 'Max level',
          })),
          onPick: (id) => {
            picks.push(id as UpgradeKey);
            ctx.closeDialog();
          },
        },
      });
    }

    function introduce(n: number): void {
      const boss = isBossWave(n);
      shell.banner(waveName(n), boss ? 'Mini-boss' : `Wave ${n}`, 1700);
      if (boss) audio.play('arrival');
      audio.setIntensity(boss ? 1 : 0.6);
    }

    return {
      menu: () => ({
        body: 'Trade fair. Fly fast. Dodge fraud. Clear named enemy waves, deploy payment-infra upgrades between them, and blast the mini-boss botnets that strike every fifth wave.',
        start: 'Connect API & launch',
        facts: [
          ...(ctx.best > 0 ? [{ label: 'All-time best', value: dollars(ctx.best) }] : []),
          { label: 'Chargeback', value: 'Fast striker' },
          { label: 'Fraud', value: 'Homing, armored' },
          { label: 'Bug', value: 'Swarming drone' },
        ],
        keys: [
          { keys: ['Arrows'], text: 'Fly' },
          { keys: ['Space'], text: 'Fire' },
          { keys: ['F'], text: 'Auto-fire' },
          { keys: ['Shift'], text: 'Shield' },
        ],
        touch: 'Drag to fly. Tap to fire, or switch on auto-fire. Raise the shield before a hit lands.',
      }),
      create(seed) {
        view.reset();
        return createState(seed, fieldFor(stage.viewport, FIELD_H));
      },
      started: (state) => introduce(state.wave),
      read() {
        const { pointer } = input;
        const spot =
          input.touching && pointer ? pointerOnPlane(stage, pointer.x, pointer.y, TO_CAMERA) : null;
        return {
          x: input.axis(LEFT, RIGHT),
          y: input.axis(DOWN, UP),
          aim: spot && { x: spot.x, y: spot.y },
          fire: input.down('Space'),
          presses: presses.take().length,
          shield: shields.take().length > 0,
          toggleAuto: toggles.take().length % 2 === 1,
          pick: picks.take()[0] ?? null,
        };
      },
      // Calm flying behind the menu, so the close-up can keep the ship in the picture.
      attract(state) {
        const controls = autoplay(state);
        return { ...controls, y: controls.y * 0.35 };
      },
      step,
      isOver: (state) => state.phase === 'over',
      overDelay: 1.3,
      layout: view.layout,
      render: view.render,
      /** Two corners of the airspace, which is all a finger needs to steer by. */
      targets: ({ field }) =>
        [at.set(0, 0, 0).clone(), at.set(field.w * RULES.shipReach, field.h, 0).clone()].map((corner, id) => {
          const { x, y } = toScreen(stage, corner);
          return { id, x, y };
        }),
      hud(state) {
        score.set(dollars(state.score));
        wave.set(state.wave);
        sector.set(waveName(state.wave));
        hull.set(state.hull / RULES.hull, state.hull <= 30 ? '#FF4757' : LIME);
        const ready = state.shieldFor > 0 || state.shield >= RULES.shieldCost;
        shield.set(state.shield / shieldMax(state.levels.shield), ready ? '#4DA3FF' : '#6F7A99');
        bossBar.show(state.boss !== null);
        if (state.boss) {
          bossBar.name(`Mini-boss: ${waveName(state.wave)}`);
          bossBar.set(state.boss.hp / state.boss.maxHp);
        }
        shell.badge(state.combo > 1 ? `Combo x${state.combo}` : '');
        shieldPad?.setAttribute('aria-pressed', String(state.shieldFor > 0));
        if (shieldPad) shieldPad.disabled = !ready;
        autoPad?.setAttribute('aria-pressed', String(state.autoFire));
      },
      event(event, state, live) {
        if (event.type === 'fire') view.recoil();
        if (event.type === 'kill') {
          const size = state.field.h * 0.05;
          view.explode(
            at.set(event.x, event.y, 0),
            size,
            DEBRIS[event.kind],
            event.kind === 'phantom' ? 26 : 18,
          );
        }
        if (!live) return;
        switch (event.type) {
          case 'fire':
            audio.play('laser', { pitch: range(ctx.rng, 0.94, 1.14) });
            fx.burst(at.set(event.x, event.y, 0), {
              count: 2,
              color: LIME,
              speed: 2,
              life: 0.18,
              size: 0.08,
              glow: 1.4,
            });
            break;
          case 'autoFire':
            audio.play('tap');
            shell.toast(event.on ? 'Auto-fire on' : 'Auto-fire off');
            break;
          case 'hit':
            audio.play('ping', { pitch: range(ctx.rng, 0.95, 1.1) });
            fx.burst(at.set(event.x, event.y, 0.2), {
              count: 6,
              color: '#FFFFFF',
              speed: 4,
              life: 0.25,
              size: 0.09,
              glow: 1,
            });
            break;
          case 'kill':
            audio.play('pop', { pitch: event.kind === 'phantom' ? 0.75 : range(ctx.rng, 0.95, 1.15) });
            audio.play('score', { volume: 0.5, pitch: 1 + state.combo * 0.04 });
            fx.text(at.set(event.x, event.y, 0), `+${dollars(event.points)}`, { color: LIME, size: 20 });
            if (chance(ctx.rng, 0.35)) {
              // Far enough from the right edge for the longest one to fit on a phone.
              const x = Math.min(event.x, state.field.w - 0.8);
              fx.text(at.set(x, event.y + textLine(state), 0), pick(ctx.rng, KILL_QUIPS), {
                color: '#F7F7F2',
                size: 17,
              });
            }
            haptics.tap();
            break;
          case 'block':
            audio.play('ping', { pitch: 0.6 });
            fx.burst(at.set(event.x, event.y, 0.2), {
              count: 14,
              color: ['#9FD0FF', '#FFFFFF'],
              speed: 5,
              life: 0.4,
              glow: 1.2,
            });
            if (event.points > 0) fx.text(at, `+${dollars(event.points)}`, { color: '#9FD0FF', size: 18 });
            break;
          case 'hurt':
            audio.play('hit');
            audio.play('fail', { volume: 0.7 });
            view.jolt();
            fx.burst(shipAt(state), {
              count: 18,
              color: ['#FF4757', '#FFD36A', '#F6F4EE'],
              speed: 6,
              life: 0.6,
              size: 0.14,
              glow: 0.6,
            });
            fx.text(at.setY(state.ship.y + 0.7), `-${event.damage}`, { color: '#FF6B78', size: 24 });
            fx.flash('#FF4757', 0.22);
            fx.shake(0.55, 0.3);
            shell.announce(`Hull at ${state.hull}`);
            haptics.fail();
            break;
          case 'shieldUp':
            audio.play('shield');
            fx.burst(shipAt(state), {
              count: 22,
              color: ['#4DA3FF', '#D9F4FF'],
              speed: 5,
              life: 0.4,
              glow: 1.2,
            });
            haptics.tap();
            break;
          case 'shieldDown':
            audio.play('whoosh', { pitch: 0.78 });
            fx.burst(shipAt(state), { count: 18, color: '#4DA3FF', speed: 4, life: 0.5, glow: 0.8 });
            break;
          case 'cleared':
            audio.play('win', { volume: 0.8, pitch: 1 + Math.min(state.combo, 6) * 0.03 });
            fx.confetti(at.set(state.field.w / 2, state.field.h * 0.6, 0), 40, 5);
            shell.banner(
              event.flawless ? `Flawless x${state.combo}` : 'Wave cleared',
              `+${dollars(event.bonus)}`,
              900,
            );
            view.victoryRoll();
            haptics.success();
            ctx.analytics.wave(event.wave);
            break;
          case 'offer':
            offerUpgrades(state);
            break;
          case 'upgrade': {
            const upgrade = UPGRADES.find(({ id }) => id === event.key);
            if (!upgrade) break;
            audio.play('powerup');
            fx.burst(shipAt(state), {
              count: 32,
              color: [upgrade.color, '#FFFFFF'],
              speed: 5,
              life: 0.7,
              glow: 1.1,
            });
            fx.flash(upgrade.color, 0.2);
            haptics.success();
            ctx.analytics.powerUp(upgrade.name);
            break;
          }
          case 'wave':
            introduce(event.wave);
            break;
          case 'telegraph':
            audio.play('alarm');
            break;
          case 'bossFire':
            audio.play('volley');
            fx.burst(at.set(event.x, event.y, 0.2), {
              count: 16,
              color: ['#FF4757', '#FFD36A'],
              speed: 6,
              life: 0.35,
              toward: [-4, 0, 0],
              glow: 1.2,
            });
            break;
          case 'bossDown':
            audio.play('boom');
            view.explode(at.set(event.x, event.y, 0), 1.6, ['#FF4757', '#FFD36A', LIME, '#FFFFFF'], 70);
            view.destroyBoss(event.kind);
            fx.text(at, 'Botnet neutralized!', { color: '#F7F7F2', size: 20 });
            fx.text(at.setY(event.y - textLine(state)), `+${dollars(event.points)}`, {
              color: LIME,
              size: 26,
            });
            fx.shake(0.8, 0.4);
            fx.hitStop(0.1);
            haptics.success();
            break;
          case 'crash':
            audio.play('boom', { delay: 0.05 });
            audio.play('gameover', { delay: 0.3 });
            view.explode(shipAt(state), 1.1, ['#FF4757', '#FFD36A', LIME, '#F6F4EE'], 46);
            fx.shake(0.9, 0.45);
            fx.hitStop(0.1);
            haptics.fail();
            break;
        }
      },
      over: (state) => ({
        score: state.score,
        again: 'Retry transaction',
        menu: {
          title: 'Gateway overwhelmed',
          score: dollars(state.score),
          body: `Transaction failed on wave ${state.wave}: ${waveName(state.wave)}.`,
          facts: [
            { label: 'Reached', value: `Wave ${state.wave}` },
            { label: 'Best combo', value: `x${state.bestCombo}` },
            { label: 'All-time best', value: dollars(Math.max(ctx.best, state.score)) },
          ],
        },
      }),
    };
  },
});
