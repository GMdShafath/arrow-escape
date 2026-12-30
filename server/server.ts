import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 8787);
const dbPath = resolve(process.env.DB_PATH ?? 'server/data/arrowx.db');
mkdirSync(dirname(dbPath), { recursive: true });
createApp(dbPath).listen(port, () => console.log(`ArrowX leaderboard on :${port} (${dbPath})`));
