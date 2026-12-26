import { isMuted, saveMuted } from './storage.ts';

/** One oscillator note or noise burst inside a cue. Times are seconds, gains 0 to 1. */
export interface Note {
  wave: OscillatorType | 'noise';
  /** Start frequency in Hz (filter centre for noise). */
  from: number;
  /** End frequency, if the note glides. */
  to?: number;
  at?: number;
  length: number;
  gain: number;
  filter?: BiquadFilterType;
}

export type Cue = Note[];

const note = (
  wave: Note['wave'],
  from: number,
  length: number,
  gain: number,
  rest: Partial<Note> = {},
): Note => ({ wave, from, length, gain, ...rest });

/** Cues every game can use. A game adds or overrides its own with `define`. */
const COMMON = {
  tap: [note('sine', 300, 0.09, 0.2, { to: 520 })],
  tick: [note('square', 1000, 0.03, 0.06)],
  score: [note('triangle', 880, 0.08, 0.16), note('triangle', 1318, 0.16, 0.14, { at: 0.06 })],
  coin: [note('square', 988, 0.05, 0.07), note('square', 1319, 0.2, 0.07, { at: 0.05 })],
  combo: [note('triangle', 520, 0.08, 0.16), note('triangle', 780, 0.14, 0.14, { at: 0.05, to: 880 })],
  powerup: [
    note('triangle', 440, 0.14, 0.14),
    note('triangle', 660, 0.14, 0.14, { at: 0.08 }),
    note('triangle', 880, 0.26, 0.14, { at: 0.16 }),
    note('sine', 1760, 0.3, 0.05, { at: 0.2 }),
  ],
  hit: [note('sawtooth', 220, 0.13, 0.2, { to: 70 }), note('noise', 1400, 0.08, 0.22, { filter: 'lowpass' })],
  boom: [note('noise', 700, 0.5, 0.45, { filter: 'lowpass' }), note('sine', 120, 0.45, 0.4, { to: 36 })],
  whoosh: [note('noise', 900, 0.24, 0.14, { filter: 'bandpass', to: 2200 })],
  fail: [note('triangle', 300, 0.24, 0.2, { to: 120 })],
  gameover: [
    note('triangle', 392, 0.2, 0.2),
    note('triangle', 311, 0.2, 0.2, { at: 0.17 }),
    note('triangle', 233, 0.55, 0.22, { at: 0.34, to: 208 }),
  ],
  win: [
    note('triangle', 523, 0.14, 0.18),
    note('triangle', 659, 0.14, 0.18, { at: 0.1 }),
    note('triangle', 784, 0.14, 0.18, { at: 0.2 }),
    note('triangle', 1047, 0.45, 0.2, { at: 0.3 }),
  ],
} satisfies Record<string, Cue>;

export type CommonCue = keyof typeof COMMON;

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  pentatonic: [0, 2, 4, 7, 9],
} as const;

