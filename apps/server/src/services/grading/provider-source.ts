import {
  DEFAULT_AI_BASE_URLS,
  type AiKeyProvider,
  type GradingProviderId,
  type TeacherSettings,
} from '@examguard/shared';
import { ApiError } from '../../utils/ApiError.js';
import { GeminiProvider } from './providers/gemini.js';
import { OllamaProvider } from './providers/ollama.js';
import { OpenAiProvider } from './providers/openai.js';
import { SyntheticProvider } from './providers/synthetic.js';
import type { CheckableProvider, GradingProvider } from './provider.js';
import type { FetchFn } from './providers/http.js';

/** Builds the grader for one grading run (M38). */
export interface ProviderSource {
  readonly id: GradingProviderId;
  create(): Promise<GradingProvider>;
}

/** A refusal before grading starts, sent as the HTTP error. */
export class GradingError extends ApiError {
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(status, code, message, details);
    this.name = 'GradingError';
  }
}

const KEY_NAMES: Record<AiKeyProvider, string> = { gemini: 'Gemini', openai: 'OpenAI' };

export type GetAiKey = (provider: AiKeyProvider) => Promise<string | null>;

/**
 * The provider for some AI settings, with its key asked from main now, so it lives only in memory
 * while it is used. Gemini and OpenAI need one (422 `no_api_key`); a compatible service at another
 * address may go without, and Ollama takes none.
 */
export async function createProvider(
  { provider, model, baseUrl }: TeacherSettings['ai'],
  getKey: GetAiKey,
  fetchFn?: FetchFn,
): Promise<CheckableProvider> {
  const requireKey = async (name: AiKeyProvider): Promise<string> => {
    const apiKey = await getKey(name);
    if (apiKey) return apiKey;
    throw new GradingError(
      422,
      'no_api_key',
      `No ${KEY_NAMES[name]} API key is set. Add one in Settings → AI grading.`,
    );
  };
  const http = fetchFn ? { fetchFn } : {};
  switch (provider) {
    case 'gemini':
      return new GeminiProvider({ apiKey: await requireKey('gemini'), model });
    case 'openai': {
      const apiKey = baseUrl ? ((await getKey('openai')) ?? '') : await requireKey('openai');
      const url = baseUrl || DEFAULT_AI_BASE_URLS.openai;
      return new OpenAiProvider({ apiKey, model, baseUrl: url, ...http });
    }
    case 'ollama':
      return new OllamaProvider({
        model,
        baseUrl: baseUrl || DEFAULT_AI_BASE_URLS.ollama,
        ...http,
      });
  }
}

/** The provider chosen in Settings (M43, M69), read at the start of each run (and on resume). */
export function settingsSource(ai: () => TeacherSettings['ai'], getKey: GetAiKey): ProviderSource {
  return {
    get id() {
      return ai().provider;
    },
    create: () => createProvider(ai(), getKey),
  };
}

/** The dev-only fake grader (`EG_FAKE_GRADER=1`): plausible marks, no network. */
export function syntheticSource(delayMs?: number): ProviderSource {
  return { id: 'fake', create: () => Promise.resolve(new SyntheticProvider(delayMs)) };
}

/** Always the same provider (tests pass a `FakeProvider`). */
export function fixedSource(
  provider: GradingProvider,
  id: GradingProviderId = 'fake',
): ProviderSource {
  return { id, create: () => Promise.resolve(provider) };
}
