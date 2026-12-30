import { play, unlockAudio } from '../audio/audio.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Every piece of user- or server-supplied text must pass through this before innerHTML. */
export const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const ICON_PATHS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  pointer: '<path d="M20 4l-6 16-2.5-7.5L4 10z" fill="currentColor"/>',
  hash: '<path d="M9 4L7 20M17 4l-2 16M5 9h15M4 15h15"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
  undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10"/>',
  hint: '<path d="M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7c.7.6 1 1.3 1 2.3h6c0-1 .3-1.7 1-2.3A7 7 0 0012 2z"/>',
  restart: '<path d="M4 12a8 8 0 108-8 8.5 8.5 0 00-6 2.5L4 9M4 3v6h6"/>',
  grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  calendar: '<path d="M4 6h16v15H4zM4 10h16M8 3v5M16 3v5"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 01-10 0zM7 6H3a4 4 0 004 5M17 6h4a4 4 0 01-4 5M12 14v4M8 21h8M9 18h6"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8.5 10L5 2h5l2 5 2-5h5l-3.5 8"/>',
  shop: '<path d="M5 8h14l1 13H4zM9 8V6a3 3 0 016 0v2"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 9c0 6-8 11-8 11z" fill="currentColor"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" fill="currentColor"/>',
  coin: '<circle cx="12" cy="12" r="9" fill="#fbbf24" stroke="#b45309"/><path d="M12 7v10M9.5 9.5h4a1.5 1.5 0 010 3h-3a1.5 1.5 0 000 3h4" stroke="#7c4a03"/>',
  lock: '<path d="M6 11h12v10H6zM8 11V8a4 4 0 018 0v3"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};

export type IconName = keyof typeof ICON_PATHS;

export const icon = (name: IconName, extra = ''): string =>
  `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

export function el(html: string): HTMLElement {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild as HTMLElement;
}

/** Delegated click handling: elements declare data-act="name". */
export function actions(root: HTMLElement, map: Record<string, (target: HTMLElement) => void>): void {
  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!target || !root.contains(target) || (target as HTMLButtonElement).disabled) return;
    const run = map[target.dataset.act!];
    if (!run) return;
    event.stopPropagation();
    unlockAudio();
    play('tap');
    run(target);
  });
}

export function toast(message: string): void {
  document.querySelector('.toast')?.remove();
  const node = el(`<div class="toast" role="status">${esc(message)}</div>`);
  document.body.append(node);
  setTimeout(() => node.remove(), 2600);
}

export interface Modal { root: HTMLElement; close: () => void }

const stack: { modal: Modal; dismiss: () => void }[] = [];

/** `dismiss` runs on the Android back button or a backdrop tap. */
export function modal(html: string, map: Record<string, (target: HTMLElement) => void>, dismiss?: () => void): Modal {
  const root = el(`<div class="overlay"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`);
  const entry = {
    modal: {
      root,
      close: () => {
        const i = stack.indexOf(entry);
        if (i >= 0) stack.splice(i, 1);
        root.remove();
      },
    },
    dismiss: () => {
      entry.modal.close();
      dismiss?.();
    },
  };
  actions(root, map);
  if (dismiss) root.addEventListener('click', (e) => { if (e.target === root) entry.dismiss(); });
  else entry.dismiss = () => { /* a choice is required */ };
  stack.push(entry);
  document.body.append(root);
  return entry.modal;
}

/** Closes the top dialog if there is one. */
export function dismissTopModal(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.dismiss();
  return true;
}

export function closeAllModals(): void {
  for (const entry of [...stack]) entry.modal.close();
}

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
