import { useDraggable } from '@dnd-kit/core';
import { useCategories, useUpdateTask } from '@todo/api-client';
import type { TaskDto } from '@todo/shared';
import type { HTMLAttributes, KeyboardEvent, Ref } from 'react';
import { GoalPicker } from './GoalPicker';

const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'short' });

/** 마감을 짧게: 오늘 18:00 · 내일 · 12/9 (수) */
export function dueText(dueAt: string, now = new Date()): string {
  const due = new Date(dueAt);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(due) - day(now)) / 86_400_000);
  const endOfDay = due.getHours() === 23 && due.getMinutes() === 59;
  const time = endOfDay ? '' : ` ${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
  if (diff === 0) return `오늘${time}`;
  if (diff === 1) return `내일${time}`;
  if (diff === -1) return `어제${time}`;
  return `${due.getMonth() + 1}/${due.getDate()} (${weekday.format(due)})${time}`;
}

// 카드 안의 버튼에서 누른 Space·Enter가 카드 드래그(키보드)로 이어지지 않게 한다.
const stopKeys = (e: KeyboardEvent) => e.stopPropagation();

export interface CardDragProps {
  ref?: Ref<HTMLElement>;
  attributes?: HTMLAttributes<HTMLElement>;
  listeners?: HTMLAttributes<HTMLElement>;
  dragging?: boolean;
}

/** 할 일 카드: 완료 체크, 급함 표시, 마감, 목표·세부목표 칩 */
export function TodoCard({
  task,
  onOpen,
  drag,
  overlay = false,
}: {
  task: TaskDto;
  onOpen?: () => void;
  drag?: CardDragProps;
  /** 드래그 중 손에 들린 사본 */
  overlay?: boolean;
}) {
  const update = useUpdateTask();
  const categories = useCategories();
  const color = categories.data?.find((c) => c.id === task.categoryId)?.color;
  const overdue = !task.completed && task.dueAt && new Date(task.dueAt) < new Date();

  return (
    <article
      ref={drag?.ref as Ref<HTMLElement>}
      {...drag?.attributes}
      {...drag?.listeners}
      className={[
        'tcard',
        task.urgent && 'is-urgent',
        task.completed && 'is-done',
        drag?.dragging && 'is-dragging',
        overlay && 'is-overlay',
      ]
        .filter(Boolean)
        .join(' ')}
      style={color ? { ['--card-color' as string]: color } : undefined}
      aria-label={task.title}
    >
      <div className="tcard-top" onKeyDown={stopKeys}>
        <button
          className={`check small ${task.completed ? 'checked' : ''}`}
          aria-label={`${task.title} 완료`}
          aria-pressed={task.completed}
          onClick={() => update.mutate({ id: task.id, input: { completed: !task.completed } })}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        </button>
        <button className="tcard-title" onClick={onOpen}>
          {task.title}
        </button>
        <button
          className={`urgent-toggle ${task.urgent ? 'on' : ''}`}
          aria-pressed={task.urgent}
          title={task.urgent ? '급함 해제' : '급함으로 표시'}
          aria-label={task.urgent ? '급함 해제' : '급함으로 표시'}
          onClick={() => update.mutate({ id: task.id, input: { urgent: !task.urgent } })}
        >
          🔥
        </button>
      </div>
      <div className="tcard-meta" onKeyDown={stopKeys}>
        {task.dueAt && <span className={`due ${overdue ? 'overdue' : ''}`}>⏰ {dueText(task.dueAt)}</span>}
        {task.priority === 'HIGH' && <span className="badge priority-high">중요</span>}
        <GoalPicker
          compact
          value={{ goalId: task.goalId, milestoneId: task.milestoneId }}
          onChange={(link) => update.mutate({ id: task.id, input: link })}
        />
      </div>
      {task.memo && <p className="tcard-memo">{task.memo}</p>}
    </article>
  );
}

/** 끌어서 옮길 수 있는 할 일 카드 */
export function DraggableTodoCard({ task, onOpen, idPrefix = 'todo' }: { task: TaskDto; onOpen?: () => void; idPrefix?: string }) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: `${idPrefix}:${task.id}`,
    data: { type: 'todo', task },
  });
  return (
    <TodoCard
      task={task}
      onOpen={onOpen}
      drag={{ ref: setNodeRef, attributes, listeners, dragging: isDragging }}
    />
  );
}
