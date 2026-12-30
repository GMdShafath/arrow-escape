import { save, persist, resetSave } from '../../storage/store.ts';
import { applyAudioSettings } from '../../audio/audio.ts';
import { deleteAccount, onlineConfigured } from '../../net/api.ts';
import type { Settings } from '../../meta/save.ts';
import { actions, modal, toast } from '../dom.ts';
import { back, go, home, type Screen } from '../router.ts';
import { page } from '../common.ts';
import { applyTheme } from '../theme.ts';
import { legalScreen } from './legal.ts';

type Toggle = 'music' | 'sfx' | 'haptics' | 'reducedMotion' | 'highContrast' | 'largeText';

const LABELS: Record<Toggle, string> = {
  music: 'Music', sfx: 'Sound effects', haptics: 'Vibration',
  reducedMotion: 'Reduce motion', highContrast: 'High-contrast arrows', largeText: 'Larger text',
};

export function settingsToggles(keys: Toggle[]): string {
  return keys.map((k) => `<button class="switch" role="switch" aria-checked="${save().settings[k]}" data-act="toggle" data-k="${k}">
    <span>${LABELS[k]}</span><i></i></button>`).join('');
}

export function toggleActions() {
  return {
    toggle: (t: HTMLElement) => {
      const key = t.dataset.k as Toggle;
      const value = !save().settings[key];
      save().settings[key] = value;
      t.setAttribute('aria-checked', String(value));
      persist();
      applyTheme();
      applyAudioSettings();
    },
  };
}

export function settingsScreen(): Screen {
  const volume = (k: 'musicVolume' | 'sfxVolume', label: string) =>
    `<label class="slider"><span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${save().settings[k]}" data-volume="${k}"></label>`;
  const { root } = page('Settings', `
    <div class="card"><h2>Sound</h2>${settingsToggles(['music'])}${volume('musicVolume', 'Music volume')}
      ${settingsToggles(['sfx'])}${volume('sfxVolume', 'Effects volume')}${settingsToggles(['haptics'])}</div>
    <div class="card"><h2>Accessibility</h2>${settingsToggles(['reducedMotion', 'highContrast', 'largeText'])}
      <p class="muted">Pinch with two fingers to zoom into large boards.</p></div>
    <div class="card"><h2>About</h2>
      <button class="btn" data-act="help">How to play</button>
      <button class="btn" data-act="privacy">Privacy policy</button>
      <button class="btn" data-act="terms">Terms of use</button>
      ${onlineConfigured && save().account ? '<button class="btn danger" data-act="forget">Delete online profile</button>' : ''}
      <button class="btn danger" data-act="reset">Reset all progress</button>
      <p class="muted center">ArrowX – Brain Escape · v${__APP_VERSION__}</p></div>`);

  root.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const key = input.dataset.volume as keyof Settings | undefined;
    if (!key) return;
    (save().settings[key] as number) = Number(input.value);
    persist();
    applyAudioSettings();
  });

  const confirm = (title: string, text: string, yes: () => void) => {
    const m = modal(`<h2>${title}</h2><p>${text}</p><button class="btn danger" data-act="yes">Yes, do it</button><button class="btn" data-act="no">Cancel</button>`,
      { yes: () => { m.close(); yes(); }, no: () => m.close() }, () => {});
  };

  actions(root, {
    back: () => back(),
    ...toggleActions(),
    help: () => go(() => legalScreen('help')),
    privacy: () => go(() => legalScreen('privacy')),
    terms: () => go(() => legalScreen('terms')),
    forget: () => confirm('Delete online profile?', 'Your name and scores are removed from the leaderboards.', () => {
      deleteAccount().then(() => { toast('Online profile deleted'); back(); }, (e: Error) => toast(e.message));
    }),
    reset: () => confirm('Reset all progress?', 'Levels, coins and unlocks on this device will be erased. This cannot be undone.', () => {
      void resetSave().then(() => { applyTheme(); applyAudioSettings(); home(); });
    }),
  });
  return { root };
}
