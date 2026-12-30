// Persistence. Writes go to localStorage immediately (synchronous, survives a swipe-away)
// and are mirrored to native Preferences, which Android will not evict under storage pressure.

import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { newSave, parseSave, type SaveData } from '../meta/save.ts';

const KEY = 'arrowx.save';
let data: SaveData = newSave();

export const save = (): SaveData => data;

export async function loadSave(): Promise<void> {
  const local = read(() => localStorage.getItem(KEY));
  let native: string | null = null;
  if (Capacitor.isNativePlatform()) {
    try {
      native = (await Preferences.get({ key: KEY })).value;
    } catch (error) {
      console.warn('Preferences unavailable', error);
    }
  }
  const candidates = [parseSave(local), parseSave(native)].filter((s): s is SaveData => s !== null);
  // Both copies are normally identical; if not, keep the one with more progress.
  candidates.sort((a, b) => b.solved - a.solved);
  data = candidates[0] ?? newSave();
}

export function persist(): void {
  const json = JSON.stringify(data);
  read(() => localStorage.setItem(KEY, json));
  if (Capacitor.isNativePlatform()) {
    Preferences.set({ key: KEY, value: json }).catch((error) => console.warn('Save mirror failed', error));
  }
}

export async function resetSave(): Promise<void> {
  const account = data.account;
  data = { ...newSave(), account };
  persist();
}

function read<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch (error) {
    console.warn('Local storage unavailable', error);
    return null;
  }
}
