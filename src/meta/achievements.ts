import type { SaveData } from './save.ts';

export interface Achievement {
  id: string;
  icon: string;
  name: string;
  description: string;
  goal: number;
  reward: number;
  value: (s: SaveData) => number;
}

const make = (id: string, icon: string, name: string, description: string, goal: number, reward: number, value: Achievement['value']): Achievement =>
  ({ id, icon, name, description, goal, reward, value });

export const ACHIEVEMENTS: Achievement[] = [
  make('first', '🚀', 'First Escape', 'Solve your first puzzle', 1, 25, (s) => s.solved),
  make('solved25', '🧩', 'Puzzler', 'Solve 25 puzzles', 25, 100, (s) => s.solved),
  make('solved100', '🧠', 'Brain Athlete', 'Solve 100 puzzles', 100, 300, (s) => s.solved),
  make('solved500', '🏛️', 'Grand Solver', 'Solve 500 puzzles', 500, 1000, (s) => s.solved),
  make('level10', '🌱', 'Warmed Up', 'Finish level 10', 10, 50, (s) => s.level - 1),
  make('level50', '🌿', 'Pathfinder', 'Finish level 50', 50, 200, (s) => s.level - 1),
  make('level100', '🌳', 'Centurion', 'Finish level 100', 100, 400, (s) => s.level - 1),
  make('level500', '🏔️', 'Summit', 'Finish level 500', 500, 1500, (s) => s.level - 1),
  make('level1000', '🌌', 'Beyond', 'Finish level 1000', 1000, 3000, (s) => s.level - 1),
  make('perfect10', '✨', 'Clean Hands', '10 flawless three-star solves', 10, 100, (s) => s.perfect),
  make('perfect100', '💎', 'Flawless Mind', '100 flawless three-star solves', 100, 600, (s) => s.perfect),
  make('stars300', '⭐', 'Star Collector', 'Earn 300 campaign stars', 300, 400, (s) => s.stars),
  make('streak3', '🔥', 'On a Roll', 'Play 3 days in a row', 3, 75, (s) => s.streak.best),
  make('streak7', '☄️', 'Week Strong', 'Play 7 days in a row', 7, 200, (s) => s.streak.best),
  make('streak30', '👑', 'Unstoppable', 'Play 30 days in a row', 30, 1000, (s) => s.streak.best),
  make('daily1', '📅', 'Daily Debut', 'Complete a daily challenge', 1, 50, (s) => Object.keys(s.daily).length),
  make('daily20', '🗓️', 'Regular', 'Complete 20 daily challenges', 20, 500, (s) => Object.keys(s.daily).length),
  make('weekly1', '🏆', 'Weekender', 'Complete a full weekly challenge', 1, 250, (s) => s.weeklyCompleted),
  make('fast', '⚡', 'Lightning', 'Solve a puzzle in under 10 seconds', 1, 75, (s) => (s.fastestMs > 0 && s.fastestMs < 10_000 ? 1 : 0)),
  make('collector', '🎨', 'Collector', 'Own 8 cosmetic items', 8, 300, (s) => s.owned.length),
];
