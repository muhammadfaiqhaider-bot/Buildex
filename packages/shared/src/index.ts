export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

export type IpcChannel =
  | 'buildex:contacts:list'
  | 'buildex:contacts:get'
  | 'buildex:contacts:save'
  | 'buildex:contacts:delete'
  | 'buildex:lists:list'
  | 'buildex:lists:save'
  | 'buildex:lists:delete'
  | 'buildex:lists:members'
  | 'buildex:consent:record'
  | 'buildex:consent:history'
  | 'buildex:consent:eligibility'
  | 'buildex:campaigns:list'
  | 'buildex:campaigns:get'
  | 'buildex:campaigns:save'
  | 'buildex:campaigns:schedule'
  | 'buildex:campaigns:start'
  | 'buildex:campaigns:cancel'
  | 'buildex:campaigns:snapshot'
  | 'buildex:messages:list'
  | 'buildex:messages:activity'
  | 'buildex:analytics:summary'
  | 'buildex:settings:list'
  | 'buildex:settings:set'
  | 'buildex:provider:webhook';
  | 'buildex:provider:status'
  | 'buildex:provider:configure';
  | 'buildex:whatsapp:status'
  | 'buildex:whatsapp:connect'
  | 'buildex:whatsapp:disconnect';
  | 'buildex:whatsapp:refresh';
  | 'buildex:database:backup'
  | 'buildex:database:integrity';
  | 'buildex:database:restore';
  | 'buildex:queue:status'
  | 'buildex:queue:settings'
  | 'buildex:queue:pause'
  | 'buildex:queue:resume';

export interface BuildexApi {
  invoke<T>(channel: IpcChannel, payload?: unknown): Promise<Result<T>>;
}
