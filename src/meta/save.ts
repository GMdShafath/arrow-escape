// The saved-game schema and its defaults. Pure data, no platform code.

import type { Move } from '../engine/session.ts';

export interface Settings {
  music: boolean;
  sfx: boolean;
  musicVolume: number;
  sfxVolume: number;
  haptics: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
  largeText: boolean;
}

export interface LevelRecord { stars: number; ms: number; moves: number }

export interface InProgress {
  seed: string;
  log: Move[];
  lives: number;
  mistakes: number;
  hints: number;
  movesUsed: number;
  bonusMoves: number;
  bonusSec: number;
  elapsedMs: number;
  revives: number;
}

export interface Submission { seed: string; log: Move[]; ms: number; stars: number; date: string }

export interface SaveData {
  version: 1;
  name: string;
  avatar: number;
  /** Next campaign level to beat. */
  level: number;
  levels: Record<number, LevelRecord>;
  coins: number;
  stars: number;
  xp: number;
  solved: number;
  perfect: number;
  fastestMs: number;
  achievements: Record<string, string>;
  owned: string[];
  equipped: { theme: string; arrow: string; board: string };
  settings: Settings;
  daily: Record<string, LevelRecord>;
  weekly: { week: string; done: Record<number, number>; claimed: boolean };
  weeklyCompleted: number;
  login: { last: string; day: number };
  streak: { last: string; count: number; best: number };
  seenTutorials: string[];
  /** Recent campaign outcomes, newest last: 1 flawless, 0 ordinary, -1 failed. */
  form: number[];
  /** Difficulty variant locked in per unfinished level. */
  adapt: Record<number, number>;
  inProgress: InProgress | null;
  pending: Submission[];
  account: { id: string; token: string; friendCode: string } | null;
  winsSinceAd: number;
  onboarded: boolean;
}

export function newSave(): SaveData {
  return {
    version: 1,
    name: `Player${1000 + Math.floor(Math.random() * 9000)}`,
    avatar: 0,
    level: 1,
    levels: {},
    coins: 150,
    stars: 0,
    xp: 0,
    solved: 0,
    perfect: 0,
    fastestMs: 0,
    achievements: {},
    owned: ['theme:paper', 'theme:midnight', 'arrow:classic', 'board:dots'],
    equipped: { theme: 'paper', arrow: 'classic', board: 'dots' },
    settings: {
      music: true, sfx: true, musicVolume: 0.5, sfxVolume: 0.8, haptics: true,
      reducedMotion: false, highContrast: false, largeText: false,
    },
    daily: {},
    weekly: { week: '', done: {}, claimed: false },
    weeklyCompleted: 0,
    login: { last: '', day: 0 },
    streak: { last: '', count: 0, best: 0 },
    seenTutorials: [],
    form: [],
    adapt: {},
    inProgress: null,
    pending: [],
    account: null,
    winsSinceAd: 0,
    onboarded: false,
  };
}

/** Parses stored JSON, filling any missing fields so old saves keep working. */
export function parseSave(json: string | null): SaveData | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json);
    if (!raw || typeof raw !== 'object' || raw.version !== 1 || !(raw.level >= 1)) return null;
    const base = newSave();
    return {
      ...base,
      ...raw,
      settings: { ...base.settings, ...raw.settings },
      equipped: { ...base.equipped, ...raw.equipped },
      weekly: { ...base.weekly, ...raw.weekly },
      login: { ...base.login, ...raw.login },
      streak: { ...base.streak, ...raw.streak },
    };
  } catch {
    return null;
  }
}
