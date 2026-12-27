import './style.css';
import { Vector3 } from 'three/webgpu';
import { clamp } from '../../engine/math.ts';
import { pick } from '../../engine/rng.ts';
import { startGame } from '../../engine/runtime.ts';
import { readNumber, writeBest } from '../../engine/storage.ts';
import { createAutoplay } from './autoplay.ts';
import { createCurtain } from './curtain.ts';
import { LEVELS, levelAt } from './levels.ts';
import {
  type Controls,
  createState,
  type LossCause,
  RULES,
  type State,
  type SuperEvent,
  secondsLeft,
  step,
  unlocked,
} from './sim.ts';
import { CUES, SONGS } from './songs.ts';
import { STREET_LOOK } from './street.ts';
import { createView } from './view.ts';

/** How many levels the start menu offers. */
const UNLOCKED = 'dodo_super-dodo_unlocked';

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const JUMP = ['Space', 'ArrowUp', 'KeyW'];

const GOLD = '#FFD766';
const LOST: Record<LossCause, string[]> = {
  fall: ['Funds dropped!', 'Lost in transit!'],
  hit: ['Payment declined!', 'Transfer blocked!'],
  late: ['Missed the cut-off!'],
};
const BOP: Record<string, string> = { bot: 'Bot blocked', phish: 'Phish reported', parcel: 'Dispute won' };

const [firstSong] = SONGS;
if (!firstSong) throw new Error('There is no music');

