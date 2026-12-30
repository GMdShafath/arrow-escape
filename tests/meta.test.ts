import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSave, parseSave } from '../src/meta/save.ts';
import { acquire, chooseAdapt, claimLoginReward, completePuzzle, currentStreak, loginRewardAvailable, playerLevel, recordFailure, spend } from '../src/meta/progression.ts';
import { dayKey, weekKey } from '../src/meta/dates.ts';

const outcome = { stars: 3, ms: 8000, moves: 6, mistakes: 0, hints: 0, score: 40 };

test('save data survives a round trip and repairs missing fields', () => {
  const s = newSave();
  completePuzzle(s, { type: 'campaign', level: 1 }, outcome);
  assert.deepEqual(parseSave(JSON.stringify(s)), s);
  const old = JSON.parse(JSON.stringify(s));
  delete old.settings.haptics;
  delete old.pending;
  assert.equal(parseSave(JSON.stringify(old))!.settings.haptics, true);
  assert.deepEqual(parseSave(JSON.stringify(old))!.pending, []);
  assert.equal(parseSave('{broken'), null);
  assert.equal(parseSave(null), null);
});

test('campaign rewards pay once and track stars and unlocks', () => {
  const s = newSave();
  const first = completePuzzle(s, { type: 'campaign', level: 1 }, { ...outcome, stars: 2, mistakes: 1 });
  assert.equal(s.level, 2);
  assert.equal(s.stars, 2);
  assert.ok(first.coins > 0);
  assert.ok(first.achievements.some((a) => a.id === 'first'));
  const again = completePuzzle(s, { type: 'campaign', level: 1 }, outcome);
  assert.equal(s.stars, 3);
  assert.equal(s.level, 2);
  assert.ok(again.coins < first.coins);
  assert.equal(completePuzzle(s, { type: 'campaign', level: 1 }, outcome).coins, 0);
});

test('daily and weekly challenges reward once', () => {
  const s = newSave();
  const date = '2026-12-23';
  assert.ok(completePuzzle(s, { type: 'daily', date }, outcome).coins >= 100);
  const coins = s.coins;
  completePuzzle(s, { type: 'daily', date }, outcome);
  assert.equal(s.coins, coins);
  for (let stage = 0; stage < 5; stage++) completePuzzle(s, { type: 'weekly', week: '2026-W52', stage }, outcome);
  assert.equal(s.weeklyCompleted, 1);
});

test('login rewards and streaks follow calendar days', () => {
  const s = newSave();
  assert.equal(claimLoginReward(s, '2026-12-01'), 30);
  assert.equal(claimLoginReward(s, '2026-12-01'), 0);
  assert.equal(claimLoginReward(s, '2026-12-02'), 40);
  assert.equal(loginRewardAvailable(s, '2026-11-30'), null);
  assert.equal(claimLoginReward(s, '2026-12-09'), 30);
  completePuzzle(s, { type: 'campaign', level: 1 }, outcome, new Date(2026, 11, 30, 12));
  completePuzzle(s, { type: 'campaign', level: 2 }, outcome, new Date(2026, 11, 31, 12));
  completePuzzle(s, { type: 'campaign', level: 3 }, outcome, new Date(2027, 0, 1, 12));
  assert.equal(s.streak.count, 3);
  assert.equal(currentStreak(s, '2027-01-02'), 3);
  assert.equal(currentStreak(s, '2027-01-04'), 0);
  assert.equal(weekKey(new Date(2027, 0, 1)), '2026-W53');
  assert.equal(dayKey(new Date(2027, 0, 1)), '2027-01-01');
});

test('adaptive difficulty, shop and player level', () => {
  const s = newSave();
  recordFailure(s);
  recordFailure(s);
  assert.equal(chooseAdapt(s, 40), -1);
  assert.equal(chooseAdapt(s, 5), 0);
  s.form = [1, 1, 1, 1, 1];
  assert.equal(chooseAdapt(s, 40), 1);
  assert.equal(acquire(s, 'theme:ocean'), false);
  s.coins = 700;
  assert.equal(acquire(s, 'theme:ocean'), true);
  assert.equal(s.coins, 100);
  assert.equal(acquire(s, 'theme:ocean'), true);
  assert.equal(s.coins, 100);
  assert.equal(spend(s, 500), false);
  assert.deepEqual(playerLevel(0), { level: 1, into: 0, needed: 100 });
  assert.equal(playerLevel(100).level, 2);
  assert.equal(playerLevel(299).level, 2);
  assert.equal(playerLevel(300).level, 3);
});
