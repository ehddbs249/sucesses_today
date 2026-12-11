import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useCategories, useCreateTask, useTags, useUpdateTask } from '@todo/api-client';
import type { TaskDto, UpdateTaskInput } from '@todo/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { GoalPicker, useGoalLookup, type GoalLink } from '../components/GoalPicker';
import { TaskDialog, useLabelDefaults, type DialogState } from '../components/TaskDialog';
import { DraggableTodoCard, TodoCard } from '../components/TodoCard';
import { useFilteredTasks } from '../filter';
import { fromDateInput } from '../lib/dates';
import { dragData, useDndSensors } from '../lib/dnd';
import { describeWhen, priorityLabel, sortKey } from '../lib/task-labels';
import { useActiveTasks } from '../lib/today';

type View = 'board' | 'list';
const VIEW_KEY = 'todo.listView';

function loadView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'board';
  } catch {
    return 'board';
  }
}

function matchesSearch(task: TaskDto, q: string) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return (
    task.title.toLowerCase().includes(needle) || (task.memo ?? '').toLowerCase().includes(needle)
  );
}

export function ListPage() {
  const tasks = useActiveTasks();
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [view, setView] = useState<View>(loadView);
  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // 저장 못 해도 이번 화면에는 반영된다.
    }
  };

  const all = useFilteredTasks(tasks.data).filter((t) => matchesSearch(t, search.trim()));
  const open = all.filter((t) => !t.completed).sort((a, b) => sortKey(a) - sortKey(b));
  const done = all
    .filter((t) => t.completed)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const openTask = (task: TaskDto) => setDialog({ mode: 'edit', task });

  return (
    <div className={`list-page ${view === 'board' ? 'wide' : ''}`}>
      <QuickAdd onDetail={() => setDialog({ mode: 'create', kind: 'TODO' })} />

      <div className="list-toolbar">
        <input
          className="search grow"
          type="search"
          placeholder="검색 (제목·메모)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="segmented view-switch" role="tablist" aria-label="보기">
          <button role="tab" aria-selected={view === 'board'} className={view === 'board' ? 'active' : ''} onClick={() => changeView('board')}>
            ▦ 카드
          </button>
          <button role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'active' : ''} onClick={() => changeView('list')}>
            ☰ 목록
          </button>
        </div>
      </div>

      {tasks.isPending && <p className="muted">불러오는 중…</p>}
      {tasks.isError && <p className="error">목록을 불러오지 못했습니다.</p>}

      {view === 'board' ? (
        <Board open={open} done={done} onOpen={openTask} onCreate={(urgent) => setDialog({ mode: 'create', kind: 'TODO', initialUrgent: urgent })} />
      ) : (
        <ListView open={open} done={done} loaded={tasks.isSuccess} searching={Boolean(search.trim())} onOpen={openTask} />
      )}

      <Link to="/archive" className="archive-link">
        지난 완료 보기 →
      </Link>

      {dialog && <TaskDialog state={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** 일단 적어두기: 제목만 있어도 되고, 급함·목표·날짜는 골라도 되고 나중에 정해도 된다. */
function QuickAdd({ onDetail }: { onDetail: () => void }) {
  const create = useCreateTask();
  const defaults = useLabelDefaults();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [link, setLink] = useState<GoalLink>({ goalId: null, milestoneId: null });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    // 날짜만 고르면 그날 23:59 마감으로 저장
    const dueAt = due ? new Date(fromDateInput(due).getTime() + (24 * 60 - 1) * 60_000) : null;
    create.mutate(
      { kind: 'TODO', title, dueAt, urgent, ...defaults, ...link },
      {
        onSuccess: () => {
          setTitle('');
          setDue('');
        },
      },
    );
  }

  return (
    <form className="quick-add card" onSubmit={submit}>
      <input
        className="grow"
        placeholder="해야 할 일을 적고 Enter — 목표는 나중에 정해도 돼요"
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button
        type="button"
        className={`urgent-chip ${urgent ? 'on' : ''}`}
        aria-pressed={urgent}
        onClick={() => setUrgent((v) => !v)}
      >
        {urgent ? '🔥 급함' : '🌿 여유'}
      </button>
      <GoalPicker value={link} onChange={setLink} />
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} title="마감일" aria-label="마감일" />
      <button className="primary" type="submit" disabled={!title.trim() || create.isPending}>
        추가
      </button>
      <button type="button" className="ghost" onClick={onDetail}>
        자세히…
      </button>
    </form>
  );
}

