import { ProviderError, errorKindForStatus } from '../provider.js';

export type FetchFn = typeof fetch;

export interface PostOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal | undefined;
  fetchFn: FetchFn;
}

/**
 * One JSON call to an AI service over HTTP (M69). Failures become `ProviderError`s so the pipeline
 * knows which ones to retry. Neither the key nor the service's reply text goes into the message.
 */
export async function postJson(url: string, body: unknown, options: PostOptions): Promise<unknown> {
  let response: Response;
  try {
    response = await options.fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...options.headers },
      body: JSON.stringify(body),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch {
    throw new ProviderError('network', 'Could not reach the AI provider');
  }
  if (!response.ok) {
    const kind = errorKindForStatus(response.status);
    const hint =
      kind === 'auth'
        ? ' (check the API key)'
        : response.status === 404
          ? ' (check the model name and base URL)'
          : '';
    throw new ProviderError(
      kind,
      `The AI provider answered ${response.status}${hint}`,
      response.status,
    );
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new ProviderError('server', 'The AI provider sent an unreadable reply');
  }
}

/** The address without trailing slashes, so a path can be added. */
export const trimUrl = (url: string): string => url.replace(/\/+$/, '');
