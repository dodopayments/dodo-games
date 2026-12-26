import './style.css';
import type { Song } from '../../engine/audio.ts';
import { pick, range } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { autoplay } from './autoplay.ts';
import { type Cause, createState, multiplier, type SnakeEvent, type State, step, type Turn } from './sim.ts';
import { createView } from './view.ts';

const LIME = '#C6FE1E';
const GOLD = '#FFD23F';
const BLUE = '#4DA3FF';
const RED = '#FF4757';
const SOIL = ['#7A5236', '#8FCB5C', '#B14CFF'];

const REASON: Record<Cause, string> = {
  wall: 'Boundary breach, packet lost.',
  self: 'Internal loop, self-reference error.',
  void: 'Security breach, fraud void hit.',
};
const KILLER: Record<Cause, string> = {
  wall: 'Hit the wall',
  self: 'Hit your own chain',
  void: 'Fraud void',
};

const TIPS = [
  'Enable 3D Secure 2.0 to shift chargeback liability away from your business.',
  'Velocity checks block fraudsters testing many cards in quick succession.',
  'Tokenize sensitive data. Never store raw card numbers.',
  'Keep chargeback ratios under 1% to avoid a frozen merchant account.',
  'A multi-acquirer strategy keeps transactions flowing during an outage.',
  'AVS matches billing addresses to catch stolen-card fraud early.',
  'Machine-learning models catch fraud patterns static rules miss.',
  'Geo-fencing filters transactions from high-risk regions.',
];

const KEYS: Record<Turn, string[]> = {
  up: ['ArrowUp', 'KeyW'],
  left: ['ArrowLeft', 'KeyA'],
  down: ['ArrowDown', 'KeyS'],
  right: ['ArrowRight', 'KeyD'],
};
const TURNS = Object.keys(KEYS) as Turn[];

const SONG: Song = {
  bpm: 92,
  root: 43,
  scale: 'lydian',
  chords: [0, 3, 1, 4],
  bass: [0, null, null, 4, null, null, 2, null],
  lead: [4, null, 6, 7, null, 4, null, 2, null, 4, null, null, 9, null, 7, null],
  leadWave: 'triangle',
  kick: 'x...x...',
  hat: '..x...xx',
  gain: 0.4,
};
/** The music picks up with every level, so the speed-up is heard as well as seen. */
const BPM_PER_LEVEL = 5;

const dollars = (value: number) => `$${value.toLocaleString('en-US')}`;

