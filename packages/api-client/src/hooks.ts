import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  CategoryDto,
  ChangePasswordInput,
  CreateCategoryInput,
  CreateTagInput,
  CreateTaskInput,
  LoginInput,
  SignupInput,
  TaskDto,
  UpdateCategoryInput,
  UpdateTagInput,
  UpdateTaskInput,
} from '@todo/shared';
import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { ApiClient, ArchiveParams, TaskListParams } from './client';

const ApiClientContext = createContext<ApiClient | null>(null);

export function ApiClientProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return createElement(ApiClientContext.Provider, { value: client }, children);
}

export function useApiClient(): ApiClient {
  const client = useContext(ApiClientContext);
  if (!client) throw new Error('useApiClient must be used inside <ApiClientProvider>');
  return client;
}

// 할일과 관련된 모든 조회(목록·보관함·알림)를 'tasks' 아래에 두어, 할일이 바뀌면 한 번에 무효화한다.
export const queryKeys = {
  me: ['me'] as const,
  tasks: ['tasks'] as const,
  taskLists: ['tasks', 'list'] as const,
  taskList: (params: TaskListParams) => ['tasks', 'list', params] as const,
  archive: (params: Omit<ArchiveParams, 'cursor'>) => ['tasks', 'archive', params] as const,
  reminders: (from: string, to: string) => ['tasks', 'reminders', from, to] as const,
  day: (from: string, to: string) => ['tasks', 'day', from, to] as const,
  categories: ['categories'] as const,
  tags: ['tags'] as const,
};

// ---------- auth ----------

export function useMe(enabled = true) {
  const api = useApiClient();
  return useQuery({ queryKey: queryKeys.me, queryFn: api.auth.me, enabled });
}

export function useLogin() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => api.auth.login(input),
    onSuccess: (user) => qc.setQueryData(queryKeys.me, user),
  });
}

export function useSignup() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SignupInput) => api.auth.signup(input),
    onSuccess: (user) => qc.setQueryData(queryKeys.me, user),
  });
}

export function useLogout() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.auth.logout(),
    onSettled: () => qc.clear(),
  });
}

// ---------- tasks ----------

export function useTasks(params: TaskListParams = {}, options: { enabled?: boolean } = {}) {
  const api = useApiClient();
  return useQuery({
    queryKey: queryKeys.taskList(params),
    queryFn: () => api.tasks.list(params),
    enabled: options.enabled,
    placeholderData: (prev) => prev, // 캘린더에서 달을 넘길 때 깜빡임 방지
  });
}

export function useCreateTask() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) => api.tasks.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tasks }),
  });
}

/** 캘린더 드래그처럼 즉시 반영되어야 하는 수정을 위해 낙관적 업데이트를 한다. */
export function useUpdateTask() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTaskInput }) =>
      api.tasks.update(id, input),
    onMutate: async ({ id, input }) => {
      await qc.cancelQueries({ queryKey: queryKeys.taskLists });
      patchCachedTasks(qc, id, input);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tasks }),
  });
}

export function useDeleteTask() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.tasks.remove(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.taskLists });
      qc.setQueriesData<TaskDto[]>({ queryKey: queryKeys.taskLists }, (old) =>
        old?.filter((t) => t.id !== id),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tasks }),
  });
}

/** 하루 회고에 쓸 그날의 일정·할 일 */
export function useDayTasks(from: string, to: string) {
  const api = useApiClient();
  return useQuery({
    queryKey: queryKeys.day(from, to),
    queryFn: () => api.tasks.day(from, to),
    placeholderData: (prev) => prev,
  });
}

/** 보관함(지난 완료 할일): 커서 기반 무한 스크롤 */
export function useArchive(params: Omit<ArchiveParams, 'cursor'>) {
  const api = useApiClient();
  return useInfiniteQuery({
    queryKey: queryKeys.archive(params),
    queryFn: ({ pageParam }) => api.tasks.archive({ ...params, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** [from, to]에 울릴 알림. 알림 예약기가 주기적으로 다시 불러온다. */
export function useUpcomingReminders(from: string, to: string, refetchInterval?: number) {
  const api = useApiClient();
  return useQuery({
    queryKey: queryKeys.reminders(from, to),
    queryFn: () => api.reminders.upcoming(from, to),
    refetchInterval,
    placeholderData: (prev) => prev,
  });
}

// ---------- account ----------

export function useChangePassword() {
  const api = useApiClient();
  return useMutation({ mutationFn: (input: ChangePasswordInput) => api.auth.changePassword(input) });
}

export function useDeleteAccount() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => api.auth.deleteAccount(password),
    onSuccess: () => qc.clear(),
  });
}

// ---------- categories & tags ----------

export function useCategories() {
  const api = useApiClient();
  return useQuery({ queryKey: queryKeys.categories, queryFn: api.categories.list });
}

export function useTags() {
  const api = useApiClient();
  return useQuery({ queryKey: queryKeys.tags, queryFn: api.tags.list });
}

export function useCreateCategory() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCategoryInput) => api.categories.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.categories }),
  });
}

export function useUpdateCategory() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateCategoryInput }) =>
      api.categories.update(id, input),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.categories }),
  });
}

/** 순서 바꾸기: 누르자마자 반영되도록 캐시를 먼저 고친다. */
export function useReorderCategories() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.categories.reorder(ids),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: queryKeys.categories });
      qc.setQueryData<CategoryDto[]>(queryKeys.categories, (old) =>
        old && ids.map((id) => old.find((c) => c.id === id)).filter((c): c is CategoryDto => Boolean(c)),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.categories }),
  });
}

export function useDeleteCategory() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.categories.remove(id),
    // 서버가 할일의 categoryId를 비우므로 할일도 다시 불러온다.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.categories }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
        qc.invalidateQueries({ queryKey: ['goals'] }),
      ]),
  });
}

export function useCreateTag() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTagInput) => api.tags.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tags }),
  });
}

export function useUpdateTag() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTagInput }) =>
      api.tags.update(id, input),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tags }),
  });
}

export function useDeleteTag() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.tags.remove(id),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.tags }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}

function patchCachedTasks(qc: QueryClient, id: string, input: UpdateTaskInput) {
  const iso = (d: Date | null | undefined) => (d === undefined ? undefined : d && d.toISOString());
  const patch: Partial<TaskDto> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.memo !== undefined) patch.memo = input.memo;
  if (input.allDay !== undefined) patch.allDay = input.allDay;
  if (input.priority !== undefined) patch.priority = input.priority;
  if (input.urgent !== undefined) patch.urgent = input.urgent;
  if (input.completed !== undefined) patch.completed = input.completed;
  if (input.categoryId !== undefined) patch.categoryId = input.categoryId;
  if (input.tagIds !== undefined) patch.tagIds = input.tagIds;
  if (input.reminders !== undefined) patch.reminders = input.reminders;
  if (input.goalId !== undefined) patch.goalId = input.goalId;
  if (input.milestoneId !== undefined) patch.milestoneId = input.milestoneId;
  for (const key of ['startAt', 'endAt', 'dueAt'] as const) {
    const value = iso(input[key]);
    if (value !== undefined) patch[key] = value;
  }
  qc.setQueriesData<TaskDto[]>({ queryKey: queryKeys.taskLists }, (old) =>
    old?.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  );
}
