import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import './ui/styles.css';
import { loadSave, persist, save } from './storage/store.ts';
import { flush } from './net/api.ts';
import { suspendAudio, unlockAudio } from './audio/audio.ts';
import { back, go, initRouter } from './ui/router.ts';
import { applyTheme } from './ui/theme.ts';
import { toast } from './ui/dom.ts';
import { homeScreen, welcome } from './ui/screens/home.ts';

async function start(): Promise<void> {
  const host = document.getElementById('app')!;
  await loadSave();
  applyTheme();
  initRouter(host);
  go(homeScreen);
  if (!save().onboarded) welcome();

  window.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('visibilitychange', () => {
    suspendAudio(document.hidden);
    if (document.hidden) persist();
    else void flush();
  });
  window.addEventListener('online', () => void flush());
  window.addEventListener('offline', () => toast('Offline: your progress is still saved'));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') back(); });
  if (Capacitor.isNativePlatform()) {
    await App.addListener('backButton', () => { if (!back()) void App.minimizeApp(); });
  }
  void flush();
}

window.addEventListener('error', (e) => console.error('Uncaught', e.error));
window.addEventListener('unhandledrejection', (e) => console.error('Unhandled rejection', e.reason));

start().catch((error) => {
  console.error(error);
  document.getElementById('app')!.innerHTML =
    '<div class="screen fatal"><h1>Something went wrong</h1><p>Please restart the game. Your saved progress is safe.</p><button class="btn primary" onclick="location.reload()">Restart</button></div>';
});
