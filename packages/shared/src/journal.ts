import { z } from 'zod';
import { dateKeySchema } from './goal';
import type { TaskKind } from './task';

/** 하루 회고: 그날의 기분과 총평, 그리고 그날 한 일 카드마다 평가·메모를 붙인다. */

const rating = z.number().int().min(1).max(5);

export const updateJournalSchema = z
  .object({
    mood: rating.nullable(),
    content: z.string().max(20000),
  })
  .partial()
  .strict();
export type UpdateJournalInput = z.infer<typeof updateJournalSchema>;

/** 할 일·일정(taskId), 습관(habitId) 카드를 붙이거나, 둘 다 없으면 제목만 있는 자유 카드 */
export const createJournalEntrySchema = z
  .object({
    taskId: z.string().uuid().optional(),
    habitId: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    /** 끼워 넣을 위치(0부터). 없으면 맨 뒤 */
    position: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((v) => !(v.taskId && v.habitId), { message: 'taskId and habitId cannot be used together' })
  .refine((v) => v.taskId || v.habitId || v.title, { message: 'taskId, habitId or title is required' });
export type CreateJournalEntryInput = z.infer<typeof createJournalEntrySchema>;

export const updateJournalEntrySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    rating: rating.nullable(),
    note: z.string().max(5000),
    remember: z.string().max(5000),
  })
  .partial()
  .strict();
export type UpdateJournalEntryInput = z.infer<typeof updateJournalEntrySchema>;

export const reorderJournalEntriesSchema = z
  .object({ ids: z.array(z.string().uuid()).max(200) })
  .strict()
  .refine((v) => new Set(v.ids).size === v.ids.length, { message: 'ids must be unique' });
export type ReorderJournalEntriesInput = z.infer<typeof reorderJournalEntriesSchema>;

export const journalListQuerySchema = z
  .object({ from: dateKeySchema, to: dateKeySchema })
  .refine((v) => v.from <= v.to, { message: 'to must be after from', path: ['to'] });
export type JournalListQuery = z.infer<typeof journalListQuerySchema>;

export type JournalEntrySource = 'TASK' | 'HABIT' | 'FREE';

export interface JournalEntryDto {
  id: string;
  source: JournalEntrySource;
  taskId: string | null;
  habitId: string | null;
  /** 원본이 남아 있으면 원본의 현재 제목, 지워졌으면 붙일 때의 제목 */
  title: string;
  /** 원본이 지워졌는지 (자유 카드는 false) */
  sourceDeleted: boolean;
  taskKind: TaskKind | null;
  completed: boolean | null;
  goalId: string | null;
  goalTitle: string | null;
  milestoneTitle: string | null;
  categoryId: string | null;
  rating: number | null;
  note: string;
  remember: string;
  position: number;
}

export interface JournalDto {
  date: string;
  mood: number | null;
  content: string;
  entries: JournalEntryDto[];
  /** 아직 아무것도 쓰지 않은 날이면 null */
  updatedAt: string | null;
}

export interface JournalSummaryDto {
  date: string;
  mood: number | null;
  entryCount: number;
  averageRating: number | null;
  hasContent: boolean;
}
