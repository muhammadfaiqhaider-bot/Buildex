import { existsSync } from 'node:fs';
import { connect, verifyDatabaseFile, type Db } from './database';
import { PersistenceError, fail } from './errors';
import { CampaignRepository } from './repositories/campaigns';
import { ConsentRepository } from './repositories/consent';
import { ContactRepository } from './repositories/contacts';
import { ContactListRepository } from './repositories/lists';
import { MessageRepository } from './repositories/messages';
import { SettingsRepository } from './repositories/settings';

export * from './types';
export { PersistenceError, type ErrorCode } from './errors';
export { restoreBackup, verifyDatabaseFile } from './database';
export { normalizePhone } from './util';

export function openPersistence(file: string) {
  const db = connect(file);
  const consent = new ConsentRepository(db);
  return {
    contacts: new ContactRepository(db),
    lists: new ContactListRepository(db),
    consent,
    campaigns: new CampaignRepository(db, consent),
    messages: new MessageRepository(db, consent),
    settings: new SettingsRepository(db),
    /** Safe while the app is running. Never overwrites an existing file. */
    async backup(destination: string): Promise<void> {
      if (existsSync(destination)) fail('CONFLICT', 'A file already exists at the backup location.');
      try {
        await db.backup(destination);
      } catch (e) {
        throw new PersistenceError('STORAGE', 'The backup failed.', { cause: e });
      }
      verifyDatabaseFile(destination);
    },
    /** Main-process-only transaction surface for scheduler infrastructure. */
    _database: db as Db,
    close(): void { if (db.open) db.close(); },
  };
}
export type Persistence = ReturnType<typeof openPersistence>;
