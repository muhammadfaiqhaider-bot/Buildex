import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { PersistenceError, fail } from './errors';
import { migrations as defaultMigrations, type Migration } from './migrations';
import { now } from './util';

export type Db = Database.Database;
const checksum = (sql: string) => createHash('sha256').update(sql).digest('hex');

export function migrate(db: Db, file: string, migrations: Migration[] = defaultMigrations): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations
    (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const applied = db.prepare('SELECT version, checksum FROM schema_migrations ORDER BY version').all() as
    { version: number; checksum: string }[];

  for (const row of applied) {
    const m = migrations.find((x) => x.version === row.version);
    if (!m) fail('STORAGE', 'This database was created by a newer version of the app.');
    else if (checksum(m.sql) !== row.checksum) fail('STORAGE', `Migration ${row.version} was changed after it was applied.`);
  }
  const done = new Set(applied.map((r) => r.version));
  const pending = migrations.filter((m) => !done.has(m.version)).sort((a, b) => a.version - b.version);
  if (pending.length && applied.length && file !== ':memory:') {
    const last = applied[applied.length - 1]!.version;
    db.prepare('VACUUM INTO ?').run(`${file}.pre-migration-v${last}-${Date.now()}.bak`);
  }
  for (const m of pending) {
    try {
      db.transaction(() => {
        db.exec(m.sql);
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?, ?)').run(m.version, m.name, checksum(m.sql), now());
      }).immediate();
    } catch (e) {
      throw new PersistenceError('STORAGE', `Migration ${m.version} (${m.name}) failed.`, { cause: e });
    }
  }
}

export function connect(file: string): Db {
  let db: Db | undefined;
  try {
    db = new Database(file);
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    db.pragma('busy_timeout = 5000');
    migrate(db, file);
    return db;
  } catch (e) {
    db?.close();
    if (e instanceof PersistenceError) throw e;
    throw new PersistenceError('STORAGE', 'Could not open the database.', { cause: e });
  }
}

export function verifyDatabaseFile(file: string): void {
  let db: Db | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') fail('STORAGE', 'The database file is damaged.');
    db.prepare('SELECT version FROM schema_migrations LIMIT 1').get();
  } catch (e) {
    if (e instanceof PersistenceError) throw e;
    throw new PersistenceError('STORAGE', 'This is not a valid backup file.', { cause: e });
  } finally {
    db?.close();
  }
}

/** Call only while the app's database is CLOSED. Keeps the replaced database beside it. */
export function restoreBackup(backupFile: string, databaseFile: string): string | null {
  verifyDatabaseFile(backupFile);
  let kept: string | null = null;
  if (existsSync(databaseFile)) {
    kept = `${databaseFile}.before-restore-${Date.now()}.bak`;
    // VACUUM INTO also captures changes still held in the WAL file.
    const old = new Database(databaseFile);
    try { old.prepare('VACUUM INTO ?').run(kept); } finally { old.close(); }
  }
  for (const suffix of ['-wal', '-shm']) rmSync(databaseFile + suffix, { force: true });
  copyFileSync(backupFile, databaseFile);
  return kept;
}
