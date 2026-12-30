// ArrowX leaderboard server: plain Node HTTP + built-in SQLite, no dependencies.
// It shares the game engine, so every submitted score is checked by regenerating the
// puzzle from its seed and replaying the player's moves.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { generateLevel } from '../src/engine/generator.ts';
import { specFromSeed } from '../src/engine/difficulty.ts';
import { verifyReplay, type Move } from '../src/engine/session.ts';
import { dayKey, daysBetween, weekKey } from '../src/meta/dates.ts';

const MIN_MS_PER_MOVE = 60;
/** Tolerates a few results lost or rejected, without letting anyone jump far ahead. */
const MAX_LEVEL_GAP = 5;
const MAX_BODY = 128 * 1024;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Player { id: number; name: string; avatar: number; highest: number; solved: number }

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

function cleanName(value: unknown): string {
  const name = String(value ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16);
  if (name.length < 2) throw new HttpError(422, 'Name must be 2-16 letters or numbers.');
  return name;
}

export function createApp(dbPath: string, options: { ratePerMinute?: number } = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL, avatar INTEGER NOT NULL DEFAULT 0,
      highest INTEGER NOT NULL DEFAULT 0, solved INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS results (
      player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      key TEXT NOT NULL, ms INTEGER NOT NULL, stars INTEGER NOT NULL, week TEXT NOT NULL, created TEXT NOT NULL,
      PRIMARY KEY (player, key));
    CREATE INDEX IF NOT EXISTS results_week ON results(week, player);
    CREATE INDEX IF NOT EXISTS results_key ON results(key, ms);
    CREATE TABLE IF NOT EXISTS friends (
      player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      friend INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      PRIMARY KEY (player, friend));
  `);

  const limit = options.ratePerMinute ?? 600;
  let windowStart = Date.now();
  const hits = new Map<string, number>();
  function rateLimit(key: string): void {
    if (Date.now() - windowStart > 60_000) {
      hits.clear();
      windowStart = Date.now();
    }
    const n = (hits.get(key) ?? 0) + 1;
    hits.set(key, n);
    if (n > limit) throw new HttpError(429, 'Too many requests, slow down.');
  }

  function auth(req: IncomingMessage): Player {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const row = token && db.prepare('SELECT id, name, avatar, highest, solved FROM players WHERE token = ?').get(hash(token));
    if (!row) throw new HttpError(401, 'Unknown player.');
    return row as unknown as Player;
  }

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) throw new HttpError(413, 'Request too large.');
      chunks.push(chunk as Buffer);
    }
    try {
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (value && typeof value === 'object') return value;
    } catch { /* reported below */ }
    throw new HttpError(400, 'Invalid JSON.');
  }

  function register(input: Record<string, unknown>) {
    const token = randomBytes(24).toString('hex');
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
    const info = db.prepare('INSERT INTO players (token, code, name, avatar, created) VALUES (?, ?, ?, ?, ?)')
      .run(hash(token), code, cleanName(input.name), avatar(input.avatar), new Date().toISOString());
    return { id: String(info.lastInsertRowid), token, friendCode: code };
  }

  const avatar = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 32 ? (v as number) : 0);

  function submit(player: Player, input: Record<string, unknown>) {
    const seed = String(input.seed ?? '');
    const spec = specFromSeed(seed);
    if (!spec) throw new HttpError(422, 'Unknown puzzle.');
    const log = input.log as Move[];
    const ms = Math.round(Number(input.ms));
    const stars = Number(input.stars);
    if (![1, 2, 3].includes(stars)) throw new HttpError(422, 'Invalid stars.');
    if (!Array.isArray(log) || log.length === 0) throw new HttpError(422, 'Missing moves.');
    const lastTap = Number(log[log.length - 1]?.[1]);
    if (!Number.isFinite(ms) || ms < log.length * MIN_MS_PER_MOVE || !(lastTap <= ms + 500)) {
      throw new HttpError(422, 'Implausible completion time.');
    }

    const [, type, a, b] = seed.split(':');
    const today = dayKey();
    let key: string;
    if (type === 'L') {
      const level = Number(a);
      key = `L:${level}`;
      if (level > player.highest + MAX_LEVEL_GAP) throw new HttpError(409, 'Earlier levels have not been submitted.');
    } else if (type === 'D') {
      // Allow for time zones and results synced a little late.
      const age = daysBetween(a, today);
      if (age < -1 || age > 7) throw new HttpError(422, 'That daily challenge is closed.');
      key = `D:${a}`;
    } else {
      const open = [-7, 0, 7].map((offset) => weekKey(new Date(Date.now() + offset * 86_400_000)));
      if (!open.includes(a)) throw new HttpError(422, 'That weekly challenge is closed.');
      key = `W:${a}:${b}`;
    }
    if (db.prepare('SELECT 1 FROM results WHERE player = ? AND key = ?').get(player.id, key)) return { duplicate: true };

    const level = generateLevel(spec);
    if (!verifyReplay(level, log)) throw new HttpError(422, 'Moves do not solve this puzzle.');
    if (level.timeLimitSec !== undefined && ms > (level.timeLimitSec + 600) * 1000) {
      throw new HttpError(422, 'Time limit exceeded.');
    }

    db.prepare('INSERT INTO results (player, key, ms, stars, week, created) VALUES (?, ?, ?, ?, ?, ?)')
      .run(player.id, key, ms, stars, weekKey(), new Date().toISOString());
    db.prepare('UPDATE players SET solved = solved + 1, highest = max(highest, ?) WHERE id = ?')
      .run(type === 'L' ? Number(a) : 0, player.id);
    return { accepted: true };
  }

  function board(player: Player, query: URLSearchParams) {
    const kind = query.get('board') ?? 'level';
    const friendsOnly = query.get('scope') === 'friends';
    const date = /^\d{4}-\d\d-\d\d$/.test(query.get('date') ?? '') ? query.get('date')! : dayKey();
    const params: (string | number)[] = [];
    let source: string;
    let order = 'value DESC';
    if (kind === 'level') source = 'SELECT id, highest AS value FROM players WHERE highest > 0';
    else if (kind === 'solved') source = 'SELECT id, solved AS value FROM players WHERE solved > 0';
    else if (kind === 'weekly') {
      source = 'SELECT player AS id, SUM(stars) AS value FROM results WHERE week = ? GROUP BY player';
      params.push(weekKey());
    } else if (kind === 'daily') {
      source = 'SELECT player AS id, ms AS value FROM results WHERE key = ?';
      params.push(`D:${date}`);
      order = 'value ASC';
    } else throw new HttpError(422, 'Unknown leaderboard.');

    const filter = friendsOnly ? 'WHERE p.id = ? OR p.id IN (SELECT friend FROM friends WHERE player = ?)' : '';
    if (friendsOnly) params.push(player.id, player.id);
    const ranked = `
      WITH scores AS (${source}),
      ranked AS (
        SELECT p.id, p.name, p.avatar, s.value, RANK() OVER (ORDER BY s.${order}) AS rank
        FROM scores s JOIN players p ON p.id = s.id ${filter})`;
    type R = { id: number; name: string; avatar: number; value: number; rank: number };
    const shape = (r: R) => ({ rank: r.rank, name: r.name, avatar: r.avatar, value: r.value, me: r.id === player.id });
    const rows = db.prepare(`${ranked} SELECT * FROM ranked ORDER BY rank, id LIMIT 100`).all(...params) as unknown as R[];
    const me = db.prepare(`${ranked} SELECT * FROM ranked WHERE id = ?`).get(...params, player.id) as unknown as R | undefined;
    const total = db.prepare(`${ranked} SELECT COUNT(*) AS n FROM ranked`).get(...params) as unknown as { n: number };
    return { rows: rows.map(shape), me: me ? shape(me) : null, total: total.n };
  }

  async function route(req: IncomingMessage): Promise<unknown> {
    const url = new URL(req.url ?? '/', 'http://x');
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
    rateLimit(ip);
    const at = `${req.method} ${url.pathname}`;
    if (at === 'GET /health') return { ok: true };
    if (at === 'POST /v1/players') {
      rateLimit(`new:${ip}`);
      return register(await body(req));
    }
    const player = auth(req);
    if (at === 'PATCH /v1/players/me') {
      const input = await body(req);
      db.prepare('UPDATE players SET name = ?, avatar = ? WHERE id = ?').run(cleanName(input.name), avatar(input.avatar), player.id);
      return { ok: true };
    }
    if (at === 'DELETE /v1/players/me') {
      db.prepare('DELETE FROM players WHERE id = ?').run(player.id);
      return { ok: true };
    }
    if (at === 'POST /v1/results') return submit(player, await body(req));
    if (at === 'GET /v1/leaderboard') return board(player, url.searchParams);
    if (at === 'POST /v1/friends') {
      const code = String((await body(req)).code ?? '').toUpperCase().trim();
      const friend = db.prepare('SELECT id, name FROM players WHERE code = ?').get(code) as { id: number; name: string } | undefined;
      if (!friend || friend.id === player.id) throw new HttpError(404, 'No player has that friend code.');
      const add = db.prepare('INSERT OR IGNORE INTO friends (player, friend) VALUES (?, ?)');
      add.run(player.id, friend.id);
      add.run(friend.id, player.id);
      return { name: friend.name };
    }
    throw new HttpError(404, 'Not found.');
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'authorization, content-type');
    res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    let status = 200;
    let payload: unknown;
    try {
      payload = await route(req);
    } catch (error) {
      status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      payload = { error: error instanceof HttpError ? error.message : 'Something went wrong.' };
    }
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
  });
  server.on('close', () => db.close());
  return server;
}
