import { generateLevel } from '../../engine/generator.ts';
import { category, dailySpec, isChallengeLevel, levelSpec, weeklySpec, MECHANIC_INTRO, WEEKLY_STAGES } from '../../engine/difficulty.ts';
import { bestHint } from '../../engine/solver.ts';
import { checkArrow } from '../../engine/rules.ts';
import { Session, type Status, type TapResult } from '../../engine/session.ts';
import type { Level, LevelSpec, Mechanic } from '../../engine/types.ts';
import { BoardView } from '../../game/board-view.ts';
import { chooseAdapt, completePuzzle, recordFailure, spend, HINT_COST, REVIVE_COST, type Mode, type Reward } from '../../meta/progression.ts';
import { dayKey } from '../../meta/dates.ts';
import { save, persist } from '../../storage/store.ts';
import { queueResult } from '../../net/api.ts';
import { play } from '../../audio/audio.ts';
import { buzz } from '../../platform/haptics.ts';
import { adsAvailable, maybeShowInterstitial, showRewarded } from '../../platform/ads.ts';
import { actions, el, esc, formatTime, icon, modal, toast, type Modal } from '../dom.ts';
import { home, replace, type Screen } from '../router.ts';
import { viewStyle } from '../theme.ts';
import { celebrate } from '../confetti.ts';
import { settingsToggles, toggleActions } from './settings.ts';

const TUTORIALS: Record<Mechanic | 'basics', { icon: string; title: string; text: string }> = {
  basics: { icon: '👆', title: 'How to play', text: 'Tap an arrow to send it off the board. It can only leave if nothing blocks the straight path in front of its head. Clear every arrow to win. A blocked tap costs a heart.' },
  locked: { icon: '🔒', title: 'Locked arrows', text: 'A grey arrow with a padlock cannot move until the arrow carrying the golden key has escaped.' },
  frozen: { icon: '❄️', title: 'Frozen arrows', text: 'Icy arrows thaw after enough other arrows escape. The number shows how many are still needed.' },
  limited: { icon: '🎯', title: 'Limited moves', text: 'Every tap uses a move, including blocked ones. Clear the board before the moves run out.' },
  hidden: { icon: '❓', title: 'Hidden arrows', text: 'You cannot tell which end is the head until a neighbouring arrow escapes. Use the surroundings to work it out.' },
  chain: { icon: '🔢', title: 'Numbered arrows', text: 'Numbered arrows must leave in order: 1 first, then 2, then 3.' },
  gate: { icon: '⛩️', title: 'One-way gates', text: 'An arrow may only fly through a gate in the direction of its chevrons.' },
  spinner: { icon: '🔄', title: 'Spinner arrows', text: 'Ringed arrows turn clockwise when tapped while blocked. No heart is lost. Turn them until their path is clear.' },
  timed: { icon: '⏱️', title: 'Beat the clock', text: 'Clear the board before the timer reaches zero.' },
  obstacle: { icon: '🧱', title: 'Moving blocks', text: 'A block slides along the dotted track. Wait until it is out of your path, then tap.' },
  rotating: { icon: '🌀', title: 'Rotating board', text: 'The board turns as you clear arrows. Keep your bearings!' },
  layers: { icon: '📚', title: 'Two layers', text: 'Faded arrows lie underneath. Clear the top layer to reach them.' },
};

const SHAPE_LABEL: Record<string, string> = { irregular: 'Custom', combined: 'Fusion' };

export function specFor(mode: Mode): LevelSpec {
  if (mode.type === 'daily') return dailySpec(mode.date);
  if (mode.type === 'weekly') return weeklySpec(mode.week, mode.stage);
  const s = save();
  // A level already beaten replays the standard version.
  if (s.levels[mode.level]) return levelSpec(mode.level);
  s.adapt[mode.level] ??= chooseAdapt(s, mode.level);
  return levelSpec(mode.level, s.adapt[mode.level]);
}

function titleFor(mode: Mode): string {
  if (mode.type === 'daily') return 'Daily Challenge';
  if (mode.type === 'weekly') return `Weekly ${mode.stage + 1}/${WEEKLY_STAGES}`;
  return `Level ${mode.level}`;
}

