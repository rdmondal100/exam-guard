import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSecretBox, type SafeStorageLike } from '../resume/secretBox.js';
import { AiKeyStore } from './aiKeyStore.js';

/** A stand-in for DPAPI: reversible, but the plain text never appears in the bytes. */
const fakeStorage = (available = true): SafeStorageLike => ({
  isEncryptionAvailable: () => available,
  encryptString: (t) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0x5a)),
  decryptString: (d) => Buffer.from([...d].map((b) => b ^ 0x5a)).toString('utf8'),
});

const KEY = 'AIzaSyD-test-key-1234567890';
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'eg-key-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const store = (storage = fakeStorage(), envKey: string | null = null) =>
  new AiKeyStore({
    dataDir: () => dir,
    box: createSecretBox(storage),
    encryptionAvailable: () => storage.isEncryptionAvailable(),
    envKey: () => envKey,
  });

describe('AI key store (M43)', () => {
  it('saves the key encrypted and reads it back; the file never holds the text', () => {
    const s = store();
    expect(s.status('gemini')).toEqual({ set: false, source: null, encryptionAvailable: true });
    expect(s.save('gemini', KEY)).toBe(true);
    expect(readFileSync(join(dir, 'secrets.bin'), 'utf8')).not.toContain(KEY);
    expect(store().key('gemini')).toBe(KEY);
    expect(store().status('gemini')).toMatchObject({ set: true, source: 'stored' });
    s.clear('gemini');
    expect(s.key('gemini')).toBeNull();
  });

  it('falls back to the dev variable, and the saved key wins over it', () => {
    expect(store(fakeStorage(), 'env-key-value').status('gemini')).toMatchObject({ source: 'env' });
    const s = store(fakeStorage(), 'env-key-value');
    s.save('gemini', KEY);
    expect(s.key('gemini')).toBe(KEY);
  });

  it('keeps one key per provider (M69)', () => {
    const s = store();
    s.save('gemini', KEY);
    s.save('openai', 'sk-another-key-123');
    expect(s.key('openai')).toBe('sk-another-key-123');
    s.clear('openai');
    expect(s.key('openai')).toBeNull();
    expect(s.key('gemini')).toBe(KEY);
    s.clear('gemini');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('writes nothing when encryption is not available', () => {
    const s = store(fakeStorage(false));
    expect(s.save('gemini', KEY)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
    expect(s.status('gemini')).toEqual({ set: false, source: null, encryptionAvailable: false });
  });
});
