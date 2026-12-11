import {
  useCategories,
  useCreateTask,
  useGoals,
  useTasks,
  useToggleHabit,
  useUpdateTask,
} from '@todo/api-client';
import { habitStats, type HabitDto, type HabitStats, type TaskDto } from '@todo/shared';
import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { DayClock, type ClockCenter } from '../components/DayClock';
import { TaskDialog, type DialogState } from '../components/TaskDialog';
import {
  addDaysTo,
  buildDayPlan,
  coveredMinutes,
  formatDuration,
  formatMinutes,
  startOfDay,
  type Segment,
} from '../lib/day-plan';
import { useHabitsWithHistory, useTodayKey } from '../lib/goals';
import { priorityLabel } from '../lib/task-labels';
import { useActiveTasks, useTodayStart } from '../lib/today';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const longDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
const shortDate = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric' });

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** 로그인 후 첫 화면: 일정은 24시간 원형 시계로, 할 일은 체크리스트로 보여준다. */
export function TodayPage() {
  const todayIso = useTodayStart();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const now = useNow();
  const categories = useCategories();

  const isToday = day.toISOString() === todayIso;
  const dayEnd = addDaysTo(day, 1);
  const events = useTasks({ kind: 'EVENT', from: day.toISOString(), to: dayEnd.toISOString() });
  const todos = useActiveTasks();
  const plan = useMemo(() => buildDayPlan(events.data ?? [], day), [events.data, day]);

  // 그날 마감인 할 일. 오늘이면 밀린(마감 지난 미완료) 할 일도 함께 보여준다.
  const dayTodos = useMemo(() => {
    const end = addDaysTo(day, 1);
    const list = (todos.data ?? []).filter((t) => {
      if (!t.dueAt) return false;
      const due = new Date(t.dueAt);
      return due < end && (isToday || due >= day);
    });
    return list.sort(
      (a, b) => Number(a.completed) - Number(b.completed) || a.dueAt!.localeCompare(b.dueAt!),
    );
  }, [todos.data, day, isToday]);
  const undatedCount = (todos.data ?? []).filter((t) => !t.dueAt && !t.completed).length;

  // 오늘 해야 하는 습관 (진행 중인 목표의 것만)
  const todayKey = useTodayKey();
  const habits = useHabitsWithHistory();
  const activeGoals = useGoals('ACTIVE');
  const habitItems = useMemo(() => {
    if (!isToday) return [];
    const goalTitle = new Map(activeGoals.data?.map((g) => [g.id, g.title]));
    return (habits.data ?? [])
      .filter((h) => goalTitle.has(h.goalId))
      .map((habit) => ({ habit, stats: habitStats(habit, habit.logs, todayKey), goalTitle: goalTitle.get(habit.goalId)! }))
      .filter((item) => item.stats.showToday);
  }, [habits.data, activeGoals.data, todayKey, isToday]);

  const categoryById = useMemo(
    () => new Map(categories.data?.map((c) => [c.id, c])),
    [categories.data],
  );
  const colorOf = (t: TaskDto) =>
    (t.categoryId && categoryById.get(t.categoryId)?.color) || 'var(--accent)';

  const nowMin = isToday ? (now.getTime() - day.getTime()) / MINUTE_MS : null;
  const current =
    nowMin === null ? undefined : plan.segments.find((s) => s.startMin <= nowMin && nowMin < s.endMin);
  const next = nowMin === null ? undefined : plan.segments.find((s) => s.startMin > nowMin);
  const hovered = plan.segments.find((s) => s.task.id === hoveredId);

  const describe = (s: Segment) => {
    const category = s.task.categoryId && categoryById.get(s.task.categoryId)?.name;
    return [category, formatDuration(s.endMin - s.startMin)].filter(Boolean).join(' · ');
  };

  const center: ClockCenter = (() => {
    if (hovered) {
      return {
        eyebrow: `${formatMinutes(hovered.startMin)} – ${formatMinutes(hovered.endMin)}`,
        title: hovered.task.title,
        detail: describe(hovered),
        tone: 'accent',
      };
    }
    if (nowMin === null) {
      return { eyebrow: `일정 ${plan.segments.length}개`, title: longDate.format(day).split(' ').pop() };
    }
    if (current) {
      return {
        eyebrow: '진행 중',
        title: current.task.title,
        detail: `${formatMinutes(current.endMin)}까지 · ${formatDuration(current.endMin - nowMin)} 남음`,
        tone: 'accent',
      };
    }
    if (next) {
      return {
        eyebrow: '다음 일정',
        title: next.task.title,
        detail: `${formatMinutes(next.startMin)} · ${formatDuration(next.startMin - nowMin)} 후`,
      };
    }
    return { eyebrow: '오늘 남은 일정이 없어요' };
  })();

  const doneCount =
    dayTodos.filter((t) => t.completed).length + habitItems.filter((h) => h.stats.doneToday).length;
  const totalCount = dayTodos.length + habitItems.length;
  const nowIndex = nowMin === null ? -1 : plan.segments.findIndex((s) => s.startMin > nowMin);

  function createEventAt(startMin: number, endMin: number) {
    setDialog({
      mode: 'create',
      kind: 'EVENT',
      initial: {
        startAt: new Date(day.getTime() + startMin * MINUTE_MS),
        endAt: new Date(day.getTime() + endMin * MINUTE_MS),
        allDay: false,
      },
    });
  }

  return (
    <div className="today-page">
      <header className="today-header">
        <div className="date-nav">
          <button className="icon-btn" aria-label="이전 날" onClick={() => setDay((d) => addDaysTo(d, -1))}>
            ‹
          </button>
          <div className="date-title">
            <span className="date-eyebrow">{isToday ? '오늘' : shortDate.format(day)}</span>
            <h1>{longDate.format(day)}</h1>
          </div>
          <button className="icon-btn" aria-label="다음 날" onClick={() => setDay((d) => addDaysTo(d, 1))}>
            ›
          </button>
          {!isToday && (
            <button className="pill" onClick={() => setDay(startOfDay(new Date()))}>
              오늘로
            </button>
          )}
        </div>
        <dl className="stats">
          <Stat label="일정" value={`${plan.segments.length + plan.allDay.length}`} />
          <Stat label="계획" value={formatDuration(coveredMinutes(plan.segments))} />
          <Stat label="할 일" value={`${doneCount}/${totalCount}`} />
        </dl>
      </header>

      <div className="today-grid">
        <section className="clock-card card">
          <DayClock
            plan={plan}
            nowMin={nowMin}
            bigText={nowMin === null ? shortDate.format(day) : formatMinutes(nowMin)}
            center={center}
            colorOf={colorOf}
            hoveredId={hoveredId}
            onHover={setHoveredId}
            onSelect={(task) => setDialog({ mode: 'edit', task })}
            onCreate={createEventAt}
          />
          <p className="clock-hint">빈 곳을 드래그해 일정 추가 · 일정을 눌러 편집</p>
        </section>

        <div className="today-side">
          <TodoCard
            title={isToday ? '오늘 할 일' : `${shortDate.format(day)} 할 일`}
            day={day}
            todos={dayTodos}
            habits={habitItems}
            todayKey={todayKey}
            loaded={todos.isSuccess}
            isToday={isToday}
            undatedCount={undatedCount}
            colorOf={colorOf}
            onOpen={(task) => setDialog({ mode: 'edit', task })}
          />

          <section className="timeline-card card">
            <h2 className="card-title">일정</h2>
            {plan.allDay.length > 0 && (
              <div className="day-chips">
                {plan.allDay.map((t) => (
                  <button key={t.id} className="day-chip" onClick={() => setDialog({ mode: 'edit', task: t })}>
                    <span className="dot" style={{ background: colorOf(t) }} />
                    <span className="muted">종일</span> {t.title}
                  </button>
                ))}
              </div>
            )}
            {events.isSuccess && plan.segments.length === 0 && (
              <p className="empty small">시간이 정해진 일정이 없어요. 시계를 드래그해 추가해보세요.</p>
            )}
            <ol className="timeline">
              {plan.segments.map((s, i) => (
                <Fragment key={s.task.id}>
                  {i === nowIndex && <NowDivider minutes={nowMin!} />}
                  <TimelineRow
                    segment={s}
                    color={colorOf(s.task)}
                    meta={describe(s)}
                    hovered={hoveredId === s.task.id}
                    current={current?.task.id === s.task.id}
                    past={nowMin !== null && s.endMin <= nowMin}
                    onHover={setHoveredId}
                    onOpen={() => setDialog({ mode: 'edit', task: s.task })}
                  />
                </Fragment>
              ))}
              {nowMin !== null && nowIndex === -1 && plan.segments.length > 0 && (
                <NowDivider minutes={nowMin} />
              )}
            </ol>
          </section>
        </div>
      </div>

      {dialog && (
        <TaskDialog state={dialog} onClose={() => setDialog(null)} applyFilterDefaults={false} />
      )}
    </div>
  );
}

