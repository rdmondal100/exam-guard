import { z } from 'zod';
import { PROMPT_VERSION, RESPONSE_JSON_SCHEMA, SYSTEM_PROMPT, buildUserPrompt } from '../prompt.js';
import {
  ProviderError,
  type GradingInput,
  type GradingOptions,
  type GradingProvider,
  type ProviderResult,
} from '../provider.js';
import { postJson, trimUrl, type FetchFn } from './http.js';

/** Ollama's own default context is small and silently cuts long prompts, so it is set. */
export const OLLAMA_CONTEXT = 16_384;
/** About 3 characters a token for code, leaving room for the reply. */
const MAX_PROMPT_CHARS = (OLLAMA_CONTEXT - 2048) * 3;

const ReplySchema = z.object({
  message: z.object({ content: z.string() }),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
});

export interface OllamaOptions {
  model: string;
  baseUrl: string;
  /** Tests only. */
  fetchFn?: FetchFn;
}

/**
 * A model served by Ollama (M69): its `/api/chat` with the response schema as the output format.
 * Requests go one at a time: a local model is slow, and one waiting its turn inside Ollama would
 * run into the HTTP client's reply timeout.
 */
export class OllamaProvider implements GradingProvider {
  readonly id = 'ollama';
  readonly model: string;
  readonly promptVersion = PROMPT_VERSION;
  /** Settles when the request before the next one is done. */
  private previous: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: OllamaOptions) {
    this.model = options.model;
  }

  gradeAnswer(input: GradingInput, options: GradingOptions = {}): Promise<ProviderResult> {
    const result = this.previous.then(() => this.ask(input, options));
    this.previous = result.catch(() => undefined);
    return result;
  }

  private async ask(input: GradingInput, options: GradingOptions): Promise<ProviderResult> {
    const prompt = buildUserPrompt(input, options);
    if (SYSTEM_PROMPT.length + prompt.length > MAX_PROMPT_CHARS) {
      throw new ProviderError('bad_request', 'This answer is too long for the local model');
    }
    const { baseUrl, fetchFn = fetch } = this.options;
    const json = await postJson(
      `${trimUrl(baseUrl)}/api/chat`,
      {
        model: this.model,
        stream: false,
        format: RESPONSE_JSON_SCHEMA,
        options: { temperature: 0.1, num_ctx: OLLAMA_CONTEXT },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
      },
      { fetchFn, signal: options.signal },
    );
    const reply = ReplySchema.safeParse(json);
    if (!reply.success) throw new ProviderError('server', 'Ollama sent an unexpected reply');
    const { message, prompt_eval_count: inputTokens, eval_count: outputTokens } = reply.data;
    return {
      text: message.content,
      usage: {
        ...(inputTokens !== undefined ? { inputTokens } : {}),
        ...(outputTokens !== undefined ? { outputTokens } : {}),
      },
    };
  }
}
