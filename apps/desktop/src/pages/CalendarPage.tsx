import type {
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventInput,
} from '@fullcalendar/core';
import koLocale from '@fullcalendar/core/locales/ko';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin, { type EventResizeDoneArg } from '@fullcalendar/interaction';
import FullCalendar from '@fullcalendar/react';
import type { EventDropArg } from '@fullcalendar/core';
import timeGridPlugin from '@fullcalendar/timegrid';
import { useCategories, useTasks, useUpdateTask } from '@todo/api-client';
import type { TaskDto } from '@todo/shared';
import { useMemo, useState } from 'react';
import { TaskDialog, type DialogState } from '../components/TaskDialog';
import { useFilteredTasks } from '../filter';

function toEvent(task: TaskDto, color: string | undefined): EventInput | null {
  if (task.kind === 'EVENT') {
    return {
      id: task.id,
      title: task.title,
      start: task.startAt!,
      end: task.endAt ?? undefined,
      allDay: task.allDay,
      // 카테고리가 있으면 카테고리 색으로 칠한다.
      backgroundColor: color,
      borderColor: color,
      extendedProps: { task },
    };
  }
  if (task.dueAt) {
    // 할 일은 마감일 칸에 박스 없이 체크박스 + 제목으로 표시한다.
    return {
      id: task.id,
      title: task.title,
      start: task.dueAt,
      allDay: true,
      durationEditable: false,
      classNames: ['is-todo', task.completed ? 'is-done' : ''],
      extendedProps: { task, color },
    };
  }
  return null;
}

function renderEventContent(arg: EventContentArg) {
  const task = arg.event.extendedProps.task as TaskDto;
  if (task.kind !== 'TODO') return true; // 일정은 기본 모양 (FullCalendar: true = 기본 렌더링)
  const color = (arg.event.extendedProps.color as string | undefined) ?? 'var(--muted)';
  return (
    <span className="todo-chip">
      <span
        className={`todo-check ${task.completed ? 'checked' : ''}`}
        style={{ borderColor: color, background: task.completed ? color : undefined }}
        role="checkbox"
        aria-checked={task.completed}
        aria-label={`${task.title} 완료`}
      />
      <span className="todo-chip-title">{task.title}</span>
    </span>
  );
}

export function CalendarPage() {
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const tasks = useTasks(range ?? {}, { enabled: range !== null });
  const update = useUpdateTask();
  const categories = useCategories();
  const visible = useFilteredTasks(range ? tasks.data : undefined);

  const events = useMemo(() => {
    const colors = new Map(categories.data?.map((c) => [c.id, c.color]));
    return visible
      .map((t) => toEvent(t, t.categoryId ? colors.get(t.categoryId) : undefined))
      .filter((e) => e !== null);
  }, [visible, categories.data]);

  function handleDatesSet(arg: DatesSetArg) {
    const next = { from: arg.start.toISOString(), to: arg.end.toISOString() };
    setRange((prev) => (prev?.from === next.from && prev.to === next.to ? prev : next));
  }

  /** 드래그 이동·크기 조절 결과를 서버에 저장한다. 실패하면 원위치로 되돌린다. */
  function handleChange(arg: EventDropArg | EventResizeDoneArg) {
    const { event, oldEvent, revert } = arg;
    const task = event.extendedProps.task as TaskDto;
    if (!event.start) return revert();

    if (task.kind === 'TODO') {
      // 날짜 칸만 옮기고 원래 마감 시각은 유지
      const delta = event.start.getTime() - oldEvent.start!.getTime();
      const dueAt = new Date(new Date(task.dueAt!).getTime() + delta);
      update.mutate({ id: task.id, input: { dueAt } }, { onError: revert });
      return;
    }
    update.mutate(
      { id: task.id, input: { startAt: event.start, endAt: event.end, allDay: event.allDay } },
      { onError: revert },
    );
  }

  function handleClick(arg: EventClickArg) {
    const task = arg.event.extendedProps.task as TaskDto;
    // 할 일의 동그라미를 누르면 편집 대신 완료를 토글한다.
    // (FullCalendar가 네이티브 이벤트로 먼저 받으므로 React의 stopPropagation으로는 막을 수 없다)
    if ((arg.jsEvent.target as HTMLElement).closest('.todo-check')) {
      update.mutate({ id: task.id, input: { completed: !task.completed } });
      return;
    }
    setDialog({ mode: 'edit', task });
  }

  return (
    <div className="calendar-page card">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        locale={koLocale}
        initialView="dayGridMonth"
        headerToolbar={{
          left: 'prev,next today',
          center: 'title',
          right: 'dayGridMonth,timeGridWeek,timeGridDay',
        }}
        height="100%"
        nowIndicator
        editable
        selectable
        selectMirror
        dayMaxEvents
        events={events}
        datesSet={handleDatesSet}
        select={(arg) => {
          arg.view.calendar.unselect();
          setDialog({
            mode: 'create',
            kind: 'EVENT',
            initial: { startAt: arg.start, endAt: arg.end, allDay: arg.allDay },
          });
        }}
        eventContent={renderEventContent}
        eventClick={handleClick}
        eventDrop={handleChange}
        eventResize={handleChange}
      />
      {dialog && <TaskDialog state={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
