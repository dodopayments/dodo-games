import type { Cue, Song } from '../../engine/audio.ts';

/** One per level: a morning stroll, clockwork, and a long glide into the evening. */
export const SONGS: readonly Song[] = [
  {
    bpm: 126,
    root: 43,
    scale: 'major',
    chords: [0, 5, 1, 4],
    bass: [0, null, 4, null, 2, null, 4, 0],
    lead: [
      ...[4, null, null, 5, null, 4, 2, null],
      ...[null, 2, 4, null, 7, null, null, null],
      ...[6, null, 4, null, null, 2, null, 4],
      ...[null, null, 2, 1, null, 2, null, null],
    ],
    kick: 'x...x..x',
    snare: '..x...x.',
    hat: 'xx.xxx.x',
    gain: 0.4,
  },
  {
    bpm: 112,
    root: 38,
    scale: 'minor',
    chords: [0, 0, 5, 6],
    bass: [0, 0, null, 0, null, 4, null, 0],
    lead: [
      ...[null, null, 7, null, 8, null, 7, null],
      ...[4, null, null, null, null, 2, 4, null],
      ...[null, 7, null, 4, null, null, 9, null],
      ...[7, null, 6, null, 4, null, null, null],
    ],
    leadWave: 'square',
    kick: 'x..x..x.',
    snare: '....x...',
    hat: 'x.x.x.xx',
    gain: 0.36,
  },
  {
    bpm: 98,
    root: 41,
    scale: 'lydian',
    chords: [0, 1, 5, 4],
    bass: [0, null, null, 4, null, null, 7, null],
    lead: [
      ...[7, null, null, null, 9, null, 8, null],
      ...[null, null, 6, null, null, null, 4, null],
      ...[7, null, 8, null, null, 11, null, null],
      ...[9, null, null, null, null, null, 7, null],
    ],
    kick: 'x.....x.',
    snare: '....x...',
    hat: '..x...x.',
    gain: 0.42,
  },
];

export const CUES: Record<string, Cue> = {
  hop: [
    { wave: 'noise', from: 800, to: 1900, length: 0.13, gain: 0.09, filter: 'bandpass' },
    { wave: 'triangle', from: 290, to: 410, length: 0.1, gain: 0.1 },
  ],
  cape: [
    { wave: 'noise', from: 420, to: 1500, length: 0.2, gain: 0.2, filter: 'lowpass' },
    { wave: 'noise', from: 900, to: 500, at: 0.1, length: 0.26, gain: 0.07, filter: 'bandpass' },
  ],
  updraft: [{ wave: 'noise', from: 500, to: 2600, length: 0.55, gain: 0.12, filter: 'bandpass' }],
  boing: [
    { wave: 'triangle', from: 170, to: 610, length: 0.2, gain: 0.22 },
    { wave: 'sine', from: 610, to: 480, at: 0.17, length: 0.22, gain: 0.1 },
  ],
  // A real coin has overtones that do not line up.
  coin: [
    { wave: 'triangle', from: 1760, length: 0.13, gain: 0.08 },
    { wave: 'sine', from: 2794, length: 0.22, gain: 0.05 },
    { wave: 'noise', from: 7600, length: 0.03, gain: 0.07, filter: 'highpass' },
  ],
  register: [
    { wave: 'noise', from: 3600, length: 0.06, gain: 0.16, filter: 'highpass' },
    { wave: 'triangle', from: 1175, at: 0.08, length: 0.3, gain: 0.12 },
    { wave: 'sine', from: 2350, at: 0.08, length: 0.5, gain: 0.07 },
    { wave: 'triangle', from: 1568, at: 0.2, length: 0.45, gain: 0.12 },
  ],
  bop: [
    { wave: 'sine', from: 520, to: 130, length: 0.14, gain: 0.26 },
    { wave: 'noise', from: 1500, length: 0.05, gain: 0.16, filter: 'lowpass' },
  ],
  alert: [
    { wave: 'square', from: 1240, length: 0.05, gain: 0.05 },
    { wave: 'square', from: 1240, at: 0.1, length: 0.07, gain: 0.05 },
  ],
  crack: [
    { wave: 'noise', from: 4200, to: 1800, length: 0.09, gain: 0.14, filter: 'highpass' },
    { wave: 'triangle', from: 900, to: 620, at: 0.03, length: 0.12, gain: 0.06 },
  ],
  saved: [
    { wave: 'triangle', from: 440, length: 0.12, gain: 0.14 },
    { wave: 'triangle', from: 660, at: 0.1, length: 0.12, gain: 0.14 },
    { wave: 'triangle', from: 990, at: 0.2, length: 0.34, gain: 0.13 },
  ],
  alarm: [
    { wave: 'triangle', from: 880, length: 0.14, gain: 0.14 },
    { wave: 'triangle', from: 698, at: 0.17, length: 0.14, gain: 0.14 },
    { wave: 'triangle', from: 880, at: 0.34, length: 0.2, gain: 0.14 },
  ],
  thunk: [
    { wave: 'sine', from: 150, to: 52, length: 0.24, gain: 0.42 },
    { wave: 'noise', from: 900, length: 0.09, gain: 0.2, filter: 'lowpass' },
  ],
};