// ---------- 카드 보드 ----------

type DropTarget = { type: 'urgency'; urgent: boolean } | { type: 'goal'; link: GoalLink };

function Board({
  open,
  done,
  onOpen,
  onCreate,
}: {
  open: TaskDto[];
  done: TaskDto[];
  onOpen: (task: TaskDto) => void;
  onCreate: (urgent: boolean) => void;
}) {
  const update = useUpdateTask();
  const sensors = useDndSensors();
  const [active, setActive] = useState<TaskDto | null>(null);
  const [onlyUnsorted, setOnlyUnsorted] = useState(false);
  const [showDone, setShowDone] = useState(true);

  const unsorted = open.filter((t) => !t.goalId);
  const shown = onlyUnsorted ? unsorted : open;
  const urgent = shown.filter((t) => t.urgent);
  const calm = shown.filter((t) => !t.urgent);

  function onDragStart(e: DragStartEvent) {
    setActive(dragData<{ task: TaskDto }>(e.active)?.task ?? null);
  }

  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    const task = dragData<{ task: TaskDto }>(e.active)?.task;
    const target = dragData<DropTarget>(e.over);
    if (!task || !target) return;
    let input: UpdateTaskInput | null = null;
    if (target.type === 'urgency' && target.urgent !== task.urgent) input = { urgent: target.urgent };
    if (
      target.type === 'goal' &&
      (target.link.goalId !== task.goalId || target.link.milestoneId !== task.milestoneId)
    ) {
      input = target.link;
    }
    if (input) update.mutate({ id: task.id, input });
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
    >
      <div className="board-filters chips">
        <button className={`chip ${!onlyUnsorted ? 'active' : ''}`} onClick={() => setOnlyUnsorted(false)}>
          전체 <span className="count">{open.length}</span>
        </button>
        <button className={`chip ${onlyUnsorted ? 'active' : ''}`} onClick={() => setOnlyUnsorted(true)}>
          🎯 목표 미정 <span className="count">{unsorted.length}</span>
        </button>
        <span className="muted small hint">카드를 끌어 급함/여유를 바꾸거나, 오른쪽 목표·세부목표에 놓아 연결하세요.</span>
      </div>

      <div className="board">
        <Column
          id="col:urgent"
          target={{ type: 'urgency', urgent: true }}
          title="🔥 급함"
          hint="오늘·내일 안에 처리해야 하는 것"
          tone="urgent"
          tasks={urgent}
          onOpen={onOpen}
          onAdd={() => onCreate(true)}
        />
        <Column
          id="col:calm"
          target={{ type: 'urgency', urgent: false }}
          title="🌿 여유"
          hint="급하지 않지만 해야 하는 것"
          tone="calm"
          tasks={calm}
          onOpen={onOpen}
          onAdd={() => onCreate(false)}
        />
        <GoalRail dragging={active !== null} />
      </div>

      {done.length > 0 && (
        <section className="done-today">
          <button className="section-title toggle" onClick={() => setShowDone((v) => !v)}>
            {showDone ? '▾' : '▸'} 오늘 완료 <span className="count">{done.length}</span>
          </button>
          {showDone && (
            <div className="card-grid">
              {done.map((t) => (
                <TodoCard key={t.id} task={t} onOpen={() => onOpen(t)} />
              ))}
            </div>
          )}
        </section>
      )}

      <DragOverlay dropAnimation={null}>{active && <TodoCard task={active} overlay />}</DragOverlay>
    </DndContext>
  );
}

