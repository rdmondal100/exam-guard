import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AiKeyProvider, AiKeyStatus } from '@examguard/shared';
import type { SecretBox } from '../resume/secretBox.js';

export interface AiKeyStoreDeps {
  /** The data folder; the keys live in `<dataDir>/secrets.bin` (data-model). It can move (M44). */
  dataDir: () => string;
  box: SecretBox;
  /** `safeStorage.isEncryptionAvailable()`. */
  encryptionAvailable: () => boolean;
  /** Dev fallback: a variable of the shell that started the app. */
  envKey?: (provider: AiKeyProvider) => string | null;
}

const FIELDS: Record<AiKeyProvider, string> = { gemini: 'geminiApiKey', openai: 'openaiApiKey' };

/**
 * The teacher's AI keys (M43, one per provider since M69): encrypted with `safeStorage` (DPAPI,
 * tied to the Windows user) in `secrets.bin`, never in the database, never logged, never sent back
 * to the renderer. Main hands one to the server over the process port at each grading run. Without
 * encryption nothing is saved: the teacher sees why and the key stays unset.
 */
export class AiKeyStore {
  constructor(private readonly deps: AiKeyStoreDeps) {}

  private get file(): string {
    return join(this.deps.dataDir(), 'secrets.bin');
  }

  /** The key for a grading run: the saved one, else the dev variable. */
  key(provider: AiKeyProvider): string | null {
    return this.stored(provider) ?? this.deps.envKey?.(provider) ?? null;
  }

  status(provider: AiKeyProvider): AiKeyStatus {
    const stored = this.stored(provider) !== null;
    const env = !stored && (this.deps.envKey?.(provider) ?? null) !== null;
    return {
      set: stored || env,
      source: stored ? 'stored' : env ? 'env' : null,
      encryptionAvailable: this.deps.encryptionAvailable(),
    };
  }

  /** Returns false when the key could not be encrypted (nothing is written then). */
  save(provider: AiKeyProvider, apiKey: string): boolean {
    return this.write({ ...this.read(), [FIELDS[provider]]: apiKey });
  }

  /** Removes one provider's key; the file goes with the last one. */
  clear(provider: AiKeyProvider): void {
    const rest = Object.fromEntries(
      Object.entries(this.read()).filter(([field]) => field !== FIELDS[provider]),
    );
    if (Object.keys(rest).length === 0 || !this.write(rest)) rmSync(this.file, { force: true });
  }

  private write(keys: Record<string, unknown>): boolean {
    const sealed = this.deps.box.encrypt(JSON.stringify(keys));
    if (sealed === null) return false;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, sealed, { mode: 0o600 });
    renameSync(tmp, this.file);
    return true;
  }

  private read(): Record<string, unknown> {
    if (!existsSync(this.file)) return {};
    const text = this.deps.box.decrypt(readFileSync(this.file, 'utf8').trim());
    if (text === null) return {};
    try {
      const value: unknown = JSON.parse(text);
      return typeof value === 'object' && value !== null ? { ...value } : {};
    } catch {
      return {};
    }
  }

  private stored(provider: AiKeyProvider): string | null {
    const value = this.read()[FIELDS[provider]];
    return typeof value === 'string' && value.length > 0 ? value : null;
  }
}
