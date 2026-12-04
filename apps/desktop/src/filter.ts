import type { TaskDto } from '@todo/shared';
import { useMemo } from 'react';
import { create } from 'zustand';

/** 목록·캘린더가 함께 쓰는 사이드바 필터. 데이터가 작아 클라이언트에서 거른다. */
interface FilterState {
  categoryId: string | 'none' | null; // null = 전체, 'none' = 카테고리 없음
  tagId: string | null;
  setCategory: (categoryId: FilterState['categoryId']) => void;
  setTag: (tagId: string | null) => void;
}

export const useFilter = create<FilterState>()((set) => ({
  categoryId: null,
  tagId: null,
  setCategory: (categoryId) => set({ categoryId }),
  setTag: (tagId) => set({ tagId }),
}));

export function matchesFilter(
  task: TaskDto,
  { categoryId, tagId }: Pick<FilterState, 'categoryId' | 'tagId'>,
) {
  if (categoryId === 'none' && task.categoryId !== null) return false;
  if (categoryId && categoryId !== 'none' && task.categoryId !== categoryId) return false;
  if (tagId && !task.tagIds.includes(tagId)) return false;
  return true;
}

export function useFilteredTasks(tasks: TaskDto[] | undefined) {
  const categoryId = useFilter((s) => s.categoryId);
  const tagId = useFilter((s) => s.tagId);
  return useMemo(
    () => (tasks ?? []).filter((t) => matchesFilter(t, { categoryId, tagId })),
    [tasks, categoryId, tagId],
  );
}