export function gameScreen(mode: Mode): Screen {
  const root = el(`
    <section class="screen game">
      <header class="bar">
        <button class="nav" data-act="leave" aria-label="Back">${icon('back')}</button>
        <h1>${esc(titleFor(mode))}</h1>
        <button class="nav" data-act="pause" aria-label="Pause and settings">${icon('gear')}</button>
      </header>
      <div class="hud">
        <div class="tag">${icon('pointer')}<b data-left></b></div>
        <div class="hearts" data-hearts aria-label="Lives"></div>
        <div class="tag" data-chip></div>
        <div class="progress" role="progressbar" aria-label="Progress"><i data-progress></i></div>
        <span class="stats" data-limit></span>
      </div>
      <div class="board-wrap">
        <canvas aria-label="Puzzle board"></canvas>
        <div class="loading" data-loading><div class="spinner"></div><p>Building your puzzle…</p></div>
      </div>
      <footer class="tools">
        <button class="tool" data-act="undo" aria-label="Undo">${icon('undo')}</button>
        <button class="tool" data-act="hint" aria-label="Hint, costs ${HINT_COST} coins">${icon('hint')}<em data-hints></em></button>
        <button class="tool" data-act="guides" aria-label="Grid lines" aria-pressed="false">${icon('hash')}</button>
        <button class="tool" data-act="restart" aria-label="Restart">${icon('restart')}</button>
      </footer>
    </section>`);

  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const canvas = $<HTMLCanvasElement>('canvas');

  let level: Level | null = null;
  let session: Session;
  let view: BoardView | null = null;
  let elapsedBase = 0;
  let resumedAt = 0;
  let running = false;
  let revives = 0;
  let ticker = 0;
  let destroyed = false;
  let pauseMenu: Modal | null = null;
  let coach: HTMLElement | null = null;

  const elapsed = () => elapsedBase + (running ? performance.now() - resumedAt : 0);
  const stopClock = () => {
    if (running) elapsedBase = elapsed();
    running = false;
  };
  const startClock = () => {
    if (running || !level || session.status !== 'playing') return;
    resumedAt = performance.now();
    running = true;
  };

  function snapshot(): void {
    if (!level) return;
    const s = save();
    s.inProgress = session.status === 'playing' && session.movesUsed > 0 ? {
      seed: level.seed, log: session.log, lives: session.lives, mistakes: session.mistakes, hints: session.hints,
      movesUsed: session.movesUsed, bonusMoves: session.bonusMoves, bonusSec: session.bonusSec,
      elapsedMs: elapsed(), revives,
    } : null;
    lastMode = session.status === 'playing' && session.movesUsed > 0 ? mode : null;
    if (lastMode) localStorage.setItem('arrowx.mode', JSON.stringify(lastMode));
    persist();
  }

  function restore(): void {
    const snap = save().inProgress;
    if (!snap || snap.seed !== level!.seed) return;
    for (const [id, time] of snap.log) {
      session.lives = 3;
      session.bonusMoves = level!.arrows.length * 10;
      session.tap(id, time);
    }
    Object.assign(session, {
      lives: snap.lives, mistakes: snap.mistakes, hints: snap.hints, movesUsed: snap.movesUsed,
      bonusMoves: snap.bonusMoves, bonusSec: snap.bonusSec,
    });
    elapsedBase = snap.elapsedMs;
    revives = snap.revives;
  }

  function hud(): void {
    if (!level) return;
    const total = level.arrows.length;
    $('[data-hearts]').innerHTML = Array.from({ length: level.lives }, (_, i) =>
      icon('heart', i < session.lives ? 'full' : 'empty')).join('');
    $<HTMLElement>('[data-progress]').style.width = `${((total - session.left) / total) * 100}%`;
    $('[data-left]').textContent = String(session.left);
    const limits: string[] = [];
    if (session.movesLeft !== undefined) limits.push(`${Math.max(0, session.movesLeft)} moves`);
    const seconds = session.secondsLeft(elapsed());
    if (seconds !== undefined) limits.push(`⏱ ${formatTime(seconds * 1000)}`);
    const limit = $('[data-limit]');
    limit.textContent = limits.join(' · ');
    limit.classList.toggle('urgent', (seconds !== undefined && seconds < 15) || (session.movesLeft !== undefined && session.movesLeft <= 3));
    $<HTMLButtonElement>('[data-act=undo]').disabled = !session.canUndo;
    $('[data-hints]').textContent = String(Math.min(99, Math.floor(save().coins / HINT_COST)));
  }

  function tutorial(keys: (Mechanic | 'basics')[], done: () => void): void {
    const next = keys.shift();
    if (!next) return done();
    const t = TUTORIALS[next];
    const finish = () => {
      if (!save().seenTutorials.includes(next)) save().seenTutorials.push(next);
      persist();
      tutorial(keys, done);
    };
    const m = modal(`<div class="big">${t.icon}</div><h2>${t.title}</h2><p>${t.text}</p>
      <button class="btn primary" data-act="ok">Got it</button>`, { ok: () => { m.close(); finish(); } }, finish);
  }

  /** A pulsing pointer at a movable arrow during the very first levels. */
  function updateCoach(): void {
    coach?.remove();
    coach = null;
    if (!level || mode.type !== 'campaign' || mode.level > 2 || save().levels[mode.level] || session.status !== 'playing') return;
    const id = bestHint(level, session.state);
    if (id === null) return;
    view!.setHint(id);
  }

  function load(): void {
    // Let the loading state paint before the generator takes the main thread.
    setTimeout(() => {
      if (destroyed) return;
      try {
        level = generateLevel(specFor(mode));
      } catch (error) {
        console.error(error);
        $('[data-loading]').innerHTML = `<p>This puzzle could not be built.</p><button class="btn" data-act="quit">Go back</button>`;
        return;
      }
      session = new Session(level);
      restore();
      view = new BoardView(canvas, session, viewStyle(), elapsed, tap);
      if (import.meta.env.MODE === 'e2e') Object.assign(window, { __game: { level, session, view, elapsed } });
      $('[data-loading]').remove();
      const chip = $('[data-chip]');
      const number = mode.type === 'campaign' ? mode.level : level.number;
      const tier = category(number);
      chip.textContent = `${mode.type === 'campaign' && isChallengeLevel(mode.level) ? '★ ' : ''}${tier.name}`;
      chip.setAttribute('aria-label', `${tier.name}, ${SHAPE_LABEL[level.shape] ?? level.shape} board`);
      hud();
      const seen = save().seenTutorials;
      const needed: (Mechanic | 'basics')[] = seen.includes('basics') ? [] : ['basics'];
      needed.push(...level.mechanics.filter((m) => !seen.includes(m)).sort((a, b) => MECHANIC_INTRO[a] - MECHANIC_INTRO[b]));
      tutorial(needed, () => {
        if (destroyed || pauseMenu) return;
        startClock();
        updateCoach();
      });
      ticker = window.setInterval(() => {
        if (session.status !== 'playing' || level!.timeLimitSec === undefined) return;
        if (session.secondsLeft(elapsed())! <= 0) {
          session.lose('time');
          lost();
        }
        hud();
      }, 250);
    }, 40);
  }

  function tap(id: number): void {
    if (!level || !running || session.status !== 'playing') return;
    const dirBefore = session.state.dirs[id];
    const result: TapResult = session.tap(id, elapsed());
    if (result.kind === 'ignored') return;
    view!.animate(result, dirBefore);
    if (result.kind === 'escape') {
      play('escape');
      buzz('light');
    } else if (result.kind === 'turn') {
      play('turn');
      buzz('light');
    } else if (result.kind === 'blocked') {
      play('blocked');
      buzz('error');
      root.classList.remove('shake');
      void root.offsetWidth;
      root.classList.add('shake');
      const why = {
        locked: 'Locked: free the key arrow first', frozen: 'Still frozen', chain: 'Wrong order: follow the numbers',
        gate: 'The gate does not open that way', obstacle: 'A block is in the way', arrow: 'Path blocked', layer: '',
      }[result.reason];
      toast(why);
    }
    hud();
    snapshot();
    const status = session.status as Status; // tap() changed it
    if (status === 'won') won();
    else if (status === 'lost') setTimeout(lost, 500);
    else updateCoach();
  }

  function won(): void {
    stopClock();
    coach?.remove();
    const ms = Math.max(elapsedBase, 1);
    const stars = session.stars();
    const s = save();
    const reward: Reward = completePuzzle(s, mode, {
      stars, ms, moves: session.movesUsed, mistakes: session.mistakes, hints: session.hints, score: level!.metrics.score,
    });
    persist();
    queueResult({ seed: level!.seed, log: session.log, ms: Math.round(ms), stars, date: dayKey() });
    setTimeout(() => {
      if (destroyed) return;
      play('win');
      buzz('success');
      if (!s.settings.reducedMotion) celebrate();
      completeModal(stars, ms, reward);
    }, s.settings.reducedMotion ? 200 : 750);
  }

  function nextMode(): Mode | null {
    if (mode.type === 'campaign') return { type: 'campaign', level: mode.level + 1 };
    if (mode.type === 'weekly' && mode.stage + 1 < WEEKLY_STAGES) return { type: 'weekly', week: mode.week, stage: mode.stage + 1 };
    return null;
  }

  function completeModal(stars: number, ms: number, reward: Reward): void {
    const next = nextMode();
    const proceed = async (to: Mode | null) => {
      m.close();
      await maybeShowInterstitial();
      if (to) replace(() => gameScreen(to));
      else home();
    };
    const extras = [
      ...reward.bonuses.map((b) => `<li>🎁 ${esc(b.label)} <b>+${b.coins}</b></li>`),
      ...reward.achievements.map((a) => `<li>${a.icon} ${esc(a.name)} <b>+${a.reward}</b></li>`),
    ].join('');
    const m = modal(`
      <h2>${stars === 3 ? 'Brilliant!' : stars === 2 ? 'Great escape!' : 'Solved!'}</h2>
      <div class="stars">${[1, 2, 3].map((i) => icon('star', i <= stars ? 'gold pop' : 'empty')).join('')}</div>
      <div class="grid3">
        <div><small>Time</small><b>${formatTime(ms)}</b></div>
        <div><small>Moves</small><b>${session.movesUsed}</b></div>
        <div><small>Coins</small><b>+${reward.coins}</b></div>
      </div>
      <p class="muted">+${reward.xp} XP</p>
      ${extras ? `<ul class="rewards">${extras}</ul>` : ''}
      <button class="btn primary" data-act="next">${next ? (mode.type === 'campaign' ? 'Next Level' : 'Next Puzzle') : 'Continue'}</button>
      <div class="row">
        <button class="btn" data-act="replay">Replay</button>
        <button class="btn" data-act="home">Home</button>
      </div>`, {
      next: () => void proceed(next),
      replay: () => void proceed(mode),
      home: () => void proceed(null),
    });
  }

  function lost(): void {
    if (destroyed || session.status !== 'lost') return;
    stopClock();
    play('lose');
    buzz('error');
    recordFailure(save());
    snapshot();
    const reason = session.lossReason === 'time' ? 'Time is up' : session.lossReason === 'moves' ? 'Out of moves' : 'Out of hearts';
    const offer = session.lossReason === 'time' ? '+30 seconds' : session.lossReason === 'moves' ? '+5 moves' : '+1 heart';
    const revive = () => {
      revives++;
      session.revive(elapsedBase);
      m.close();
      hud();
      view!.sync();
      startClock();
      snapshot();
    };
    const m = modal(`
      <div class="big">💔</div><h2>${reason}</h2>
      <p>${session.left} arrow${session.left === 1 ? '' : 's'} to go. So close!</p>
      ${revives < 2 ? `
        <button class="btn primary" data-act="coins">${offer} for ${REVIVE_COST} ${icon('coin')}</button>
        ${adsAvailable ? `<button class="btn" data-act="ad">${offer} · Watch an ad</button>` : ''}` : ''}
      <div class="row">
        <button class="btn" data-act="retry">Try again</button>
        <button class="btn" data-act="home">Home</button>
      </div>`, {
      coins: () => {
        if (!spend(save(), REVIVE_COST)) return toast('Not enough coins');
        persist();
        revive();
      },
      ad: () => void showRewarded().then((ok) => (ok ? revive() : toast('No ad available right now'))),
      retry: () => restartNow(),
      home: () => { discard(); home(); },
    });
  }

  function discard(): void {
    save().inProgress = null;
    lastMode = null;
    persist();
  }

  function restartNow(): void {
    discard();
    // Leaving the screen must not re-save the abandoned attempt.
    level = null;
    replace(() => gameScreen(mode));
  }

  function hint(): void {
    if (!level || !running) return;
    const id = bestHint(level, session.state);
    if (id === null) return;
    const show = () => {
      session.hints++;
      play('hint');
      view!.resetZoom();
      view!.setHint(id);
      const a = level!.arrows[id];
      if (a.spinner && !checkArrow(level!, session.state, id, null).ok) toast('Tap to turn this spinner');
      else if (level!.obstacles.length && !checkArrow(level!, session.state, id, elapsed()).ok) toast('Wait for the block to pass');
      hud();
      snapshot();
    };
    const s = save();
    if (spend(s, HINT_COST)) {
      persist();
      show();
      return;
    }
    if (!adsAvailable) return toast(`A hint costs ${HINT_COST} coins`);
    stopClock();
    const m = modal(`<div class="big">💡</div><h2>Need a hint?</h2><p>Watch a short ad for a free hint.</p>
      <button class="btn primary" data-act="ad">Watch ad</button><button class="btn" data-act="no">No thanks</button>`, {
      ad: () => void showRewarded().then((ok) => { m.close(); startClock(); if (ok) show(); else toast('No ad available right now'); }),
      no: () => { m.close(); startClock(); },
    }, startClock);
  }

  function pause(): void {
    if (!level || pauseMenu || session.status !== 'playing' || !running) return;
    stopClock();
    snapshot();
    const resume = () => {
      pauseMenu?.close();
      pauseMenu = null;
      view?.setStyle(viewStyle());
      startClock();
    };
    pauseMenu = modal(`<h2>Paused</h2>
      <button class="btn primary" data-act="resume">${icon('play')} Resume</button>
      <button class="btn" data-act="restart">Restart</button>
      <button class="btn" data-act="quit">Quit to menu</button>
      <div class="toggles">${settingsToggles(['music', 'sfx', 'haptics'])}</div>`, {
      resume,
      restart: () => restartNow(),
      quit: () => { snapshot(); home(); },
      ...toggleActions(),
    }, () => { pauseMenu = null; view?.setStyle(viewStyle()); startClock(); });
  }

  actions(root, {
    pause,
    // Progress is saved by destroy(), so leaving is always safe.
    leave: () => home(),
    guides: (button) => { if (view) button.setAttribute('aria-pressed', String(view.toggleGuides())); },
    hint,
    restart: () => { if (session?.movesUsed) restartNow(); },
    quit: () => home(),
    undo: () => {
      if (!level || !running) return;
      const undone = session.undo();
      if (!undone) return;
      play('undo');
      view!.sync(undone.restored ? undone.id : undefined);
      hud();
      snapshot();
    },
  });

  const onHidden = () => { if (document.hidden) pause(); };
  document.addEventListener('visibilitychange', onHidden);
  load();

  return {
    root,
    back: () => {
      // Back pauses first; from the pause menu (handled by the dialog stack) it resumes.
      if (running) {
        pause();
        return true;
      }
      return false;
    },
    destroy: () => {
      stopClock();
      if (level && session.status === 'playing' && session.movesUsed > 0) snapshot();
      destroyed = true;
      pauseMenu = null;
      clearInterval(ticker);
      view?.destroy();
      document.removeEventListener('visibilitychange', onHidden);
    },
  };
}

let lastMode: Mode | null = null;

/** The unfinished puzzle, if any, so the home screen can offer to resume it. */
export function resumableMode(): Mode | null {
  if (!save().inProgress) return null;
  if (lastMode) return lastMode;
  try {
    const mode = JSON.parse(localStorage.getItem('arrowx.mode') ?? 'null') as Mode | null;
    return mode && specFor(mode).seed === save().inProgress!.seed ? mode : null;
  } catch {
    return null;
  }
}
