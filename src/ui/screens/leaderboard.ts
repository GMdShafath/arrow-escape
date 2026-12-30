import { addFriend, leaderboard, onlineConfigured, type Board, type BoardKind, type Row } from '../../net/api.ts';
import { dayKey } from '../../meta/dates.ts';
import { save } from '../../storage/store.ts';
import { actions, esc, formatTime, toast } from '../dom.ts';
import { back, type Screen } from '../router.ts';
import { AVATARS, page } from '../common.ts';

const KINDS: [BoardKind, string, string][] = [
  ['level', 'Highest level', 'Level'],
  ['solved', 'Puzzles solved', 'Solved'],
  ['weekly', 'Weekly', 'Stars this week'],
  ['daily', 'Fastest today', 'Daily time'],
];

let kind: BoardKind = 'level';
let scope: 'global' | 'friends' = 'global';

function bests(): string {
  const s = save();
  return `<div class="card"><h2>Your records</h2><div class="grid3">
    <div><small>Highest level</small><b>${s.level - 1}</b></div>
    <div><small>Puzzles solved</small><b>${s.solved}</b></div>
    <div><small>Fastest solve</small><b>${s.fastestMs ? formatTime(s.fastestMs) : '–'}</b></div></div></div>`;
}

export function leaderboardScreen(): Screen {
  const { root, body } = page('Leaderboard', '');
  let request = 0;

  const row = (r: Row) => `<li class="${r.me ? 'me' : ''}">
    <span class="rank">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span>
    <span class="avatar">${AVATARS[r.avatar % AVATARS.length]}</span>
    <span class="name">${esc(r.name)}${r.me ? ' (you)' : ''}</span>
    <b>${kind === 'daily' ? formatTime(r.value) : r.value}</b></li>`;

  function frame(content: string): void {
    const tabs = KINDS.map(([k, label]) => `<button class="${k === kind ? 'on' : ''}" data-act="kind" data-k="${k}">${label}</button>`).join('');
    body.innerHTML = `
      <div class="tabs">${tabs}</div>
      <div class="tabs two">
        <button class="${scope === 'global' ? 'on' : ''}" data-act="scope" data-k="global">Global</button>
        <button class="${scope === 'friends' ? 'on' : ''}" data-act="scope" data-k="friends">Friends</button>
      </div>
      ${content}
      ${scope === 'friends' && save().account ? `<div class="card"><p>Your friend code: <b class="code">${esc(save().account!.friendCode)}</b></p>
        <div class="row"><input data-code maxlength="8" placeholder="Friend's code" aria-label="Friend code"><button class="btn primary" data-act="add">Add</button></div></div>` : ''}
      ${bests()}`;
  }

  async function load(): Promise<void> {
    const mine = ++request;
    if (!onlineConfigured) {
      body.innerHTML = `<div class="card center"><div class="big">🌐</div><h2>Online rankings are not set up</h2>
        <p>This build has no leaderboard server configured. Your records are kept on this device.</p></div>${bests()}`;
      return;
    }
    if (!navigator.onLine) {
      frame(`<div class="card center"><div class="big">📡</div><h2>No internet connection</h2>
        <p>You can keep playing offline. Scores upload when you reconnect.</p><button class="btn primary" data-act="retry">Retry</button></div>`);
      return;
    }
    frame('<div class="loading inline"><div class="spinner"></div><p>Loading rankings…</p></div>');
    try {
      const board: Board = await leaderboard(kind, scope, dayKey());
      if (mine !== request) return;
      const label = KINDS.find((k) => k[0] === kind)![2];
      const outside = board.me && !board.rows.some((r) => r.me) ? `<ol class="board">${row(board.me)}</ol>` : '';
      frame(board.rows.length
        ? `<p class="muted center">${label} · ${board.total} player${board.total === 1 ? '' : 's'}${board.me ? ` · you are #${board.me.rank}` : ''}</p>
           <ol class="board">${board.rows.map(row).join('')}</ol>${outside}`
        : '<div class="card center"><p>No scores yet. Be the first!</p></div>');
    } catch (error) {
      if (mine !== request) return;
      frame(`<div class="card center"><div class="big">⚠️</div><p>${esc((error as Error).message)}</p><button class="btn primary" data-act="retry">Retry</button></div>`);
    }
  }

  const online = () => void load();
  window.addEventListener('online', online);
  actions(root, {
    back: () => back(),
    kind: (t) => { kind = t.dataset.k as BoardKind; void load(); },
    scope: (t) => { scope = t.dataset.k as 'global' | 'friends'; void load(); },
    retry: () => void load(),
    add: () => {
      const code = root.querySelector<HTMLInputElement>('[data-code]')!.value.trim();
      if (code.length !== 8) return toast('Friend codes have 8 characters');
      addFriend(code).then((f) => { toast(`Added ${f.name}`); void load(); }, (e: Error) => toast(e.message));
    },
  });
  void load();
  return { root, destroy: () => window.removeEventListener('online', online) };
}
