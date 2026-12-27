import './style.css';
import { Vector3 } from 'three/webgpu';
import { chance, int, range } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { readNumber, writeBest } from '../../engine/storage.ts';
import {
  type Command,
  canFlip,
  createState,
  formatTime,
  type MatchEvent,
  RULES,
  SIZES,
  type Size,
  type State,
  step,
} from './sim.ts';
import { createView, TOKENS } from './view.ts';

const bestKey = (size: Size) => `dodo_token-match-dodo_best_${size}`;
const sizes = Object.keys(SIZES) as Size[];

void startGame<State, Command[], MatchEvent>({
  slug: 'token-match-dodo',
  look: {
    sky: ['#2B1730', '#160C1C'],
    fog: { color: '#1C0F22', near: 22, far: 60 },
    sun: { color: '#FFE3B8', intensity: 3.4, from: [-5, 14, 5] },
    ambient: { sky: '#B9A4E8', ground: '#2B5A48', intensity: 0.75 },
    reflections: 0.3,
    vignette: 0.55,
  },
  song: {
    bpm: 104,
    root: 41,
    scale: 'major',
    chords: [0, 5, 3, 4],
    bass: [0, null, 4, null, 0, 4, null, 2],
    lead: [null, 7, null, 9, 11, null, 9, null, 7, null, null, 4, null, 6, null, null],
    leadWave: 'sine',
    kick: 'x.....x.',
    hat: '..x...x.',
    snare: '....x...',
    gain: 0.4,
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const moves = shell.stat('moves', 'Moves');
    const time = shell.stat('time', 'Time');
    const best = shell.stat('best', 'Best', { extra: true });
    const commands = ctx.queue<Command>();
    let size: Size = 'growth';
    let count = SIZES[size].pairs * 2;

    input.onPress((p) => {
      view.select(-1);
      const card = view.cardAt(p.x, p.y, count);
      if (card >= 0) commands.push({ type: 'flip', card });
    });
    input.onMove((p) => view.setHover(p.touch ? -1 : view.cardAt(p.x, p.y, count)));
    const arrows: [string[], number, number][] = [
      [['ArrowLeft', 'KeyA'], -1, 0],
      [['ArrowRight', 'KeyD'], 1, 0],
      [['ArrowUp', 'KeyW'], 0, -1],
      [['ArrowDown', 'KeyS'], 0, 1],
    ];
    for (const [keys, dx, dy] of arrows) {
      input.onKey(
        keys,
        () => {
          view.setHover(-1);
          view.move(dx, dy, count);
          shell.announce(`Card ${view.selected + 1} of ${count}`);
        },
        { repeat: true },
      );
    }
    input.onKey(['Space', 'Enter'], () => {
      if (view.selected >= 0) commands.push({ type: 'flip', card: view.selected });
      else view.move(0, 0, count);
    });
    input.onKey('KeyE', () => commands.push({ type: 'peek' }));
    const pads = shell.pads(
      input,
      [[{ code: 'KeyE', label: `Peek -${RULES.peekCost}`, icon: 'eye', text: true }]],
      { always: true },
    );
    const peekPad = pads.get('KeyE');

    const at = new Vector3();
    const middle = ([a, b]: [number, number]) =>
      at.copy(view.cardPosition(a)).lerp(view.cardPosition(b), 0.5);

    return {
      menu: () => ({
        body: 'Turn the cards and pair every payment token. Chain matches for a bigger multiplier. You get one peek.',
        start: 'Deal the cards',
        change: 'Change ledger',
        choices: {
          label: 'Choose your ledger',
          selected: size,
          items: sizes.map((id) => {
            const { label, cols, rows } = SIZES[id];
            const kept = readNumber(bestKey(id));
            return {
              id,
              label,
              note: kept > 0 ? `Best ${kept.toLocaleString('en-US')}` : `${cols} by ${rows}`,
            };
          }),
          onChange: (id) => {
            size = id as Size;
            audio.play('tap');
            ctx.refresh();
          },
        },
        keys: [
          { keys: ['Click'], text: 'Turn a card' },
          { keys: ['Arrows', 'Space'], text: 'Play by keyboard' },
          { keys: ['E'], text: 'Peek once' },
        ],
        touch: 'Tap two cards to find a pair.',
      }),
      create: (seed) => {
        count = SIZES[size].pairs * 2;
        view.select(-1);
        view.setHover(-1);
        const state = createState(seed, size);
        view.deal(state);
        return state;
      },
      read: () => commands.take(),
      attract(state) {
        if (state.tick % 42 !== 41) return [];
        const open = state.cards.flatMap((_, i) => (canFlip(state, i) ? [i] : []));
        const first = state.turned[0];
        const twin = open.find(
          (i) => first !== undefined && state.cards[i]?.token === state.cards[first]?.token,
        );
        const card = twin !== undefined && chance(ctx.rng, 0.55) ? twin : open[int(ctx.rng, open.length)];
        return card === undefined ? [] : [{ type: 'flip', card }];
      },
      step,
      isOver: (state) => state.phase === 'won',
      overDelay: 0.7,
      layout: view.layout,
      render: view.render,
      targets: (state) => state.cards.map((_, id) => ({ id, ...view.cardOnScreen(id) })),
      mode: () => SIZES[size].label,
      hud(state) {
        score.set(state.score);
        moves.set(state.moves);
        time.set(formatTime(state.seconds));
        best.set(Math.max(ctx.best, state.score));
        shell.badge(state.combo >= 2 ? `Combo x${state.combo}` : '');
        if (peekPad) peekPad.disabled = state.peekUsed;
      },
      event(event, state, live) {
        if (event.type === 'match') view.matched(event.cards, state.pairs);
        if (event.type === 'mismatch') view.wrong(event.cards);
        if (!live) return;
        switch (event.type) {
          case 'flip': {
            audio.play('tap', { pitch: range(ctx.rng, 0.94, 1.12) });
            haptics.tap();
            shell.announce(TOKENS[state.cards[event.card]?.token ?? 0]?.label ?? '');
            break;
          }
          case 'match': {
            const spot = middle(event.cards);
            const color = TOKENS[state.cards[event.cards[0]]?.token ?? 0]?.color ?? '#C6FE1E';
            audio.play('score', { pitch: 1 + event.multiplier * 0.06 });
            if (state.combo >= 3) audio.play('combo', { pitch: 1 + Math.min(state.combo, 6) * 0.07 });
            for (const card of event.cards) {
              fx.burst(view.cardPosition(card), {
                count: 10 + Math.min(state.combo, 10) * 3,
                color: [color, '#FFFFFF'],
                speed: 4,
                gravity: 7,
                glow: 0.7,
              });
            }
            if (state.combo >= 6) fx.confetti(spot, 30, 4);
            const times = event.multiplier > 1 ? ` x${event.multiplier}` : '';
            fx.text(spot, `+${event.points}${times}`, { color: '#C6FE1E', size: 26 });
            haptics.success();
            break;
          }
          case 'mismatch':
            audio.play('fail', { volume: 0.6 });
            fx.shake(0.2, 0.08);
            haptics.fail();
            break;
          case 'peek':
            audio.play('whoosh');
            fx.text(at.set(0, 0.5, 0), `-${RULES.peekCost}`, { color: '#FF4757', size: 30 });
            haptics.tap();
            break;
          case 'won':
            audio.play('win');
            for (const x of [-2, 0, 2]) fx.confetti(at.set(x, 0.6, 0), 46, 5);
            haptics.success();
            break;
        }
      },
      over(state) {
        const sizeBest = writeBest(bestKey(state.size), state.score);
        const { label } = SIZES[state.size];
        return {
          score: state.score,
          extra: { difficulty: label, moves: state.moves },
          menu: {
            title: 'All tokens matched!',
            score: state.score.toLocaleString('en-US'),
            facts: [
              { label: 'Moves', value: String(state.moves) },
              { label: 'Time', value: formatTime(state.seconds) },
              { label: 'Best combo', value: `x${state.bestCombo}` },
              { label: `Best ${label}`, value: sizeBest.toLocaleString('en-US') },
              { label: 'All-time', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
            ],
          },
        };
      },
    };
  },
});
