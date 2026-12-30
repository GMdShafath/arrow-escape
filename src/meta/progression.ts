// Rewards, streaks, unlocks and difficulty adaptation. Pure functions over SaveData.

import { category, isChallengeLevel } from '../engine/difficulty.ts';
import { ACHIEVEMENTS, type Achievement } from './achievements.ts';
import { ITEMS, type Item } from './catalog.ts';
import { dayKey, daysBetween, weekKey } from './dates.ts';
import type { SaveData } from './save.ts';

export const HINT_COST = 30;
export const REVIVE_COST = 60;
export const LOGIN_REWARDS = [30, 40, 50, 60, 80, 100, 200];
export const WEEKLY_STAGE_COINS = 40;
export const WEEKLY_BONUS = 300;
export const DAILY_COINS = 100;

export type Mode =
  | { type: 'campaign'; level: number }
  | { type: 'daily'; date: string }
  | { type: 'weekly'; week: string; stage: number };

export interface Outcome {
  stars: number;
  ms: number;
  moves: number;
  mistakes: number;
  hints: number;
  score: number;
}

export interface Reward {
  coins: number;
  xp: number;
  bonuses: { label: string; coins: number }[];
  achievements: Achievement[];
  playerLevelUp?: number;
}

/** Player level n starts at 50·n·(n-1) XP. */
export function playerLevel(xp: number) {
  const level = Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2);
  const start = 50 * level * (level - 1);
  return { level, into: xp - start, needed: 100 * level };
}

function touchStreak(s: SaveData, today: string): void {
  if (s.streak.last === today) return;
  const gap = s.streak.last ? daysBetween(s.streak.last, today) : 0;
  s.streak.count = gap === 1 ? s.streak.count + 1 : 1;
  s.streak.last = today;
  s.streak.best = Math.max(s.streak.best, s.streak.count);
}

export function currentStreak(s: SaveData, today = dayKey()): number {
  return s.streak.last && daysBetween(s.streak.last, today) <= 1 ? s.streak.count : 0;
}

export function claimAchievements(s: SaveData, today = dayKey()): Achievement[] {
  const earned = ACHIEVEMENTS.filter((a) => !s.achievements[a.id] && a.value(s) >= a.goal);
  for (const a of earned) {
    s.achievements[a.id] = today;
    s.coins += a.reward;
  }
  return earned;
}

