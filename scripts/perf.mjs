// Frame rate of the hardest boards on a throttled CPU: node scripts/perf.mjs (after npm run e2e builds).
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const outDir = 'test-output/dist';
await build({ mode: 'e2e', logLevel: 'error', build: { outDir, emptyOutDir: true } });
const site = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 4318 } });
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? 'msedge' });
const context = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await context.addInitScript(() => {
  if (localStorage.getItem('arrowx.save')) return;
  localStorage.setItem('arrowx.save', JSON.stringify({ version: 1, level: 2000, onboarded: true, login: { last: '2999-01-01', day: 1 },
    seenTutorials: ['basics', 'locked', 'frozen', 'limited', 'hidden', 'chain', 'gate', 'spinner', 'timed', 'obstacle', 'rotating', 'layers'] }));
});
const page = await context.newPage();
await page.goto(site.resolvedUrls.local[0]);
await page.locator('[data-act="continue"]').click();
await page.waitForFunction(() => window.__game);
await page.waitForTimeout(1500);
const cdp = await context.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

for (const mode of ['idle', 'hint']) {
  const result = await page.evaluate((mode) => new Promise((done) => {
    const { view, level, session } = window.__game;
    if (mode === 'hint') view.setHint(level.arrows.find((a) => !session.state.removed[a.id]).id);
    let frames = 0;
    const start = performance.now();
    const tick = () => {
      frames++;
      if (performance.now() - start < 3000) requestAnimationFrame(tick);
      else done({ fps: Math.round(frames / 3), level: level.mechanics.join(), size: `${level.width}x${level.height}` });
    };
    tick();
  }), mode);
  console.log(mode, JSON.stringify(result));
}
await browser.close();
site.httpServer.close();
