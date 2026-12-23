import { config } from '../config.js';
import { PostgresAdapter } from './postgres.js';
import { SqliteAdapter } from './sqlite.js';
import type { Database } from './types.js';

export async function createDatabase(): Promise<Database> {
  const db: Database = config.databaseUrl
    ? new PostgresAdapter(config.databaseUrl)
    : new SqliteAdapter(config.sqlitePath);
  await db.init();
  console.log(`[db] Connected using ${db.kind}${db.kind === 'sqlite' ? ` (${config.sqlitePath})` : ''}`);
  return db;
}

export type { Database } from './types.js';
