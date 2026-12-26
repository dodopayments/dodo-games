import type { Cue } from '../../engine/audio.ts';

/** Sounds of the machine itself, on top of the shared ones. */
export const cues: Record<string, Cue> = {
  /** Rubber mallet on a hollow head. Climbs with the combo. */
  bonk: [
    { wave: 'sine', from: 520, to: 180, length: 0.15, gain: 0.34 },
    { wave: 'triangle', from: 250, to: 110, length: 0.1, gain: 0.2 },
    { wave: 'noise', from: 2200, length: 0.035, gain: 0.2, filter: 'lowpass' },
  ],
  /** Mallet on the padded rim of an empty hole. */
  thud: [
    { wave: 'sine', from: 150, to: 58, length: 0.13, gain: 0.32 },
    { wave: 'noise', from: 480, length: 0.07, gain: 0.2, filter: 'lowpass' },
  ],
  pop: [{ wave: 'sine', from: 230, to: 600, length: 0.1, gain: 0.1 }],
  gold: [
    { wave: 'triangle', from: 1175, length: 0.08, gain: 0.12 },
    { wave: 'triangle', from: 1568, length: 0.08, gain: 0.12, at: 0.05 },
    { wave: 'triangle', from: 2093, length: 0.26, gain: 0.12, at: 0.1 },
  ],
  /** A fuse snuffed out. */
  defuse: [{ wave: 'noise', from: 5200, to: 900, length: 0.26, gain: 0.13, filter: 'bandpass' }],
  wrong: [
    { wave: 'square', from: 196, length: 0.14, gain: 0.09 },
    { wave: 'square', from: 139, length: 0.3, gain: 0.1, at: 0.13 },
  ],
  safe: [
    { wave: 'sine', from: 880, length: 0.08, gain: 0.07 },
    { wave: 'sine', from: 1175, length: 0.15, gain: 0.06, at: 0.07 },
  ],
  /** Two short sniggers going down the hole. */
  escape: [
    { wave: 'triangle', from: 480, to: 300, length: 0.1, gain: 0.1 },
    { wave: 'triangle', from: 400, to: 190, length: 0.16, gain: 0.1, at: 0.1 },
  ],
  siren: [0, 0.24, 0.48].map((at) => ({ wave: 'sawtooth', from: 420, to: 880, length: 0.24, gain: 0.1, at })),
};
