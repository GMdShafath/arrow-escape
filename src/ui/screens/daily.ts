import { category, dailySpec, WEEKLY_STAGES } from '../../engine/difficulty.ts';
import { currentStreak, weeklyProgress, DAILY_COINS, WEEKLY_BONUS } from '../../meta/progression.ts';
import { dayKey, weekKey } from '../../meta/dates.ts';
import { save } from '../../storage/store.ts';
import { actions, formatTime, icon, toast } from '../dom.ts';
import { back, go, type Screen } from '../router.ts';
import { page } from '../common.ts';
import { gameScreen } from './game.ts';

export function dailyScreen(): Screen {
  const s = save();
  const today = dayKey();
  const week = weekKey();
  const spec = dailySpec(today);
  const done = s.daily[today];
  const weekly = weeklyProgress(s, week);

  const recent = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const solved = !!s.daily[dayKey(d)];
    return `<div class="day ${solved ? 'done' : ''} ${i === 6 ? 'today' : ''}"><small>${'SMTWTFS'[d.getDay()]}</small><b>${solved ? '✓' : d.getDate()}</b></div>`;
  }).join('');

  const stages = Array.from({ length: WEEKLY_STAGES }, (_, i) => {
    const stars = weekly.done[i];
    const open = i === 0 || weekly.done[i - 1] !== undefined;
    return `<button class="level ${open ? '' : 'locked'}" data-act="stage" data-n="${i}"><b>${i + 1}</b>
      <span>${stars ? [1, 2, 3].map((k) => icon('star', k <= stars ? 'gold' : 'empty')).join('') : open ? '' : icon('lock')}</span></button>`;
  }).join('');

  const { root } = page('Challenges', `
    <div class="card">
      <h2>Today's puzzle</h2>
      <p class="muted">${today} · <span style="color:${category(spec.number).color}">${category(spec.number).name}</span> · ${spec.shape[0].toUpperCase() + spec.shape.slice(1)}</p>
      ${done ? `<p>Solved in <b>${formatTime(done.ms)}</b> with ${done.stars} ★. Come back tomorrow!</p>` : `<p>Reward: ${DAILY_COINS}+ coins</p>`}
      <button class="btn primary" data-act="daily">${done ? 'Play again' : 'Play'}</button>
      <div class="days">${recent}</div>
      <p class="muted">🔥 ${currentStreak(s)} day streak (best ${s.streak.best})</p>
    </div>
    <div class="card">
      <h2>Weekly challenge</h2>
      <p class="muted">${week} · Clear all ${WEEKLY_STAGES} for a ${WEEKLY_BONUS} coin bonus${weekly.claimed ? ' ✓ claimed' : ''}</p>
      <div class="levels five">${stages}</div>
    </div>`);

  actions(root, {
    back: () => back(),
    daily: () => go(() => gameScreen({ type: 'daily', date: dayKey() })),
    stage: (t) => {
      const stage = Number(t.dataset.n);
      if (t.classList.contains('locked')) return toast('Finish the previous stage first');
      go(() => gameScreen({ type: 'weekly', week, stage }));
    },
  });
  return { root };
}
