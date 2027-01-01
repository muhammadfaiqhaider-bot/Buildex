export type ErrorCode = 'VALIDATION' | 'DUPLICATE' | 'NOT_FOUND' | 'CONFLICT' | 'STORAGE';

export class PersistenceError extends Error {
  constructor(readonly code: ErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PersistenceError';
  }
}

export const fail = (code: ErrorCode, message: string): never => {
  throw new PersistenceError(code, message);
};

/** Runs a database operation and hides driver errors (and SQL text) from callers. */
export function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PersistenceError) throw e;
    const code = String((e as { code?: string }).code ?? '');
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY')
      throw new PersistenceError('DUPLICATE', 'This record already exists.', { cause: e });
    if (code.startsWith('SQLITE_CONSTRAINT'))
      throw new PersistenceError('CONFLICT', 'The change conflicts with related data.', { cause: e });
    throw new PersistenceError('STORAGE', 'The database operation failed.', { cause: e });
  }
}
