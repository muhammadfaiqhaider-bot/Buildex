import { app, safeStorage } from 'electron';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
}

export class CredentialStore {
  private readonly file: string;

  constructor() {
    const directory = join(app.getPath('userData'), 'secure');
    mkdirSync(directory, { recursive: true });
    this.file = join(directory, 'provider.bin');
  }

  save(credentials: WhatsAppCredentials): void {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure credential storage is unavailable on this system.');
    }
    const encrypted = safeStorage.encryptString(JSON.stringify(credentials));
    writeFileSync(this.file, encrypted, { flag: 'w' });
  }

  load(): WhatsAppCredentials | null {
    if (!existsSync(this.file) || !safeStorage.isEncryptionAvailable()) return null;
    try {
      const parsed = JSON.parse(safeStorage.decryptString(readFileSync(this.file))) as Partial<WhatsAppCredentials>;
      if (typeof parsed.phoneNumberId === 'string' && typeof parsed.accessToken === 'string') {
        return {
          phoneNumberId: parsed.phoneNumberId,
          accessToken: parsed.accessToken,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  clear(): void {
    if (existsSync(this.file)) writeFileSync(this.file, Buffer.alloc(0));
  }
}