function TodoCard({
  title,
  day,
  todos,
  habits,
  todayKey,
  loaded,
  isToday,
  undatedCount,
  colorOf,
  onOpen,
}: {
  title: string;
  day: Date;
  todos: TaskDto[];
  habits: HabitItem[];
  todayKey: string;
  loaded: boolean;
  isToday: boolean;
  undatedCount: number;
  colorOf: (t: TaskDto) => string;
  onOpen: (task: TaskDto) => void;
}) {
  const create = useCreateTask();
  const [text, setText] = useState('');

  function add(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    // 그날 23:59 마감으로 추가
    const dueAt = new Date(day.getTime() + DAY_MS - MINUTE_MS);
    create.mutate({ kind: 'TODO', title: text, dueAt }, { onSuccess: () => setText('') });
  }

  return (
    <section className="todo-card card">
      <h2 className="card-title">
        {title}
        {todos.length > 0 && (
          <span className="count">
            {todos.filter((t) => t.completed).length}/{todos.length}
          </span>
        )}
      </h2>
      <form className="todo-add" onSubmit={add}>
        <span className="plus" aria-hidden="true">
          +
        </span>
        <input
          placeholder="할 일 추가 후 Enter"
          maxLength={200}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      {habits.length > 0 && (
        <>
          <h3 className="todo-sub">습관</h3>
          <ul className="todo-list">
            {habits.map((item) => (
              <HabitTodayRow key={item.habit.id} item={item} today={todayKey} />
            ))}
          </ul>
          <h3 className="todo-sub">할 일</h3>
        </>
      )}
      {loaded && todos.length === 0 && <p className="empty small">할 일이 없어요.</p>}
      <ul className="todo-list">
        {todos.map((t) => (
          <TodoRow key={t.id} task={t} day={day} isToday={isToday} color={colorOf(t)} onOpen={() => onOpen(t)} />
        ))}
      </ul>
      {undatedCount > 0 && (
        <Link to="/list" className="archive-link">
          날짜 없는 할 일 {undatedCount}개 →
        </Link>
      )}
      {isToday && (
        <Link to="/review" className="review-link">
          🌙 오늘 하루 회고하기 →
        </Link>
      )}
    </section>
  );
}

