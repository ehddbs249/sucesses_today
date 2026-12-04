import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type Tokens, type TokenStore } from './client';

function memoryStore(initial: Tokens | null): TokenStore & { value: Tokens | null } {
  return {
    value: initial,
    get() {
      return this.value;
    },
    set(tokens) {
      this.value = tokens;
    },
  };
}

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const authHeader = (init?: RequestInit) =>
  (init?.headers as Record<string, string> | undefined)?.Authorization;

describe('createApiClient', () => {
  it('refreshes once on 401 and retries every pending request with the new token', async () => {
    const tokens = memoryStore({ accessToken: 'old', refreshToken: 'r1' });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        return json(200, { accessToken: 'new', refreshToken: 'r2', user: {} });
      }
      return authHeader(init) === 'Bearer new' ? json(200, []) : json(401);
    });
    const api = createApiClient({ baseUrl: '', tokens, fetch: fetchMock as typeof fetch });

    await expect(Promise.all([api.tasks.list(), api.tasks.list()])).resolves.toEqual([[], []]);

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'));
    expect(refreshCalls).toHaveLength(1);
    expect(tokens.value).toEqual({ accessToken: 'new', refreshToken: 'r2' });
  });

  it('clears tokens and throws when refresh fails', async () => {
    const tokens = memoryStore({ accessToken: 'old', refreshToken: 'bad' });
    const fetchMock = vi.fn(async () => json(401, { message: 'Unauthorized' }));
    const api = createApiClient({ baseUrl: '', tokens, fetch: fetchMock as typeof fetch });

    await expect(api.tasks.list()).rejects.toMatchObject({ status: 401 });
    expect(tokens.value).toBeNull();
  });

  it('stores tokens on login and builds query strings', async () => {
    const tokens = memoryStore(null);
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/auth/login')
        ? json(200, { accessToken: 'a', refreshToken: 'r', user: { id: '1' } })
        : json(200, []),
    );
    const api = createApiClient({ baseUrl: 'http://x', tokens, fetch: fetchMock as typeof fetch });

    await expect(api.auth.login({ email: 'a@b.c', password: 'pw' })).resolves.toEqual({ id: '1' });
    expect(tokens.value).toEqual({ accessToken: 'a', refreshToken: 'r' });

    await api.tasks.list({ from: '2026-12-01', to: '2026-12-31', completed: false });
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://x/tasks?from=2026-12-01&to=2026-12-31&completed=false',
      expect.anything(),
    );
  });

  it('exposes server error messages', async () => {
    const tokens = memoryStore(null);
    const fetchMock = vi.fn(async () => json(409, { message: 'Email already registered' }));
    const api = createApiClient({ baseUrl: '', tokens, fetch: fetchMock as typeof fetch });

    const error = await api.auth.signup({ email: 'a@b.c', password: 'password1' }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe('Email already registered');
  });
});
