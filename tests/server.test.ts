import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.ts';
import { generateLevel } from '../src/engine/generator.ts';
import { levelSpec, dailySpec } from '../src/engine/difficulty.ts';
import { solve } from '../src/engine/solver.ts';
import { dayKey } from '../src/meta/dates.ts';
import type { AddressInfo } from 'node:net';
import type { LevelSpec } from '../src/engine/types.ts';

const server = createApp(':memory:', { ratePerMinute: 1000 });
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

function result(spec: LevelSpec) {
  const level = generateLevel(spec);
  const log = solve(level).order.map((id, i) => [id, (i + 1) * 300] as [number, number]);
  return { seed: level.seed, log, ms: log.length * 300 + 100, stars: 3, date: dayKey() };
}

test('accepts genuine results and rejects forged ones', async () => {
  const ann = (await call('POST', '/v1/players', undefined, { name: 'Ann' })).body;
  const bob = (await call('POST', '/v1/players', undefined, { name: 'Bob<script>' })).body;
  const one = result(levelSpec(1));
  const two = result(levelSpec(2));
  const nine = result(levelSpec(9));

  assert.equal((await call('POST', '/v1/results', undefined, one)).status, 401);
  assert.equal((await call('POST', '/v1/results', 'forged', one)).status, 401);
  assert.equal((await call('POST', '/v1/results', ann.token, nine)).status, 409, 'cannot skip far ahead');
  assert.equal((await call('POST', '/v1/results', ann.token, { ...one, ms: 50 })).status, 422, 'too fast');
  assert.equal((await call('POST', '/v1/results', ann.token, { ...one, log: one.log.slice(1) })).status, 422, 'missing move');
  assert.equal((await call('POST', '/v1/results', ann.token, { ...one, log: one.log.map(([, t]) => [0, t]) })).status, 422);
  assert.equal((await call('POST', '/v1/results', ann.token, { ...one, seed: 'v1:L:9999:0' })).status, 409);
  assert.equal((await call('POST', '/v1/results', ann.token, { ...one, seed: 'nope' })).status, 422);
  assert.equal((await call('POST', '/v1/results', ann.token, one)).body.accepted, true);
  assert.equal((await call('POST', '/v1/results', ann.token, one)).body.duplicate, true);
  assert.equal((await call('POST', '/v1/results', ann.token, two)).body.accepted, true);
  assert.equal((await call('POST', '/v1/results', bob.token, one)).body.accepted, true);
  assert.equal((await call('POST', '/v1/results', bob.token, result(dailySpec(dayKey())))).body.accepted, true);
  assert.equal((await call('POST', '/v1/results', bob.token, result(dailySpec('2001-01-01')))).status, 422);

  const top = (await call('GET', '/v1/leaderboard?board=level&scope=global', bob.token)).body;
  assert.deepEqual(top.rows.map((r: any) => [r.name, r.value, r.rank]), [['Ann', 2, 1], ['Bobscript', 1, 2]]);
  assert.equal(top.me.rank, 2);
  const daily = (await call('GET', `/v1/leaderboard?board=daily&date=${dayKey()}`, ann.token)).body;
  assert.equal(daily.total, 1);
  assert.equal(daily.me, null);
  assert.equal((await call('GET', '/v1/leaderboard?board=weekly', ann.token)).body.rows[0].value, 6);

  const alone = (await call('GET', '/v1/leaderboard?board=solved&scope=friends', ann.token)).body;
  assert.equal(alone.total, 1);
  assert.equal((await call('POST', '/v1/friends', ann.token, { code: 'ZZZZZZZZ' })).status, 404);
  assert.equal((await call('POST', '/v1/friends', ann.token, { code: bob.friendCode })).body.name, 'Bobscript');
  assert.equal((await call('GET', '/v1/leaderboard?board=solved&scope=friends', ann.token)).body.total, 2);

  assert.equal((await call('DELETE', '/v1/players/me', bob.token)).status, 200);
  assert.equal((await call('GET', '/v1/leaderboard?board=level', ann.token)).body.total, 1);
});
