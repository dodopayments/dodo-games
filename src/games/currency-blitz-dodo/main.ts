import './style.css';
import { dayIndex } from '../../engine/day.ts';
import { startGame } from '../../engine/runtime.ts';
import { readNumber, write, writeBest } from '../../engine/storage.ts';
import { nextKey } from './autoplay.ts';
import {
  type BlitzEvent,
  createState,
  formatAmount,
  type Key,
  MODES,
  type Mode,
  quote,
  RULES,
  type State,
  secondsLeft,
  step,
} from './sim.ts';
import { createView } from './view.ts';

const KEY = 'dodo_currency-blitz-dodo';
const DAILY = { day: `${KEY}_daily_day`, best: `${KEY}_daily_best` };
const modes = Object.keys(MODES) as Mode[];
const ICE = '#7FD8FF';
const RED = '#FF4757';
const LIME = '#C6FE1E';

/** The daily best only counts on its own day. */
const dailyBest = (day: number) => (readNumber(DAILY.day) === day ? readNumber(DAILY.best) : 0);
const bestOf = (mode: Mode) =>
  mode === 'daily' ? dailyBest(dayIndex(new Date())) : readNumber(`${KEY}_best_${mode}`);

function saveBest(mode: Mode, day: number, score: number): number {
  if (mode !== 'daily') return writeBest(`${KEY}_best_${mode}`, score);
  const best = Math.max(dailyBest(day), score);
  write(DAILY.day, String(day));
  write(DAILY.best, String(best));
  return best;
}

const seconds = (value: number) => `${value.toFixed(1)} s`;

