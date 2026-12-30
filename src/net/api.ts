// Leaderboard client. Everything here is optional: with no server configured, or no
// connection, the game plays fully offline and queues results for later.

import { save, persist } from '../storage/store.ts';
import type { Submission } from '../meta/save.ts';

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const MAX_PENDING = 600;

export const onlineConfigured = BASE !== '';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type BoardKind = 'level' | 'solved' | 'weekly' | 'daily';

export interface Row { rank: number; name: string; avatar: number; value: number; me: boolean }
export interface Board { rows: Row[]; me: Row | null; total: number }

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!onlineConfigured) throw new ApiError(0, 'Online features are not set up in this build.');
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = save().account?.token;
  if (token) headers.authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server.');
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, json.error ?? `Server error ${response.status}`);
  return json as T;
}

let registering: Promise<void> | null = null;

/** Single-flight: concurrent callers must never register two players. */
export function ensureAccount(): Promise<void> {
  if (save().account) return Promise.resolve();
  registering ??= (async () => {
    const s = save();
    s.account = await request('POST', '/v1/players', { name: s.name, avatar: s.avatar });
    persist();
  })().finally(() => { registering = null; });
  return registering;
}

export async function updateProfile(): Promise<void> {
  if (!save().account) return;
  await request('PATCH', '/v1/players/me', { name: save().name, avatar: save().avatar });
}

export async function deleteAccount(): Promise<void> {
  if (!save().account) return;
  await request('DELETE', '/v1/players/me');
  save().account = null;
  persist();
}

export function queueResult(result: Submission): void {
  const s = save();
  if (!onlineConfigured) return;
  if (s.pending.length < MAX_PENDING) s.pending.push(result);
  persist();
  void flush();
}

let flushing: Promise<void> | null = null;

/** Sends queued results in order. Callers that arrive mid-sync wait for it to finish. */
export function flush(): Promise<void> {
  if (!onlineConfigured || !navigator.onLine) return Promise.resolve();
  flushing ??= send().finally(() => { flushing = null; });
  return flushing;
}

async function send(): Promise<void> {
  try {
    await ensureAccount();
    const s = save();
    while (s.pending.length > 0) {
      try {
        await request('POST', '/v1/results', s.pending[0]);
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 401) {
          s.account = null; // server was reset; register again next time
          persist();
          return;
        }
        // Keep for later unless the server has permanently refused this result.
        if (status !== 400 && status !== 409 && status !== 422) return;
      }
      s.pending.shift();
      persist();
    }
  } catch (error) {
    console.warn('Sync postponed', error);
  }
}

export async function leaderboard(kind: BoardKind, scope: 'global' | 'friends', date: string): Promise<Board> {
  await ensureAccount();
  await flush();
  return request('GET', `/v1/leaderboard?board=${kind}&scope=${scope}&date=${date}`);
}

export async function addFriend(code: string): Promise<{ name: string }> {
  await ensureAccount();
  return request('POST', '/v1/friends', { code });
}
