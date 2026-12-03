import { describe, expect, it } from 'vitest';
import { AiKeySetRequestSchema } from '../app/ai-key.js';
import { RUN_LIMITS } from '../app/runner.js';
import {
  DEFAULT_RUN_LIMITS,
  DEFAULT_SETTINGS,
  RunLimitsSchema,
  SettingsPatchSchema,
  TeacherSettingsSchema,
} from './settings.js';

describe('settings schemas (M43)', () => {
  it('the defaults are valid and keep the old run-limit constants', () => {
    expect(TeacherSettingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_RUN_LIMITS).toEqual({
      timeMs: RUN_LIMITS.timeMs,
      outputBytes: RUN_LIMITS.outputBytes,
    });
  });

  it('reads an old snapshot that still has memory and process limits', () => {
    const old = { ...DEFAULT_RUN_LIMITS, memoryMb: 256, processes: 8 };
    expect(RunLimitsSchema.parse(old)).toEqual(DEFAULT_RUN_LIMITS);
  });

  it('refuses limits out of range, unknown providers and odd model names', () => {
    expect(RunLimitsSchema.safeParse({ ...DEFAULT_RUN_LIMITS, timeMs: 1000 }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ ai: { provider: 'other', model: 'x' } }).success).toBe(
      false,
    );
    expect(
      SettingsPatchSchema.safeParse({ ai: { provider: 'gemini', model: 'a b' } }).success,
    ).toBe(false);
    expect(SettingsPatchSchema.safeParse({ server: { studentPort: 80 } }).success).toBe(false);
    expect(SettingsPatchSchema.parse({})).toEqual({});
  });

  it('takes every provider, Ollama model tags and only web addresses (M69)', () => {
    const ai = { provider: 'ollama', model: 'qwen2.5-coder:7b' };
    expect(SettingsPatchSchema.parse({ ai }).ai).toEqual({ ...ai, baseUrl: '' });
    for (const baseUrl of ['http://127.0.0.1:11434', 'https://openrouter.ai/api/v1']) {
      expect(SettingsPatchSchema.safeParse({ ai: { ...ai, baseUrl } }).success).toBe(true);
    }
    for (const baseUrl of ['localhost:11434', 'file:///c:/x', 'http://a b']) {
      expect(SettingsPatchSchema.safeParse({ ai: { ...ai, baseUrl } }).success).toBe(false);
    }
  });

  it('accepts a plausible API key but not one with spaces', () => {
    expect(
      AiKeySetRequestSchema.safeParse({ provider: 'gemini', apiKey: ' AIzaSyD-abc_123456 ' })
        .success,
    ).toBe(true);
    expect(
      AiKeySetRequestSchema.safeParse({ provider: 'openai', apiKey: 'sk-a bc 123456' }).success,
    ).toBe(false);
  });
});
