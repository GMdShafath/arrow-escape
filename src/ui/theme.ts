import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { THEMES } from '../meta/catalog.ts';
import { save } from '../storage/store.ts';
import type { ViewStyle } from '../game/board-view.ts';

export function viewStyle(): ViewStyle {
  const s = save();
  return {
    theme: THEMES[s.equipped.theme] ?? THEMES.paper,
    arrow: s.equipped.arrow,
    board: s.equipped.board,
    reducedMotion: s.settings.reducedMotion,
    highContrast: s.settings.highContrast,
  };
}

export function applyTheme(): void {
  const { theme } = viewStyle();
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme)) {
    if (typeof value === 'string') root.style.setProperty(`--${key}`, value);
  }
  const { settings } = save();
  root.classList.toggle('light', !!theme.light);
  root.classList.toggle('contrast', settings.highContrast);
  root.classList.toggle('large-text', settings.largeText);
  root.classList.toggle('calm', settings.reducedMotion);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme.bg);
  if (Capacitor.isNativePlatform()) {
    // "Light" style means dark icons for a light background, and vice versa.
    SystemBars.setStyle({ style: theme.light ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {});
  }
}
