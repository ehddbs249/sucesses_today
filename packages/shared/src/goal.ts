import { z } from 'zod';

const dateInput = z.union([z.string(), z.date()]).pipe(z.coerce.date());
/** 사용자 기준 날짜 'YYYY-MM-DD' (습관 체크는 시각이 아니라 "그날"에 한다) */
export const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');

// ---------- 목표 ----------

export const goalStatuses = ['ACTIVE', 'ACHIEVED'] as const;
export type GoalStatus = (typeof goalStatuses)[number];

const goalFields = {
  /** 여러 카테고리에 속할 수 있다. 첫 번째가 대표(색) */
  categoryIds: z
    .array(z.string().uuid())
    .max(5)
    .transform((ids) => [...new Set(ids)])
    .optional(),
  title: z.string().trim().min(1).max(100),
  description: z.string().max(2000).nullable().optional(),
  targetDate: dateInput.nullable().optional(),
  /** 수치 목표(선택). 시작값·목표값은 함께 정한다. 예: 80 → 60 kg */
  unit: z.string().trim().max(10).nullable().optional(),
  startValue: z.number().finite().nullable().optional(),
  targetValue: z.number().finite().nullable().optional(),
};

/** 시작값·목표값은 둘 다 있거나 둘 다 없어야 하고, 같으면 진행률을 계산할 수 없다. */
export function metricError(
  startValue: number | null | undefined,
  targetValue: number | null | undefined,
): string | null {
  const hasStart = startValue !== null && startValue !== undefined;
  const hasTarget = targetValue !== null && targetValue !== undefined;
  if (hasStart !== hasTarget) return 'startValue and targetValue must be set together';
  if (hasStart && startValue === targetValue) return 'startValue and targetValue must differ';
  return null;
}

export const createGoalSchema = z
  .object(goalFields)
  .strict()
  .superRefine((v, ctx) => {
    const error = metricError(v.startValue, v.targetValue);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['targetValue'], message: error });
  });
export type CreateGoalInput = z.infer<typeof createGoalSchema>;

// 기존 값과 합친 뒤의 수치 검증은 서버에서 한다.
export const updateGoalSchema = z
  .object({ ...goalFields, status: z.enum(goalStatuses) })
  .partial()
  .strict();
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;

export const goalLogSchema = z
  .object({ value: z.number().finite(), loggedAt: dateInput.optional() })
  .strict();
export type GoalLogInput = z.infer<typeof goalLogSchema>;

export interface GoalDto {
  id: string;
  /** 첫 번째가 대표 카테고리 */
  categoryIds: string[];
  title: string;
  description: string | null;
  targetDate: string | null;
  unit: string | null;
  startValue: number | null;
  targetValue: number | null;
  /** 가장 최근 기록값 */
  currentValue: number | null;
  status: GoalStatus;
  achievedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalLogDto {
  id: string;
  value: number;
  loggedAt: string;
}

// ---------- 세부목표 ----------

export const createMilestoneSchema = z
  .object({
    goalId: z.string().uuid(),
    title: z.string().trim().min(1).max(100),
    dueDate: dateInput.nullable().optional(),
  })
  .strict();
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;

export const updateMilestoneSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    dueDate: dateInput.nullable(),
    completed: z.boolean(),
  })
  .partial()
  .strict();
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;

export interface MilestoneDto {
  id: string;
  goalId: string;
  title: string;
  dueDate: string | null;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
}

// ---------- 습관 ----------

export const habitFrequencies = ['DAILY', 'WEEKDAYS', 'WEEKLY'] as const;
export type HabitFrequency = (typeof habitFrequencies)[number];

const habitFields = {
  title: z.string().trim().min(1).max(100),
  frequency: z.enum(habitFrequencies),
  weekdays: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .transform((days) => [...new Set(days)].sort((a, b) => a - b))
    .optional(),
  timesPerWeek: z.number().int().min(1).max(7).nullable().optional(),
  /** 세부목표 안의 습관 (같은 목표의 세부목표여야 함) */
  milestoneId: z.string().uuid().nullable().optional(),
};

export function habitScheduleError(
  frequency: HabitFrequency,
  weekdays: number[] | undefined,
  timesPerWeek: number | null | undefined,
): string | null {
  if (frequency === 'WEEKDAYS' && !weekdays?.length) return 'weekdays required for WEEKDAYS';
  if (frequency === 'WEEKLY' && !timesPerWeek) return 'timesPerWeek required for WEEKLY';
  return null;
}

export const createHabitSchema = z
  .object({ goalId: z.string().uuid(), ...habitFields })
  .strict()
  .superRefine((v, ctx) => {
    const error = habitScheduleError(v.frequency, v.weekdays, v.timesPerWeek);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['frequency'], message: error });
  });
export type CreateHabitInput = z.infer<typeof createHabitSchema>;

export const updateHabitSchema = z.object(habitFields).partial().strict();
export type UpdateHabitInput = z.infer<typeof updateHabitSchema>;

export const habitQuerySchema = z
  .object({ from: dateKeySchema, to: dateKeySchema, goalId: z.string().uuid().optional() })
  .refine((v) => v.from <= v.to, { message: 'to must be after from', path: ['to'] });
export type HabitQuery = z.infer<typeof habitQuerySchema>;

export interface HabitDto {
  id: string;
  goalId: string;
  milestoneId: string | null;
  title: string;
  frequency: HabitFrequency;
  weekdays: number[];
  timesPerWeek: number | null;
  createdAt: string;
  /** 조회 구간 안에서 한 날짜들 (YYYY-MM-DD) */
  logs: string[];
}

/** 가입할 때 만들어 두는 기본 카테고리 (이름·색 변경, 삭제 자유) */
export const defaultCategories = [
  { name: '건강', color: '#10b981' },
  { name: '자기계발', color: '#8b5cf6' },
  { name: '취미', color: '#f59e0b' },
  { name: '업무', color: '#0ea5e9' },
  { name: '일상', color: '#64748b' },
] as const;
