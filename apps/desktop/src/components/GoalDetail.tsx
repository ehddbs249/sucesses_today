import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useDraggable,
  useDroppable,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  useAddGoalLog,
  useCategories,
  useCreateHabit,
  useCreateMilestone,
  useCreateTask,
  useDeleteGoal,
  useDeleteGoalLog,
  useDeleteHabit,
  useDeleteMilestone,
  useGoal,
  useGoalLogs,
  useMilestones,
  useNotes,
  useTasks,
  useToggleHabit,
  useUpdateGoal,
  useUpdateMilestone,
  useUpdateTask,
} from '@todo/api-client';
import {
  addDaysKey,
  goalProgress,
  isScheduledOn,
  parseDateKey,
  toDateKey,
  type GoalDto,
  type GoalLogDto,
  type HabitDto,
  type HabitFrequency,
  type HabitStats,
  type MilestoneDto,
  type TaskDto,
} from '@todo/shared';
import { useMemo, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { useNavigate } from 'react-router';
import { dragData, useDndSensors } from '../lib/dnd';
import { formatDate, fromDateInput, toDateInput } from '../lib/dates';
import {
  dDayLabel,
  formatValue,
  frequencyLabel,
  pct,
  summarizeGoal,
  useHabitsWithHistory,
  useTodayKey,
  weekdayName,
  WEEKDAY_ORDER,
} from '../lib/goals';
import { BulkTodoDialog } from './BulkTodoDialog';
import { GoalDialog } from './GoalDialog';
import { NoteCard, NoteComposer } from './Notes';
import { TaskDialog, type DialogState } from './TaskDialog';

const DAY_MS = 24 * 60 * 60 * 1000;
const END_OF_DAY_MS = DAY_MS - 60 * 1000;

type HabitItem = { habit: HabitDto; stats: HabitStats };

/** 목표 하나의 전체 모습: 진행률 → 세부목표(안에 할 일·습관) → 세부목표 없는 항목 */
export function GoalDetail({ id }: { id: string }) {
  const today = useTodayKey();
  const goal = useGoal(id);
  const habits = useHabitsWithHistory(id);
  const todos = useTasks({ kind: 'TODO', goalId: id });
  const milestones = useMilestones(id);
  const categories = useCategories();
  const [editing, setEditing] = useState(false);
  const [taskDialog, setTaskDialog] = useState<DialogState | null>(null);
  const [noteFilter, setNoteFilter] = useState(''); // '' = 전체, 아니면 세부목표 id
  const [dragging, setDragging] = useState<TaskDto | null>(null);
  const sensors = useDndSensors();
  const updateTask = useUpdateTask();
  const notesRef = useRef<HTMLElement>(null);
  const writeNoteFor = (milestoneId: string) => {
    setNoteFilter(milestoneId);
    notesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const summary = useMemo(
    () => goal.data && summarizeGoal(goal.data, habits.data ?? [], todos.data ?? [], today),
    [goal.data, habits.data, todos.data, today],
  );

  if (goal.isError) return <p className="empty">목표를 찾을 수 없어요.</p>;
  if (!goal.data || !summary) return <p className="muted">불러오는 중…</p>;

  const g = goal.data;
  // 여러 카테고리 중 첫 번째가 대표 색
  const goalCategories = g.categoryIds
    .map((cid) => categories.data?.find((c) => c.id === cid))
    .filter((c) => c !== undefined);
  const color = goalCategories[0]?.color ?? 'var(--accent)';
  const openTask = (task: TaskDto) => setTaskDialog({ mode: 'edit', task });

  const inMilestone = (milestoneId: string | null) => ({
    todos: summary.todos.filter((t) => t.milestoneId === milestoneId),
    habits: summary.habits.filter((h) => h.habit.milestoneId === milestoneId),
  });
  const loose = inMilestone(null);

  /** 할 일을 다른 세부목표(또는 "세부목표 없이")로 옮긴다. */
  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const task = dragData<{ task: TaskDto }>(e.active)?.task;
    const target = dragData<{ milestoneId: string | null }>(e.over);
    if (!task || !target || target.milestoneId === task.milestoneId) return;
    updateTask.mutate({
      id: task.id,
      input: target.milestoneId ? { milestoneId: target.milestoneId } : { goalId: g.id, milestoneId: null },
    });
  }

  return (
    <div className="goal-detail" style={{ ['--goal-color' as string]: color }}>
      <GoalHeader goal={g} categories={goalCategories} today={today} onEdit={() => setEditing(true)} />
      <ProgressCard goal={g} progress={summary.progress} />

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={(e) => setDragging(dragData<{ task: TaskDto }>(e.active)?.task ?? null)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
      <section className="milestones">
        <h2 className="section-heading">
          세부목표 <span className="count">{milestones.data?.length ?? 0}</span>
        </h2>
        {milestones.data?.length === 0 && (
          <p className="muted small">
            목표를 작은 단계로 나눠보세요. 예: "RC 강의 12/31까지 완강", "단어 3000개 외우기"
          </p>
        )}
        {milestones.data?.map((m) => (
          <MilestoneCard
            key={m.id}
            milestone={m}
            goal={g}
            today={today}
            {...inMilestone(m.id)}
            onOpenTask={openTask}
            onWriteNote={() => writeNoteFor(m.id)}
          />
        ))}
        <AddMilestoneForm goalId={g.id} />
      </section>

      {(loose.todos.length > 0 || loose.habits.length > 0 || dragging) && (
        <DropCard milestoneId={null} className="milestone-card card loose">
          <header className="milestone-head">
            <div className="milestone-title-col">
              <h3>세부목표 없이</h3>
              <span className="muted small">목표에 바로 붙은 할 일·습관</span>
            </div>
          </header>
          <ItemsBody goal={g} milestoneId={null} today={today} {...loose} onOpenTask={openTask} />
        </DropCard>
      )}
        <DragOverlay dropAnimation={null}>
          {dragging && <div className="dated-row is-overlay">{dragging.title}</div>}
        </DragOverlay>
      </DndContext>

      <NotesSection
        sectionRef={notesRef}
        goalId={g.id}
        milestones={milestones.data ?? []}
        filter={noteFilter}
        onFilter={setNoteFilter}
      />

      {editing && <GoalDialog state={{ mode: 'edit', goal: g }} onClose={() => setEditing(false)} />}
      {taskDialog && (
        <TaskDialog state={taskDialog} onClose={() => setTaskDialog(null)} applyFilterDefaults={false} />
      )}
    </div>
  );
}

// ---------- 머리글·진행률 ----------

function GoalHeader({
  goal,
  categories,
  today,
  onEdit,
}: {
  goal: GoalDto;
  categories: { id: string; name: string; color: string }[];
  today: string;
  onEdit: () => void;
}) {
  const update = useUpdateGoal();
  const remove = useDeleteGoal();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const achieved = goal.status === 'ACHIEVED';
  const dday = !achieved && dDayLabel(goal.targetDate, today);

  return (
    <header className="goal-head card">
      <div className="goal-head-main">
        <div className="goal-chips">
          {categories.length === 0 && <span className="goal-chip">카테고리 없음</span>}
          {categories.map((c) => (
            <span key={c.id} className="goal-chip">
              <span className="dot" style={{ background: c.color }} />
              {c.name}
            </span>
          ))}
        </div>
        <h1>
          {achieved && '🏆 '}
          {goal.title}
        </h1>
        {goal.description && <p className="muted">{goal.description}</p>}
        <p className="goal-dates muted small">
          {goal.targetDate && <>목표일 {formatDate(goal.targetDate)}</>}
          {dday && <span className={`dday ${dday.startsWith('D+') ? 'over' : ''}`}>{dday}</span>}
          {achieved && goal.achievedAt && <>{formatDate(goal.achievedAt)} 달성</>}
        </p>
      </div>
      <div className="goal-head-actions">
        <button
          className={achieved ? '' : 'primary'}
          disabled={update.isPending}
          onClick={() => update.mutate({ id: goal.id, input: { status: achieved ? 'ACTIVE' : 'ACHIEVED' } })}
        >
          {achieved ? '다시 진행하기' : '🏆 달성 완료'}
        </button>
        <button onClick={onEdit}>편집</button>
        <button
          className="danger"
          disabled={remove.isPending}
          onBlur={() => setConfirm(false)}
          onClick={() =>
            confirm ? remove.mutate(goal.id, { onSuccess: () => navigate('/goals') }) : setConfirm(true)
          }
        >
          {confirm ? '전부 삭제' : '삭제'}
        </button>
      </div>
    </header>
  );
}

function ProgressCard({
  goal,
  progress,
}: {
  goal: GoalDto;
  progress: ReturnType<typeof summarizeGoal>['progress'];
}) {
  const hasMetric = goal.startValue !== null && goal.targetValue !== null;
  const logs = useGoalLogs(goal.id, hasMetric);
  const addLog = useAddGoalLog(goal.id);
  const [value, setValue] = useState('');

  function record(e: FormEvent) {
    e.preventDefault();
    const n = Number(value);
    if (value === '' || Number.isNaN(n)) return;
    addLog.mutate({ value: n }, { onSuccess: () => setValue('') });
  }

  return (
    <section className="card progress-card">
      <div className="progress-head">
        <div>
          <span className="muted small">{hasMetric ? '목표까지' : '세부목표 달성률'}</span>
          <strong className="big-pct">{pct(progress.overall)}</strong>
        </div>
        {hasMetric && (
          <div className="metric-steps">
            <Step label="시작" value={formatValue(goal.startValue!, goal.unit)} />
            <span className="muted">→</span>
            <Step
              label="현재"
              value={goal.currentValue !== null ? formatValue(goal.currentValue, goal.unit) : '–'}
              strong
            />
            <span className="muted">→</span>
            <Step label="목표" value={formatValue(goal.targetValue!, goal.unit)} />
          </div>
        )}
      </div>
      <div className="progress-bar large">
        <span style={{ width: `${(progress.overall ?? 0) * 100}%` }} />
      </div>
      {hasMetric && progress.subgoals !== null && (
        <p className="muted small">세부목표 달성률 {pct(progress.subgoals)}</p>
      )}

      {hasMetric && (
        <div className="metric-log">
          <form className="log-form" onSubmit={record}>
            <input
              type="number"
              step="any"
              placeholder={`오늘 값 기록 (${goal.unit ?? '숫자'})`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <button className="primary" type="submit" disabled={addLog.isPending || value === ''}>
              기록
            </button>
          </form>
          {logs.data && logs.data.length > 0 && <LogChart goal={goal} logs={logs.data} />}
        </div>
      )}
    </section>
  );
}

function Step({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`step ${strong ? 'strong' : ''}`}>
      <span className="muted small">{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** 기록 추이: 점선은 목표값 */
function LogChart({ goal, logs }: { goal: GoalDto; logs: GoalLogDto[] }) {
  const remove = useDeleteGoalLog(goal.id);
  const W = 560;
  const H = 110;
  const PAD = 14;
  const values = [goal.startValue!, goal.targetValue!, ...logs.map((l) => l.value)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const t0 = new Date(logs[0]!.loggedAt).getTime();
  const t1 = Math.max(new Date(logs[logs.length - 1]!.loggedAt).getTime(), t0 + DAY_MS);
  const x = (iso: string) => PAD + ((new Date(iso).getTime() - t0) / (t1 - t0)) * (W - PAD * 2);
  const y = (v: number) => PAD + (1 - (v - min) / (max - min || 1)) * (H - PAD * 2);
  const points = logs.map((l) => `${x(l.loggedAt).toFixed(1)},${y(l.value).toFixed(1)}`).join(' ');
  const recent = [...logs].reverse().slice(0, 4);

  return (
    <div className="log-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="기록 추이">
        <line className="target-line" x1={PAD} x2={W - PAD} y1={y(goal.targetValue!)} y2={y(goal.targetValue!)} />
        <text className="target-label" x={W - PAD} y={y(goal.targetValue!) - 5}>
          목표 {formatValue(goal.targetValue!, goal.unit)}
        </text>
        {logs.length > 1 && <polyline className="log-line" points={points} />}
        {logs.map((l) => (
          <circle key={l.id} className="log-dot" cx={x(l.loggedAt)} cy={y(l.value)} r={3.5}>
            <title>{`${formatDate(l.loggedAt)} ${formatValue(l.value, goal.unit)}`}</title>
          </circle>
        ))}
      </svg>
      <ul className="log-list">
        {recent.map((l) => (
          <li key={l.id}>
            <span className="muted">{formatDate(l.loggedAt)}</span>
            <strong>{formatValue(l.value, goal.unit)}</strong>
            <button className="ghost icon-x" aria-label="기록 삭제" onClick={() => remove.mutate(l.id)}>
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- 세부목표 ----------

function MilestoneCard({
  milestone: m,
  goal,
  todos,
  habits,
  today,
  onOpenTask,
  onWriteNote,
}: {
  milestone: MilestoneDto;
  goal: GoalDto;
  todos: TaskDto[];
  habits: HabitItem[];
  today: string;
  onOpenTask: (task: TaskDto) => void;
  onWriteNote: () => void;
}) {
  const update = useUpdateMilestone();
  const remove = useDeleteMilestone();
  const [open, setOpen] = useState(!m.completed);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const progress = m.completed
    ? 1
    : goalProgress({
        startValue: null,
        targetValue: null,
        currentValue: null,
        todos,
        habitRates: habits.map((h) => h.stats.rate),
      }).subgoals;
  const doneTodos = todos.filter((t) => t.completed).length;
  const dday = !m.completed && dDayLabel(m.dueDate, today);

  return (
    <DropCard milestoneId={m.id} className={`milestone-card card ${m.completed ? 'is-done' : ''}`}>
      <header className="milestone-head">
        <button
          className={`check ${m.completed ? 'checked' : ''}`}
          aria-label={`${m.title} 세부목표 완료`}
          aria-pressed={m.completed}
          onClick={() => update.mutate({ id: m.id, input: { completed: !m.completed } })}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        </button>

        {editing ? (
          <MilestoneEditForm milestone={m} onDone={() => setEditing(false)} />
        ) : (
          <button className="milestone-title-col" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <h3>{m.title}</h3>
            <span className="milestone-meta">
              {m.dueDate && <>~{formatDate(m.dueDate)}</>}
              {dday && <span className={`dday ${dday.startsWith('D+') ? 'over' : ''}`}>{dday}</span>}
              {todos.length > 0 && <> · 할 일 {doneTodos}/{todos.length}</>}
              {habits.length > 0 && <> · 습관 {habits.length}</>}
            </span>
          </button>
        )}

        <div className="milestone-progress">
          <div className="progress-bar">
            <span style={{ width: `${(progress ?? 0) * 100}%` }} />
          </div>
          <span className="progress-pct">{pct(progress)}</span>
        </div>

        <div className="milestone-actions">
          <button className="ghost small-btn" onClick={onWriteNote} title="이 세부목표에 기록 남기기">
            📝 기록
          </button>
          {!editing && (
            <button className="ghost small-btn" onClick={() => setEditing(true)}>
              수정
            </button>
          )}
          <button
            className="ghost small-btn danger"
            onBlur={() => setConfirm(false)}
            onClick={() => (confirm ? remove.mutate(m.id) : setConfirm(true))}
          >
            {confirm ? '안의 항목까지 삭제' : '삭제'}
          </button>
          <button className="ghost small-btn chevron" aria-label={open ? '접기' : '펼치기'} onClick={() => setOpen((v) => !v)}>
            {open ? '▾' : '▸'}
          </button>
        </div>
      </header>

      {open && (
        <ItemsBody goal={goal} milestoneId={m.id} today={today} todos={todos} habits={habits} onOpenTask={onOpenTask} />
      )}
    </DropCard>
  );
}

/** 할 일을 끌어다 놓을 수 있는 세부목표 카드 */
function DropCard({
  milestoneId,
  className,
  children,
}: {
  milestoneId: string | null;
  className: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `ms:${milestoneId ?? 'none'}`, data: { milestoneId } });
  return (
    <section ref={setNodeRef} className={`${className} ${isOver ? 'is-over' : ''}`}>
      {children}
    </section>
  );
}

function MilestoneEditForm({ milestone: m, onDone }: { milestone: MilestoneDto; onDone: () => void }) {
  const update = useUpdateMilestone();
  const [title, setTitle] = useState(m.title);
  const [due, setDue] = useState(m.dueDate ? toDateInput(new Date(m.dueDate)) : '');

  function submit(e: FormEvent) {
    e.preventDefault();
    update.mutate(
      { id: m.id, input: { title, dueDate: due ? fromDateInput(due) : null } },
      { onSuccess: onDone },
    );
  }

  return (
    <form className="milestone-edit" onSubmit={submit}>
      <input autoFocus required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="기한" />
      <button className="primary small-btn" type="submit">
        저장
      </button>
      <button className="ghost small-btn" type="button" onClick={onDone}>
        취소
      </button>
    </form>
  );
}

function AddMilestoneForm({ goalId }: { goalId: string }) {
  const create = useCreateMilestone();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    create.mutate(
      { goalId, title, dueDate: due ? fromDateInput(due) : null },
      {
        onSuccess: () => {
          setTitle('');
          setDue('');
        },
      },
    );
  }

  return (
    <form className="add-milestone" onSubmit={submit}>
      <span className="plus" aria-hidden="true">
        +
      </span>
      <input
        placeholder="세부목표 추가 (예: RC 강의 완강)"
        maxLength={100}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="세부목표 기한" title="기한 (선택)" />
      <button type="submit" className="primary" disabled={!title.trim() || create.isPending}>
        추가
      </button>
    </form>
  );
}

// ---------- 기록 ----------

function NotesSection({
  sectionRef,
  goalId,
  milestones,
  filter,
  onFilter,
}: {
  sectionRef: Ref<HTMLElement>;
  goalId: string;
  milestones: MilestoneDto[];
  filter: string;
  onFilter: (milestoneId: string) => void;
}) {
  const notes = useNotes({ goalId, milestoneId: filter || undefined });
  const items = notes.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section className="notes-section" ref={sectionRef}>
      <h2 className="section-heading">기록</h2>
      {milestones.length > 0 && (
        <div className="chips">
          <button className={`chip ${filter === '' ? 'active' : ''}`} onClick={() => onFilter('')}>
            전체
          </button>
          {milestones.map((m) => (
            <button
              key={m.id}
              className={`chip ${filter === m.id ? 'active' : ''}`}
              onClick={() => onFilter(m.id)}
            >
              {m.title}
            </button>
          ))}
        </div>
      )}
      <NoteComposer goalId={goalId} milestoneId={filter} />
      {notes.isSuccess && items.length === 0 && (
        <p className="muted small">아직 기록이 없어요. 공부한 내용, 회고, 다짐을 남겨보세요.</p>
      )}
      <div className="note-list">
        {items.map((n) => (
          <NoteCard key={n.id} note={n} />
        ))}
      </div>
      {notes.hasNextPage && (
        <button className="more" onClick={() => notes.fetchNextPage()} disabled={notes.isFetchingNextPage}>
          더 보기
        </button>
      )}
    </section>
  );
}

// ---------- 세부목표 안의 할 일·습관 ----------

const VISIBLE_TODOS = 6;

function ItemsBody({
  goal,
  milestoneId,
  todos,
  habits,
  today,
  onOpenTask,
}: {
  goal: GoalDto;
  milestoneId: string | null;
  todos: TaskDto[];
  habits: HabitItem[];
  today: string;
  onOpenTask: (task: TaskDto) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [addingHabit, setAddingHabit] = useState(false);
  const [bulk, setBulk] = useState(false);

  const byDate = (a: TaskDto, b: TaskDto) => (a.dueAt ?? '~').localeCompare(b.dueAt ?? '~');
  const open = todos.filter((t) => !t.completed).sort(byDate);
  const done = todos.filter((t) => t.completed).sort(byDate);
  const visible = showAll ? open : open.slice(0, VISIBLE_TODOS);

  return (
    <div className="milestone-body">
      {habits.length > 0 && (
        <ul className="habit-list compact">
          {habits.map(({ habit, stats }) => (
            <HabitRow key={habit.id} habit={habit} stats={stats} today={today} />
          ))}
        </ul>
      )}

      {todos.length > 0 && (
        <ul className="dated-list">
          {visible.map((t) => (
            <DatedTodo key={t.id} task={t} onOpen={() => onOpenTask(t)} />
          ))}
          {open.length > VISIBLE_TODOS && (
            <li>
              <button className="ghost small-btn" onClick={() => setShowAll((v) => !v)}>
                {showAll ? '접기' : `남은 할 일 ${open.length - VISIBLE_TODOS}개 더 보기`}
              </button>
            </li>
          )}
          {done.length > 0 && (
            <li>
              <button className="ghost small-btn" onClick={() => setShowDone((v) => !v)}>
                {showDone ? '완료 숨기기' : `완료 ${done.length}개 보기`}
              </button>
            </li>
          )}
          {showDone && done.map((t) => <DatedTodo key={t.id} task={t} onOpen={() => onOpenTask(t)} />)}
        </ul>
      )}

      {addingHabit ? (
        <AddHabitForm goalId={goal.id} milestoneId={milestoneId} onDone={() => setAddingHabit(false)} />
      ) : (
        <div className="item-actions">
          <QuickTodoAdd goal={goal} milestoneId={milestoneId} />
          <button className="ghost small-btn" onClick={() => setAddingHabit(true)}>
            🔁 습관
          </button>
          <button className="ghost small-btn" onClick={() => setBulk(true)}>
            ⧉ 여러 개
          </button>
        </div>
      )}

      {bulk && (
        <BulkTodoDialog
          goalId={goal.id}
          milestoneId={milestoneId}
          categoryId={goal.categoryIds[0] ?? null}
          onClose={() => setBulk(false)}
        />
      )}
    </div>
  );
}

const weekdayShort = new Intl.DateTimeFormat('ko-KR', { weekday: 'short' });
/** 12/4 (금) */
const shortDate = { format: (d: Date) => `${d.getMonth() + 1}/${d.getDate()} (${weekdayShort.format(d)})` };

function DatedTodo({ task, onOpen }: { task: TaskDto; onOpen: () => void }) {
  const update = useUpdateTask();
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `gt:${task.id}`, data: { task } });
  const overdue = !task.completed && task.dueAt && new Date(task.dueAt) < new Date();
  return (
    <li ref={setNodeRef} className={`dated-row ${task.completed ? 'is-done' : ''} ${isDragging ? 'is-dragging' : ''}`}>
      <button className="drag-handle ghost" aria-label={`${task.title} 다른 세부목표로 옮기기`} {...attributes} {...listeners}>
        ⋮⋮
      </button>
      <span className={`dated-date ${overdue ? 'overdue' : ''}`}>
        {task.dueAt ? shortDate.format(new Date(task.dueAt)) : '날짜 없음'}
      </span>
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
      <button className="dated-title" onClick={onOpen}>
        {task.title}
      </button>
    </li>
  );
}

function QuickTodoAdd({ goal, milestoneId }: { goal: GoalDto; milestoneId: string | null }) {
  const create = useCreateTask();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    create.mutate(
      {
        kind: 'TODO',
        title,
        dueAt: date ? new Date(fromDateInput(date).getTime() + END_OF_DAY_MS) : null,
        categoryId: goal.categoryIds[0] ?? null,
        ...(milestoneId ? { milestoneId } : { goalId: goal.id }),
      },
      { onSuccess: () => setTitle('') },
    );
  }

  return (
    <form className="quick-todo" onSubmit={submit}>
      <input
        placeholder="+ 할 일 (Enter)"
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="날짜" title="날짜 (선택)" />
    </form>
  );
}

// ---------- 습관 ----------

const DOT_DAYS = 14;

function HabitRow({ habit, stats, today }: HabitItem & { today: string }) {
  const toggle = useToggleHabit();
  const remove = useDeleteHabit();
  const [confirm, setConfirm] = useState(false);
  const logs = new Set(habit.logs);
  const created = toDateKey(new Date(habit.createdAt));
  const days = Array.from({ length: DOT_DAYS }, (_, i) => addDaysKey(today, i - DOT_DAYS + 1));
  const set = (date: string, done: boolean) => toggle.mutate({ id: habit.id, date, done });

  return (
    <li className="habit-row">
      <button
        className={`check ${stats.doneToday ? 'checked' : ''}`}
        aria-label={`${habit.title} 오늘 완료`}
        aria-pressed={stats.doneToday}
        onClick={() => set(today, !stats.doneToday)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 8.5l3 3 6-7" />
        </svg>
      </button>
      <div className="habit-main">
        <div className="habit-title-row">
          <span className="habit-title">🔁 {habit.title}</span>
          <button
            className="ghost icon-x"
            aria-label="습관 삭제"
            onBlur={() => setConfirm(false)}
            onClick={() => (confirm ? remove.mutate(habit.id) : setConfirm(true))}
          >
            {confirm ? '삭제?' : '✕'}
          </button>
        </div>
        <span className="habit-meta">
          {frequencyLabel(habit)}
          {habit.frequency === 'WEEKLY' && ` · 이번 주 ${stats.weekCount}/${habit.timesPerWeek}`}
          <span className={`streak ${stats.streak ? 'on' : ''}`}>
            🔥 {stats.streak}
            {stats.streakUnit} 연속
          </span>
          {stats.rate !== null && <> · 최근 4주 {pct(stats.rate)}</>}
        </span>
        <div className="habit-dots" aria-label="최근 2주 기록">
          {days.map((d) => {
            const date = parseDateKey(d);
            return (
              <button
                key={d}
                className={`habit-dot ${logs.has(d) ? 'done' : ''} ${isScheduledOn(habit, d) ? '' : 'off'} ${d === today ? 'today' : ''}`}
                disabled={d < created && !logs.has(d)}
                title={`${date.getMonth() + 1}/${date.getDate()} (${weekdayName(date.getDay())})`}
                aria-pressed={logs.has(d)}
                onClick={() => set(d, !logs.has(d))}
              />
            );
          })}
        </div>
      </div>
    </li>
  );
}

function AddHabitForm({
  goalId,
  milestoneId,
  onDone,
}: {
  goalId: string;
  milestoneId: string | null;
  onDone: () => void;
}) {
  const create = useCreateHabit();
  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState<HabitFrequency>('DAILY');
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  const [times, setTimes] = useState(3);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    create.mutate(
      {
        goalId,
        milestoneId,
        title,
        frequency,
        weekdays: frequency === 'WEEKDAYS' ? weekdays : [],
        timesPerWeek: frequency === 'WEEKLY' ? times : null,
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form className="add-habit" onSubmit={submit}>
      <div className="add-row">
        <input
          autoFocus
          placeholder="반복 습관 (예: 매일 강의 복습 30분)"
          maxLength={100}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <select value={frequency} onChange={(e) => setFrequency(e.target.value as HabitFrequency)}>
          <option value="DAILY">매일</option>
          <option value="WEEKDAYS">요일 지정</option>
          <option value="WEEKLY">주 N회</option>
        </select>
        <button
          type="submit"
          className="primary"
          disabled={!title.trim() || (frequency === 'WEEKDAYS' && !weekdays.length) || create.isPending}
        >
          추가
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          취소
        </button>
      </div>
      {frequency === 'WEEKDAYS' && (
        <div className="weekday-picker">
          {WEEKDAY_ORDER.map((d) => (
            <button
              key={d}
              type="button"
              className={`chip ${weekdays.includes(d) ? 'active' : ''}`}
              aria-pressed={weekdays.includes(d)}
              onClick={() => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d]))}
            >
              {weekdayName(d)}
            </button>
          ))}
        </div>
      )}
      {frequency === 'WEEKLY' && (
        <label className="inline small">
          일주일에
          <select value={times} onChange={(e) => setTimes(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n}회
              </option>
            ))}
          </select>
        </label>
      )}
    </form>
  );
}
