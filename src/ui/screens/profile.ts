import { currentStreak, playerLevel } from '../../meta/progression.ts';
import { save, persist } from '../../storage/store.ts';
import { updateProfile } from '../../net/api.ts';
import { actions, esc, formatTime, toast } from '../dom.ts';
import { back, type Screen } from '../router.ts';
import { AVATARS, page } from '../common.ts';

export function profileScreen(): Screen {
  const s = save();
  const xp = playerLevel(s.xp);
  const stat = (label: string, value: string | number) => `<div><small>${label}</small><b>${value}</b></div>`;
  const { root } = page('Profile', `
    <div class="card center">
      <div class="big" data-face>${AVATARS[s.avatar % AVATARS.length]}</div>
      <div class="avatars">${AVATARS.map((a, i) => `<button class="${i === s.avatar ? 'on' : ''}" data-act="avatar" data-i="${i}" aria-label="Avatar ${i + 1}">${a}</button>`).join('')}</div>
      <div class="row"><input data-name maxlength="16" value="${esc(s.name)}" aria-label="Player name"><button class="btn primary" data-act="rename">Save</button></div>
      <p>Player level <b>${xp.level}</b></p>
      <span class="progress"><i style="width:${(xp.into / xp.needed) * 100}%"></i></span>
      <small class="muted">${xp.into} / ${xp.needed} XP</small>
    </div>
    <div class="card"><h2>Statistics</h2><div class="grid3">
      ${stat('Highest level', s.level - 1)}${stat('Solved', s.solved)}${stat('Stars', s.stars)}
      ${stat('Flawless', s.perfect)}${stat('Fastest', s.fastestMs ? formatTime(s.fastestMs) : '–')}${stat('Streak', currentStreak(s))}
      ${stat('Best streak', s.streak.best)}${stat('Daily done', Object.keys(s.daily).length)}${stat('Weeklies', s.weeklyCompleted)}
    </div></div>`);

  const sync = () => updateProfile().catch(() => toast('Saved here; the server will update later'));
  actions(root, {
    back: () => back(),
    avatar: (t) => {
      s.avatar = Number(t.dataset.i);
      persist();
      root.querySelector('[data-face]')!.textContent = AVATARS[s.avatar];
      root.querySelectorAll('.avatars button').forEach((b) => b.classList.toggle('on', b === t));
      void sync();
    },
    rename: () => {
      const input = root.querySelector<HTMLInputElement>('[data-name]')!;
      const name = input.value.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16);
      if (name.length < 2) return toast('Use at least 2 letters or numbers');
      s.name = input.value = name;
      persist();
      toast('Name saved');
      void sync();
    },
  });
  return { root };
}
