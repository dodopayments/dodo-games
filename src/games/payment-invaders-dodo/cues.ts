import type { Cue, Song } from '../../engine/audio.ts';

/** Four footsteps, like the machine this game bows to. They speed up with the ranks. */
export const MARCH_PITCH = [1, 0.891, 0.794, 0.749];

export const cues: Record<string, Cue> = {
  laser: [
    { wave: 'square', from: 1250, to: 330, length: 0.085, gain: 0.045 },
    { wave: 'sine', from: 900, to: 260, length: 0.1, gain: 0.1 },
  ],
  spread: [
    { wave: 'sawtooth', from: 760, to: 190, length: 0.16, gain: 0.09 },
    { wave: 'noise', from: 2600, to: 700, length: 0.18, gain: 0.12, filter: 'bandpass' },
  ],
  march: [
    { wave: 'triangle', from: 98, to: 74, length: 0.13, gain: 0.32 },
    { wave: 'sine', from: 196, to: 98, length: 0.05, gain: 0.12 },
  ],
  /** A sculpture coming apart. Climbs with the combo. */
  shatter: [
    { wave: 'noise', from: 1900, to: 500, length: 0.13, gain: 0.2, filter: 'lowpass' },
    { wave: 'square', from: 420, to: 110, length: 0.1, gain: 0.06 },
    { wave: 'triangle', from: 880, length: 0.07, gain: 0.08, at: 0.03 },
    { wave: 'triangle', from: 1320, length: 0.06, gain: 0.05, at: 0.07 },
  ],
  chip: [{ wave: 'noise', from: 3200, length: 0.05, gain: 0.12, filter: 'bandpass' }],
  /** Laser on a raised front shield: it did nothing. */
  clang: [
    { wave: 'square', from: 1870, length: 0.05, gain: 0.03 },
    { wave: 'sine', from: 2490, length: 0.16, gain: 0.06 },
  ],
  spit: [{ wave: 'sine', from: 520, to: 210, length: 0.09, gain: 0.05 }],
  /** The boss drawing breath, exactly as long as its warning. */
  charge: [
    { wave: 'sawtooth', from: 110, to: 520, length: 0.5, gain: 0.07 },
    { wave: 'noise', from: 500, to: 3200, length: 0.5, gain: 0.07, filter: 'bandpass' },
  ],
  volley: [
    { wave: 'sawtooth', from: 300, to: 70, length: 0.22, gain: 0.14 },
    { wave: 'noise', from: 900, length: 0.14, gain: 0.16, filter: 'lowpass' },
  ],
  alarm: [0, 0.3, 0.6].flatMap((at) => [
    { wave: 'square' as const, from: 392, length: 0.14, gain: 0.07, at },
    { wave: 'square' as const, from: 311, length: 0.14, gain: 0.07, at: at + 0.15 },
  ]),
  shieldUp: [
    { wave: 'sine', from: 260, to: 780, length: 0.3, gain: 0.16 },
    { wave: 'triangle', from: 523, length: 0.4, gain: 0.08, at: 0.12 },
  ],
  absorb: [{ wave: 'sine', from: 700, to: 1150, length: 0.13, gain: 0.14 }],
  waveClear: [523, 659, 784, 988].map((from, i) => ({
    wave: 'triangle' as const,
    from,
    length: 0.2,
    gain: 0.13,
    at: i * 0.075,
  })),
};

/** Wide and slow, with room for the footsteps to be the beat. */
export const song: Song = {
  bpm: 92,
  root: 38,
  scale: 'lydian',
  chords: [0, 0, 4, 1, 5, 5, 3, 4],
  bass: [0, null, null, 4, null, null, 7, null],
  lead: [7, null, 9, 11, null, 8, null, null, 11, null, 9, null, 7, null, 6, null],
  leadWave: 'sine',
  hat: '..x...x.',
  snare: '....x...',
  gain: 0.42,
};
