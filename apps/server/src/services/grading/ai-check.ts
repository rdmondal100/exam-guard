import type { AiTestResult, TeacherSettings } from '@examguard/shared';
import { createProvider, type GetAiKey } from './provider-source.js';
import { ProviderError } from './provider.js';
import type { FetchFn } from './providers/http.js';

/** Long enough for Ollama to load a model. */
export const AI_CHECK_TIMEOUT_MS = 120_000;

export type AiCheck = (ai: TeacherSettings['ai']) => Promise<AiTestResult>;

/**
 * "Test connection" (M69): builds the provider as a grading run would and sends one tiny request,
 * so a wrong key, model or address shows before an exam is graded. Nothing about students is sent.
 */
export function createAiCheck(getKey: GetAiKey, fetchFn?: FetchFn): AiCheck {
  return async (ai) => {
    const started = Date.now();
    const signal = AbortSignal.timeout(AI_CHECK_TIMEOUT_MS);
    try {
      const provider = await createProvider(ai, getKey, fetchFn);
      await provider.check(signal);
      return { ok: true, ms: Date.now() - started };
    } catch (e) {
      if (signal.aborted) return { ok: false, message: 'The AI provider did not answer in time' };
      const hint =
        e instanceof ProviderError && e.status === 400
          ? ' (check the API key and the model name)'
          : '';
      return { ok: false, message: `${e instanceof Error ? e.message : String(e)}${hint}` };
    }
  };
}
