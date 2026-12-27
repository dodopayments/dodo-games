import './style.css';
import { startGame } from '../../engine/runtime.ts';
import { choose } from './autoplay.ts';
import { cues } from './cues.ts';
import { createFeedback, SONG } from './feedback.ts';
import { createState, HOLES, multiplier, RULES, type State, step, type WhackEvent } from './sim.ts';
import { createView } from './view.ts';

/** The height of the combo tag under the score, which the board leaves free even while the tag is hidden. */
const BADGE_ROOM = 39;
/** A phone held sideways, where style.css puts the tag beside the score. */
const sideways = matchMedia('(max-height: 560px) and (orientation: landscape)');

void startGame<State, number[], WhackEvent>({
  slug: 'fraud-whacker-dodo',
  look: {
    sky: ['#1E0D18', '#1E0D18'],
    sun: { color: '#FFE2BC', intensity: 3, from: [-4, 11, 7] },
    ambient: { sky: '#D8B4C8', ground: '#5A2A3C', intensity: 0.8 },
    reflections: 0.3,
    bloom: { strength: 0.4, radius: 0.5 },
    vignette: 0.4,
  },
  song: SONG,
  cues,
  setup(ctx) {
    const { shell, input, audio } = ctx;
    const view = createView(ctx);
    const feedback = createFeedback(ctx, view);
    const score = shell.stat('score', 'Score', { main: true });
    const best = shell.stat('best', 'Best');
    const shields = shell.lives('Shields', 'shield', RULES.lives);
    const whacks = ctx.queue<number>();
    let current: State | null = null;
    let badge = '';

    // `input.onPress` follows one finger at a time. Here the second thumb often lands before the first lifts.
    shell.root.addEventListener('pointerdown', (e) => {
      const onButton = e.target instanceof Element && e.target.closest('button, a');
      if (!input.active || !current || onButton || (e.pointerType === 'mouse' && e.button !== 0)) return;
      view.aim(e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null);
      const hole = view.holeUnder(e.clientX, e.clientY, current);
      if (hole >= 0) {
        whacks.push(hole);
        return;
      }
      view.swingAt(e.clientX, e.clientY);
      audio.play('thud', { volume: 0.6 });
    });
    input.onMove((p) => view.aim(p.touch ? null : { x: p.x, y: p.y }));
    for (let hole = 0; hole < HOLES; hole++) {
      input.onKey([`Digit${hole + 1}`, `Numpad${hole + 1}`], () => {
        view.aim(null);
        whacks.push(hole);
      });
    }

    return {
      menu: () => ({
        body: 'Bots and chargebacks are popping up across the gateway. Whack the fraud, spare the legit, and build combos before your defenses fall.',
        start: 'Start shift',
        facts: [
          { label: 'Fraud bot', value: 'whack it' },
          { label: 'Golden fraud', value: '2x and fast' },
          { label: 'Chargeback', value: 'whack fast!' },
          { label: 'Legit pay', value: "don't whack" },
          ...(ctx.best > 0 ? [{ label: 'Best', value: ctx.best.toLocaleString('en-US') }] : []),
        ],
        keys: [
          { keys: ['Click'], text: 'Whack a hole' },
          { keys: ['1', '9'], text: 'Whack by number' },
        ],
        touch: 'Tap a hole to whack it.',
      }),
      create(seed) {
        current = createState(seed);
        // The demo behind the menu starts late in the ramp, where there is more to look at.
        if (ctx.phase === 'menu') current.seconds = RULES.rampSeconds * 0.8;
        feedback.calm();
        return current;
      },
      read: () => whacks.take(),
      attract(state) {
        const hole = choose(state, 0.75);
        return hole < 0 ? [] : [hole];
      },
      step,
      isOver: (state) => state.phase === 'over',
      overDelay: 1.2,
      layout: () => view.layout(badge || sideways.matches ? 0 : BADGE_ROOM),
      render: view.render,
      targets: () =>
        Array.from({ length: HOLES }, (_, id) => {
          const { x, y } = view.onScreen(id);
          return { id, x, y };
        }),
      hud(state) {
        score.set(state.score);
        best.set(Math.max(ctx.best, state.score));
        shields.set(state.lives);
        const times = multiplier(state.combo);
        badge = state.combo < 2 ? '' : `Combo x${state.combo}${times > 1 ? ` · ${times}x` : ''}`;
        shell.badge(badge);
      },
      event(event, state, live) {
        view.react(event);
        if (live) feedback.event(event, state);
      },
      over: (state) => ({
        score: state.score,
        menu: {
          eyebrow: 'Gateway breached',
          title: state.score > ctx.best ? 'New personal best!' : 'Shift over',
          score: state.score.toLocaleString('en-US'),
          facts: [
            { label: 'Best combo', value: `x${state.bestCombo}` },
            { label: 'Fraud blocked', value: String(state.blocked) },
            { label: 'All-time', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
          ],
        },
      }),
    };
  },
});
