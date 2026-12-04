import { useCategories, useCreateTask, useTags, useUpdateTask } from '@todo/api-client';
import type { TaskDto } from '@todo/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { TaskDialog, useLabelDefaults, type DialogState } from '../components/TaskDialog';
import { useFilteredTasks } from '../filter';
import { fromDateInput } from '../lib/dates';
import { describeWhen, priorityLabel, sortKey } from '../lib/task-labels';
import { useActiveTasks } from '../lib/today';

function matchesSearch(task: TaskDto, q: string) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return (
    task.title.toLowerCase().includes(needle) || (task.memo ?? '').toLowerCase().includes(needle)
  );
}

export function ListPage() {
  const tasks = useActiveTasks();
  const create = useCreateTask();
  const defaults = useLabelDefaults();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [showDone, setShowDone] = useState(true);

  const all = useFilteredTasks(tasks.data).filter((t) => matchesSearch(t, search.trim()));
  const open = all.filter((t) => !t.completed).sort((a, b) => sortKey(a) - sortKey(b));
  const done = all
    .filter((t) => t.completed)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));

  function quickAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    // 날짜만 고르면 그날 23:59 마감으로 저장
    const dueAt = due ? new Date(fromDateInput(due).getTime() + (24 * 60 - 1) * 60_000) : null;
    create.mutate(
      { title, dueAt, ...defaults },
      {
        onSuccess: () => {
          setTitle('');
          setDue('');
        },
      },
    );
  }

  return (
    <div className="list-page">
      <form className="quick-add card" onSubmit={quickAdd}>
        <input
          className="grow"
          placeholder="할 일을 입력하고 Enter"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} title="마감일" />
        <button className="primary" type="submit" disabled={!title.trim() || create.isPending}>
          추가
        </button>
        <button type="button" className="ghost" onClick={() => setDialog({ mode: 'create' })}>
          자세히…
        </button>
      </form>

      <input
        className="search"
        type="search"
        placeholder="검색 (제목·메모)"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {tasks.isPending && <p className="muted">불러오는 중…</p>}
      {tasks.isError && <p className="error">목록을 불러오지 못했습니다.</p>}

      <section>
        <h2 className="section-title">
          할 일 <span className="count">{open.length}</span>
        </h2>
        {tasks.isSuccess && open.length === 0 && (
          <p className="empty">
            {search.trim() ? '검색 결과가 없습니다.' : '할 일이 없습니다. 위에서 새로 추가해보세요.'}
          </p>
        )}
        <ul className="task-list">
          {open.map((t) => (
            <TaskRow key={t.id} task={t} onOpen={() => setDialog({ mode: 'edit', task: t })} />
          ))}
        </ul>
      </section>

      {done.length > 0 && (
        <section>
          <button className="section-title toggle" onClick={() => setShowDone((v) => !v)}>
            {showDone ? '▾' : '▸'} 오늘 완료 <span className="count">{done.length}</span>
          </button>
          {showDone && (
            <ul className="task-list">
              {done.map((t) => (
                <TaskRow key={t.id} task={t} onOpen={() => setDialog({ mode: 'edit', task: t })} />
              ))}
            </ul>
          )}
        </section>
      )}

      <Link to="/archive" className="archive-link">
        지난 완료 보기 →
      </Link>

      {dialog && <TaskDialog state={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

function TaskRow({ task, onOpen }: { task: TaskDto; onOpen: () => void }) {
  const update = useUpdateTask();
  const categories = useCategories();
  const tags = useTags();
  const category = categories.data?.find((c) => c.id === task.categoryId);
  const taskTags = (tags.data ?? []).filter((t) => task.tagIds.includes(t.id));
  const when = describeWhen(task);
  const overdue =
    !task.completed && !task.startAt && task.dueAt && new Date(task.dueAt) < new Date();

  return (
    <li className={`task-row ${task.completed ? 'is-done' : ''}`}>
      <input
        type="checkbox"
        checked={task.completed}
        aria-label={`${task.title} 완료`}
        onChange={(e) => update.mutate({ id: task.id, input: { completed: e.target.checked } })}
      />
      <button className="task-main" onClick={onOpen}>
        <span className="task-title">
          {category && (
            <span className="dot" style={{ background: category.color }} title={category.name} />
          )}
          {task.title}
          {taskTags.map((t) => (
            <span key={t.id} className="tag">
              #{t.name}
            </span>
          ))}
        </span>
        {(when || task.memo) && (
          <span className={`task-meta ${overdue ? 'overdue' : ''}`}>
            {when}
            {task.reminders.length > 0 && ` · 알림 ${task.reminders.length}개`}
            {when && task.memo && ' · '}
            {task.memo && <span className="memo">{task.memo}</span>}
          </span>
        )}
      </button>
      {task.priority !== 'MEDIUM' && (
        <span className={`badge priority-${task.priority.toLowerCase()}`}>
          {priorityLabel[task.priority]}
        </span>
      )}
    </li>
  );
}
