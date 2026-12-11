import { parseDateKey, type HabitDto, type JournalEntryDto, type TaskDto } from '@todo/shared';

/** 그날 0시 ~ 다음날 0시 직전 (로컬 시간) */
export function dayRange(date: string): { from: string; to: string } {
  const start = parseDateKey(date);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: new Date(end.getTime() - 1).toISOString() };
}

export type CandidateKind = 'done' | 'missed' | 'event' | 'habit';

/** 회고에 끌어다 놓을 수 있는 그날의 카드 */
export interface Candidate {
  /** 드래그 id. 'task:<id>' 또는 'habit:<id>' */
  key: string;
  kind: CandidateKind;
  title: string;
  taskId?: string;
  habitId?: string;
  task?: TaskDto;
  /** 이미 회고에 붙였는지 */
  added: boolean;
}

export interface DayCandidates {
  done: Candidate[];
  missed: Candidate[];
  events: Candidate[];
  habits: Candidate[];
}

/**
 * 그날의 일정·할 일·습관을 회고 후보로 나눈다.
 * - 한 일: 그날 완료한 할 일
 * - 못 한 일: 그날 마감이었는데 그날 끝내지 못한 할 일
 * - 일정: 그날의 일정
 * - 습관: 그날 체크한 습관
 */
export function dayCandidates(
  tasks: TaskDto[],
  habits: HabitDto[],
  date: string,
  entries: JournalEntryDto[],
): DayCandidates {
  const { from, to } = dayRange(date);
  const within = (iso: string | null) => iso !== null && iso >= from && iso <= to;
  const taskIds = new Set(entries.map((e) => e.taskId).filter(Boolean));
  const habitIds = new Set(entries.map((e) => e.habitId).filter(Boolean));

  const fromTask = (kind: CandidateKind) => (t: TaskDto): Candidate => ({
    key: `task:${t.id}`,
    kind,
    title: t.title,
    taskId: t.id,
    task: t,
    added: taskIds.has(t.id),
  });

  const todos = tasks.filter((t) => t.kind === 'TODO');
  return {
    done: todos
      .filter((t) => within(t.completedAt))
      .sort((a, b) => a.completedAt!.localeCompare(b.completedAt!))
      .map(fromTask('done')),
    missed: todos.filter((t) => within(t.dueAt) && !within(t.completedAt)).map(fromTask('missed')),
    events: tasks
      .filter((t) => t.kind === 'EVENT')
      .sort((a, b) => (a.startAt ?? '').localeCompare(b.startAt ?? ''))
      .map(fromTask('event')),
    habits: habits
      .filter((h) => h.logs.includes(date))
      .map((h) => ({ key: `habit:${h.id}`, kind: 'habit', title: h.title, habitId: h.id, added: habitIds.has(h.id) })),
  };
}

/** 회고 카드 순서 바꾸기: from 자리의 카드를 to 자리로 */
export function moveId(ids: string[], from: number, to: number): string[] {
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}
