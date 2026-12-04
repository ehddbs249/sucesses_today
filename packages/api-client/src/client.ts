import type {
  AuthTokensDto,
  CategoryDto,
  ChangePasswordInput,
  Page,
  UpcomingReminderDto,
  CreateCategoryInput,
  CreateTagInput,
  CreateTaskInput,
  LoginInput,
  SignupInput,
  TagDto,
  TaskDto,
  UpdateCategoryInput,
  UpdateTagInput,
  UpdateTaskInput,
  UserDto,
} from '@todo/shared';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

/** 토큰 저장 방식은 플랫폼마다 다르므로(localStorage, SecureStore 등) 주입받는다. */
export interface TokenStore {
  get(): Tokens | null;
  set(tokens: Tokens | null): void;
}

export interface ApiClientOptions {
  baseUrl: string;
  tokens: TokenStore;
  fetch?: typeof fetch;
}

export interface TaskListParams {
  from?: string;
  to?: string;
  completed?: boolean;
  /** 미완료 + 이 시각 이후 완료한 할일만 */
  completedAfter?: string;
}

export interface ArchiveParams {
  before: string;
  q?: string;
  cursor?: string;
  limit?: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(extractMessage(body) ?? `Request failed with status ${status}`);
  }
}

function extractMessage(body: unknown): string | undefined {
  if (body && typeof body === 'object' && 'message' in body) {
    const { message } = body as { message: unknown };
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.join(', ');
  }
  return undefined;
}

type Json = Record<string, unknown> | unknown[];

// JSON 직렬화 시 Date는 ISO 문자열이 된다.
type Body =
  | Json
  | CreateTaskInput
  | UpdateTaskInput
  | SignupInput
  | LoginInput
  | CreateCategoryInput
  | UpdateCategoryInput
  | CreateTagInput
  | UpdateTagInput
  | ChangePasswordInput;

export function createApiClient({ baseUrl, tokens, fetch: fetchImpl = fetch }: ApiClientOptions) {
  // 동시에 여러 요청이 401을 받아도 refresh는 한 번만 한다. (refresh 토큰은 1회용)
  let refreshing: Promise<boolean> | null = null;

  async function send(method: string, path: string, body: Body | undefined, auth: boolean) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const access = tokens.get()?.accessToken;
    if (auth && access) headers.Authorization = `Bearer ${access}`;

    return fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function refresh(): Promise<boolean> {
    const current = tokens.get();
    if (!current) return false;
    const res = await send('POST', '/auth/refresh', { refreshToken: current.refreshToken }, false);
    if (!res.ok) {
      tokens.set(null);
      return false;
    }
    const data = (await res.json()) as AuthTokensDto;
    tokens.set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    return true;
  }

  async function request<T>(method: string, path: string, body?: Body, auth = true): Promise<T> {
    let res = await send(method, path, body, auth);

    if (res.status === 401 && auth && tokens.get()) {
      refreshing ??= refresh().finally(() => {
        refreshing = null;
      });
      if (await refreshing) res = await send(method, path, body, auth);
    }

    if (res.status === 204) return undefined as T;
    const data: unknown = await res.json().catch(() => undefined);
    if (!res.ok) throw new ApiError(res.status, data);
    return data as T;
  }

  async function authenticate(path: string, input: LoginInput | SignupInput) {
    const data = await request<AuthTokensDto>('POST', path, input, false);
    tokens.set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    return data.user;
  }

  return {
    auth: {
      signup: (input: SignupInput) => authenticate('/auth/signup', input),
      login: (input: LoginInput) => authenticate('/auth/login', input),
      me: () => request<UserDto>('GET', '/auth/me'),
      async changePassword(input: ChangePasswordInput) {
        const data = await request<AuthTokensDto>('POST', '/auth/password', input);
        tokens.set({ accessToken: data.accessToken, refreshToken: data.refreshToken });
      },
      async deleteAccount(password: string) {
        await request<void>('POST', '/auth/delete-account', { password });
        tokens.set(null);
      },
      async logout() {
        const current = tokens.get();
        tokens.set(null);
        if (current) {
          await request('POST', '/auth/logout', { refreshToken: current.refreshToken }, false);
        }
      },
    },
    tasks: {
      list: (params: TaskListParams = {}) => request<TaskDto[]>('GET', `/tasks${toQuery(params)}`),
      archive: (params: ArchiveParams) =>
        request<Page<TaskDto>>('GET', `/tasks/archive${toQuery(params)}`),
      get: (id: string) => request<TaskDto>('GET', `/tasks/${id}`),
      create: (input: CreateTaskInput) => request<TaskDto>('POST', '/tasks', input),
      update: (id: string, input: UpdateTaskInput) =>
        request<TaskDto>('PATCH', `/tasks/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/tasks/${id}`),
    },
    categories: {
      list: () => request<CategoryDto[]>('GET', '/categories'),
      create: (input: CreateCategoryInput) => request<CategoryDto>('POST', '/categories', input),
      update: (id: string, input: UpdateCategoryInput) =>
        request<CategoryDto>('PATCH', `/categories/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/categories/${id}`),
    },
    tags: {
      list: () => request<TagDto[]>('GET', '/tags'),
      create: (input: CreateTagInput) => request<TagDto>('POST', '/tags', input),
      update: (id: string, input: UpdateTagInput) => request<TagDto>('PATCH', `/tags/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/tags/${id}`),
    },
    reminders: {
      upcoming: (from: string, to: string) =>
        request<UpcomingReminderDto[]>('GET', `/reminders${toQuery({ from, to })}`),
    },
  };
}

function toQuery(params: object): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') qs.set(key, String(value));
  }
  const query = qs.toString();
  return query ? `?${query}` : '';
}

export type ApiClient = ReturnType<typeof createApiClient>;
