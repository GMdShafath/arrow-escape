import { ITEMS, THEMES, type Item } from '../../meta/catalog.ts';
import { acquire, claimAchievements, isUnlocked } from '../../meta/progression.ts';
import { save, persist } from '../../storage/store.ts';
import { play } from '../../audio/audio.ts';
import { adsAvailable, showRewarded } from '../../platform/ads.ts';
import { actions, icon, toast } from '../dom.ts';
import { back, type Screen } from '../router.ts';
import { page } from '../common.ts';
import { applyTheme } from '../theme.ts';

const AD_COINS = 40;

export function shopScreen(): Screen {
  const { root, body } = page('Themes & Styles', '');

  function preview(item: Item): string {
    if (item.kind === 'theme') {
      const t = THEMES[item.key];
      return `<span class="swatch" style="background:${t.bg}">${t.arrow.slice(0, 3).map((c) => `<i style="background:${c}"></i>`).join('')}</span>`;
    }
    const emoji = { classic: '➜', chunky: '⮕', neon: '✦', stitch: '┅', dots: '⠿', grid: '▦', tiles: '▚', clean: '▢' }[item.key];
    return `<span class="swatch glyph">${emoji}</span>`;
  }

  function render(): void {
    const s = save();
    const section = (kind: Item['kind'], title: string) => `<h2>${title}</h2><div class="shop">${ITEMS.filter((i) => i.kind === kind).map((item) => {
      const equipped = s.equipped[kind] === item.key;
      const unlocked = isUnlocked(s, item);
      return `<button class="item ${equipped ? 'on' : ''}" data-act="pick" data-id="${item.id}">
        ${preview(item)}<b>${item.name}</b>
        <small>${equipped ? 'In use' : unlocked ? 'Use' : `${icon('coin')} ${item.price}${item.unlockLevel ? ` or level ${item.unlockLevel}` : ''}`}</small></button>`;
    }).join('')}</div>`;
    body.innerHTML = `${section('theme', 'Themes')}${section('arrow', 'Arrow designs')}${section('board', 'Board backgrounds')}
      ${adsAvailable ? `<button class="btn" data-act="free">Watch an ad for ${AD_COINS} coins</button>` : ''}
      <p class="muted center">Cosmetics only: they never make puzzles easier.</p>`;
    document.querySelectorAll('[data-coins]').forEach((n) => (n.textContent = String(s.coins)));
  }

  actions(root, {
    back: () => back(),
    pick: (t) => {
      const before = save().coins;
      if (!acquire(save(), t.dataset.id!)) return toast('Not enough coins yet');
      if (save().coins < before) play('coin');
      claimAchievements(save());
      persist();
      applyTheme();
      render();
    },
    free: () => void showRewarded().then((ok) => {
      if (!ok) return toast('No ad available right now');
      save().coins += AD_COINS;
      persist();
      play('coin');
      render();
    }),
  });
  render();
  return { root };
}
