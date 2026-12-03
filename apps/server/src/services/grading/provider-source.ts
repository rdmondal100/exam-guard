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
import type { GradingProvider } from './provider.js';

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
 * The provider chosen in Settings (M43, M69), read at the start of each run (and on resume). The
 * key is asked from main then, so it lives only in memory while grading. Gemini and OpenAI need
 * one (422 `no_api_key`); a compatible service at another address may go without, and Ollama
 * takes none.
 */
export function settingsSource(ai: () => TeacherSettings['ai'], getKey: GetAiKey): ProviderSource {
  const requireKey = async (provider: AiKeyProvider): Promise<string> => {
    const apiKey = await getKey(provider);
    if (apiKey) return apiKey;
    throw new GradingError(
      422,
      'no_api_key',
      `No ${KEY_NAMES[provider]} API key is set. Add one in Settings → AI grading.`,
    );
  };
  return {
    get id() {
      return ai().provider;
    },
    create: async () => {
      const { provider, model, baseUrl } = ai();
      switch (provider) {
        case 'gemini':
          return new GeminiProvider({ apiKey: await requireKey('gemini'), model });
        case 'openai': {
          const apiKey = baseUrl ? ((await getKey('openai')) ?? '') : await requireKey('openai');
          return new OpenAiProvider({
            apiKey,
            model,
            baseUrl: baseUrl || DEFAULT_AI_BASE_URLS.openai,
          });
        }
        case 'ollama':
          return new OllamaProvider({ model, baseUrl: baseUrl || DEFAULT_AI_BASE_URLS.ollama });
      }
    },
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
