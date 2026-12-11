import type {
  AuthTokensDto,
  CategoryDto,
  ChangePasswordInput,
  CreateGoalInput,
  CreateHabitInput,
  CreateMilestoneInput,
  CreateNoteInput,
  CreateJournalEntryInput,
  JournalDto,
  JournalEntryDto,
  JournalSummaryDto,
  UpdateJournalEntryInput,
  UpdateJournalInput,
  NoteDto,
  UpdateNoteInput,
  CreateTodoInput,
  MilestoneDto,
  UpdateMilestoneInput,
  GoalDto,
  GoalLogDto,
  GoalLogInput,
  GoalStatus,
  HabitDto,
  Page,
  UpdateGoalInput,
  UpdateHabitInput,
  UpcomingReminderDto,
  CreateCategoryInput,
  CreateTagInput,
  CreateTaskInput,
  LoginInput,
  SignupInput,
  TagDto,
  TaskDto,
  TaskKind,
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
  kind?: TaskKind;
  from?: string;
  to?: string;
  completed?: boolean;
  /** 미완료 + 이 시각 이후 완료한 할일만 */
  completedAfter?: string;
  goalId?: string;
}

export interface NoteListParams {
  goalId?: string;
  milestoneId?: string;
  categoryId?: string;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface HabitListParams {
  from: string; // YYYY-MM-DD
  to: string;
  goalId?: string;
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
  | ChangePasswordInput
  | CreateGoalInput
  | UpdateGoalInput
  | GoalLogInput
  | CreateHabitInput
  | UpdateHabitInput
  | CreateMilestoneInput
  | UpdateMilestoneInput
  | CreateNoteInput
  | UpdateNoteInput
  | UpdateJournalInput
  | CreateJournalEntryInput
  | UpdateJournalEntryInput;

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
      /** 하루 회고용: 그날의 일정·마감 할 일·완료한 할 일 */
      day: (from: string, to: string) => request<TaskDto[]>('GET', `/tasks/day${toQuery({ from, to })}`),
      get: (id: string) => request<TaskDto>('GET', `/tasks/${id}`),
      create: (input: CreateTaskInput) => request<TaskDto>('POST', '/tasks', input),
      bulkCreate: (items: CreateTodoInput[]) =>
        request<TaskDto[]>('POST', '/tasks/bulk', { items }),
      update: (id: string, input: UpdateTaskInput) =>
        request<TaskDto>('PATCH', `/tasks/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/tasks/${id}`),
    },
    categories: {
      list: () => request<CategoryDto[]>('GET', '/categories'),
      create: (input: CreateCategoryInput) => request<CategoryDto>('POST', '/categories', input),
      reorder: (ids: string[]) => request<CategoryDto[]>('PUT', '/categories/order', { ids }),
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
    goals: {
      list: (status?: GoalStatus) => request<GoalDto[]>('GET', `/goals${toQuery({ status })}`),
      get: (id: string) => request<GoalDto>('GET', `/goals/${id}`),
      create: (input: CreateGoalInput) => request<GoalDto>('POST', '/goals', input),
      update: (id: string, input: UpdateGoalInput) =>
        request<GoalDto>('PATCH', `/goals/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/goals/${id}`),
      logs: (id: string) => request<GoalLogDto[]>('GET', `/goals/${id}/logs`),
      addLog: (id: string, input: GoalLogInput) =>
        request<GoalLogDto>('POST', `/goals/${id}/logs`, input),
      removeLog: (id: string, logId: string) =>
        request<void>('DELETE', `/goals/${id}/logs/${logId}`),
    },
    notes: {
      list: (params: NoteListParams) => request<Page<NoteDto>>('GET', `/notes${toQuery(params)}`),
      create: (input: CreateNoteInput) => request<NoteDto>('POST', '/notes', input),
      update: (id: string, input: UpdateNoteInput) => request<NoteDto>('PATCH', `/notes/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/notes/${id}`),
    },
    milestones: {
      /** goalId가 없으면 진행 중인 모든 목표의 세부목표 */
      list: (goalId?: string) => request<MilestoneDto[]>('GET', `/milestones${toQuery({ goalId })}`),
      create: (input: CreateMilestoneInput) => request<MilestoneDto>('POST', '/milestones', input),
      update: (id: string, input: UpdateMilestoneInput) =>
        request<MilestoneDto>('PATCH', `/milestones/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/milestones/${id}`),
    },
    journals: {
      list: (from: string, to: string) =>
        request<JournalSummaryDto[]>('GET', `/journals${toQuery({ from, to })}`),
      get: (date: string) => request<JournalDto>('GET', `/journals/${date}`),
      update: (date: string, input: UpdateJournalInput) =>
        request<JournalDto>('PUT', `/journals/${date}`, input),
      addEntry: (date: string, input: CreateJournalEntryInput) =>
        request<JournalEntryDto>('POST', `/journals/${date}/entries`, input),
      reorder: (date: string, ids: string[]) =>
        request<JournalDto>('PUT', `/journals/${date}/entries/order`, { ids }),
      updateEntry: (id: string, input: UpdateJournalEntryInput) =>
        request<JournalEntryDto>('PATCH', `/journal-entries/${id}`, input),
      removeEntry: (id: string) => request<void>('DELETE', `/journal-entries/${id}`),
    },
    habits: {
      list: (params: HabitListParams) => request<HabitDto[]>('GET', `/habits${toQuery(params)}`),
      create: (input: CreateHabitInput) => request<HabitDto>('POST', '/habits', input),
      update: (id: string, input: UpdateHabitInput) =>
        request<HabitDto>('PATCH', `/habits/${id}`, input),
      remove: (id: string) => request<void>('DELETE', `/habits/${id}`),
      check: (id: string, date: string) => request<void>('PUT', `/habits/${id}/logs/${date}`),
      uncheck: (id: string, date: string) => request<void>('DELETE', `/habits/${id}/logs/${date}`),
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
