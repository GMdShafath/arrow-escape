import { category } from '../../engine/difficulty.ts';
import { claimAchievements, claimLoginReward, currentStreak, loginRewardAvailable, playerLevel, LOGIN_REWARDS } from '../../meta/progression.ts';
import { dayKey } from '../../meta/dates.ts';
import { save, persist } from '../../storage/store.ts';
import { play } from '../../audio/audio.ts';
import { actions, el, esc, icon, modal, toast } from '../dom.ts';
import { go, refresh, type Screen } from '../router.ts';
import { AVATARS, coinPill, starPill } from '../common.ts';
import { gameScreen, resumableMode } from './game.ts';
import { levelsScreen } from './levels.ts';
import { dailyScreen } from './daily.ts';
import { leaderboardScreen } from './leaderboard.ts';
import { achievementsScreen } from './achievements.ts';
import { shopScreen } from './shop.ts';
import { settingsScreen } from './settings.ts';
import { profileScreen } from './profile.ts';
import { LOGO } from '../logo.ts';

function loginPopup(): void {
  const reward = loginRewardAvailable(save());
  if (!reward) return;
  const days = LOGIN_REWARDS.map((coins, i) =>
    `<div class="day ${i + 1 < reward.day ? 'done' : ''} ${i + 1 === reward.day ? 'today' : ''}"><small>Day ${i + 1}</small>${icon('coin')}<b>${coins}</b></div>`).join('');
  const claim = () => {
    claimLoginReward(save());
    claimAchievements(save());
    persist();
    play('coin');
    m.close();
    refresh();
    toast(`+${reward.coins} coins`);
  };
  const m = modal(`<h2>Daily reward</h2><p class="muted">Come back every day for bigger prizes.</p>
    <div class="days">${days}</div>
    <button class="btn primary" data-act="claim">Claim ${reward.coins} coins</button>`, { claim }, () => {});
}

export function homeScreen(): Screen {
  const s = save();
  const xp = playerLevel(s.xp);
  const resume = resumableMode();
  const resumeLabel = !resume ? `Level ${s.level}` : resume.type === 'campaign' ? `Level ${resume.level}` : resume.type === 'daily' ? 'Daily puzzle' : 'Weekly puzzle';
  const dailyDone = !!s.daily[dayKey()];
  const tile = (act: string, name: Parameters<typeof icon>[0], label: string, badge = '') =>
    `<button class="tile" data-act="${act}">${icon(name)}<span>${label}</span>${badge ? `<em>${badge}</em>` : ''}</button>`;

  const root = el(`
    <section class="screen home">
      <header class="bar">
        <button class="profile" data-act="profile" aria-label="Player profile">
          <span class="avatar">${AVATARS[s.avatar % AVATARS.length]}</span>
          <span class="who"><b>${esc(s.name)}</b><small>Lv ${xp.level}</small>
            <span class="progress"><i style="width:${(xp.into / xp.needed) * 100}%"></i></span></span>
        </button>
        ${starPill()} ${coinPill()}
      </header>
      <div class="scroll">
        <div class="hero">${LOGO}<h1>Arrow<span>X</span></h1><p>Brain Escape</p></div>
        <div class="streak">🔥 ${currentStreak(s)} day streak · <span style="color:${category(s.level).color}">${category(s.level).name}</span></div>
        <button class="btn primary huge" data-act="continue">${icon('play')}<span>Continue Playing<small>${resumeLabel}</small></span></button>
        <button class="btn huge secondary" data-act="play">Play Game</button>
        <nav class="tiles">
          ${tile('levels', 'grid', 'Level Selection')}
          ${tile('daily', 'calendar', 'Daily Challenge', dailyDone ? '' : '!')}
          ${tile('leaderboard', 'trophy', 'Leaderboard')}
          ${tile('achievements', 'medal', 'Achievements')}
          ${tile('shop', 'shop', 'Themes')}
          ${tile('settings', 'gear', 'Settings')}
        </nav>
      </div>
    </section>`);

  const campaign = () => go(() => gameScreen({ type: 'campaign', level: save().level }));
  actions(root, {
    continue: () => (resume ? go(() => gameScreen(resume)) : campaign()),
    play: () => {
      const m = modal(`<h2>Play</h2>
        <button class="btn primary" data-act="campaign">Campaign · Level ${s.level}</button>
        <button class="btn" data-act="daily">Daily &amp; Weekly challenges</button>
        <button class="btn" data-act="levels">Choose a level</button>
        <button class="btn" data-act="cancel">Cancel</button>`, {
        campaign: () => { m.close(); campaign(); },
        daily: () => { m.close(); go(dailyScreen); },
        levels: () => { m.close(); go(levelsScreen); },
        cancel: () => m.close(),
      }, () => {});
    },
    levels: () => go(levelsScreen),
    daily: () => go(dailyScreen),
    leaderboard: () => go(leaderboardScreen),
    achievements: () => go(achievementsScreen),
    shop: () => go(shopScreen),
    settings: () => go(settingsScreen),
    profile: () => go(profileScreen),
  });

  if (s.onboarded) setTimeout(() => { if (root.isConnected && !document.querySelector('.overlay')) loginPopup(); }, 300);
  return { root };
}

/** First launch: a short welcome that leads straight into level 1. */
export function welcome(): void {
  const start = () => {
    m.close();
    save().onboarded = true;
    persist();
    go(() => gameScreen({ type: 'campaign', level: 1 }));
  };
  const m = modal(`${LOGO}<h2>Welcome to ArrowX</h2><p>Untangle the arrows and help every one of them escape. Endless puzzles, all solvable.</p>
    <button class="btn primary" data-act="start">Start playing</button>`, { start }, () => { save().onboarded = true; persist(); });
}
