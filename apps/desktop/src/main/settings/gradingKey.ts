import type { AiKeyProvider } from '@examguard/shared';
import { safeStorage } from 'electron';
import { createSecretBox } from '../resume/secretBox.js';
import { AiKeyStore } from './aiKeyStore.js';

const ENV_NAMES: Record<AiKeyProvider, string> = {
  gemini: 'EG_GEMINI_API_KEY',
  openai: 'EG_OPENAI_API_KEY',
};

/**
 * Dev fallback for an AI key: a variable of the shell that started the app, never a file in the
 * repo. The key saved in Settings (M43, `secrets.bin`) wins over it.
 */
export function envGradingKey(provider: AiKeyProvider): string | null {
  const key = process.env[ENV_NAMES[provider]]?.trim();
  return key ? key : null;
}

/** The profile's AI key store, encrypted with `safeStorage`. */
export function createAiKeyStore(dataDir: () => string): AiKeyStore {
  return new AiKeyStore({
    dataDir,
    box: createSecretBox(safeStorage),
    encryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    envKey: envGradingKey,
  });
}

/** Dev switch: grade with the server's built-in fake instead of an AI (`EG_FAKE_GRADER=1`). */
export function fakeGraderEnabled(): boolean {
  return process.env.EG_FAKE_GRADER === '1';
}
