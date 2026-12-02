// The transaction helper: one command = one transaction (design §9 item 1). better-sqlite3 is
// synchronous, so nothing else runs between BEGIN and COMMIT in this process; IMMEDIATE takes the write
// lock up front so a second connection (none today) could never interleave. A throw rolls back.
import type { Db } from './db.ts';

export function transact<T>(db: Db, fn: () => T): T {
  if (db.inTransaction) return db.transaction(fn)(); // nested: a savepoint
  return db.transaction(fn).immediate();
}
