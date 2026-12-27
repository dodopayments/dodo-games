import './style.css';
import { dayIndex } from '../../engine/day.ts';
import { pick } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import type { MenuAction, MenuSpec } from '../../engine/shell.ts';
import { read, write } from '../../engine/storage.ts';
import { createControls } from './controls.ts';
import { puzzleName, resultMenu, statsMenu, winsChart } from './results.ts';
import {
  type Command,
  createRound,
  isOver,
  letterMarks,
  type Mode,
  RULES,
  type State,
  shareText,
  step,
  type Tier,
  tierOf,
  type WordleEvent,
} from './sim.ts';
import {
  DAILY_KEY,
  dailyRecord,
  expireStreak,
  parseDaily,
  parseStats,
  recordRound,
  STATS_KEY,
  winRate,
} from './stats.ts';
import { createView } from './view.ts';

const REJECTED = { short: 'Not enough letters', unknown: 'Not in the payment dictionary' };

const QUIPS: Record<Tier, string[]> = {
  ace: ['Flawless settlement!', 'Instant settlement!', 'Zero latency!'],
  great: ['Cleared fast!', 'Batch settled!', 'Funds captured!'],
  ok: ['Transaction approved!', 'Payment cleared!', 'Settled in time!'],
};

void startGame<State, Command[], WordleEvent>({
  slug: 'api-wordle-dodo',
  tone: 'light',
  look: {
    sky: ['#8CC4EE', '#F3F6E9'],
    sun: { color: '#FFE4B8', intensity: 3.5, from: [-4.2, 10, -5.4] },
    ambient: { sky: '#DDEBFA', ground: '#E0B27C', intensity: 1.25 },
    reflections: 0.35,
    bloom: { strength: 0.25 },
    vignette: 0.14,
  },
  song: {
    bpm: 80,
    root: 45,
    scale: 'lydian',
    chords: [0, 3, 5, 4],
    bass: [0, null, null, null, 4, null, null, null],
    lead: [null, 7, null, 9, null, null, 11, null, 13, null, null, 9, null, 7, null, null],
    leadWave: 'sine',
    hat: '....x...',
    gain: 0.34,
  },
  cues: {
    place: [
      { wave: 'sine', from: 430, to: 250, length: 0.07, gain: 0.24 },
      { wave: 'noise', from: 2400, length: 0.03, gain: 0.12, filter: 'lowpass' },
    ],
    lift: [{ wave: 'sine', from: 250, to: 390, length: 0.07, gain: 0.13 }],
    rattle: [
      { wave: 'triangle', from: 190, to: 140, length: 0.08, gain: 0.24 },
      { wave: 'triangle', from: 170, to: 120, length: 0.1, gain: 0.24, at: 0.09 },
      { wave: 'noise', from: 900, length: 0.05, gain: 0.12, at: 0.09, filter: 'lowpass' },
    ],
    absent: [
      { wave: 'sine', from: 170, to: 105, length: 0.13, gain: 0.3 },
      { wave: 'noise', from: 500, length: 0.06, gain: 0.16, filter: 'lowpass' },
    ],
    present: [
      { wave: 'triangle', from: 587, length: 0.16, gain: 0.17 },
      { wave: 'sine', from: 1174, length: 0.1, gain: 0.05 },
    ],
    correct: [
      { wave: 'triangle', from: 784, length: 0.18, gain: 0.18 },
      { wave: 'sine', from: 1568, length: 0.26, gain: 0.07, at: 0.02 },
    ],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const hud = {
      streak: shell.stat('streak', 'Streak', { main: true }),
      max: shell.stat('max', 'Max'),
      games: shell.stat('games', 'Games'),
      won: shell.stat('won', 'Won'),
    };
    const commands = ctx.queue<Command>();

    let stats = parseStats(read(STATS_KEY));
    /** What the HUD shows. It lags behind `stats` while the deciding row turns, so it gives nothing away. */
    let shown = stats;
    let mode: Mode = 'daily';
    let hard = false;
    let replayed = false;
    let round: State;

    function save(): void {
      write(STATS_KEY, JSON.stringify(stats));
      ctx.saveBest(stats.maxStreak);
    }
    save();

    const winningTry = () => (round.phase === 'won' ? round.guesses.length - 1 : -1);
    function showStats(): void {
      shown = stats;
      view.chart(stats.guessDist, winningTry());
    }

    function switchMode(next: Mode): void {
      if (next === mode) return;
      mode = next;
      audio.play('tap');
      ctx.restart();
    }

    function openStats(back: MenuAction): void {
      audio.play('tap');
      ctx.dialog({ ...statsMenu(round, shown), actions: [{ ...back, main: true }] });
      document
        .querySelector('#stats .menu__facts')
        ?.after(winsChart(shown.guessDist, isOver(round) ? winningTry() : -1));
    }

    async function share(): Promise<void> {
      audio.play('tap');
      ctx.analytics.share('clipboard');
      if (!navigator.clipboard) {
        shell.toast('Clipboard unavailable', 'bad');
        return;
      }
      try {
        await navigator.clipboard.writeText(shareText(round));
        shell.toast('Copied to the clipboard', 'good');
      } catch {
        shell.toast('Copy failed', 'bad');
      }
    }

    function resultActions(result: Omit<MenuSpec, 'id' | 'actions'>): MenuAction[] {
      const daily = round.mode === 'daily';
      // A daily finished on the old site left no guesses to share.
      const shareable = round.guesses.length > 0;
      const sharing: MenuAction[] = shareable
        ? [{ label: 'Share result', main: daily, run: () => void share() }]
        : [];
      const playing: MenuAction = {
        label: daily ? 'Free play' : 'New word',
        main: !daily || !shareable,
        run() {
          audio.play('tap');
          mode = 'free';
          ctx.restart();
        },
      };
      const backToResult = () =>
        ctx.dialog({ ...result, id: 'over', actions: [...actions, { label: 'All games', href: '/' }] });
      const actions: MenuAction[] = [
        ...(daily ? [...sharing, playing] : [playing, ...sharing]),
        { label: 'Stats', run: () => openStats({ label: 'Back', run: backToResult }) },
      ];
      return actions;
    }

    const controls = createControls(shell, {
      key: (command) => {
        if (input.active) commands.push(command);
      },
      mode: switchMode,
      hard: () => commands.push({ type: 'hard' }),
      stats: () => openStats({ label: 'Back to the board', run: ctx.closeDialog }),
    });

    // By the character typed, not by key position, so every keyboard layout works.
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ctx.phase === 'playing' && shell.menuOpen) ctx.closeDialog();
      if (!input.active || e.metaKey || e.ctrlKey || e.altKey) return;
      const letter = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : null;
      if (letter) {
        commands.push({ type: 'letter', letter });
        controls.dip(`Key${letter}`);
      } else if (e.key === 'Backspace') {
        commands.push({ type: 'erase' });
        controls.dip('Backspace');
      } else if (e.key === 'Enter' && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
        commands.push({ type: 'submit' });
        controls.dip('Enter');
      }
    });

    function celebrate(row: number): void {
      const tier = tierOf(row + 1);
      audio.play('win', { delay: 0.1 });
      haptics.success();
      if (tier === 'ace') {
        audio.play('combo', { pitch: 1.5, delay: 0.5 });
        for (const col of [0, 4]) fx.confetti(view.above(row, col), 30, 5);
      }
      fx.confetti(view.above(row, 2), { ace: 60, great: 44, ok: 26 }[tier], 5);
      shell.banner(pick(ctx.rng, QUIPS[tier]), undefined, 1400);
    }

    return {
      create(seed) {
        const day = dayIndex(new Date());
        if (mode === 'daily') {
          stats = expireStreak(stats, day);
          save();
        }
        replayed = mode === 'daily' && stats.lastDailyDay === day;
        round = createRound({
          mode,
          day,
          hard,
          seed,
          last: round?.target,
          done: replayed ? { won: stats.lastDailyWon, guesses: parseDaily(read(DAILY_KEY), day) } : undefined,
        });
        showStats();
        view.deal(round);
        view.label(puzzleName(round));
        controls.mark(letterMarks(round));
        controls.show(mode, hard);
        return round;
      },
      read: () => commands.take(),
      step,
      isOver,
      overDelay: 1.5,
      untimed: true,
      mode: () => mode,
      layout: view.layout,
      render: view.render,
      hud() {
        hud.streak.set(shown.currentStreak);
        hud.max.set(shown.maxStreak);
        hud.games.set(shown.games);
        hud.won.set(`${winRate(shown)}%`);
      },
      event(event, state) {
        switch (event.type) {
          case 'typed':
            view.typed(event.row, event.col, event.letter);
            audio.play('place', { pitch: 0.94 + event.col * 0.05 });
            haptics.tap();
            shell.announce(state.typed);
            break;
          case 'erased':
            view.erased(event.row, event.col);
            audio.play('lift');
            shell.announce(state.typed || 'Empty row');
            break;
          case 'rejected':
            view.refused(event.row);
            audio.play('rattle');
            haptics.fail();
            shell.toast(event.reason === 'hard' ? event.message : REJECTED[event.reason], 'bad');
            break;
          case 'submitted':
            view.submitted(event.row, state.guesses[event.row] ?? '', state.marks[event.row] ?? []);
            audio.play('whoosh', { volume: 0.7 });
            break;
          case 'finished':
            // Saved before the row has turned: closing the page now must not cost the player their streak.
            stats = recordRound(stats, {
              mode: state.mode,
              day: state.day,
              won: event.won,
              guesses: state.guesses.length,
            });
            save();
            if (state.mode === 'daily') write(DAILY_KEY, dailyRecord(state.day, state.guesses));
            break;
          case 'tile': {
            const { row, col, mark } = event;
            audio.play(mark, { pitch: 1 + col * 0.06 });
            controls.mark(letterMarks(state));
            if (mark === 'correct') view.found();
            fx.burst(view.above(row, col), {
              count: { correct: 14, present: 9, absent: 4 }[mark],
              color: {
                correct: ['#C6FE1E', '#FFFFFF'],
                present: ['#FFAE1A', '#FFE2A6'],
                absent: ['#C9A877'],
              }[mark],
              speed: mark === 'absent' ? 1.4 : 3.2,
              size: 0.11,
              gravity: 7,
              glow: mark === 'absent' ? 0 : 0.25,
            });
            if (col === RULES.letters - 1) {
              const guess = state.guesses[row] ?? '';
              shell.announce([...guess].map((letter, i) => `${letter} ${state.marks[row]?.[i]}`).join(', '));
            }
            break;
          }
          case 'ended':
            showStats();
            if (event.won) {
              view.won(state.guesses.length - 1);
              celebrate(state.guesses.length - 1);
            } else {
              view.lost();
              audio.play('gameover', { delay: 0.1 });
              fx.shake(0.6, 0.16);
              haptics.fail();
            }
            break;
          case 'hard':
            hard = event.on;
            controls.show(state.mode, hard);
            audio.play(hard ? 'score' : 'tap');
            shell.toast(hard ? 'Hard mode on. Hints must be reused' : 'Hard mode off');
            break;
          case 'hardLocked':
            audio.play('fail');
            shell.toast('Hard mode locks after your first guess', 'bad');
            break;
        }
      },
      over(state) {
        round = state;
        const menu = resultMenu(state, replayed);
        const won = state.phase === 'won';
        return {
          score: state.guesses.length,
          extra: { won, mode: state.mode, streak: stats.currentStreak },
          best: stats.maxStreak,
          newBest: won,
          again: null,
          menu: { ...menu, actions: resultActions(menu) },
        };
      },
    };
  },
});
