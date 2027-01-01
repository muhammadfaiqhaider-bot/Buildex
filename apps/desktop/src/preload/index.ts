import { contextBridge, ipcRenderer } from 'electron';
import type { IpcChannel, Result } from '../../../../packages/shared/src';

contextBridge.exposeInMainWorld('buildex', {
  invoke: <T>(channel: IpcChannel, payload?: unknown): Promise<Result<T>> =>
    ipcRenderer.invoke(channel, payload),
});
