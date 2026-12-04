import {
  useCategories,
  useCreateTag,
  useCreateTask,
  useDeleteTask,
  useTags,
  useUpdateTask,
} from '@todo/api-client';
import {
  priorities,
  reminderOffsets,
  timeRangeError,
  type Priority,
  type TaskDto,
} from '@todo/shared';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useFilter } from '../filter';
import {
  addDays,
  fromDateInput,
  fromDateTimeInput,
  toDateInput,
  toDateTimeInput,
} from '../lib/dates';
import { notificationPermission, requestNotificationPermission } from '../lib/notify';
import { priorityLabel, reminderOffsetText } from '../lib/task-labels';
import { Modal } from './Modal';

export type DialogState =
  | { mode: 'create'; initial?: { startAt: Date; endAt: Date | null; allDay: boolean } }
  | { mode: 'edit'; task: TaskDto };

interface Form {
  title: string;
  memo: string;
  allDay: boolean;
  start: string; // allDay면 'YYYY-MM-DD', 아니면 'YYYY-MM-DDTHH:mm'
  end: string; // allDay면 마지막 날(포함)
  due: string;
  priority: Priority;
  completed: boolean;
  categoryId: string; // '' = 없음
  tagIds: string[];
  reminders: number[];
}

interface LabelDefaults {
  categoryId: string | null;
  tagIds: string[];
}

function scheduleFields(startAt: Date | null, endAt: Date | null, allDay: boolean) {
  if (!startAt) return { allDay, start: '', end: '' };
  if (allDay) {
    return {
      allDay,
      start: toDateInput(startAt),
      end: endAt ? toDateInput(addDays(endAt, -1)) : '',
    };
  }
  return { allDay, start: toDateTimeInput(startAt), end: endAt ? toDateTimeInput(endAt) : '' };
}

function initialForm(state: DialogState, defaults: LabelDefaults): Form {
  if (state.mode === 'edit') {
    const t = state.task;
    return {
      title: t.title,
      memo: t.memo ?? '',
      ...scheduleFields(
        t.startAt ? new Date(t.startAt) : null,
        t.endAt ? new Date(t.endAt) : null,
        t.allDay,
      ),
      due: t.dueAt ? toDateTimeInput(new Date(t.dueAt)) : '',
      priority: t.priority,
      completed: t.completed,
      categoryId: t.categoryId ?? '',
      tagIds: t.tagIds,
      reminders: t.reminders,
    };
  }
  const i = state.initial;
  return {
    title: '',
    memo: '',
    ...scheduleFields(i?.startAt ?? null, i?.endAt ?? null, i?.allDay ?? false),
    due: '',
    priority: 'MEDIUM',
    completed: false,
    categoryId: defaults.categoryId ?? '',
    tagIds: defaults.tagIds,
    reminders: [],
  };
}

/** 사이드바에서 거르고 있던 카테고리·태그를 새 일정의 기본값으로 쓴다. 새 일정이 화면에서 사라지지 않게. */
export function useLabelDefaults(): LabelDefaults {
  const categoryId = useFilter((s) => s.categoryId);
  const tagId = useFilter((s) => s.tagId);
  return {
    categoryId: categoryId && categoryId !== 'none' ? categoryId : null,
    tagIds: tagId ? [tagId] : [],
  };
}

/** 종일 ↔ 시간 지정 전환 시 입력값 형식을 맞춘다. */
function toggleAllDay(form: Form, allDay: boolean): Form {
  if (allDay) {
    return { ...form, allDay, start: form.start.slice(0, 10), end: form.end.slice(0, 10) };
  }
  return {
    ...form,
    allDay,
    start: form.start && `${form.start}T09:00`,
    end: form.end && `${form.end}T10:00`,
  };
}

function toSchedule(form: Form): { startAt: Date | null; endAt: Date | null; error: string | null } {
  if (!form.start) {
    return { startAt: null, endAt: null, error: form.end ? '시작을 먼저 입력해주세요.' : null };
  }
  if (form.allDay) {
    const startAt = fromDateInput(form.start);
    const lastDay = form.end ? fromDateInput(form.end) : startAt;
    if (lastDay < startAt) return { startAt, endAt: null, error: '종료일이 시작일보다 빠릅니다.' };
    return { startAt, endAt: addDays(lastDay, 1), error: null };
  }
  const startAt = fromDateTimeInput(form.start);
  const endAt = form.end ? fromDateTimeInput(form.end) : null;
  const error = timeRangeError(startAt, endAt) && '종료 시각이 시작 시각보다 빠릅니다.';
  return { startAt, endAt, error: error || null };
}

