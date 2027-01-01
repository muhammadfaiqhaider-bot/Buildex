import type { Db } from '../database';
import { fail, guard } from '../errors';
import { now, required } from '../util';

export class SettingsRepository {
  constructor(private db: Db) {}
  get(key: string): string | null {
    return guard(() => (this.db.prepare('SELECT value FROM app_settings WHERE key=?').get(key) as { value: string } | undefined)?.value ?? null);
  }
  getAll(): Record<string, string> {
    return guard(() => Object.fromEntries((this.db.prepare('SELECT key, value FROM app_settings ORDER BY key').all() as
      { key: string; value: string }[]).map((r) => [r.key, r.value])));
  }
  set(key: string, value: string): void {
    const k = required(key, 'Setting name', 100);
    if (/token|secret|password|api[_-]?key|credential/i.test(k)) fail('VALIDATION', 'Secrets must not be stored in the database.');
    guard(() => this.db.prepare(`INSERT INTO app_settings VALUES (?,?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).run(k, String(value), now()));
  }
}
