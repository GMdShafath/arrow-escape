// End-to-end test: builds the app, serves it, and plays it in real Chromium at several
// Android screen sizes. Screenshots land in test-output/.
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.ts';
import { dayKey } from '../src/meta/dates.ts';

const OUT = 'test-output';
mkdirSync(OUT, { recursive: true });

const api = createApp(':memory:');
await new Promise((r) => api.listen(0, r));
process.env.VITE_API_URL = `http://127.0.0.1:${api.address().port}`;
const outDir = `${OUT}/dist`;
await build({ mode: 'e2e', logLevel: 'error', build: { outDir, emptyOutDir: true } });
const site = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 4317 } });
const url = site.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? 'msedge' });
const errors = [];

async function open(viewport, options = {}) {
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2, ...options });
  await context.addInitScript(() => {
    const patch = sessionStorage.getItem('e2e.patch');
    if (!patch) return;
    sessionStorage.removeItem('e2e.patch');
    localStorage.setItem('arrowx.save', JSON.stringify({ ...JSON.parse(localStorage.getItem('arrowx.save')), ...JSON.parse(patch) }));
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(url);
  return { context, page };
}

const act = (page, name) => page.locator(`[data-act="${name}"]`).last().click();
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('arrowx.save')));

async function dismissDialogs(page) {
  for (let i = 0; i < 6; i++) {
    const ok = page.locator('.modal [data-act="ok"]');
    if (!(await ok.count())) return;
    await ok.click();
  }
}

async function ready(page) {
  await page.waitForFunction(() => window.__game && !document.querySelector('[data-loading]'));
  await dismissDialogs(page);
}

/** Where to tap for the next legal move, computed from the live session. */
async function nextMove(page) {
  return page.evaluate(() => {
    const { session, level, view, elapsed } = window.__game;
    if (session.status !== 'playing') return null;
    const layer = session.state.layerLeft[0] > 0 ? 0 : 1;
    const { width: w, height: h } = level;
    const clear = (a, dir) => {
      const dx = [0, 1, 0, -1][dir], dy = [-1, 0, 1, 0][dir];
      let x = (a.cells[0] % w) + dx, y = Math.floor(a.cells[0] / w) + dy;
      while (x >= 0 && y >= 0 && x < w && y < h) {
        const c = y * w + x;
        if (session.state.occupancy[a.layer][c]) return false;
        if (level.gates.some((g) => g.cell === c && g.dir !== dir)) return false;
        x += dx; y += dy;
      }
      return true;
    };
    for (const a of level.arrows) {
      if (a.layer !== layer || session.state.removed[a.id]) continue;
      if (a.lockedBy !== undefined && !session.state.removed[a.lockedBy]) continue;
      if (a.frozen !== undefined && session.state.escaped < a.frozen) continue;
      if (a.chain > 1 && !session.state.removed[level.arrows.find((o) => o.chain === a.chain - 1).id]) continue;
      if (clear(a, session.state.dirs[a.id]) || (a.spinner && [0, 1, 2, 3].some((d) => clear(a, d)))) {
        return { id: a.id, ...view.screenPosition(a.id), blocks: level.obstacles.length };
      }
    }
    return null;
  });
}

async function solveOnScreen(page, pauseMs = 0) {
  for (let guard = 0; guard < 600; guard++) {
    await page.waitForFunction(() => window.__game.view.angle === window.__game.view.targetAngle);
    if (pauseMs) await page.waitForTimeout(pauseMs); // human pace, so the server's speed check passes
    const move = await nextMove(page);
    if (!move) break;
    const before = await page.evaluate(() => window.__game.session.movesUsed);
    await page.touchscreen.tap(move.x, move.y);
    const after = await page.evaluate(() => window.__game.session.movesUsed);
    if (after !== before + 1) {
      await page.screenshot({ path: `${OUT}/failed-tap.png` });
      const info = await page.evaluate(({ x, y }) => ({
        level: window.__game.level.number, mech: window.__game.level.mechanics, shape: window.__game.level.shape,
        size: [window.__game.level.width, window.__game.level.height], angle: window.__game.view.angle,
        top: document.elementFromPoint(x, y)?.outerHTML.slice(0, 120), arrow: window.__game.level.arrows,
      }), move);
      info.arrow = info.arrow[move.id];
      assert.fail(`tap on arrow ${move.id} was not registered: ${JSON.stringify({ move, ...info })}`);
    }
    if (await page.evaluate(() => window.__game.session.status !== 'playing')) break;
  }
  assert.equal(await page.evaluate(() => window.__game.session.status), 'won');
}