export function completePuzzle(s: SaveData, mode: Mode, o: Outcome, now = new Date()): Reward {
  const today = dayKey(now);
  const before = playerLevel(s.xp).level;
  const bonuses: Reward['bonuses'] = [];
  let coins = 0;
  let xp = 0;
  const record = { stars: o.stars, ms: Math.round(o.ms), moves: o.moves };

  if (mode.type === 'campaign') {
    const old = s.levels[mode.level];
    if (!old) {
      const tier = ['Beginner', 'Easy', 'Normal', 'Medium', 'Hard', 'Very Hard', 'Expert', 'Master', 'Extreme']
        .indexOf(category(mode.level).name);
      coins = 10 + tier * 3 + o.stars * 5;
      if (isChallengeLevel(mode.level)) bonuses.push({ label: 'Challenge level', coins: 25 + tier * 5 });
      if (mode.level % 25 === 0) bonuses.push({ label: `Level ${mode.level} milestone`, coins: mode.level % 100 === 0 ? 500 : 200 });
      s.stars += o.stars;
      s.levels[mode.level] = record;
      xp = 20 + Math.round(o.score / 4);
    } else {
      const gained = Math.max(0, o.stars - old.stars);
      coins = gained * 5;
      s.stars += gained;
      s.levels[mode.level] = { stars: Math.max(o.stars, old.stars), ms: Math.min(record.ms, old.ms), moves: Math.min(record.moves, old.moves) };
      xp = 5;
    }
    if (mode.level >= s.level) s.level = mode.level + 1;
    delete s.adapt[mode.level];
    s.form = [...s.form, o.mistakes === 0 && o.hints === 0 ? 1 : 0].slice(-5);
  } else if (mode.type === 'daily') {
    if (!s.daily[mode.date]) {
      coins = DAILY_COINS + o.stars * 10;
      xp = 60;
      s.daily[mode.date] = record;
    }
  } else {
    if (s.weekly.week !== mode.week) s.weekly = { week: mode.week, done: {}, claimed: false };
    if (!s.weekly.done[mode.stage]) {
      coins = WEEKLY_STAGE_COINS + o.stars * 5;
      xp = 40;
    } else xp = 5;
    s.weekly.done[mode.stage] = Math.max(o.stars, s.weekly.done[mode.stage] ?? 0);
    if (!s.weekly.claimed && Object.keys(s.weekly.done).length >= 5) {
      s.weekly.claimed = true;
      s.weeklyCompleted++;
      bonuses.push({ label: 'Weekly challenge complete', coins: WEEKLY_BONUS });
    }
  }

  s.solved++;
  if (o.mistakes === 0 && o.hints === 0) s.perfect++;
  if (!s.fastestMs || o.ms < s.fastestMs) s.fastestMs = Math.round(o.ms);
  touchStreak(s, today);
  s.coins += coins + bonuses.reduce((sum, b) => sum + b.coins, 0);
  s.xp += xp;
  s.inProgress = null;
  s.winsSinceAd++;

  const after = playerLevel(s.xp).level;
  let playerLevelUp: number | undefined;
  if (after > before) {
    playerLevelUp = after;
    const bonus = 50 * (after - before);
    bonuses.push({ label: `Player level ${after}`, coins: bonus });
    s.coins += bonus;
  }
  return { coins: coins + bonuses.reduce((sum, b) => sum + b.coins, 0), xp, bonuses, achievements: claimAchievements(s, today), playerLevelUp };
}

export function recordFailure(s: SaveData): void {
  s.form = [...s.form, -1].slice(-5);
}

/**
 * -1 after two recent failures, +1 after five flawless wins, otherwise 0.
 * Levels 1-10 and mechanic tutorials are never adapted.
 */
export function chooseAdapt(s: SaveData, level: number): -1 | 0 | 1 {
  if (level <= 10) return 0;
  const recent = s.form.slice(-3);
  if (recent.filter((f) => f === -1).length >= 2) return -1;
  if (s.form.length >= 5 && s.form.every((f) => f === 1)) return 1;
  return 0;
}

export function loginRewardAvailable(s: SaveData, today = dayKey()): { day: number; coins: number } | null {
  if (s.login.last === today) return null;
  // A clock moved backwards earns nothing.
  if (s.login.last && daysBetween(s.login.last, today) < 0) return null;
  const consecutive = s.login.last && daysBetween(s.login.last, today) === 1;
  const day = consecutive ? (s.login.day % 7) + 1 : 1;
  return { day, coins: LOGIN_REWARDS[day - 1] };
}

export function claimLoginReward(s: SaveData, today = dayKey()): number {
  const reward = loginRewardAvailable(s, today);
  if (!reward) return 0;
  s.login = { last: today, day: reward.day };
  s.coins += reward.coins;
  return reward.coins;
}

export function weeklyProgress(s: SaveData, week = weekKey()) {
  return s.weekly.week === week ? s.weekly : { week, done: {} as Record<number, number>, claimed: false };
}

export function isUnlocked(s: SaveData, item: Item): boolean {
  return s.owned.includes(item.id) || (item.unlockLevel !== undefined && s.level > item.unlockLevel);
}

/** Buys (or claims a level unlock) and equips. Returns false if not affordable. */
export function acquire(s: SaveData, id: string): boolean {
  const item = ITEMS.find((i) => i.id === id);
  if (!item) return false;
  if (!isUnlocked(s, item)) {
    if (s.coins < item.price) return false;
    s.coins -= item.price;
  }
  if (!s.owned.includes(item.id)) s.owned.push(item.id);
  s.equipped[item.kind] = item.key;
  return true;
}

export function spend(s: SaveData, amount: number): boolean {
  if (s.coins < amount) return false;
  s.coins -= amount;
  return true;
}
