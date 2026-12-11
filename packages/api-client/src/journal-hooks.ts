import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateJournalEntryInput,
  JournalDto,
  UpdateJournalEntryInput,
  UpdateJournalInput,
} from '@todo/shared';
import { useApiClient } from './hooks';

export const journalKeys = {
  all: ['journals'] as const,
  day: (date: string) => ['journals', 'day', date] as const,
  list: (from: string, to: string) => ['journals', 'list', from, to] as const,
};

export function useJournal(date: string) {
  const api = useApiClient();
  return useQuery({
    queryKey: journalKeys.day(date),
    queryFn: () => api.journals.get(date),
    placeholderData: (prev) => prev,
  });
}

export function useJournalSummaries(from: string, to: string) {
  const api = useApiClient();
  return useQuery({ queryKey: journalKeys.list(from, to), queryFn: () => api.journals.list(from, to) });
}

export function useUpdateJournal(date: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateJournalInput) => api.journals.update(date, input),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: journalKeys.day(date) });
      qc.setQueryData<JournalDto>(journalKeys.day(date), (old) => old && { ...old, ...input });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: journalKeys.all }),
  });
}

export function useAddJournalEntry(date: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateJournalEntryInput) => api.journals.addEntry(date, input),
    onSettled: () => qc.invalidateQueries({ queryKey: journalKeys.all }),
  });
}

/** 드래그로 순서를 바꾸면 화면에 바로 반영한다. */
export function useReorderJournalEntries(date: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.journals.reorder(date, ids),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: journalKeys.day(date) });
      qc.setQueryData<JournalDto>(journalKeys.day(date), (old) => {
        if (!old) return old;
        const byId = new Map(old.entries.map((e) => [e.id, e]));
        const entries = ids.flatMap((id, position) => {
          const e = byId.get(id);
          return e ? [{ ...e, position }] : [];
        });
        return { ...old, entries };
      });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: journalKeys.all }),
  });
}

export function useUpdateJournalEntry(date: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateJournalEntryInput }) =>
      api.journals.updateEntry(id, input),
    onMutate: async ({ id, input }) => {
      await qc.cancelQueries({ queryKey: journalKeys.day(date) });
      qc.setQueryData<JournalDto>(
        journalKeys.day(date),
        (old) => old && { ...old, entries: old.entries.map((e) => (e.id === id ? { ...e, ...input } : e)) },
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: journalKeys.all }),
  });
}

export function useRemoveJournalEntry(date: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.journals.removeEntry(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: journalKeys.day(date) });
      qc.setQueryData<JournalDto>(
        journalKeys.day(date),
        (old) => old && { ...old, entries: old.entries.filter((e) => e.id !== id) },
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: journalKeys.all }),
  });
}
