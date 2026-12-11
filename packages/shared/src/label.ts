import { z } from 'zod';

const name = z.string().trim().min(1).max(30);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be #RRGGBB');

export const createCategorySchema = z.object({ name, color: color.optional() });
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z.object({ name, color }).partial();
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const createTagSchema = z.object({ name });
export type CreateTagInput = z.infer<typeof createTagSchema>;

export const updateTagSchema = createTagSchema.partial();
export type UpdateTagInput = z.infer<typeof updateTagSchema>;

export const categoryColors = [
  '#4f46e5',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#64748b',
] as const;

/** 카테고리 순서 바꾸기: 원하는 순서대로 id 전체를 보낸다 */
export const reorderCategoriesSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).strict();
export type ReorderCategoriesInput = z.infer<typeof reorderCategoriesSchema>;

export interface CategoryDto {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TagDto {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}