function Column({
  id,
  target,
  title,
  hint,
  tone,
  tasks,
  onOpen,
  onAdd,
}: {
  id: string;
  target: DropTarget;
  title: string;
  hint: string;
  tone: 'urgent' | 'calm';
  tasks: TaskDto[];
  onOpen: (task: TaskDto) => void;
  onAdd: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data: target });
  return (
    <section ref={setNodeRef} className={`board-col ${tone} ${isOver ? 'is-over' : ''}`} aria-label={title}>
      <header className="board-col-head">
        <h2>
          {title} <span className="count">{tasks.length}</span>
        </h2>
        <span className="muted small">{hint}</span>
      </header>
      <div className="board-col-cards">
        {tasks.map((t) => (
          <DraggableTodoCard key={t.id} task={t} onOpen={() => onOpen(t)} />
        ))}
        {tasks.length === 0 && <p className="board-empty">여기로 카드를 끌어오세요</p>}
      </div>
      <button className="ghost small-btn board-add" onClick={onAdd}>
        + 할 일
      </button>
    </section>
  );
}

/** 카드를 놓으면 그 목표(세부목표)에 연결된다. */
function GoalRail({ dragging }: { dragging: boolean }) {
  const lookup = useGoalLookup();
  const goals = lookup.goals.filter((g) => g.status === 'ACTIVE');
  return (
    <aside className={`goal-rail ${dragging ? 'is-dragging' : ''}`} aria-label="목표에 연결">
      <h2 className="rail-title">목표에 연결</h2>
      {goals.length === 0 && (
        <p className="muted small">
          아직 목표가 없어요. <Link to="/goals">목표 만들기 →</Link>
        </p>
      )}
      {goals.map((g) => (
        <div key={g.id} className="rail-goal" style={{ ['--goal-color' as string]: lookup.goalColor(g.id) }}>
          <RailDrop id={`goal:${g.id}`} link={{ goalId: g.id, milestoneId: null }} className="rail-goal-head">
            <span className="dot" style={{ background: 'var(--goal-color)' }} />
            {g.title}
          </RailDrop>
          {lookup.milestones
            .filter((m) => m.goalId === g.id && !m.completed)
            .map((m) => (
              <RailDrop key={m.id} id={`ms:${m.id}`} link={{ goalId: g.id, milestoneId: m.id }} className="rail-ms">
                └ {m.title}
              </RailDrop>
            ))}
        </div>
      ))}
      <RailDrop id="goal:none" link={{ goalId: null, milestoneId: null }} className="rail-none">
        목표에서 빼기
      </RailDrop>
    </aside>
  );
}

function RailDrop({
  id,
  link,
  className,
  children,
}: {
  id: string;
  link: GoalLink;
  className: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { type: 'goal', link } satisfies DropTarget });
  return (
    <div ref={setNodeRef} className={`rail-drop ${className} ${isOver ? 'is-over' : ''}`}>
      {children}
    </div>
  );
}

// ---------- 목록 ----------

function ListView({
  open,
  done,
  loaded,
  searching,
  onOpen,
}: {
  open: TaskDto[];
  done: TaskDto[];
  loaded: boolean;
  searching: boolean;
  onOpen: (task: TaskDto) => void;
}) {
  const [showDone, setShowDone] = useState(true);
  return (
    <>
      <section>
        <h2 className="section-title">
          할 일 <span className="count">{open.length}</span>
        </h2>
        {loaded && open.length === 0 && (
          <p className="empty">{searching ? '검색 결과가 없습니다.' : '할 일이 없습니다. 위에서 새로 추가해보세요.'}</p>
        )}
        <ul className="task-list">
          {open.map((t) => (
            <TaskRow key={t.id} task={t} onOpen={() => onOpen(t)} />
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
                <TaskRow key={t.id} task={t} onOpen={() => onOpen(t)} />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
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
          {task.urgent && <span title="급함">🔥</span>}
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
