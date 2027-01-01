import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { PersistenceError } from '../../../../../src/errors';
import type { IpcChannel, Result } from '../../../../../packages/shared/src';

type Handler = (payload: unknown) => unknown | Promise<unknown>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requireString(value: unknown, name: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim()) throw new PersistenceError('VALIDATION', `${name} is required.`);
  if (value.length > max) throw new PersistenceError('VALIDATION', `${name} is too long.`);
  return value.trim();
}

export function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function safeError(error: unknown): Result<never>['error'] {
  if (error instanceof PersistenceError) return { code: error.code, message: error.message };
  return { code: 'STORAGE', message: 'The operation could not be completed.' };
}

export function registerIpc(channel: IpcChannel, handler: Handler): void {
  ipcMain.handle(channel, async (_event: IpcMainInvokeEvent, payload?: unknown) => {
    try {
      return { ok: true, data: await handler(payload) } as Result<unknown>;
    } catch (error) {
      return { ok: false, error: safeError(error) } as Result<never>;
    }
  });
}
