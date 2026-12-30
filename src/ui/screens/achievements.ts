import { ACHIEVEMENTS } from '../../meta/achievements.ts';
import { claimAchievements } from '../../meta/progression.ts';
import { save, persist } from '../../storage/store.ts';
import { actions, icon } from '../dom.ts';
import { back, type Screen } from '../router.ts';
import { page } from '../common.ts';

export function achievementsScreen(): Screen {
  const s = save();
  if (claimAchievements(s).length) persist();
  const unlocked = ACHIEVEMENTS.filter((a) => s.achievements[a.id]).length;
  const list = ACHIEVEMENTS.map((a) => {
    const value = Math.min(a.goal, a.value(s));
    const done = !!s.achievements[a.id];
    return `<li class="${done ? 'done' : ''}"><span class="badge">${a.icon}</span>
      <div><b>${a.name}</b><small>${a.description}</small>
      <span class="progress"><i style="width:${done ? 100 : (value / a.goal) * 100}%"></i></span></div>
      <em>${done ? '✓' : `${icon('coin')}${a.reward}`}</em></li>`;
  }).join('');
  const { root } = page('Achievements', `<p class="muted center">${unlocked} of ${ACHIEVEMENTS.length} unlocked</p><ul class="achievements">${list}</ul>`);
  actions(root, { back: () => back() });
  return { root };
}
