// A tiny screen stack. Screens are functions that build a fresh element each visit.

import { closeAllModals, dismissTopModal } from './dom.ts';

export interface Screen {
  root: HTMLElement;
  /** Return true if the screen handled the back button itself. */
  back?: () => boolean;
  destroy?: () => void;
}

export type ScreenFactory = () => Screen;

let host: HTMLElement;
let current: Screen | null = null;
const stack: ScreenFactory[] = [];

export function initRouter(element: HTMLElement): void {
  host = element;
}

function show(): void {
  closeAllModals();
  current?.destroy?.();
  current = stack[stack.length - 1]();
  host.replaceChildren(current.root);
}

export function go(screen: ScreenFactory): void {
  stack.push(screen);
  show();
}

export function replace(screen: ScreenFactory): void {
  stack[Math.max(0, stack.length - 1)] = screen;
  show();
}

export function home(screen?: ScreenFactory): void {
  stack.length = 1;
  if (screen) stack.push(screen);
  show();
}

export function refresh(): void {
  show();
}

/** Returns false when already at the root, so Android can leave the app. */
export function back(): boolean {
  if (dismissTopModal()) return true;
  if (current?.back?.()) return true;
  if (stack.length <= 1) return false;
  stack.pop();
  show();
  return true;
}
