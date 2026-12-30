// Cosmetic unlockables. Nothing here affects how a puzzle plays.

export interface Theme {
  bg: string; bg2: string; surface: string; surface2: string; text: string; muted: string;
  accent: string; accent2: string; board: string; arrow: string[]; light?: boolean;
}

export interface Item {
  id: string;
  kind: 'theme' | 'arrow' | 'board';
  key: string;
  name: string;
  /** Coin price. */
  price: number;
  /** Free once this campaign level is reached. */
  unlockLevel?: number;
}

export const THEMES: Record<string, Theme> = {
  paper: {
    bg: '#ffffff', bg2: '#ffffff', surface: '#eef4f9', surface2: '#dfe9f3', text: '#141b3c', muted: '#5d6781',
    accent: '#0a7cf0', accent2: '#0a7cf0', board: '#ffffff', light: true,
    arrow: ['#111a44'],
  },
  midnight: {
    bg: '#0d1022', bg2: '#181c3a', surface: '#1e2347', surface2: '#2a3060', text: '#f4f5ff', muted: '#9aa0cc',
    accent: '#7c6cff', accent2: '#22d3ee', board: '#242b58',
    arrow: ['#8b7bff', '#22d3ee', '#f472b6', '#fbbf24', '#34d399', '#fb7185'],
  },
  daylight: {
    bg: '#eef1fb', bg2: '#ffffff', surface: '#ffffff', surface2: '#e4e8f8', text: '#1c2142', muted: '#5c648c',
    accent: '#5b4be0', accent2: '#0891b2', board: '#f8f9ff', light: true,
    arrow: ['#4f46e5', '#0e7490', '#be185d', '#b45309', '#047857', '#be123c'],
  },
  ocean: {
    bg: '#04202c', bg2: '#073b4c', surface: '#0b465a', surface2: '#10596f', text: '#eafcff', muted: '#90c2cf',
    accent: '#0fb5ba', accent2: '#7dd3fc', board: '#0e485c',
    arrow: ['#5eead4', '#7dd3fc', '#fde68a', '#f9a8d4', '#a7f3d0', '#c4b5fd'],
  },
  sunset: {
    bg: '#2a0f2e', bg2: '#4a1c3d', surface: '#56214a', surface2: '#6d2c57', text: '#fff3ee', muted: '#dcaac0',
    accent: '#ff6b6b', accent2: '#ffb454', board: '#4e1e42',
    arrow: ['#ff8a65', '#ffd166', '#ff7eb6', '#b794ff', '#ffa94d', '#fca5a5'],
  },
  forest: {
    bg: '#0c1f17', bg2: '#143526', surface: '#19402e', surface2: '#23543d', text: '#f0fff4', muted: '#9cc7ac',
    accent: '#3fbf6f', accent2: '#c8e66a', board: '#1b4230',
    arrow: ['#86efac', '#d9f99d', '#fcd34d', '#67e8f9', '#f0abfc', '#fdba74'],
  },
  candy: {
    bg: '#fde8f3', bg2: '#fff7fb', surface: '#ffffff', surface2: '#fbdcec', text: '#4a1838', muted: '#94507a',
    accent: '#d9368b', accent2: '#7c3aed', board: '#fff9fc', light: true,
    arrow: ['#db2777', '#7c3aed', '#0284c7', '#c2410c', '#059669', '#9333ea'],
  },
};

export const ITEMS: Item[] = [
  { id: 'theme:paper', kind: 'theme', key: 'paper', name: 'Paper', price: 0 },
  { id: 'theme:midnight', kind: 'theme', key: 'midnight', name: 'Midnight', price: 0 },
  { id: 'theme:daylight', kind: 'theme', key: 'daylight', name: 'Daylight', price: 0, unlockLevel: 1 },
  { id: 'theme:ocean', kind: 'theme', key: 'ocean', name: 'Deep Ocean', price: 600, unlockLevel: 40 },
  { id: 'theme:sunset', kind: 'theme', key: 'sunset', name: 'Sunset', price: 900, unlockLevel: 80 },
  { id: 'theme:forest', kind: 'theme', key: 'forest', name: 'Forest', price: 900, unlockLevel: 150 },
  { id: 'theme:candy', kind: 'theme', key: 'candy', name: 'Candy', price: 1500, unlockLevel: 300 },
  { id: 'arrow:classic', kind: 'arrow', key: 'classic', name: 'Classic', price: 0 },
  { id: 'arrow:chunky', kind: 'arrow', key: 'chunky', name: 'Chunky', price: 300, unlockLevel: 25 },
  { id: 'arrow:neon', kind: 'arrow', key: 'neon', name: 'Neon', price: 700, unlockLevel: 100 },
  { id: 'arrow:stitch', kind: 'arrow', key: 'stitch', name: 'Stitched', price: 700, unlockLevel: 200 },
  { id: 'board:dots', kind: 'board', key: 'dots', name: 'Dots', price: 0 },
  { id: 'board:grid', kind: 'board', key: 'grid', name: 'Blueprint', price: 200, unlockLevel: 20 },
  { id: 'board:tiles', kind: 'board', key: 'tiles', name: 'Tiles', price: 400, unlockLevel: 60 },
  { id: 'board:clean', kind: 'board', key: 'clean', name: 'Clean', price: 400, unlockLevel: 120 },
];