void startGame<State, Key[], BlitzEvent>({
  slug: 'currency-blitz-dodo',
  look: {
    sky: ['#3A2E78', '#FF9D6E'],
    fog: { color: '#C87B80', near: 30, far: 95 },
    sun: { color: '#FFD9B0', intensity: 2.9, from: [-5, 9, 12] },
    ambient: { sky: '#C9B8FF', ground: '#C27A5E', intensity: 1.05 },
    reflections: 0.32,
    bloom: { strength: 0.4 },
    vignette: 0.3,
  },
  song: {
    bpm: 112,
    root: 40,
    scale: 'lydian',
    chords: [0, 3, 1, 4],
    bass: [0, null, null, 4, 0, null, 7, null],
    lead: [4, null, 6, null, null, 8, null, 7, null, 6, null, 4, null, null, 2, null],
    leadWave: 'triangle',
    kick: 'x..x..x.',
    snare: '....x...',
    hat: 'x.x.x.xx',
    gain: 0.34,
  },
  cues: {
    // Split-flap letters falling over.
    flap: [
      { wave: 'noise', from: 2400, length: 0.03, gain: 0.13, filter: 'bandpass' },
      { wave: 'noise', from: 1500, at: 0.035, length: 0.04, gain: 0.1, filter: 'bandpass' },
    ],
    // Two notes of an airport announcement.
    chime: [
      { wave: 'sine', from: 784, length: 0.3, gain: 0.07 },
      { wave: 'sine', from: 622, at: 0.16, length: 0.42, gain: 0.07 },
    ],
    paid: [
      { wave: 'noise', from: 2600, length: 0.04, gain: 0.16, filter: 'highpass' },
      { wave: 'triangle', from: 1175, at: 0.02, length: 0.2, gain: 0.15 },
      { wave: 'triangle', from: 1760, at: 0.09, length: 0.32, gain: 0.13 },
    ],
    declined: [
      { wave: 'square', from: 196, length: 0.1, gain: 0.09 },
      { wave: 'square', from: 147, at: 0.12, length: 0.2, gain: 0.1 },
    ],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const score = shell.stat('score', 'Score', { main: true });
    const time = shell.stat('time', 'Time');
    const streak = shell.stat('streak', 'Streak');
    const best = shell.stat('best', 'Best', { extra: true });
    const lives = shell.lives('Lives', 'heart', RULES.lives);
    const keys = ctx.queue<Key>();
    let mode: Mode = 'easy';
    /** Day the current run belongs to, which a run past midnight keeps. */
    let day = 0;

    const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
    const pads = shell.pads(
      input,
      [
        [
          ...digits.map((digit) => ({ code: `Digit${digit}`, label: digit })),
          { code: 'Period', label: 'Point' },
          { code: 'Backspace', label: 'Delete last digit', icon: 'back' },
          { code: 'Delete', label: 'Clear' },
          { code: 'KeyF', label: 'Freeze', color: ICE },
          { code: 'Enter', label: 'Convert', color: LIME },
        ],
      ],
      { always: true },
    );
    const point = pads.get('Period');
    const freeze = pads.get('KeyF');
    if (point) point.textContent = '.';
    for (const digit of digits) input.onKey([`Digit${digit}`, `Numpad${digit}`], () => keys.push(digit));
    input.onKey(['Period', 'NumpadDecimal'], () => keys.push('.'));
    input.onKey('Backspace', () => keys.push('back'), { repeat: true });
    input.onKey('Delete', () => keys.push('clear'));
    input.onKey(['Enter', 'NumpadEnter'], () => keys.push('submit'));
    input.onKey('KeyF', () => keys.push('freeze'));

    function announce(state: State): void {
      const { from, to, amount } = state.question;
      const { one, many, rate } = quote(from, to);
      shell.announce(`${amount} ${from} to ${to}. 1 ${one} is ${rate} ${many}.`);
    }

    return {
      menu: () => ({
        body: `Read the rate, do the sum in your head and type the result. Close counts. Under ${RULES.fast} seconds pays double.`,
        start: 'Open the desk',
        change: 'Change mode',
        choices: {
          label: 'Choose your shift',
          selected: mode,
          items: modes.map((id) => {
            const kept = bestOf(id);
            const note = id === 'daily' ? 'Same for all' : `${MODES[id].seconds} s each`;
            return {
              id,
              label: MODES[id].label,
              note: kept > 0 ? `Best ${kept.toLocaleString('en-US')}` : note,
            };
          }),
          onChange: (id) => {
            mode = id as Mode;
            audio.play('tap');
            ctx.refresh();
          },
        },
        keys: [
          { keys: ['0-9'], text: 'Type the amount' },
          { keys: ['Enter'], text: 'Convert' },
          { keys: ['F'], text: `Freeze, ${RULES.freezeSeconds} more seconds` },
        ],
        touch: `Type on the keypad and tap Convert. Freeze adds ${RULES.freezeSeconds} seconds.`,
      }),
      create(seed) {
        view.reset();
        // The demo behind the menu must not give today's questions away.
        if (mode !== 'daily' || ctx.phase === 'menu') return createState(seed, mode);
        day = dayIndex(new Date());
        return createState(day, mode);
      },
      read: () => keys.take(),
      attract(state) {
        const key = state.tick % 24 === 0 ? nextKey(state) : null;
        return key ? [key] : [];
      },
      started: announce,
      step,
      isOver: (state) => state.phase === 'closed',
      overDelay: 0.8,
      layout: view.layout,
      render: view.render,
      mode: () => mode,
      hud(state) {
        score.set(state.score);
        time.set(`${Math.ceil(secondsLeft(state))} s`);
        streak.set(state.streak);
        best.set(Math.max(ctx.best, state.score));
        lives.set(state.lives);
        shell.badge(state.multiplier > 1 ? `Points x${state.multiplier}` : '');
        if (point) point.disabled = state.question.decimals === 0;
        if (freeze) {
          freeze.disabled = state.freezes === 0;
          freeze.dataset.left = String(state.freezes);
        }
      },
      event(event, state, live) {
        if (event.type === 'freeze') view.freeze();
        if (!live) return;
        switch (event.type) {
          case 'ask':
            audio.play('chime');
            announce(state);
            break;
          case 'type':
            audio.play('flap', { pitch: 0.94 + Math.random() * 0.12 });
            haptics.tap();
            break;
          case 'empty':
            audio.play('tick');
            fx.text(view.answerAt(), 'Type an amount first', { size: 24 });
            break;
          case 'right': {
            audio.play('paid', { pitch: 1 + Math.min(state.streak, 12) * 0.025 });
            const spot = view.answerAt();
            fx.burst(spot, {
              count: 18 + Math.min(state.streak, 12) * 2,
              color: [LIME, '#FFFFFF', '#FFD766'],
              speed: 5,
              life: 0.7,
              spread: 1.2,
              glow: 0.6,
            });
            const note = event.fast ? 'Fast! ' : '';
            fx.text(view.dodoAt(), `${note}+${event.points.toLocaleString('en-US')}`, {
              color: LIME,
              size: event.fast ? 36 : 28,
            });
            haptics.success();
            break;
          }
          case 'combo':
            audio.play('powerup', { delay: 0.12 });
            fx.confetti(view.answerAt(), 46, 5);
            shell.toast(`${state.streak} in a row: points x${event.multiplier}`, 'good');
            break;
          case 'miss': {
            audio.play('declined');
            const { question } = state;
            const answer = `${formatAmount(question.answer, question.decimals)} ${question.to}`;
            fx.text(view.dodoAt(), event.late ? 'Too late!' : 'Way off!', { color: RED, size: 32 });
            fx.burst(view.answerAt(), { count: 22, color: RED, speed: 5, life: 0.5, spread: 1 });
            fx.shake(0.5, 0.22);
            fx.flash(RED, 0.2);
            haptics.fail();
            shell.announce(
              `${event.late ? 'Too late' : 'Wrong'}. It was ${answer}. ${state.lives} lives left.`,
            );
            break;
          }
          case 'freeze':
            ctx.analytics.powerUp('Freeze');
            audio.play('powerup');
            fx.burst(view.lampsAt(), {
              count: 34,
              color: [ICE, '#FFFFFF'],
              speed: 3.4,
              spread: 2.4,
              glow: 0.8,
            });
            fx.text(view.lampsAt(), `+${RULES.freezeSeconds} seconds`, { color: ICE, size: 30 });
            haptics.success();
            break;
          case 'hurry':
            audio.play('tick', { pitch: 1 + (RULES.hurry - event.left) * 0.12, volume: 1.4 });
            break;
          case 'closed':
            audio.play('gameover');
            break;
        }
      },
      over(state) {
        const { label } = MODES[state.mode];
        const kept = saveBest(state.mode, day, state.score);
        const { correct } = state;
        return {
          score: state.score,
          extra: { correct, streak: state.bestStreak, difficulty: state.mode },
          menu: {
            title: correct >= 15 ? 'Strong shift!' : 'Desk closed',
            score: state.score.toLocaleString('en-US'),
            facts: [
              { label: 'Converted', value: String(correct) },
              { label: 'Best streak', value: String(state.bestStreak) },
              ...(correct > 0
                ? [
                    { label: 'Average', value: seconds(state.spent / correct) },
                    { label: 'Fastest', value: seconds(state.fastest) },
                  ]
                : []),
              {
                label: state.mode === 'daily' ? "Today's best" : `Best ${label}`,
                value: kept.toLocaleString('en-US'),
              },
              { label: 'All-time', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
            ],
          },
        };
      },
    };
  },
});
