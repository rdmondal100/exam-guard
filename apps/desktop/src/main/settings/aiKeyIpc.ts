import { ipcMain } from 'electron';
import { AiKeyRequestSchema, AiKeySetRequestSchema, type AiKeyStatus } from '@examguard/shared';
import { IPC } from '../../shared/ipcChannels.js';
import type { AiKeyStore } from './aiKeyStore.js';

interface AiKeyIpcDeps {
  store: AiKeyStore;
  isTeacher: () => boolean;
}

/**
 * Teacher mode (M43): save, clear and ask about a provider's AI key. The key itself only ever goes
 * renderer → main; the answers carry the status, never the key.
 */
export function registerAiKeyIpc({ store, isTeacher }: AiKeyIpcDeps): void {
  const guard = () => {
    if (!isTeacher()) throw new Error('The AI key is for Teacher mode');
  };
  ipcMain.handle(IPC.aiKeyStatus, (_event, payload: unknown): AiKeyStatus => {
    guard();
    return store.status(AiKeyRequestSchema.parse(payload).provider);
  });
  ipcMain.handle(IPC.aiKeySet, (_event, payload: unknown): AiKeyStatus => {
    guard();
    const { provider, apiKey } = AiKeySetRequestSchema.parse(payload);
    if (!store.save(provider, apiKey)) {
      throw new Error('Windows could not encrypt the key on this PC, so it was not saved.');
    }
    return store.status(provider);
  });
  ipcMain.handle(IPC.aiKeyClear, (_event, payload: unknown): AiKeyStatus => {
    guard();
    const { provider } = AiKeyRequestSchema.parse(payload);
    store.clear(provider);
    return store.status(provider);
  });
}
