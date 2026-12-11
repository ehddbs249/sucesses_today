import {
  useCategories,
  useCreateTag,
  useCreateTask,
  useDeleteTask,
  useGoals,
  useMilestones,
  useTags,
  useUpdateTask,
} from '@todo/api-client';
import {
  priorities,
  reminderOffsets,
  timeRangeError,
  type CreateTaskInput,
  type Priority,
  type TaskDto,
  type TaskKind,
  type UpdateTaskInput,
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
  | {
      mode: 'create';
      kind: TaskKind;
      /** 일정: 캘린더·시계에서 고른 시간 */
      initial?: { startAt: Date; endAt: Date | null; allDay: boolean };
      /** 할일: 기본 마감 */
      initialDue?: Date;
      /** 할일: 묶을 목표 */
      initialGoalId?: string;
      /** 할일: 보드의 "급함" 칸에서 열었을 때 */
      initialUrgent?: boolean;
    }
  | { mode: 'edit'; task: TaskDto };

interface Form {
  kind: TaskKind;
  title: string;
  memo: string;
  categoryId: string; // '' = 없음
  tagIds: string[];
  // 일정
  allDay: boolean;
  start: string; // allDay면 'YYYY-MM-DD', 아니면 'YYYY-MM-DDTHH:mm'
  end: string; // allDay면 마지막 날(포함)
  reminders: number[];
  // 할일
  due: string;
  priority: Priority;
  urgent: boolean;
  completed: boolean;
  goalId: string; // '' = 없음
  milestoneId: string;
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

/** 일정으로 바꿨는데 시작이 비어 있으면 다음 정각부터 1시간으로 채운다. */
function nextHourSchedule() {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  return scheduleFields(start, new Date(start.getTime() + 60 * 60 * 1000), false);
}

function initialForm(state: DialogState, defaults: LabelDefaults): Form {
  if (state.mode === 'edit') {
    const t = state.task;
    return {
      kind: t.kind,
      title: t.title,
      memo: t.memo ?? '',
      categoryId: t.categoryId ?? '',
      tagIds: t.tagIds,
      ...scheduleFields(
        t.startAt ? new Date(t.startAt) : null,
        t.endAt ? new Date(t.endAt) : null,
        t.allDay,
      ),
      reminders: t.reminders,
      due: t.dueAt ? toDateTimeInput(new Date(t.dueAt)) : '',
      priority: t.priority,
      urgent: t.urgent,
      completed: t.completed,
      goalId: t.goalId ?? '',
      milestoneId: t.milestoneId ?? '',
    };
  }
  const i = state.initial;
  return {
    kind: state.kind,
    title: '',
    memo: '',
    categoryId: defaults.categoryId ?? '',
    tagIds: defaults.tagIds,
    ...(i
      ? scheduleFields(i.startAt, i.endAt, i.allDay)
      : state.kind === 'EVENT'
        ? nextHourSchedule()
        : scheduleFields(null, null, false)),
    reminders: [],
    due: state.initialDue ? toDateTimeInput(state.initialDue) : '',
    priority: 'MEDIUM',
    urgent: state.initialUrgent ?? false,
    completed: false,
    goalId: state.initialGoalId ?? '',
    milestoneId: '',
  };
}

/** 사이드바에서 거르고 있던 카테고리·태그를 새 항목의 기본값으로 쓴다. 새 항목이 화면에서 사라지지 않게. */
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
  if (!form.start) return { startAt: null, endAt: null, error: '시작 시간을 입력해주세요.' };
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

const kindLabel: Record<TaskKind, string> = { EVENT: '일정', TODO: '할 일' };

export function TaskDialog({
  state,
  onClose,
  applyFilterDefaults = true,
}: {
  state: DialogState;
  onClose: () => void;
  /** 사이드바 필터가 없는 화면(오늘)에서는 false */
  applyFilterDefaults?: boolean;
}) {
  const filterDefaults = useLabelDefaults();
  const defaults = applyFilterDefaults ? filterDefaults : { categoryId: null, tagIds: [] };
  const [form, setForm] = useState(() => initialForm(state, defaults));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newTag, setNewTag] = useState('');
  const categories = useCategories();
  const tags = useTags();
  const goals = useGoals();
  const milestones = useMilestones(form.goalId, form.kind === 'TODO');
  const create = useCreateTask();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const createTag = useCreateTag();
  const pending = create.isPending || update.isPending || remove.isPending;
  const isEvent = form.kind === 'EVENT';

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function switchKind(kind: TaskKind) {
    setError(null);
    setForm((f) => ({ ...f, kind, ...(kind === 'EVENT' && !f.start ? nextHourSchedule() : {}) }));
  }

  const toggleIn = (key: 'tagIds' | 'reminders', value: string | number) =>
    setForm((f) => {
      const list = f[key] as (string | number)[];
      const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
      return { ...f, [key]: next };
    });

  /** 태그 입력란에서 Enter: 같은 이름이 있으면 선택, 없으면 만들어서 선택 */
  function handleNewTag(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const name = newTag.replace(/^#/, '').trim();
    if (!name) return;
    const existing = tags.data?.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (!form.tagIds.includes(existing.id)) toggleIn('tagIds', existing.id);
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

  function submit(e: FormEvent) {
    e.preventDefault();
    const common = {
      title: form.title,
      memo: form.memo.trim() || null,
      categoryId: form.categoryId || null,
      tagIds: form.tagIds,
    };

    let createInput: CreateTaskInput;
    let updateInput: UpdateTaskInput;
    if (isEvent) {
      const schedule = toSchedule(form);
      if (schedule.error) return setError(schedule.error);
      const fields = {
        ...common,
        startAt: schedule.startAt!,
        endAt: schedule.endAt,
        allDay: form.allDay,
        reminders: form.reminders,
      };
      createInput = { kind: 'EVENT', ...fields };
      updateInput = fields;
      // 처음 알림을 설정할 때 시스템 알림 권한을 묻는다. (저장 클릭이 사용자 동작이라 허용됨)
      if (form.reminders.length && notificationPermission() === 'default') {
        void requestNotificationPermission();
      }
    } else {
      const fields = {
        ...common,
        dueAt: form.due ? fromDateTimeInput(form.due) : null,
        priority: form.priority,
        urgent: form.urgent,
        goalId: form.goalId || null,
        milestoneId: form.milestoneId || null,
      };
      createInput = { kind: 'TODO', ...fields };
      updateInput = { ...fields, completed: form.completed };
    }

    const onError = () => setError('저장하지 못했습니다. 입력값을 확인해주세요.');
    if (state.mode === 'create') {
      create.mutate(createInput, { onSuccess: onClose, onError });
    } else {
      update.mutate({ id: state.task.id, input: updateInput }, { onSuccess: onClose, onError });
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
        {state.mode === 'create' ? (
          <div className="segmented kind-switch">
            {(['EVENT', 'TODO'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={form.kind === k ? 'active' : ''}
                onClick={() => switchKind(k)}
              >
                {kindLabel[k]}
              </button>
            ))}
          </div>
        ) : (
          <h2>{kindLabel[form.kind]} 편집</h2>
        )}

        <label className="field">
          <span>제목</span>
          <input
            autoFocus
            required
            maxLength={200}
            placeholder={isEvent ? '예: 팀 회의' : '예: 보고서 제출'}
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
          />
        </label>

        {isEvent ? (
          <>
            <fieldset className="field-group">
              <div className="field-row">
                <span className="label">시간</span>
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
                  required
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

            <div className="field">
              <span className="label">알림</span>
              <div className="chips">
                {reminderOffsets.map((offset) => (
                  <button
                    key={offset}
                    type="button"
                    className={`chip ${form.reminders.includes(offset) ? 'active' : ''}`}
                    aria-pressed={form.reminders.includes(offset)}
                    onClick={() => toggleIn('reminders', offset)}
                  >
                    {offset === 0 ? '정시' : `${reminderOffsetText(offset)} 전`}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="field-row">
            <label className="field grow">
              <span>마감 (선택)</span>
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
            <div className="field">
              <span>급한가요?</span>
              <div className="segmented urgency-switch">
                <button type="button" className={form.urgent ? 'active urgent' : ''} onClick={() => set('urgent', true)}>
                  🔥 급함
                </button>
                <button type="button" className={!form.urgent ? 'active' : ''} onClick={() => set('urgent', false)}>
                  🌿 여유
                </button>
              </div>
            </div>
          </div>
        )}

        {!isEvent && (
          <label className="field">
            <span>목표 (선택)</span>
            <select
              value={form.goalId}
              onChange={(e) => setForm((f) => ({ ...f, goalId: e.target.value, milestoneId: '' }))}
            >
              <option value="">없음</option>
              {goals.data
                ?.filter((g) => g.status === 'ACTIVE' || g.id === form.goalId)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
            </select>
          </label>
        )}

        {!isEvent && form.goalId && (milestones.data?.length ?? 0) > 0 && (
          <label className="field">
            <span>세부목표 (선택)</span>
            <select value={form.milestoneId} onChange={(e) => set('milestoneId', e.target.value)}>
              <option value="">없음</option>
              {milestones.data?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </label>
        )}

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
                onClick={() => toggleIn('tagIds', t.id)}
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

        {!isEvent && state.mode === 'edit' && (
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