export function TaskDialog({ state, onClose }: { state: DialogState; onClose: () => void }) {
  const defaults = useLabelDefaults();
  const [form, setForm] = useState(() => initialForm(state, defaults));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newTag, setNewTag] = useState('');
  const categories = useCategories();
  const tags = useTags();
  const create = useCreateTask();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const createTag = useCreateTag();
  const pending = create.isPending || update.isPending || remove.isPending;

  const toggleTag = (id: string) =>
    setForm((f) => ({
      ...f,
      tagIds: f.tagIds.includes(id) ? f.tagIds.filter((t) => t !== id) : [...f.tagIds, id],
    }));

  /** 태그 입력란에서 Enter: 같은 이름이 있으면 선택, 없으면 만들어서 선택 */
  function handleNewTag(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const name = newTag.replace(/^#/, '').trim();
    if (!name) return;
    const existing = tags.data?.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (!form.tagIds.includes(existing.id)) toggleTag(existing.id);
      setNewTag('');
      return;
    }
    createTag.mutate(
      { name },
      {
        onSuccess: (tag) => {
          setForm((f) => ({ ...f, tagIds: [...f.tagIds, tag.id] }));
          setNewTag('');
        },
      },
    );
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const hasAnchor = Boolean(form.start || form.due);
  const toggleReminder = (offset: number) =>
    setForm((f) => ({
      ...f,
      reminders: f.reminders.includes(offset)
        ? f.reminders.filter((o) => o !== offset)
        : [...f.reminders, offset],
    }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const schedule = toSchedule(form);
    if (schedule.error) return setError(schedule.error);
    // 시작·마감을 모두 지웠다면 알림도 의미가 없다.
    const reminders = hasAnchor ? form.reminders : [];
    // 처음 알림을 설정할 때 시스템 알림 권한을 묻는다. (저장 클릭이 사용자 동작이라 허용됨)
    if (reminders.length && notificationPermission() === 'default') {
      void requestNotificationPermission();
    }

    const input = {
      title: form.title,
      memo: form.memo.trim() || null,
      startAt: schedule.startAt,
      endAt: schedule.endAt,
      allDay: form.allDay,
      dueAt: form.due ? fromDateTimeInput(form.due) : null,
      priority: form.priority,
      categoryId: form.categoryId || null,
      tagIds: form.tagIds,
      reminders,
    };
    const onError = () => setError('저장하지 못했습니다. 입력값을 확인해주세요.');

    if (state.mode === 'create') {
      create.mutate(input, { onSuccess: onClose, onError });
    } else {
      update.mutate(
        { id: state.task.id, input: { ...input, completed: form.completed } },
        { onSuccess: onClose, onError },
      );
    }
  }

  function handleDelete() {
    if (state.mode !== 'edit') return;
    if (!confirmDelete) return setConfirmDelete(true);
    remove.mutate(state.task.id, { onSuccess: onClose });
  }

  return (
    <Modal onClose={onClose} className="task-dialog">
      <form className="modal-body" onSubmit={submit}>
        <h2>{state.mode === 'create' ? '새 일정' : '일정 편집'}</h2>

        <label className="field">
          <span>제목</span>
          <input
            autoFocus
            required
            maxLength={200}
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
          />
        </label>

        <fieldset className="field-group">
          <div className="field-row">
            <span className="label">일정</span>
            <label className="inline">
              <input
                type="checkbox"
                checked={form.allDay}
                onChange={(e) => setForm((f) => toggleAllDay(f, e.target.checked))}
              />
              종일
            </label>
          </div>
          <div className="field-row">
            <input
              type={form.allDay ? 'date' : 'datetime-local'}
              value={form.start}
              onChange={(e) => set('start', e.target.value)}
              aria-label="시작"
            />
            <span className="muted">~</span>
            <input
              type={form.allDay ? 'date' : 'datetime-local'}
              value={form.end}
              min={form.start || undefined}
              onChange={(e) => set('end', e.target.value)}
              aria-label="종료"
            />
          </div>
        </fieldset>

        <div className="field-row">
          <label className="field grow">
            <span>마감</span>
            <input
              type="datetime-local"
              value={form.due}
              onChange={(e) => set('due', e.target.value)}
            />
          </label>
          <label className="field">
            <span>우선순위</span>
            <select
              value={form.priority}
              onChange={(e) => set('priority', e.target.value as Priority)}
            >
              {priorities.map((p) => (
                <option key={p} value={p}>
                  {priorityLabel[p]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span className="label">
            알림
            {!hasAnchor && <small className="muted"> · 시작 또는 마감을 먼저 입력하세요</small>}
          </span>
          <div className="chips">
            {reminderOffsets.map((offset) => (
              <button
                key={offset}
                type="button"
                disabled={!hasAnchor}
                className={`chip ${hasAnchor && form.reminders.includes(offset) ? 'active' : ''}`}
                aria-pressed={form.reminders.includes(offset)}
                onClick={() => toggleReminder(offset)}
              >
                {offset === 0 ? '정시' : `${reminderOffsetText(offset)} 전`}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span>카테고리</span>
          <select value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">없음</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <div className="field">
          <span className="label">태그</span>
          <div className="chips">
            {tags.data?.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`chip ${form.tagIds.includes(t.id) ? 'active' : ''}`}
                aria-pressed={form.tagIds.includes(t.id)}
                onClick={() => toggleTag(t.id)}
              >
                #{t.name}
              </button>
            ))}
            <input
              className="chip-input"
              placeholder="+ 새 태그 (Enter)"
              maxLength={31}
              value={newTag}
              aria-label="새 태그"
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={handleNewTag}
            />
          </div>
        </div>

        <label className="field">
          <span>메모</span>
          <textarea
            rows={3}
            maxLength={5000}
            value={form.memo}
            onChange={(e) => set('memo', e.target.value)}
          />
        </label>

        {state.mode === 'edit' && (
          <label className="inline">
            <input
              type="checkbox"
              checked={form.completed}
              onChange={(e) => set('completed', e.target.checked)}
            />
            완료
          </label>
        )}

        {error && <p className="error">{error}</p>}

        <div className="dialog-actions">
          {state.mode === 'edit' && (
            <button type="button" className="danger" onClick={handleDelete} disabled={pending}>
              {confirmDelete ? '정말 삭제' : '삭제'}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="primary" disabled={pending}>
            저장
          </button>
        </div>
      </form>
    </Modal>
  );
}
