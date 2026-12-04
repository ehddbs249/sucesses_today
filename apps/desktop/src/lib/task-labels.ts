import type { Priority, TaskDto } from '@todo/shared';
import { addDays, formatDate, formatDateTime, formatTime } from './dates';

export const priorityLabel: Record<Priority, string> = {
  LOW: '낮음',
  MEDIUM: '보통',
  HIGH: '높음',
};

/** 알림 본문. 기준이 시작일 수도 마감일 수도 있어 중립적으로 쓴다. */
export function reminderLabel(offsetMinutes: number): string {
  if (offsetMinutes === 0) return '지금입니다';
  return `${reminderOffsetText(offsetMinutes)} 남았습니다`;
}

export function reminderOffsetText(offsetMinutes: number): string {
  if (offsetMinutes === 0) return '정시';
  if (offsetMinutes % 1440 === 0) return `${offsetMinutes / 1440}일`;
  if (offsetMinutes % 60 === 0) return `${offsetMinutes / 60}시간`;
  return `${offsetMinutes}분`;
}

/** 목록에 보여줄 일정/마감 요약 */
export function describeWhen(task: TaskDto): string | null {
  if (task.startAt) {
    if (task.allDay) {
      const lastDay = task.endAt ? addDays(new Date(task.endAt), -1).toISOString() : task.startAt;
      const first = formatDate(task.startAt);
      const last = formatDate(lastDay);
      return first === last ? `${first} 종일` : `${first} ~ ${last}`;
    }
    if (!task.endAt) return formatDateTime(task.startAt);
    const sameDay = new Date(task.startAt).toDateString() === new Date(task.endAt).toDateString();
    return sameDay
      ? `${formatDateTime(task.startAt)} ~ ${formatTime(task.endAt)}`
      : `${formatDateTime(task.startAt)} ~ ${formatDateTime(task.endAt)}`;
  }
  if (task.dueAt) return `마감 ${formatDateTime(task.dueAt)}`;
  return null;
}

/** 정렬 기준 시각: 일정 시작 → 마감 → 없음(맨 뒤) */
export function sortKey(task: TaskDto): number {
  const iso = task.startAt ?? task.dueAt;
  return iso ? new Date(iso).getTime() : Number.POSITIVE_INFINITY;
}
