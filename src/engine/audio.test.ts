import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from './audio.ts';

const param = () => ({ value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} });

/** iOS Safari: starts `interrupted`, and a touch only unlocks sound when the finger lifts. */
class IosAudioContext {
  state = 'interrupted';
  currentTime = 0;
  sampleRate = 10;
  destination = {};
  gains: number[] = [];
  resume() {
    if (gesture === 'pointerup') this.state = 'running';
  }
  createGain() {
    const index = this.gains.push(1) - 1;
    const setTargetAtTime = (level: number) => {
      this.gains[index] = level;
    };
    return { gain: { ...param(), setTargetAtTime }, connect() {} };
  }
  createDynamicsCompressor = () => ({ threshold: param(), ratio: param(), connect() {} });
  createBuffer = () => ({ getChannelData: () => [] });
  createOscillator = () => ({ frequency: param(), connect() {}, start() {}, stop() {} });
}

let gesture = '';
let contexts: IosAudioContext[] = [];

function send(type: string) {
  gesture = type;
  window.dispatchEvent(new Event(type));
}

beforeEach(() => {
  contexts = [];
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: () => 1 }));
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal(
    'AudioContext',
    class extends IosAudioContext {
      constructor() {
        super();
        contexts.push(this);
      }
    },
  );
});

describe('AudioEngine on iOS', () => {
  it('sounds from the first tap', () => {
    const audio = new AudioEngine();
    send('pointerdown');
    audio.play('tap');
    expect(audio.played.size).toBe(0);
    send('pointerup');
    audio.play('tap');
    expect(audio.played.get('tap')).toBe(1);
  });

  it('plays music that was asked for before the first tap', () => {
    const audio = new AudioEngine();
    audio.setSong({ bpm: 120, root: 40, scale: 'major', chords: [0], bass: [0], lead: [0], gain: 0.34 });
    audio.playMusic();
    send('pointerdown');
    expect(contexts[0]?.gains).toContain(0.34);
  });
});
