import { z } from 'zod';

// 목표·세부목표에 남기는 기록 (메모, 회고, 공부 정리 등)

const noteFields = {
  title: z.string().trim().max(100).nullable().optional(),
  content: z.string().trim().min(1).max(20000),
  pinned: z.boolean().optional(),
  /** 세부목표에 대한 기록 (같은 목표의 세부목표여야 함) */
  milestoneId: z.string().uuid().nullable().optional(),
};

export const createNoteSchema = z.object({ goalId: z.string().uuid(), ...noteFields }).strict();
export type CreateNoteInput = z.infer<typeof createNoteSchema>;

export const updateNoteSchema = z.object(noteFields).partial().strict();
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;

export const noteQuerySchema = z.object({
  goalId: z.string().uuid().optional(),
  milestoneId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type NoteQuery = z.infer<typeof noteQuerySchema>;

export interface NoteDto {
  id: string;
  goalId: string;
  goalTitle: string;
  milestoneId: string | null;
  milestoneTitle: string | null;
  title: string | null;
  content: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}
