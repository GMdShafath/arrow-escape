import { category, isChallengeLevel } from '../../engine/difficulty.ts';
import { save } from '../../storage/store.ts';
import { actions, icon, toast } from '../dom.ts';
import { back, go, type Screen } from '../router.ts';
import { page } from '../common.ts';
import { gameScreen } from './game.ts';

const PER_PAGE = 25;
let shownPage: number | null = null;
let lastUnlocked = 0;

export function levelsScreen(): Screen {
  const s = save();
  // Jump to the frontier whenever it has moved since the last visit.
  if (lastUnlocked !== s.level) shownPage = null;
  lastUnlocked = s.level;
  let current = shownPage ?? Math.floor((s.level - 1) / PER_PAGE);
  const { root, body } = page('Level Selection', '');

  function render(): void {
    shownPage = current;
    const first = current * PER_PAGE + 1;
    const tier = category(first);
    const cells = Array.from({ length: PER_PAGE }, (_, i) => {
      const n = first + i;
      const record = s.levels[n];
      const open = n <= s.level;
      const stars = record ? [1, 2, 3].map((k) => icon('star', k <= record.stars ? 'gold' : 'empty')).join('') : '';
      return `<button class="level ${open ? '' : 'locked'} ${n === s.level ? 'current' : ''} ${isChallengeLevel(n) ? 'challenge' : ''}"
        data-act="level" data-n="${n}" aria-label="Level ${n}${open ? '' : ', locked'}">
        <b>${n}</b><span>${open ? stars : icon('lock')}</span></button>`;
    }).join('');
    body.innerHTML = `
      <div class="pager">
        <button class="btn-icon" data-act="prev" aria-label="Previous page" ${current === 0 ? 'disabled' : ''}>${icon('back')}</button>
        <div><h2 style="color:${tier.color}">${tier.name}</h2><small>Levels ${first}–${first + PER_PAGE - 1}</small></div>
        <button class="btn-icon" data-act="nextpage" aria-label="Next page">${icon('next')}</button>
      </div>
      <div class="levels">${cells}</div>
      <button class="btn" data-act="latest">Go to my level (${s.level})</button>`;
  }

  actions(root, {
    back: () => back(),
    prev: () => { current = Math.max(0, current - 1); render(); },
    nextpage: () => { current++; render(); },
    latest: () => { current = Math.floor((s.level - 1) / PER_PAGE); render(); },
    level: (t) => {
      const n = Number(t.dataset.n);
      if (n > s.level) return toast(`Finish level ${s.level} first`);
      go(() => gameScreen({ type: 'campaign', level: n }));
    },
  });
  render();
  return { root };
}
