import { z } from 'zod';

export const priorities = ['LOW', 'MEDIUM', 'HIGH'] as const;
export const prioritySchema = z.enum(priorities);
export type Priority = z.infer<typeof prioritySchema>;

// JSON으로는 ISO 문자열이 오지만, 클라이언트 코드에서는 Date를 그대로 넘길 수도 있다.
// z.coerce.date()만 쓰면 null이 1970-01-01로 바뀌므로 문자열·Date만 받는다.
const dateInput = z.union([z.string(), z.date()]).pipe(z.coerce.date());

/** 화면에서 고를 수 있는 알림 시점(분 전) */
export const reminderOffsets = [0, 5, 10, 30, 60, 1440] as const;
const MAX_REMINDER_OFFSET = 4 * 7 * 24 * 60; // 4주

/**
 * EVENT(일정): 특정 시간에 일어나는 것. 시작 필수, 알림 가능, 완료 체크 없음.
 * TODO(할일): 해치워야 하는 것. 마감 선택, 우선순위, 완료 체크. 알림 없음.
 */
export const taskKinds = ['EVENT', 'TODO'] as const;
export const taskKindSchema = z.enum(taskKinds);
export type TaskKind = z.infer<typeof taskKindSchema>;

const commonFields = {
  title: z.string().trim().min(1).max(200),
  memo: z.string().max(5000).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  tagIds: z
    .array(z.string().uuid())
    .max(20)
    .transform((ids) => [...new Set(ids)])
    .optional(),
};

const eventFields = {
  startAt: dateInput,
  endAt: dateInput.nullable().optional(),
  allDay: z.boolean().optional(),
  /** 알림: 시작보다 몇 분 전에 알릴지 */
  reminders: z
    .array(z.number().int().min(0).max(MAX_REMINDER_OFFSET))
    .max(5)
    .transform((offsets) => [...new Set(offsets)].sort((a, b) => a - b))
    .optional(),
};

const todoFields = {
  dueAt: dateInput.nullable().optional(),
  priority: prioritySchema.optional(),
  /** 급한 일인지 (중요도인 priority와 별개) */
  urgent: z.boolean().optional(),
  completed: z.boolean().optional(),
  /** 목표의 "한 번" 세부목표로 묶기 */
  goalId: z.string().uuid().nullable().optional(),
  /** 세부목표 안의 할 일. 지정하면 goalId는 그 세부목표의 목표로 맞춰진다. */
  milestoneId: z.string().uuid().nullable().optional(),
};

/** 종류별 전용 필드. 다른 종류에 보내면 서버가 거절한다. */
export const EVENT_ONLY_FIELDS = Object.keys(eventFields) as (keyof typeof eventFields)[];
export const TODO_ONLY_FIELDS = Object.keys(todoFields) as (keyof typeof todoFields)[];

/** endAt은 startAt이 있어야 하고, startAt보다 앞설 수 없다. */
export function timeRangeError(
  startAt: Date | null | undefined,
  endAt: Date | null | undefined,
): string | null {
  if (!endAt) return null;
  if (!startAt) return 'endAt requires startAt';
  if (endAt < startAt) return 'endAt must not be before startAt';
  return null;
}

// strict: 할일에 startAt을 보내는 식의 실수를 조용히 무시하지 않고 거절한다.
export const createEventSchema = z
  .object({ kind: z.literal('EVENT'), ...commonFields, ...eventFields })
  .strict();
export const createTodoSchema = z
  .object({ kind: z.literal('TODO'), ...commonFields, ...todoFields })
  .strict();

export const createTaskSchema = z
  .discriminatedUnion('kind', [createEventSchema, createTodoSchema])
  .superRefine((v, ctx) => {
    if (v.kind !== 'EVENT') return;
    const error = timeRangeError(v.startAt, v.endAt);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endAt'], message: error });
  });
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type CreateTodoInput = z.infer<typeof createTodoSchema>;
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

/** 할 일 여러 개 한 번에 만들기 (예: 1강~20강을 날짜별로) */
export const bulkCreateTodosSchema = z
  .object({ items: z.array(createTodoSchema).min(1).max(100) })
  .strict();
export type BulkCreateTodosInput = z.infer<typeof bulkCreateTodosSchema>;

// 종류는 바꿀 수 없다. 종류에 맞지 않는 필드인지와 기존 값과 합친 뒤의 검증은 서버에서 한다.
export const updateTaskSchema = z
  .object({ ...commonFields, ...eventFields, ...todoFields })
  .partial()
  .strict()
  .superRefine((v, ctx) => {
    if (v.startAt === undefined || v.endAt === undefined) return;
    const error = timeRangeError(v.startAt, v.endAt);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endAt'], message: error });
  });
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const taskQuerySchema = z
  .object({
    from: dateInput.optional(),
    to: dateInput.optional(),
    completed: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    kind: taskKindSchema.optional(),
    categoryId: z.string().uuid().optional(),
    tagId: z.string().uuid().optional(),
    goalId: z.string().uuid().optional(),
    /** 미완료 + 이 시각 이후에 완료한 할일만. (목록 화면: 오늘 완료한 것까지만 보여줌) */
    completedAfter: dateInput.optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.from === undefined) !== (v.to === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'from and to must be used together' });
    } else if (v.from && v.to && v.from > v.to) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'to must be after from' });
    }
  });
export type TaskQuery = z.infer<typeof taskQuerySchema>;

/** 지난 완료 할일(보관함) 조회. 할일만 대상, 최근 완료 순, 커서 기반 페이지 */
export const archiveQuerySchema = z.object({
  before: dateInput,
  q: z.string().trim().max(100).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ArchiveQuery = z.infer<typeof archiveQuerySchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * 하루 회고에 쓸 그날의 할 일·일정: 그날과 겹치는 일정, 그날 마감인 할 일, 그날 완료한 할 일.
 * 하루의 경계는 사용자 시간대에 따라 다르므로 클라이언트가 정한다.
 */
export const dayTasksQuerySchema = z
  .object({ from: dateInput, to: dateInput })
  .refine((v) => v.from <= v.to, { message: 'to must be after from', path: ['to'] });
export type DayTasksQuery = z.infer<typeof dayTasksQuerySchema>;

export const reminderQuerySchema = z
  .object({ from: dateInput, to: dateInput })
  .refine((v) => v.from <= v.to, { message: 'to must be after from', path: ['to'] });
export type ReminderQuery = z.infer<typeof reminderQuerySchema>;

/** 곧 울릴 알림. 클라이언트가 이 목록으로 알림을 예약한다. */
export interface UpcomingReminderDto {
  id: string;
  taskId: string;
  title: string;
  remindAt: string;
  offsetMinutes: number;
}

/** 두 종류를 한 모양으로 내려준다. 해당 종류에 없는 필드는 null/빈 값이다. */
export interface TaskDto {
  id: string;
  kind: TaskKind;
  title: string;
  memo: string | null;
  startAt: string | null;
  endAt: string | null;
  allDay: boolean;
  dueAt: string | null;
  priority: Priority;
  urgent: boolean;
  completed: boolean;
  completedAt: string | null;
  categoryId: string | null;
  goalId: string | null;
  milestoneId: string | null;
  tagIds: string[];
  reminders: number[];
  createdAt: string;
  updatedAt: string;
}
