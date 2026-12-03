import { z } from 'zod';
import { PROMPT_VERSION, RESPONSE_JSON_SCHEMA, SYSTEM_PROMPT, buildUserPrompt } from '../prompt.js';
import {
  CHECK_PROMPT,
  ProviderError,
  type CheckableProvider,
  type GradingInput,
  type GradingOptions,
  type ProviderResult,
} from '../provider.js';
import { postJson, trimUrl, type FetchFn } from './http.js';

const ReplySchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })),
  usage: z
    .object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() })
    .nullish(),
});

export interface OpenAiOptions {
  /** Empty for a compatible local service that takes no key. */
  apiKey: string;
  model: string;
  baseUrl: string;
  /** Tests only. */
  fetchFn?: FetchFn;
}

/**
 * OpenAI, or any service with the same `/chat/completions` API (M69). Asks for JSON matching the
 * response schema; a service or model that refuses that request (400) is asked again with only the
 * messages, the schema written into the instruction.
 */
export class OpenAiProvider implements CheckableProvider {
  readonly id = 'openai';
  readonly model: string;
  readonly promptVersion = PROMPT_VERSION;

  constructor(private readonly options: OpenAiOptions) {
    this.model = options.model;
  }

  async check(signal?: AbortSignal): Promise<void> {
    await this.chat({ messages: [{ role: 'user', content: CHECK_PROMPT }] }, signal);
  }

  async gradeAnswer(input: GradingInput, options: GradingOptions = {}): Promise<ProviderResult> {
    const user = { role: 'user', content: buildUserPrompt(input, options) };
    try {
      return await this.chat(
        {
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, user],
          temperature: 0.1,
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'grade', schema: RESPONSE_JSON_SCHEMA },
          },
        },
        options.signal,
      );
    } catch (e) {
      if (!(e instanceof ProviderError) || e.status !== 400) throw e;
      const system = `${SYSTEM_PROMPT}\n\nResponse schema:\n${JSON.stringify(RESPONSE_JSON_SCHEMA)}`;
      return this.chat({ messages: [{ role: 'system', content: system }, user] }, options.signal);
    }
  }

  private async chat(
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
  ): Promise<ProviderResult> {
    const { apiKey, baseUrl, fetchFn = fetch } = this.options;
    const json = await postJson(
      `${trimUrl(baseUrl)}/chat/completions`,
      { model: this.model, ...body },
      { fetchFn, signal, headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} },
    );
    const reply = ReplySchema.safeParse(json);
    if (!reply.success) {
      throw new ProviderError('server', 'The AI provider sent an unexpected reply');
    }
    const usage = reply.data.usage;
    return {
      // No text (for example a refusal) fails validation and is retried like bad JSON.
      text: reply.data.choices[0]?.message.content ?? '',
      ...(usage
        ? {
            usage: {
              ...(usage.prompt_tokens !== undefined ? { inputTokens: usage.prompt_tokens } : {}),
              ...(usage.completion_tokens !== undefined
                ? { outputTokens: usage.completion_tokens }
                : {}),
            },
          }
        : {}),
    };
  }
}
