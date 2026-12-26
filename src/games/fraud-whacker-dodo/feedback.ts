import { Vector3 } from 'three/webgpu';
import type { Song } from '../../engine/audio.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { type Kind, multiplier, RULES, type State, type WhackEvent } from './sim.ts';
import type { createView } from './view.ts';

export const SONG: Song = {
  bpm: 118,
  root: 40,
  scale: 'dorian',
  chords: [0, 0, 3, 4],
  bass: [0, null, null, 0, null, 2, 4, null],
  lead: [null, 7, null, null, 9, null, 7, null, null, 11, null, 9, null, null, 6, null],
  leadWave: 'triangle',
  kick: 'x...x...',
  snare: '..x...x.',
  hat: 'xxxxxxxx',
  gain: 0.38,
};
const FRENZY_SONG: Song = {
  ...SONG,
  bpm: 164,
  bass: [0, 0, 4, 0, 2, 0, 4, 6],
  lead: [7, 9, 11, 9, 14, 11, 9, 11],
  leadWave: 'square',
  kick: 'x.x.x.x.',
};

const DEBRIS: Record<Kind, string[]> = {
  fraud: ['#FF4757', '#8E1F31', '#FFE45C'],
  golden: ['#FFC02E', '#FFF1B8', '#FFFFFF'],
  decoy: ['#FF9F1C', '#2B2D38', '#C6FE1E'],
  legit: ['#FF4757', '#3D8BFF', '#FFFFFF'],
};

/** Sound, particles, haptics and messages for what happens in the rules. */
export function createFeedback(ctx: GameContext, view: ReturnType<typeof createView>) {
  const { shell, audio, fx, haptics } = ctx;
  const at = new Vector3();

  const calm = () => {
    audio.setSong(SONG);
    audio.setIntensity(0.5);
  };

  function hit(event: Extract<WhackEvent, { type: 'hit' }>, combo: number): void {
    const { hole, kind, points } = event;
    const golden = kind === 'golden';
    audio.play('bonk', { pitch: 1 + Math.min(combo, 12) * 0.05 });
    if (golden) audio.play('gold');
    if (kind === 'decoy') audio.play('defuse');
    fx.burst(view.spot(hole, 0.7, at), {
      count: 10 + Math.min(combo, 12) + (golden ? 12 : 0),
      color: DEBRIS[kind],
      speed: 4.6,
      life: 0.6,
      size: 0.15,
      gravity: 12,
      toward: [0, 2.6, 0.8],
      glow: golden ? 0.9 : 0.15,
    });
    const times = multiplier(combo);
    const stepUp = times > multiplier(combo - 1);
    if (stepUp) audio.play('combo', { pitch: 0.9 + times * 0.12, delay: 0.06 });
    fx.text(view.spot(hole, 1.1, at), stepUp ? `+${points}, now ${times}x` : `+${points}`, {
      color: golden ? '#FFD23F' : '#C6FE1E',
      size: 22 + times * 3,
    });
    if (golden) haptics.success();
    else haptics.tap();
  }

  function miss(hole: number): void {
    audio.play('thud');
    fx.burst(view.spot(hole, 0.15, at), {
      count: 7,
      color: ['#F6E8C8', '#8F7BD8'],
      speed: 2.2,
      life: 0.4,
      size: 0.12,
      spread: 0.35,
      gravity: 4,
    });
  }

  function wrong(hole: number): void {
    audio.play('bonk', { pitch: 0.7 });
    audio.play('wrong', { delay: 0.05 });
    fx.burst(view.spot(hole, 0.7, at), {
      count: 14,
      color: DEBRIS.legit,
      speed: 4,
      life: 0.6,
      size: 0.15,
      gravity: 11,
      toward: [0, 2, 0.8],
    });
    fx.text(view.spot(hole, 1.3, at), `Legit! -${RULES.penalty}`, { color: '#FF4757', size: 28 });
    fx.flash('#FF4757', 0.25);
    fx.shake(0.45, 0.2);
    haptics.fail();
  }

  function blast(hole: number, lives: number): void {
    audio.play('boom');
    audio.play('fail', { pitch: 0.55 });
    fx.burst(view.spot(hole, 0.6, at), {
      count: 40,
      color: ['#FF9F1C', '#FFD27A', '#FF4757'],
      speed: 8,
      life: 0.7,
      size: 0.2,
      gravity: 8,
      toward: [0, 3, 1],
      glow: 1.6,
    });
    fx.burst(at, {
      count: 22,
      color: ['#3A3C48', '#5A4A52', '#1C1D22'],
      speed: 3,
      life: 1.3,
      size: 0.42,
      gravity: -2,
      drag: 2.2,
      spread: 0.3,
    });
    fx.text(view.spot(hole, 1.4, at), '-1 shield', { color: '#FF4757', size: 28 });
    fx.shake(0.75, 0.3);
    fx.flash('#FF9F1C', 0.3);
    fx.hitStop(0.07);
    haptics.fail();
    if (lives === 1) shell.toast('Last shield', 'bad');
    else if (lives > 1) shell.announce(`A chargeback went off. ${lives} shields left`);
  }

  function frenzy(): void {
    audio.play('siren');
    audio.setSong(FRENZY_SONG);
    audio.setIntensity(1);
    shell.toast('Frenzy! All fraud for five seconds', 'good');
    fx.confetti(at.set(0, 1.6, -1.5), 40, 5);
    haptics.success();
  }

  return {
    calm,
    event(event: WhackEvent, state: State): void {
      switch (event.type) {
        case 'pop':
          audio.play('pop', { pitch: event.kind === 'golden' ? 1.5 : event.kind === 'decoy' ? 0.75 : 1 });
          break;
        case 'miss':
          miss(event.hole);
          break;
        case 'hit':
          hit(event, state.combo);
          break;
        case 'wrong':
          wrong(event.hole);
          break;
        case 'safe':
          audio.play('safe');
          fx.text(view.spot(event.hole, 0.8, at), `+${RULES.safeBonus}`, { color: '#7CF0B2', size: 18 });
          break;
        case 'escape':
          audio.play('escape');
          break;
        case 'blast':
          blast(event.hole, state.lives);
          break;
        case 'frenzy':
          frenzy();
          break;
        case 'calm':
          calm();
          break;
        case 'over':
          audio.play('gameover', { delay: 0.35 });
          break;
      }
    },
  };
}
