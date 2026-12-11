import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateGoalInput,
  CreateHabitInput,
  CreateMilestoneInput,
  CreateNoteInput,
  CreateTodoInput,
  GoalLogInput,
  GoalStatus,
  HabitDto,
  UpdateGoalInput,
  UpdateHabitInput,
  UpdateMilestoneInput,
  UpdateNoteInput,
} from '@todo/shared';
import type { HabitListParams, NoteListParams } from './client';
import { queryKeys, useApiClient } from './hooks';

export const goalKeys = {
  all: ['goals'] as const,
  list: (status?: GoalStatus) => ['goals', 'list', status ?? 'all'] as const,
  detail: (id: string) => ['goals', 'detail', id] as const,
  logs: (id: string) => ['goals', 'logs', id] as const,
  milestones: (goalId: string) => ['goals', 'milestones', goalId] as const,
  allMilestones: ['goals', 'milestones', 'all'] as const,
  habits: ['habits'] as const,
  notes: ['notes'] as const,
  noteList: (params: Omit<NoteListParams, 'cursor'>) => ['notes', params] as const,
  habitList: (params: HabitListParams) => ['habits', params] as const,
};

// ---------- 목표 ----------

export function useGoals(status?: GoalStatus) {
  const api = useApiClient();
  return useQuery({ queryKey: goalKeys.list(status), queryFn: () => api.goals.list(status) });
}

export function useGoal(id: string) {
  const api = useApiClient();
  return useQuery({ queryKey: goalKeys.detail(id), queryFn: () => api.goals.get(id) });
}

export function useGoalLogs(id: string, enabled = true) {
  const api = useApiClient();
  return useQuery({ queryKey: goalKeys.logs(id), queryFn: () => api.goals.logs(id), enabled });
}

export function useCreateGoal() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateGoalInput) => api.goals.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

export function useUpdateGoal() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateGoalInput }) =>
      api.goals.update(id, input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

/** 목표를 지우면 서버가 습관·세부 할 일도 지우므로 셋 다 다시 불러온다. */
export function useDeleteGoal() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.goals.remove(id),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: goalKeys.all }),
        qc.invalidateQueries({ queryKey: goalKeys.habits }),
        qc.invalidateQueries({ queryKey: goalKeys.notes }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}

export function useAddGoalLog(goalId: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalLogInput) => api.goals.addLog(goalId, input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

export function useDeleteGoalLog(goalId: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (logId: string) => api.goals.removeLog(goalId, logId),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

// ---------- 세부목표 ----------

export function useMilestones(goalId: string, enabled = true) {
  const api = useApiClient();
  return useQuery({
    queryKey: goalKeys.milestones(goalId),
    queryFn: () => api.milestones.list(goalId),
    enabled: enabled && Boolean(goalId),
  });
}

/** 진행 중인 모든 목표의 세부목표 (할 일에 목표·세부목표를 고를 때) */
export function useAllMilestones() {
  const api = useApiClient();
  return useQuery({ queryKey: goalKeys.allMilestones, queryFn: () => api.milestones.list() });
}

export function useCreateMilestone() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateMilestoneInput) => api.milestones.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

export function useUpdateMilestone() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateMilestoneInput }) =>
      api.milestones.update(id, input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.all }),
  });
}

/** 세부목표를 지우면 그 안의 할 일·습관도 지워지므로 함께 다시 불러온다. */
export function useDeleteMilestone() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.milestones.remove(id),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: goalKeys.all }),
        qc.invalidateQueries({ queryKey: goalKeys.habits }),
        qc.invalidateQueries({ queryKey: goalKeys.notes }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}

export function useBulkCreateTodos() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: CreateTodoInput[]) => api.tasks.bulkCreate(items),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.tasks }),
  });
}

// ---------- 습관 ----------

export function useHabits(params: HabitListParams) {
  const api = useApiClient();
  return useQuery({
    queryKey: goalKeys.habitList(params),
    queryFn: () => api.habits.list(params),
    placeholderData: (prev) => prev,
  });
}

export function useCreateHabit() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateHabitInput) => api.habits.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.habits }),
  });
}

export function useUpdateHabit() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateHabitInput }) =>
      api.habits.update(id, input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.habits }),
  });
}

export function useDeleteHabit() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.habits.remove(id),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.habits }),
  });
}

/** 습관 체크/해제. 누르자마자 반영되도록 캐시를 먼저 고친다. */
export function useToggleHabit() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, date, done }: { id: string; date: string; done: boolean }) =>
      done ? api.habits.check(id, date) : api.habits.uncheck(id, date),
    onMutate: async ({ id, date, done }) => {
      await qc.cancelQueries({ queryKey: goalKeys.habits });
      qc.setQueriesData<HabitDto[]>({ queryKey: goalKeys.habits }, (old) =>
        old?.map((h) => {
          if (h.id !== id) return h;
          const logs = h.logs.filter((d) => d !== date);
          return { ...h, logs: done ? [...logs, date].sort() : logs };
        }),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.habits }),
  });
}

// ---------- 기록 ----------

export function useNotes(params: Omit<NoteListParams, 'cursor'>) {
  const api = useApiClient();
  return useInfiniteQuery({
    queryKey: goalKeys.noteList(params),
    queryFn: ({ pageParam }) => api.notes.list({ ...params, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useCreateNote() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateNoteInput) => api.notes.create(input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.notes }),
  });
}

export function useUpdateNote() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateNoteInput }) => api.notes.update(id, input),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.notes }),
  });
}

export function useDeleteNote() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.notes.remove(id),
    onSettled: () => qc.invalidateQueries({ queryKey: goalKeys.notes }),
  });
}
