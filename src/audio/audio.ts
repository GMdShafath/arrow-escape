// All sound is synthesised at runtime with WebAudio, so there are no audio assets to license.

import { save } from '../storage/store.ts';

export type Sfx = 'tap' | 'escape' | 'blocked' | 'turn' | 'undo' | 'hint' | 'win' | 'lose' | 'coin';

let ctx: AudioContext | null = null;
let sfxBus: GainNode;
let musicBus: GainNode;
let timer: number | undefined;
let nextNote = 0;
let step = 0;
let combo = 0;
let lastEscape = 0;

/** Must be called from a user gesture the first time. */
export function unlockAudio(): void {
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    sfxBus.connect(ctx.destination);
    musicBus.connect(ctx.destination);
  }
  if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
  applyAudioSettings();
}

export function applyAudioSettings(): void {
  if (!ctx) return;
  const s = save().settings;
  sfxBus.gain.value = s.sfx ? s.sfxVolume : 0;
  musicBus.gain.value = s.music ? s.musicVolume * 0.5 : 0;
  if (s.music && timer === undefined && !document.hidden) {
    nextNote = ctx.currentTime + 0.1;
    timer = window.setInterval(schedule, 250);
  } else if ((!s.music || document.hidden) && timer !== undefined) {
    clearInterval(timer);
    timer = undefined;
  }
}

export function suspendAudio(hidden: boolean): void {
  if (!ctx) return;
  if (hidden) {
    applyAudioSettings();
    void ctx.suspend();
  } else void ctx.resume().then(applyAudioSettings);
}

function tone(bus: GainNode, freq: number, at: number, length: number, gain: number, type: OscillatorType = 'sine', slideTo?: number): void {
  const c = ctx!;
  const osc = c.createOscillator();
  const env = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.02, length / 3));
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(env).connect(bus);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

// A minor pentatonic, two octaves.
const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99];
const ROOTS = [110, 87.31, 130.81, 98];
const PATTERN = [0, 3, 5, 3, 6, 4, 2, 4, 1, 3, 5, 7, 4, 2, 3, 1];

function schedule(): void {
  if (!ctx) return;
  while (nextNote < ctx.currentTime + 0.6) {
    if (step % 8 === 0) {
      const root = ROOTS[(step / 8) % ROOTS.length];
      tone(musicBus, root, nextNote, 3.6, 0.16);
      tone(musicBus, root * 1.5, nextNote, 3.6, 0.07);
    }
    if (step % 8 !== 7) tone(musicBus, SCALE[PATTERN[step % PATTERN.length]], nextNote, 0.7, 0.07, 'triangle');
    nextNote += 0.45;
    step++;
  }
}

export function play(name: Sfx): void {
  if (!ctx || !save().settings.sfx) return;
  const t = ctx.currentTime;
  switch (name) {
    case 'tap':
      tone(sfxBus, 660, t, 0.06, 0.12, 'triangle');
      break;
    case 'escape': {
      // Quick successive escapes climb the scale.
      combo = t - lastEscape < 1.6 ? Math.min(combo + 1, SCALE.length - 1) : 0;
      lastEscape = t;
      const f = SCALE[combo] * 1.5;
      tone(sfxBus, f, t, 0.22, 0.25, 'triangle', f * 1.5);
      break;
    }
    case 'blocked':
      tone(sfxBus, 160, t, 0.18, 0.25, 'square', 90);
      combo = 0;
      break;
    case 'turn':
      tone(sfxBus, 420, t, 0.09, 0.18, 'square', 620);
      break;
    case 'undo':
      tone(sfxBus, 500, t, 0.15, 0.18, 'sine', 300);
      break;
    case 'hint':
      [880, 1320].forEach((f, i) => tone(sfxBus, f, t + i * 0.09, 0.25, 0.18));
      break;
    case 'win':
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(sfxBus, f, t + i * 0.11, 0.6, 0.22, 'triangle'));
      break;
    case 'lose':
      [330, 262, 196].forEach((f, i) => tone(sfxBus, f, t + i * 0.16, 0.4, 0.2, 'triangle'));
      break;
    case 'coin':
      tone(sfxBus, 988, t, 0.08, 0.18, 'square');
      tone(sfxBus, 1319, t + 0.07, 0.25, 0.14, 'square');
      break;
  }
}
