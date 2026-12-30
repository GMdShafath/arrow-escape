import { save } from '../storage/store.ts';
import { el, icon, esc } from './dom.ts';

export const AVATARS = ['🦊', '🐼', '🐙', '🦉', '🐯', '🐸', '🦄', '🐨', '🐵', '🐧', '🦁', '🐺'];

export const coinPill = (): string => `<div class="pill" aria-label="Coins">${icon('coin')}<b data-coins>${save().coins}</b></div>`;
export const starPill = (): string => `<div class="pill" aria-label="Stars">${icon('star', 'gold')}<b>${save().stars}</b></div>`;

/** A standard page with a back button, title and scrolling body. */
export function page(title: string, body: string, className = ''): { root: HTMLElement; body: HTMLElement } {
  const root = el(`
    <section class="screen ${className}">
      <header class="bar">
        <button class="btn-icon" data-act="back" aria-label="Back">${icon('back')}</button>
        <h1>${esc(title)}</h1>
        ${coinPill()}
      </header>
      <div class="scroll">${body}</div>
    </section>`);
  return { root, body: root.querySelector<HTMLElement>('.scroll')! };
}
