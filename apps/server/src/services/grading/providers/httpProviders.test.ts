import { DEFAULT_SETTINGS, type TeacherSettings } from '@examguard/shared';
import { describe, expect, it } from 'vitest';
import { createAiCheck } from '../ai-check.js';
import type { GradingInput } from '../provider.js';
import { settingsSource } from '../provider-source.js';
import type { FetchFn } from './http.js';
import { OLLAMA_CONTEXT, OllamaProvider } from './ollama.js';
import { OpenAiProvider } from './openai.js';

const INPUT: GradingInput = {
  anonId: 'a1',
  question: {
    type: 'written',
    body: 'What is a stack?',
    allowedLanguages: [],
    studentNote: '',
    marks: 2,
    sampleAnswer: 'Last in, first out.',
    sampleLanguage: 'c',
    aiNotes: '',
    criteria: [{ name: 'Idea', maxMarks: 2 }],
  },
  answer: { language: null, content: 'LIFO' },
};

/** A stand-in service: replies in order and remembers what it was sent. */
function service(...replies: [status: number, body: unknown][]) {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] =
    [];
  const fetchFn: FetchFn = (url, init) => {
    sent.push({
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const [status, body] = replies[Math.min(sent.length - 1, replies.length - 1)] ?? [500, null];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { sent, fetchFn };
}

const chatReply = {
  choices: [{ message: { content: '{"ok":1}' } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
};

describe('OpenAI-compatible provider (M69)', () => {
  const make = (fetchFn: FetchFn, apiKey = 'sk-test') =>
    new OpenAiProvider({ apiKey, model: 'm', baseUrl: 'http://ai.test/v1/', fetchFn });

  it('sends the schema and the key, and reads the text and token use', async () => {
    const { sent, fetchFn } = service([200, chatReply]);
    const result = await make(fetchFn).gradeAnswer(INPUT);
    expect(result).toEqual({ text: '{"ok":1}', usage: { inputTokens: 10, outputTokens: 5 } });
    expect(sent[0]?.url).toBe('http://ai.test/v1/chat/completions');
    expect(sent[0]?.headers.authorization).toBe('Bearer sk-test');
    expect(sent[0]?.body.response_format).toMatchObject({ type: 'json_schema' });
  });

  it('asks again with a plain request when the structured one is refused', async () => {
    const { sent, fetchFn } = service([400, {}], [200, chatReply]);
    await make(fetchFn, '').gradeAnswer(INPUT);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.body).not.toHaveProperty('response_format');
    expect(sent[1]?.body).not.toHaveProperty('temperature');
    expect(JSON.stringify(sent[1]?.body)).toContain('Response schema');
    expect(sent[1]?.headers).not.toHaveProperty('authorization');
  });

  it('turns failures into provider errors without the key', async () => {
    const { fetchFn } = service([401, { error: { message: 'bad key sk-test' } }]);
    const error = await make(fetchFn)
      .gradeAnswer(INPUT)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'auth', status: 401 });
    expect(String(error)).not.toContain('sk-test');
    const offline: FetchFn = () => Promise.reject(new Error('ECONNREFUSED'));
    await expect(make(offline).gradeAnswer(INPUT)).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('Ollama provider (M69)', () => {
  const make = (fetchFn: FetchFn) =>
    new OllamaProvider({ model: 'llama3.1:8b', baseUrl: 'http://127.0.0.1:11434', fetchFn });

  it('asks /api/chat for schema output with a large enough context', async () => {
    const { sent, fetchFn } = service([
      200,
      { message: { content: '{"ok":1}' }, prompt_eval_count: 7, eval_count: 3 },
    ]);
    const result = await make(fetchFn).gradeAnswer(INPUT);
    expect(result).toEqual({ text: '{"ok":1}', usage: { inputTokens: 7, outputTokens: 3 } });
    expect(sent[0]?.url).toBe('http://127.0.0.1:11434/api/chat');
    expect(sent[0]?.body).toMatchObject({ stream: false, options: { num_ctx: OLLAMA_CONTEXT } });
  });

  it('sends one request at a time, also after a failure', async () => {
    let running = 0;
    let most = 0;
    let calls = 0;
    const fetchFn: FetchFn = async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      const status = ++calls === 1 ? 500 : 200;
      return new Response(JSON.stringify({ message: { content: 'x' } }), { status });
    };
    const provider = make(fetchFn);
    const results = await Promise.allSettled([1, 2, 3].map(() => provider.gradeAnswer(INPUT)));
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(most).toBe(1);
  });

  it('refuses an answer that would be cut off', async () => {
    const { sent, fetchFn } = service([200, {}]);
    const long = { ...INPUT, answer: { language: null, content: 'x'.repeat(60_000) } };
    await expect(make(fetchFn).gradeAnswer(long)).rejects.toMatchObject({ kind: 'bad_request' });
    expect(sent).toHaveLength(0);
  });
});

describe('connection test (M69)', () => {
  const ai: TeacherSettings['ai'] = { provider: 'ollama', model: 'llama3.1:8b', baseUrl: '' };
  const check = (fetchFn: FetchFn) => createAiCheck(() => Promise.resolve(null), fetchFn);

  it('succeeds when the provider answers one tiny request', async () => {
    const { sent, fetchFn } = service([200, { message: { content: 'OK' } }]);
    await expect(check(fetchFn)(ai)).resolves.toMatchObject({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toMatchObject({ options: { num_predict: 5 } });
  });

  it('says why it failed: a wrong model, no server, no key', async () => {
    const wrong = await check(service([404, {}]).fetchFn)(ai);
    expect(wrong).toMatchObject({ ok: false, message: expect.stringContaining('model name') });
    const offline = await check(() => Promise.reject(new Error('ECONNREFUSED')))(ai);
    expect(offline).toEqual({ ok: false, message: 'Could not reach the AI provider' });
    const { sent, fetchFn } = service([200, chatReply]);
    const noKey = await check(fetchFn)({ ...ai, provider: 'openai' });
    expect(noKey).toMatchObject({ ok: false, message: expect.stringContaining('API key') });
    expect(sent).toHaveLength(0);
  });
});

describe('settingsSource (M69)', () => {
  const source = (ai: Partial<TeacherSettings['ai']>, key: string | null = null) =>
    settingsSource(
      () => ({ ...DEFAULT_SETTINGS.ai, ...ai }),
      () => Promise.resolve(key),
    );

  it('needs a key for Gemini and OpenAI, not for Ollama or another address', async () => {
    await expect(source({}).create()).rejects.toMatchObject({ code: 'no_api_key' });
    await expect(source({ provider: 'openai' }).create()).rejects.toMatchObject({
      code: 'no_api_key',
    });
    await expect(source({ provider: 'ollama', model: 'x' }).create()).resolves.toMatchObject({
      id: 'ollama',
    });
    const local = source({ provider: 'openai', baseUrl: 'http://127.0.0.1:1234/v1' });
    expect(local.id).toBe('openai');
    await expect(local.create()).resolves.toMatchObject({ id: 'openai' });
  });
});
