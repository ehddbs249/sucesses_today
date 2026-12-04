import { z } from 'zod';

export const priorities = ['LOW', 'MEDIUM', 'HIGH'] as const;
export const prioritySchema = z.enum(priorities);
export type Priority = z.infer<typeof prioritySchema>;

// JSON으로는 ISO 문자열이 오지만, 클라이언트 코드에서는 Date를 그대로 넘길 수도 있다.
const dateInput = z.coerce.date();

/** 화면에서 고를 수 있는 알림 시점(분 전) */
export const reminderOffsets = [0, 5, 10, 30, 60, 1440] as const;
const MAX_REMINDER_OFFSET = 4 * 7 * 24 * 60; // 4주

const taskFields = {
  title: z.string().trim().min(1).max(200),
  memo: z.string().max(5000).nullable().optional(),
  startAt: dateInput.nullable().optional(),
  endAt: dateInput.nullable().optional(),
  allDay: z.boolean().optional(),
  dueAt: dateInput.nullable().optional(),
  priority: prioritySchema.optional(),
  completed: z.boolean().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  tagIds: z
    .array(z.string().uuid())
    .max(20)
    .transform((ids) => [...new Set(ids)])
    .optional(),
  /** 알림: 기준 시각(시작, 없으면 마감)보다 몇 분 전에 알릴지 */
  reminders: z
    .array(z.number().int().min(0).max(MAX_REMINDER_OFFSET))
    .max(5)
    .transform((offsets) => [...new Set(offsets)].sort((a, b) => a - b))
    .optional(),
};

/** 알림 기준 시각: 시작 시각, 없으면 마감 시각 */
export function reminderAnchor(task: {
  startAt?: Date | string | null;
  dueAt?: Date | string | null;
}): Date | null {
  const value = task.startAt ?? task.dueAt;
  return value ? new Date(value) : null;
}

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

export const createTaskSchema = z.object(taskFields).superRefine((v, ctx) => {
  const error = timeRangeError(v.startAt, v.endAt);
  if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endAt'], message: error });
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

// 부분 수정이라 기존 값과 합친 뒤의 검증은 서버에서 한 번 더 한다.
export const updateTaskSchema = z
  .object(taskFields)
  .partial()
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
    categoryId: z.string().uuid().optional(),
    tagId: z.string().uuid().optional(),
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

/** 지난 완료 할일(보관함) 조회. 최근 완료 순, 커서 기반 페이지 */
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

export interface TaskDto {
  id: string;
  title: string;
  memo: string | null;
  startAt: string | null;
  endAt: string | null;
  allDay: boolean;
  dueAt: string | null;
  priority: Priority;
  completed: boolean;
  completedAt: string | null;
  categoryId: string | null;
  tagIds: string[];
  reminders: number[];
  createdAt: string;
  updatedAt: string;
}
