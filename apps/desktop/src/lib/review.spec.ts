import type { HabitDto, JournalEntryDto, TaskDto } from '@todo/shared';
import { describe, expect, it } from 'vitest';
import { dayCandidates, dayRange, moveId } from './review';

const at = (h: number, day = 4) => new Date(2026, 11, day, h, 0).toISOString();

function task(over: Partial<TaskDto>): TaskDto {
  return {
    id: over.title ?? 'id',
    kind: 'TODO',
    title: 't',
    memo: null,
    startAt: null,
    endAt: null,
    allDay: false,
    dueAt: null,
    priority: 'MEDIUM',
    urgent: false,
    completed: false,
    completedAt: null,
    categoryId: null,
    goalId: null,
    milestoneId: null,
    tagIds: [],
    reminders: [],
    createdAt: at(0),
    updatedAt: at(0),
    ...over,
  };
}

describe('dayCandidates', () => {
  const date = '2026-12-04';

  it('splits the day into done, missed, events and habits', () => {
    const tasks = [
      task({ id: 'a', title: '오늘 완료', completed: true, completedAt: at(15) }),
      task({ id: 'b', title: '오늘 마감 못함', dueAt: at(23) }),
      task({ id: 'c', title: '어제 마감 오늘 완료', dueAt: at(23, 3), completed: true, completedAt: at(9) }),
      task({ id: 'd', title: '오늘 마감 내일 완료', dueAt: at(23), completed: true, completedAt: at(9, 5) }),
      task({ id: 'e', kind: 'EVENT', title: '회의', startAt: at(10) }),
    ];
    const habits = [
      { id: 'h1', title: '달리기', logs: ['2026-12-04'] },
      { id: 'h2', title: '독서', logs: ['2026-12-03'] },
    ] as HabitDto[];

    const result = dayCandidates(tasks, habits, date, []);
    expect(result.done.map((c) => c.title)).toEqual(['어제 마감 오늘 완료', '오늘 완료']);
    expect(result.missed.map((c) => c.title)).toEqual(['오늘 마감 못함', '오늘 마감 내일 완료']);
    expect(result.events.map((c) => c.title)).toEqual(['회의']);
    expect(result.habits.map((c) => c.title)).toEqual(['달리기']);
  });

  it('marks cards already in the journal', () => {
    const entries = [{ taskId: 'a', habitId: null }, { taskId: null, habitId: 'h1' }] as JournalEntryDto[];
    const result = dayCandidates(
      [task({ id: 'a', completed: true, completedAt: at(15) })],
      [{ id: 'h1', title: '달리기', logs: [date] } as HabitDto],
      date,
      entries,
    );
    expect(result.done[0]!.added).toBe(true);
    expect(result.habits[0]!.added).toBe(true);
  });
});

describe('dayRange', () => {
  it('covers the local day', () => {
    const { from, to } = dayRange('2026-12-04');
    expect(new Date(from)).toEqual(new Date(2026, 11, 4));
    expect(new Date(to).getTime()).toBe(new Date(2026, 11, 5).getTime() - 1);
  });
});

describe('moveId', () => {
  it('moves a card to a new position', () => {
    expect(moveId(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveId(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});