void startGame<State, Turn[], SnakeEvent>({
  slug: 'snake-game-dodo',
  tone: 'light',
  look: {
    sky: ['#A9DBF5', '#FBF0D6'],
    sun: { color: '#FFF0CF', intensity: 3.1, from: [-9, 19, 7] },
    ambient: { sky: '#DDEFFF', ground: '#CDB98E', intensity: 1 },
    reflections: 0.3,
    bloom: { strength: 0.3, radius: 0.4 },
    vignette: 0.12,
  },
  song: SONG,
  cues: {
    turn: [{ wave: 'sine', from: 420, to: 560, length: 0.05, gain: 0.07 }],
    munch: [
      { wave: 'noise', from: 2600, length: 0.05, gain: 0.2, filter: 'highpass' },
      { wave: 'noise', from: 1500, length: 0.07, gain: 0.16, at: 0.06, filter: 'bandpass' },
      { wave: 'sine', from: 330, to: 150, length: 0.12, gain: 0.2, at: 0.02 },
    ],
    chime: [
      { wave: 'sine', from: 1319, length: 0.3, gain: 0.1 },
      { wave: 'sine', from: 1760, length: 0.3, gain: 0.1, at: 0.09 },
      { wave: 'sine', from: 2637, length: 0.5, gain: 0.08, at: 0.18 },
    ],
    sinkhole: [
      { wave: 'noise', from: 420, to: 120, length: 0.5, gain: 0.3, filter: 'lowpass' },
      { wave: 'sine', from: 110, to: 48, length: 0.5, gain: 0.28 },
    ],
    spill: [0, 0.06, 0.1, 0.17, 0.22, 0.31, 0.38, 0.5, 0.66].map((at, i) => ({
      wave: 'square' as const,
      from: [2093, 1760, 2349, 1568, 2637, 1976, 1760, 2093, 1568][i] ?? 1760,
      length: 0.09,
      gain: 0.045,
      at,
    })),
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const volume = shell.stat('volume', 'Volume', { main: true });
    const level = shell.stat('level', 'Level');
    const best = shell.stat('best', 'Best', { extra: true });

    const turns = ctx.queue<Turn>();
    for (const turn of TURNS) {
      input.onKey(KEYS[turn], () => {
        turns.push(turn);
        haptics.tap();
      });
    }
    input.onSwipe((turn) => turns.push(turn));
    shell.pads(input, [
      [
        { code: 'ArrowUp', label: 'Up', icon: 'up' },
        { code: 'ArrowLeft', label: 'Left', icon: 'left' },
        { code: 'ArrowDown', label: 'Down', icon: 'down' },
        { code: 'ArrowRight', label: 'Right', icon: 'right' },
      ],
    ]);

    return {
      menu: () => ({
        body: 'Route the payment chain across the grid. Collect payments to scale volume, survive fraud voids, and grab PCI shields to punch through threats. Every 10 payments levels you up.',
        start: 'Initiate protocol',
        facts: [
          ...(ctx.best > 0 ? [{ label: 'Best', value: dollars(ctx.best) }] : []),
          { label: 'Golden apple', value: '5x bonus' },
          { label: 'PCI shield', value: 'Immune' },
          { label: 'Fraud void', value: 'Avoid' },
        ],
        keys: [
          { keys: ['←', '↑', '↓', '→'], text: 'Turn' },
          { keys: ['P'], text: 'Pause' },
        ],
        touch: 'Swipe or use the arrows to turn. Keep your finger down to chain turns.',
      }),
      create: (seed) => {
        view.reset();
        audio.setSong(SONG);
        return createState(seed);
      },
      read: () => turns.take(),
      attract: autoplay,
      step,
      isOver: (state) => state.phase === 'dead',
      overDelay: 1.6,
      layout: view.layout,
      render: view.render,
      hud(state) {
        volume.set(state.score);
        level.set(state.level);
        best.set(Math.max(ctx.best, state.score));
        const times = multiplier(state.payments);
        if (state.death) shell.badge('');
        else if (state.shield > 0) shell.badge(`PCI shield ${Math.ceil(state.shield)}s`);
        else if (state.payments < 2) shell.badge('');
        else shell.badge(`Chain x${state.payments}${times > 1 ? ` · ${times}x` : ''}`);
      },
      event(event, state, live) {
        const [head] = state.links;
        if (event.type === 'payment') view.swallow(event.golden);
        if (event.type === 'level') view.levelUp(head);
        if (event.type === 'crash') view.crash(state, event.at);
        if (!live) return;
        switch (event.type) {
          case 'turn':
            audio.play('turn', { pitch: range(ctx.rng, 0.94, 1.08) });
            break;
          case 'payment': {
            const pitch = 1 + Math.min(state.payments, 14) * 0.04;
            const spot = view.above(event.at);
            audio.play('munch');
            if (event.golden) {
              audio.play('combo', { pitch: 1.2 });
              fx.confetti(spot, 34, 3.4);
              fx.burst(spot, { count: 22, color: [GOLD, '#FFFFFF'], speed: 6, size: 0.18, glow: 1.2 });
              fx.shake(0.3, 0.2);
              view.say(event.at, `Golden x5 +${event.points}`, GOLD, 28);
              haptics.success();
              break;
            }
            audio.play('score', { pitch });
            fx.burst(spot, {
              count: 9 + Math.min(state.payments, 12),
              color: ['#F0303C', '#FFE9D6', LIME],
              speed: 4.4,
              life: 0.55,
              size: 0.17,
              gravity: 9,
              toward: [0, 2.4, 0],
            });
            view.say(event.at, `+${event.points}`, LIME, 22);
            haptics.tap();
            break;
          }
          case 'level':
            audio.play('powerup', { pitch: 1 + Math.min(event.level, 6) * 0.05 });
            audio.setSong({ ...SONG, bpm: SONG.bpm + (event.level - 1) * BPM_PER_LEVEL });
            for (const x of [-6, 6]) fx.confetti(view.overHedge().setX(x), 26, 4);
            fx.text(view.clearSpot(head), `Level ${event.level}`, { color: '#FFFFFF', size: 46 });
            shell.announce(`Level ${event.level}. Faster, with one more fraud void.`);
            ctx.analytics.wave(event.level);
            break;
          case 'opened':
            audio.play('sinkhole', { delay: 0.12 });
            fx.burst(view.above(event.at, 0.2), {
              count: 22,
              color: SOIL,
              speed: 4,
              life: 0.8,
              size: 0.22,
              gravity: 11,
              toward: [0, 4, 0],
              spread: 0.35,
            });
            break;
          case 'golden':
            audio.play('chime');
            fx.burst(view.above(event.at), {
              count: 18,
              color: [GOLD, '#FFFFFF'],
              speed: 4,
              size: 0.14,
              glow: 1,
            });
            shell.announce('Golden apple for 6 seconds.');
            break;
          case 'missed':
            audio.play('tick');
            fx.burst(view.above(event.at), { count: 10, color: GOLD, speed: 2.4, size: 0.12 });
            break;
          case 'offer':
            fx.burst(view.above(event.at), {
              count: 14,
              color: [BLUE, '#FFFFFF'],
              speed: 3.4,
              size: 0.14,
              glow: 0.8,
            });
            shell.announce('PCI shield on the grid.');
            break;
          case 'shield':
            audio.play('powerup');
            fx.burst(view.above(event.at), {
              count: 26,
              color: [BLUE, '#FFFFFF'],
              speed: 6,
              size: 0.17,
              glow: 1,
            });
            fx.flash(BLUE, 0.22);
            view.say(event.at, 'PCI shield', '#8CC4FF', 26);
            shell.announce('PCI shield active for 6 seconds.');
            ctx.analytics.powerUp('PCI Shield');
            haptics.success();
            break;
          case 'shieldDown':
            audio.play('whoosh');
            // Below the head, clear of the points that rise above it.
            view.say({ x: head.x, y: head.y + 3 }, 'Shield down', '#8CC4FF', 22);
            shell.announce('Shield down.');
            break;
          case 'blocked':
            audio.play('hit');
            fx.burst(view.above(event.at, 0.2), {
              count: 26,
              color: [...SOIL, BLUE],
              speed: 6,
              life: 0.7,
              size: 0.22,
              gravity: 12,
              toward: [0, 3.5, 0],
            });
            fx.shake(0.35, 0.22);
            view.say(event.at, 'Blocked', '#8CC4FF', 22);
            break;
          case 'crash':
            audio.play(event.cause === 'void' ? 'sinkhole' : 'hit');
            audio.play('spill', { delay: 0.1 });
            audio.play('gameover', { delay: 0.25 });
            fx.burst(view.above(event.at), {
              count: 34,
              color: event.cause === 'void' ? SOIL : [RED, '#FFFFFF', LIME],
              speed: 7,
              life: 0.8,
              size: 0.2,
              gravity: 12,
            });
            fx.hitStop(0.08);
            fx.shake(0.85, 0.45);
            fx.flash(RED, 0.28);
            view.say(event.at, KILLER[event.cause], '#FF8A94', 30);
            haptics.fail();
            break;
        }
      },
      over(state) {
        const reason = REASON[state.death?.cause ?? 'wall'];
        return {
          score: state.score,
          again: 'Retry protocol',
          menu: {
            title: 'Chain severed',
            score: dollars(state.score),
            body: `${reason} Security advisory: ${pick(ctx.rng, TIPS)}`,
            facts: [
              { label: 'All-time best', value: dollars(Math.max(ctx.best, state.score)) },
              { label: 'Level', value: String(state.level) },
              { label: 'Payments', value: String(state.payments) },
            ],
          },
        };
      },
    };
  },
});