/** Jump the save file to a given level and open it. */
async function playLevel(page, level, extra = {}) {
  const patch = { level, onboarded: true, inProgress: null, coins: 500, login: { last: dayKey(), day: 1 }, ...extra };
  // Applied before the app boots, so its save-on-exit cannot overwrite it.
  await page.evaluate((p) => sessionStorage.setItem('e2e.patch', p), JSON.stringify(patch));
  await page.reload();
  await act(page, 'continue');
  await ready(page);
}

try {
  // ---- first run, tutorial, levels 1-3 ----
  const { context, page } = await open({ width: 390, height: 844 });
  await page.screenshot({ path: `${OUT}/01-welcome.png` });
  await act(page, 'start');
  await page.waitForSelector('.modal [data-act="ok"]');
  await page.screenshot({ path: `${OUT}/02-tutorial.png` });
  await ready(page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/03-level1.png` });
  for (let level = 1; level <= 3; level++) {
    await solveOnScreen(page);
    await page.waitForSelector('.modal [data-act="next"]');
    if (level === 1) {
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${OUT}/04-complete.png` });
    }
    await page.evaluate(() => delete window.__game);
    await act(page, 'next');
    await ready(page);
  }
  let save = await saved(page);
  assert.equal(save.level, 4);
  assert.equal(Object.keys(save.levels).length, 3);

  // ---- blocked tap, undo, hint, pause, back button, resume after reload ----
  await playLevel(page, 40);
  const blocked = await page.evaluate(() => {
    const { session, level, view } = window.__game;
    for (const a of level.arrows) {
      const probe = new session.constructor(level);
      if (!a.spinner && probe.tap(a.id, 0).kind === 'blocked') return view.screenPosition(a.id);
    }
  });
  await page.waitForTimeout(600);
  await page.touchscreen.tap(blocked.x, blocked.y);
  assert.equal(await page.evaluate(() => window.__game.session.lives), 2);
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${OUT}/05-blocked.png` });
  const move = await nextMove(page);
  await page.touchscreen.tap(move.x, move.y);
  const left = await page.evaluate(() => window.__game.session.left);
  await act(page, 'undo');
  assert.equal(await page.evaluate(() => window.__game.session.left), left + 1);
  await act(page, 'hint');
  assert.equal((await saved(page)).coins, 470);
  const again = await nextMove(page);
  await page.touchscreen.tap(again.x, again.y);
  await page.keyboard.press('Escape'); // stands in for Android back: pauses
  await page.waitForSelector('.modal [data-act="resume"]');
  await page.screenshot({ path: `${OUT}/06-pause.png` });
  await page.keyboard.press('Escape'); // back again resumes
  assert.equal(await page.locator('.overlay').count(), 0);
  const inProgress = await page.evaluate(() => ({ left: window.__game.session.left, lives: window.__game.session.lives }));
  await page.evaluate(() => delete window.__game);
  await page.reload(); // app killed and reopened
  await act(page, 'continue');
  await ready(page);
  assert.deepEqual(await page.evaluate(() => ({ left: window.__game.session.left, lives: window.__game.session.lives })), inProgress);
  await solveOnScreen(page);
  await page.waitForSelector('.modal [data-act="next"]');

  // ---- every shape and every mechanic, rendered and solved by tapping ----
  const showcase = { 5: 'rectangle', 7: 'triangle', 10: 'diamond', 13: 'circle', 16: 'hexagon', 19: 'pentagon', 22: 'heart', 25: 'star', 28: 'cross', 31: 'spiral', 34: 'irregular' };
  const mechanics = { 2000: 'huge', 12: 'locked', 23: 'frozen', 32: 'limited', 42: 'hidden', 52: 'chain', 65: 'gate', 80: 'spinner', 95: 'timed', 115: 'obstacle', 135: 'rotating', 160: 'layers', 1200: 'extreme' };
  for (const [n, label] of Object.entries({ ...showcase, ...mechanics })) {
    await playLevel(page, Number(n), { seenTutorials: ['basics', 'locked', 'frozen', 'limited', 'hidden', 'chain', 'gate', 'spinner', 'timed', 'obstacle', 'rotating', 'layers'], form: [] });
    await page.waitForTimeout(750);
    await page.screenshot({ path: `${OUT}/level-${n}-${label}.png` });
    if (await page.evaluate(() => window.__game.level.obstacles.length > 0)) {
      // Sliding blocks need patient, timed taps: wait until the path is really open.
      for (let guard = 0; guard < 2000; guard++) {
        const state = await page.evaluate(() => {
          const { session, level, view, elapsed } = window.__game;
          if (session.status !== 'playing') return 'done';
          for (const a of level.arrows) {
            if (session.state.removed[a.id]) continue;
            const probe = new session.constructor(level);
            probe.state = structuredClone(session.state);
            const r = probe.tap(a.id, elapsed() + 30);
            if (r.kind === 'escape') return view.screenPosition(a.id);
          }
          return null;
        });
        if (state === 'done') break;
        if (state) await page.touchscreen.tap(state.x, state.y);
        else await page.waitForTimeout(100);
      }
      assert.equal(await page.evaluate(() => window.__game.session.status), 'won', `level ${n}`);
    } else {
      await solveOnScreen(page);
    }
  }

  // ---- menus ----
  await page.evaluate(() => delete window.__game);
  await page.reload();
  await page.screenshot({ path: `${OUT}/07-home.png` });
  await page.waitForTimeout(600);
  for (const screen of ['levels', 'daily', 'achievements', 'shop', 'settings', 'profile', 'leaderboard']) {
    await page.locator(`[data-act="${screen}"]`).last().click({ timeout: 5000 }).catch(async (e) => {
      console.log('STUCK', screen, JSON.stringify((await saved(page)).login), await page.locator('.overlay').innerText().catch(() => ''));
      throw e;
    });
    await page.waitForTimeout(screen === 'leaderboard' ? 1500 : 400);
    await page.screenshot({ path: `${OUT}/08-${screen}.png` });
    await act(page, 'back');
  }
  await act(page, 'settings');
  await act(page, 'privacy');
  assert.match(await page.locator('.prose').innerText(), /stays on your device/);
  await act(page, 'back');
  await act(page, 'back');
  await act(page, 'daily');
  await act(page, 'daily');
  await ready(page);
  await solveOnScreen(page);
  await page.waitForSelector('.modal [data-act="next"]');
  await act(page, 'home');
  assert.equal(Object.keys((await saved(page)).daily).length, 1);
  await context.close();

  // ---- leaderboard sync, from a fresh player ----
  const online = await open({ width: 412, height: 915 });
  await act(online.page, 'start');
  await ready(online.page);
  await solveOnScreen(online.page, 200);
  await online.page.waitForSelector('.modal [data-act="next"]');
  await act(online.page, 'home');
  await online.page.waitForFunction(() => JSON.parse(localStorage.getItem('arrowx.save')).pending.length === 0);
  await online.page.waitForSelector('.overlay [data-act="claim"]').then(() => act(online.page, 'claim'));
  await act(online.page, 'leaderboard');
  await online.page.waitForSelector('.board li.me', { timeout: 8000 }).catch(async (e) => {
    const sv = await saved(online.page);
    console.log('LB', await online.page.locator('.scroll').innerText(), JSON.stringify({ account: sv.account, pending: sv.pending.length, level: sv.level }));
    throw e;
  });
  await online.page.screenshot({ path: `${OUT}/09-leaderboard-online.png` });
  await online.context.close();

  // ---- offline play ----
  const off = await open({ width: 360, height: 740 });
  await off.context.setOffline(true);
  await act(off.page, 'start');
  await ready(off.page);
  await solveOnScreen(off.page, 200);
  await off.page.waitForSelector('.modal [data-act="next"]');
  assert.equal((await saved(off.page)).level, 2);
  assert.equal((await saved(off.page)).pending.length, 1);
  await act(off.page, 'home');
  await off.page.waitForSelector('.overlay [data-act="claim"]').then(() => act(off.page, 'claim'));
  await act(off.page, 'leaderboard');
  assert.match(await off.page.locator('.scroll').innerText(), /No internet connection/);
  await off.page.screenshot({ path: `${OUT}/10-offline.png` });
  await off.context.setOffline(false);
  await off.page.waitForSelector('.board li.me');
  await off.context.close();

  // ---- screen sizes: nothing may overflow horizontally, board must fit ----
  for (const [w, h] of [[320, 568], [360, 640], [412, 915], [600, 960], [800, 1280], [844, 390]]) {
    const s = await open({ width: w, height: h });
    await act(s.page, 'start');
    await ready(s.page);
    await s.page.waitForTimeout(500);
    await s.page.screenshot({ path: `${OUT}/size-${w}x${h}-game.png` });
    const fits = () => s.page.evaluate(() => [...document.querySelectorAll('.bar, .tools, .tool, .tile, .btn')].every((n) => {
      const r = n.getBoundingClientRect();
      return r.left >= -1 && r.right <= window.innerWidth + 1;
    }));
    assert.ok(await fits(), `${w}x${h}: game controls overflow`);
    await playLevel(s.page, 700, { seenTutorials: ['basics', 'locked', 'frozen', 'limited', 'hidden', 'chain', 'gate', 'spinner', 'timed', 'obstacle', 'rotating', 'layers'] });
    await s.page.waitForTimeout(700);
    await s.page.screenshot({ path: `${OUT}/size-${w}x${h}-big.png` });
    await s.page.evaluate(() => delete window.__game);
    await s.page.reload();
    await s.page.waitForTimeout(300);
    await s.page.screenshot({ path: `${OUT}/size-${w}x${h}-home.png` });
    assert.ok(await fits(), `${w}x${h}: home overflows`);
    await s.context.close();
  }

  // ---- low-end device: 6x slower CPU ----
  const slow = await open({ width: 360, height: 640 });
  const cdp = await slow.context.newCDPSession(slow.page);
  await act(slow.page, 'start');
  await ready(slow.page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await playLevel(slow.page, 2000, { seenTutorials: ['basics', 'locked', 'frozen', 'limited', 'hidden', 'chain', 'gate', 'spinner', 'timed', 'obstacle', 'rotating', 'layers'] });
  await slow.page.evaluate(() => { delete window.__game; });
  await act(slow.page, 'pause');
  await act(slow.page, 'quit');
  const started = Date.now();
  await act(slow.page, 'continue');
  await slow.page.locator('[data-act="campaign"]').count();
  await slow.page.waitForFunction(() => window.__game, null, { polling: 50 });
  const loadMs = Date.now() - started;
  const fps = await slow.page.evaluate(() => new Promise((done) => {
    let frames = 0;
    const start = performance.now();
    window.__game.view.setHint(window.__game.level.arrows.find((a) => !window.__game.session.state.removed[a.id]).id);
    const tick = () => {
      frames++; // counts frames the browser manages while the board animates itself
      if (performance.now() - start < 2000) requestAnimationFrame(tick);
      else done(frames / 2);
    };
    tick();
  }));
  console.log(`6x throttled: level 2000 opened in ${loadMs} ms, animates at ${fps.toFixed(0)} fps`);
  assert.ok(loadMs < 8000 && fps > 20);
  await slow.context.close();

  assert.deepEqual(errors, []);
  console.log('E2E PASSED');
} finally {
  await browser.close();
  site.httpServer.close();
  api.close();
}