interface HabitItem {
  habit: HabitDto;
  stats: HabitStats;
  goalTitle: string;
}

function HabitTodayRow({ item, today }: { item: HabitItem; today: string }) {
  const toggle = useToggleHabit();
  const { habit, stats, goalTitle } = item;
  return (
    <li className={`todo-row ${stats.doneToday ? 'is-done' : ''}`}>
      <CheckButton
        checked={stats.doneToday}
        label={`${habit.title} 오늘 완료`}
        onToggle={() => toggle.mutate({ id: habit.id, date: today, done: !stats.doneToday })}
      />
      <Link to={`/goals/${habit.goalId}`} className="todo-main">
        <span className="todo-title">{habit.title}</span>
        <span className="todo-meta">
          🎯 {goalTitle}
          {stats.streak > 0 && ` · 🔥 ${stats.streak}${stats.streakUnit}`}
          {habit.frequency === 'WEEKLY' && ` · 이번 주 ${stats.weekCount}/${habit.timesPerWeek}`}
        </span>
      </Link>
    </li>
  );
}

function TodoRow({
  task,
  day,
  isToday,
  color,
  onOpen,
}: {
  task: TaskDto;
  day: Date;
  isToday: boolean;
  color: string;
  onOpen: () => void;
}) {
  const update = useUpdateTask();
  const due = new Date(task.dueAt!);
  const overdueDays = Math.ceil((day.getTime() - due.getTime()) / DAY_MS);
  const overdue = isToday && !task.completed && due < day;
  const endOfDay = due.getHours() === 23 && due.getMinutes() === 59;

  return (
    <li className={`todo-row ${task.completed ? 'is-done' : ''}`}>
      <CheckButton
        checked={task.completed}
        label={`${task.title} 완료`}
        onToggle={() => update.mutate({ id: task.id, input: { completed: !task.completed } })}
      />
      <button className="todo-main" onClick={onOpen}>
        <span className="todo-title">
          {task.categoryId && <span className="dot" style={{ background: color }} />}
          {task.urgent && !task.completed && <span title="급함">🔥</span>}
          {task.title}
        </span>
        {(overdue || !endOfDay) && (
          <span className={`todo-meta ${overdue ? 'overdue' : ''}`}>
            {overdue ? `${overdueDays}일 지남` : `${formatMinutes(due.getHours() * 60 + due.getMinutes())}까지`}
          </span>
        )}
      </button>
      {task.priority === 'HIGH' && !task.completed && (
        <span className="badge priority-high">{priorityLabel.HIGH}</span>
      )}
    </li>
  );
}

function CheckButton({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      className={`check ${checked ? 'checked' : ''}`}
      aria-label={label}
      aria-pressed={checked}
      onClick={onToggle}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function NowDivider({ minutes }: { minutes: number }) {
  return (
    <li className="now-divider" aria-label="현재 시각">
      <span>지금 {formatMinutes(minutes)}</span>
    </li>
  );
}

function TimelineRow({
  segment: s,
  color,
  meta,
  hovered,
  current,
  past,
  onHover,
  onOpen,
}: {
  segment: Segment;
  color: string;
  meta: string;
  hovered: boolean;
  current: boolean;
  past: boolean;
  onHover: (id: string | null) => void;
  onOpen: () => void;
}) {
  const classes = ['tl-row', hovered && 'is-hovered', current && 'is-current', past && 'is-past'];
  return (
    <li
      className={classes.filter(Boolean).join(' ')}
      onPointerEnter={() => onHover(s.task.id)}
      onPointerLeave={() => onHover(null)}
    >
      <div className="tl-time">
        <strong>{formatMinutes(s.startMin)}</strong>
        {!s.point && <span>{formatMinutes(s.endMin)}</span>}
      </div>
      <span className="tl-bar" style={{ background: color }} />
      <button className="tl-main" onClick={onOpen}>
        <span className="tl-title">{s.task.title}</span>
        <span className="tl-meta">
          {current && <span className="live">진행 중</span>}
          {meta}
          {s.task.reminders.length > 0 && <span title="알림">· 알림</span>}
        </span>
      </button>
    </li>
  );
}
