// Opening the database and applying migrations (design §4: WAL, foreign_keys=ON, busy_timeout;
// numbered migrations applied at boot). Hand-written SQL through better-sqlite3; no ORM.
import Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StoreEnv } from './env.ts';

export type Db = Database.Database;

const MIGRATIONS_DIR = join(import.meta.dirname, 'migrations');

/** Open a database file, or ':memory:', with the design's pragmas. */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  return db;
}

/**
 * Apply every numbered migration above the database's `user_version`, in order, each in its own
 * transaction. Tracking migrations in `PRAGMA user_version` keeps the schema at design §4's 16 tables.
 */
export function migrate(db: Db): string[] {
  const current = db.pragma('user_version', { simple: true }) as number;
  const pending = readdirSync(MIGRATIONS_DIR)
    .map((name) => ({ name, number: Number(/^(\d{3})_[a-z0-9_]+\.sql$/.exec(name)?.[1] ?? NaN) }))
    .filter((m) => Number.isInteger(m.number) && m.number > current)
    .sort((a, b) => a.number - b.number);
  for (const m of pending) {
    const sql = readFileSync(join(MIGRATIONS_DIR, m.name), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${m.number}`);
    })();
  }
  return pending.map((m) => m.name);
}

/**
 * The store handle commands and queries receive from the composition root: the database plus the
 * environment they need (config, baseline loader, reset hooks, display lookups; see env.ts, CCR-1).
 */
export interface Store {
  readonly db: Db;
  readonly env: StoreEnv;
}

export function openStore(path: string, env: StoreEnv): Store {
  const db = openDatabase(path);
  migrate(db);
  return { db, env };
}