void startGame<State, Controls, SuperEvent>({
  slug: 'super-dodo',
  look: STREET_LOOK,
  tone: 'light',
  song: firstSong,
  cues: CUES,
  setup(ctx) {
    const { shell, input, audio, fx, haptics } = ctx;
    const view = createView(ctx);
    const curtain = createCurtain(shell);
    const score = shell.stat('score', 'Score', { main: true });
    const clock = shell.stat('clock', 'Cut-off');
    const coins = shell.stat('coins', 'Coins');
    const best = shell.stat('best', 'Best', { extra: true });
    const lives = shell.lives('Lives', 'heart', RULES.lives);
    const receipts = shell.lives('Receipts', 'invoice', 3);

    const jumps = ctx.queue<true>();
    input.onKey(JUMP, () => jumps.push(true));
    input.onPress(() => jumps.push(true));
    shell.pads(input, [
      [
        { code: 'ArrowLeft', label: 'Left', icon: 'left' },
        { code: 'ArrowRight', label: 'Right', icon: 'right' },
      ],
      [{ code: 'Space', label: 'Jump', icon: 'up', text: true, color: '#C6FE1E' }],
    ]);

    const at = new Vector3();
    let chosen = 0;
    let pilot = createAutoplay();
    let cause: LossCause = 'fall';
    /** Coins picked up in quick succession climb in pitch. */
    let streak = 0;
    let lastCoin = 0;
    let lastDraft = 0;

    const playSong = ({ level }: State) => audio.setSong(SONGS[level] ?? firstSong);

    return {
      menu: () => {
        const open = unlocked(readNumber(UNLOCKED));
        return {
          start: 'Start the run',
          change: 'Pick a level',
          ...(open > 1 && {
            choices: {
              label: 'Start at',
              selected: levelAt(chosen).id,
              items: LEVELS.slice(0, open).map(({ id, name, note }) => ({ id, label: name, note })),
              onChange: (id: string) => {
                chosen = Math.max(
                  0,
                  LEVELS.findIndex((level) => level.id === id),
                );
                audio.play('tap');
                ctx.refresh();
              },
            },
          }),
          keys: [
            { keys: ['←', '→'], text: 'Run' },
            { keys: ['Space'], text: 'Jump, keep holding to glide' },
            { keys: ['P'], text: 'Pause' },
          ],
          touch: 'Run with your left thumb and jump with your right. Keep holding jump to glide.',
        };
      },
      mode: () => levelAt(chosen).id,
      create(seed) {
        pilot = createAutoplay();
        curtain.clear();
        return createState(seed, chosen);
      },
      started(state) {
        lastCoin = lastDraft = 0;
        playSong(state);
        const { name, note } = levelAt(state.level);
        shell.banner(name, note, 1900);
      },
      read: () => ({
        x: input.axis(LEFT, RIGHT),
        jumps: jumps.take().length,
        held: input.down(...JUMP) || input.touching,
      }),
      attract: (state) => pilot(state),
      step,
      // Behind the menu, the level that is chosen there starts over instead of leading on to the next.
      isOver: (state) =>
        state.phase === 'over' || (ctx.phase === 'menu' && state.phase === 'bank' && state.wait < 30),
      overDelay: 1.1,
      layout: view.layout,
      render(prev, curr, alpha, dt) {
        view.render(prev, curr, alpha, dt);
        curtain.update(curr, ctx.phase === 'paused' ? 0 : dt);
      },
      hud(state) {
        const seconds = Math.max(0, secondsLeft(state));
        score.set(state.score);
        clock.set(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
        coins.set(state.coins);
        best.set(Math.max(ctx.best, state.score));
        lives.set(state.lives);
        receipts.set(state.receipts.filter(Boolean).length);
        shell.root.classList.toggle('is-late', state.phase === 'run' && seconds <= RULES.hurry);
        const payout = Math.ceil(state.payout / 60);
        shell.badge(payout > 0 ? `Instant Payout ${payout}` : '');
      },
      event(event, state, live) {
        view.react(event, state);
        if (!live) return;
        const { dodo } = state;
        switch (event.type) {
          case 'jump':
            audio.play('hop');
            fx.burst(at.set(dodo.x, dodo.y + 0.05, 0.1), {
              count: 6,
              color: '#FFF6E4',
              speed: 2,
              life: 0.35,
              size: 0.14,
            });
            break;
          case 'land':
            audio.play('tap', { volume: clamp(event.speed / 22, 0.2, 0.7), pitch: 0.8 });
            if (event.speed < 8) break;
            fx.burst(at.set(dodo.x, dodo.y + 0.05, 0.1), {
              count: 8,
              color: '#FFF6E4',
              speed: 2.6,
              life: 0.4,
              size: 0.17,
              toward: [0, 1, 0],
            });
            break;
          case 'glide':
            audio.play('cape');
            break;
          case 'draft':
            if (state.tick < lastDraft + 40) break;
            lastDraft = state.tick;
            audio.play('updraft');
            break;
          case 'spring':
            audio.play('boing');
            fx.burst(at.set(event.x, event.y + 0.1, 0), {
              count: 12,
              color: ['#C6FE1E', '#FFFFFF'],
              speed: 4,
              life: 0.45,
              size: 0.14,
              toward: [0, 3, 0],
            });
            haptics.tap();
            break;
          case 'crumble':
            audio.play('crack');
            fx.burst(at.set(dodo.x, dodo.y, 0), {
              count: 9,
              color: '#BDEBFF',
              speed: 2.4,
              life: 0.5,
              size: 0.13,
              gravity: 9,
            });
            break;
          case 'coin':
            streak = state.tick - lastCoin < 40 ? Math.min(streak + 1, 12) : 0;
            lastCoin = state.tick;
            audio.play('coin', { pitch: 1 + streak * 0.045 });
            fx.burst(at.set(event.x, event.y, 0.1), {
              count: 7,
              color: GOLD,
              speed: 3.2,
              life: 0.4,
              size: 0.1,
              glow: 1.1,
            });
            break;
          case 'receipt':
            audio.play('register');
            fx.confetti(at.set(event.x, event.y, 0.2), 34, 3);
            fx.text(at.setY(event.y + 0.9), `Receipt ${event.found} of 3  +${RULES.points.receipt}`, {
              color: GOLD,
              size: 24,
            });
            haptics.success();
            break;
          case 'power': {
            const shield = event.power === 'shield';
            const color = shield ? '#8FD0FF' : '#C6FE1E';
            audio.play('powerup');
            fx.burst(at.set(event.x, event.y, 0), {
              count: 30,
              color: [color, '#FFFFFF'],
              speed: 6,
              glow: 1,
            });
            fx.text(at.setY(event.y + 1), shield ? 'Shielded for one hit' : 'Instant Payout!', {
              color,
              size: 24,
            });
            fx.flash(color, 0.2);
            haptics.success();
            break;
          }
          case 'knock':
            audio.play('bop', { pitch: 1 + state.chain * 0.1 });
            fx.burst(view.above(event.kind, event.x, event.y - 0.6), {
              count: 20,
              color: event.kind === 'parcel' ? ['#E8293F', '#FFF7EA'] : ['#FFFFFF', '#C6FE1E'],
              speed: 5.5,
              life: 0.5,
              size: 0.15,
              gravity: 8,
            });
            fx.text(view.above(event.kind, event.x, event.y), `${BOP[event.kind]} +${event.points}`, {
              color: '#C6FE1E',
              size: 20,
            });
            fx.shake(0.25, 0.18);
            fx.hitStop(0.045);
            haptics.tap();
            break;
          case 'aim':
            audio.play('alert');
            break;
          case 'shieldLost':
            audio.play('hit');
            fx.burst(view.dodoAt(state), { count: 26, color: ['#8FD0FF', '#FFFFFF'], speed: 7, size: 0.14 });
            fx.text(view.dodoAt(state).setY(dodo.y + 2), 'Shield used', { color: '#8FD0FF', size: 22 });
            fx.shake(0.4, 0.3);
            haptics.fail();
            break;
          case 'lose':
            cause = event.cause;
            audio.play(event.lives > 0 ? 'fail' : 'gameover', { delay: 0.12 });
            audio.play('hit');
            if (event.cause !== 'fall') {
              fx.burst(view.dodoAt(state), {
                count: 34,
                color: ['#FF4757', '#C6FE1E', '#6A35F2'],
                speed: 7,
                life: 0.8,
                size: 0.17,
                gravity: 13,
              });
            }
            fx.shake(0.75, 0.45);
            fx.hitStop(0.08);
            fx.flash('#FF4757', 0.28);
            haptics.fail();
            if (event.lives > 0) {
              const left = event.lives === 1 ? 'Last life' : `${event.lives} lives left`;
              shell.toast(event.cause === 'late' ? `The cut-off passed. ${left}` : left, 'bad');
            }
            break;
          case 'respawn':
            curtain.respawn();
            break;
          case 'checkpoint':
            audio.play('saved');
            fx.confetti(at.set(event.x, event.y + 2, -0.6), 30, 3.4);
            shell.toast('Progress saved at the cash point', 'good');
            haptics.success();
            break;
          case 'hurry':
            audio.play('alarm');
            shell.toast(`${RULES.hurry} seconds to the cut-off`, 'bad');
            break;
          case 'second':
            audio.play('tick', { pitch: event.left <= 3 ? 1.5 : 1 });
            break;
          case 'bank': {
            const open = readNumber(UNLOCKED);
            writeBest(UNLOCKED, unlocked(open, event.level));
            audio.play('win');
            audio.play('thunk', { delay: 1 });
            fx.confetti(view.dodoAt(state).setY(dodo.y + 2.6), 60, 5);
            shell.banner('Banked!', `${event.seconds} seconds to spare: +${event.bonus}`, 2100);
            haptics.success();
            break;
          }
          case 'leave':
            audio.play('whoosh', { pitch: 0.8 });
            break;
          case 'level':
            // The card that is swiped across shows the name.
            curtain.enter();
            playSong(state);
            shell.announce(`${levelAt(event.level).name}. ${levelAt(event.level).note}`);
            break;
        }
      },
      over(state) {
        const { won, settled, filed } = state;
        const { id, name } = levelAt(state.level);
        return {
          score: state.score,
          extra: { level: id, coins: state.coins, receipts: filed, won },
          menu: {
            title: won ? 'All settled!' : pick(ctx.rng, LOST[cause]),
            body: won
              ? `Every payment is in the bank. Each life you kept added ${RULES.points.life} points.`
              : settled > 0
                ? `You made it to ${name}. From now on you can start there.`
                : `The payments never left ${name}.`,
            score: state.score.toLocaleString('en-US'),
            facts: [
              { label: 'Levels banked', value: String(settled) },
              { label: 'Coins', value: String(state.coins) },
              { label: 'Receipts', value: String(filed) },
              { label: 'Best', value: Math.max(ctx.best, state.score).toLocaleString('en-US') },
            ],
          },
        };
      },
    };
  },
});