/** A looping music bed. Patterns are one entry per eighth note; numbers are scale steps, null is a rest. */
export interface Song {
  bpm: number;
  /** MIDI note of scale step 0 for the bass. */
  root: number;
  scale: keyof typeof SCALES;
  /** Scale step the harmony moves to, one entry per bar of eight. */
  chords: number[];
  bass: (number | null)[];
  lead: (number | null)[];
  leadWave?: OscillatorType;
  /** Eighth-note strings where `x` is a hit. */
  kick?: string;
  hat?: string;
  snare?: string;
  gain?: number;
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class AudioEngine {
  muted = isMuted();
  /** How often each cue has really sounded. Read by tests. */
  readonly played = new Map<string, number>();
  private cues: Record<string, Cue> = { ...COMMON };
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private song: Song | null = null;
  private timer = 0;
  private nextStep = 0;
  private stepIndex = 0;
  private intensity = 1;
  private musicOn = false;

  constructor() {
    const unlock = () => {
      this.start();
      // iOS has a third state, `interrupted`, which it often starts in.
      if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
    };
    // Browsers only allow sound after a gesture. For touch, iOS counts lifting the finger but not putting it down.
    // It can also stop the sound again later, so this stays attached.
    for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) {
      window.addEventListener(type, unlock, true);
    }
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private start(): void {
    if (this.ctx || typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(limiter);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;
    this.musicBus.connect(this.master);
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = noise;
    this.ctx = ctx;
    if (this.song) this.startMusic();
    this.fadeMusic();
  }

  define(cues: Record<string, Cue>): void {
    Object.assign(this.cues, cues);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    saveMuted(muted);
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  /** `pitch` multiplies every frequency, which is how combos climb. `delay` is in seconds. */
  play(name: string, options: { pitch?: number; volume?: number; delay?: number } = {}): void {
    const cue = this.cues[name];
    if (!cue) throw new Error(`Unknown sound cue: ${name}`);
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    this.played.set(name, (this.played.get(name) ?? 0) + 1);
    const now = this.ctx.currentTime + 0.002 + (options.delay ?? 0);
    for (const n of cue) {
      this.voice(this.master, n, now + (n.at ?? 0), options.pitch ?? 1, options.volume ?? 1);
    }
  }

  private voice(out: AudioNode, n: Note, at: number, pitch: number, volume: number): void {
    const { ctx } = this;
    if (!ctx) return;
    const gain = ctx.createGain();
    const peak = Math.max(0.0002, n.gain * volume);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.008, n.length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + n.length);
    gain.connect(out);
    const end = at + n.length + 0.03;
    if (n.wave === 'noise') {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = n.filter ?? 'bandpass';
      filter.frequency.setValueAtTime(n.from * pitch, at);
      if (n.to) filter.frequency.exponentialRampToValueAtTime(n.to * pitch, at + n.length);
      source.connect(filter).connect(gain);
      source.start(at, Math.random() * 0.5);
      source.stop(end);
      return;
    }
    const osc = ctx.createOscillator();
    osc.type = n.wave;
    osc.frequency.setValueAtTime(n.from * pitch, at);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to * pitch, at + n.length);
    osc.connect(gain);
    osc.start(at);
    osc.stop(end);
  }

  /** Sets the music bed. It fades in when `playMusic` is called and a gesture has unlocked audio. */
  setSong(song: Song): void {
    this.song = song;
  }

  playMusic(): void {
    this.musicOn = true;
    if (this.song) this.startMusic();
    this.fadeMusic();
  }

  /** Drops the bed under menus and game over. */
  duckMusic(): void {
    this.musicOn = false;
    this.fadeMusic();
  }

  private fadeMusic(): void {
    if (!this.ctx || !this.musicBus) return;
    const level = this.musicOn ? (this.song?.gain ?? 0.5) : 0.0001;
    this.musicBus.gain.setTargetAtTime(level, this.ctx.currentTime, this.musicOn ? 0.4 : 0.25);
  }

  /** 0 plays bass only, 1 the full arrangement. Lets a game thin the music out or build it up. */
  setIntensity(value: number): void {
    this.intensity = value;
  }

  private startMusic(): void {
    if (this.timer || !this.ctx) return;
    this.nextStep = this.ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  /** Queues notes slightly ahead on the audio clock, so a slow frame never makes the music stumble. */
  private schedule(): void {
    const { ctx, song, musicBus } = this;
    if (!ctx || !song || !musicBus || ctx.state !== 'running') return;
    if (this.nextStep < ctx.currentTime) this.nextStep = ctx.currentTime + 0.05;
    while (this.nextStep < ctx.currentTime + 0.2) {
      this.scheduleStep(song, musicBus, this.stepIndex++, this.nextStep);
      this.nextStep += 30 / song.bpm;
    }
  }

  private scheduleStep(song: Song, bus: GainNode, step: number, at: number): void {
    const eighth = 30 / song.bpm;
    const chord = song.chords[Math.floor(step / 8) % song.chords.length] ?? 0;
    const scale = SCALES[song.scale];
    const midi = (degree: number) => {
      const octave = Math.floor(degree / scale.length);
      return song.root + octave * 12 + (scale[degree - octave * scale.length] ?? 0);
    };
    const hit = (pattern: string | undefined) => pattern?.[step % pattern.length] === 'x';
    const bass = song.bass[step % song.bass.length];
    if (bass !== null && bass !== undefined) {
      const f = hz(midi(chord + bass));
      this.voice(bus, { wave: 'triangle', from: f, length: eighth * 1.6, gain: 0.34 }, at, 1, 1);
    }
    if (this.intensity > 0.3) {
      const lead = song.lead[step % song.lead.length];
      if (lead !== null && lead !== undefined) {
        const f = hz(midi(chord + lead) + 24);
        const wave = song.leadWave ?? 'triangle';
        this.voice(bus, { wave, from: f, length: eighth * 1.8, gain: 0.1 }, at, 1, 1);
        this.voice(
          bus,
          { wave: 'sine', from: f, length: eighth * 1.2, gain: 0.035 },
          at + eighth * 1.5,
          1,
          1,
        );
      }
    }
    if (hit(song.kick))
      this.voice(bus, { wave: 'sine', from: 130, to: 42, length: 0.16, gain: 0.5 }, at, 1, 1);
    if (hit(song.snare)) {
      this.voice(bus, { wave: 'noise', from: 1800, length: 0.12, gain: 0.16, filter: 'highpass' }, at, 1, 1);
    }
    if (this.intensity > 0.6 && hit(song.hat)) {
      this.voice(bus, { wave: 'noise', from: 8000, length: 0.035, gain: 0.07, filter: 'highpass' }, at, 1, 1);
    }
  }
}
