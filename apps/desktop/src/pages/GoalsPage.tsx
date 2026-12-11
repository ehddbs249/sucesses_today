import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  useAllMilestones,
  useCategories,
  useGoals,
  useTasks,
  useUpdateGoal,
} from '@todo/api-client';
import type { CategoryDto, MilestoneDto } from '@todo/shared';
import { useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { GoalDetail } from '../components/GoalDetail';
import { GoalDialog, type GoalDialogState } from '../components/GoalDialog';
import { LabelManagerDialog } from '../components/LabelManagerDialog';
import { dueText } from '../components/TodoCard';
import { dragData, useDndSensors } from '../lib/dnd';
import {
  dDayLabel,
  pct,
  summarizeGoal,
  useHabitsWithHistory,
  useTodayKey,
  type GoalSummary,
} from '../lib/goals';

const NONE: Pick<CategoryDto, 'id' | 'name' | 'color'> = {
  id: '',
  name: '카테고리 없음',
  color: '#94a3b8',
};

/** 목표 탭: /goals는 카테고리별 목표 카드, /goals/:id는 목표 하나의 전체 모습 */
export function GoalsPage() {
  const { id } = useParams();
  if (id) {
    return (
      <div className="goal-detail-page">
        <Link to="/goals" className="back-link">
          ← 전체 목표
        </Link>
        <GoalDetail key={id} id={id} />
      </div>
    );
  }
  return <GoalBoard />;
}

type GoalDrag = { summary: GoalSummary; fromCategory: string; color: string };

function GoalBoard() {
  const today = useTodayKey();
  const goals = useGoals();
  const habits = useHabitsWithHistory();
  const todos = useTasks({ kind: 'TODO' });
  const milestones = useAllMilestones();
  const categories = useCategories();
  const updateGoal = useUpdateGoal();
  const navigate = useNavigate();
  const sensors = useDndSensors();
  const [dialog, setDialog] = useState<GoalDialogState | null>(null);
  const [managing, setManaging] = useState(false);
  const [active, setActive] = useState<GoalDrag | null>(null);
  // 드래그를 끝낸 직후의 클릭은 카드 열기로 치지 않는다.
  const justDragged = useRef(false);

  const summaries = useMemo(
    () =>
      (goals.data ?? []).map((g) => summarizeGoal(g, habits.data ?? [], todos.data ?? [], today)),
    [goals.data, habits.data, todos.data, today],
  );
  const activeGoals = summaries.filter((s) => s.goal.status === 'ACTIVE');
  const achieved = summaries.filter((s) => s.goal.status === 'ACHIEVED');

  // 목표는 속한 카테고리마다 보인다. 카테고리가 없으면 "카테고리 없음"
  const inCategory = (s: GoalSummary, categoryId: string) =>
    categoryId ? s.goal.categoryIds.includes(categoryId) : s.goal.categoryIds.length === 0;
  const sections = [
    ...(categories.data ?? []),
    ...(activeGoals.some((s) => inCategory(s, '')) ? [NONE] : []),
  ];
  // 목표가 있는 카테고리 먼저, 빈 카테고리는 아래에 작게 모아 둔다. (빈 곳에도 끌어다 놓을 수 있다)
  const filled = sections.filter((c) => activeGoals.some((s) => inCategory(s, c.id)));
  const empty = sections.filter((c) => !filled.includes(c));
  const colorOf = (categoryId: string | null | undefined) =>
    categories.data?.find((c) => c.id === categoryId)?.color ?? NONE.color;

  function onDragStart(e: DragStartEvent) {
    setActive(dragData<GoalDrag>(e.active) ?? null);
  }

  /** 다른 카테고리에 놓으면 원래 카테고리 대신 그 카테고리로 옮긴다. */
  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 0);
    const drag = dragData<GoalDrag>(e.active);
    const target = dragData<{ categoryId: string }>(e.over)?.categoryId;
    if (!drag || target === undefined || target === drag.fromCategory) return;
    const ids = drag.summary.goal.categoryIds;
    let next: string[];
    if (!target) next = ids.filter((c) => c !== drag.fromCategory);
    else if (ids.includes(target)) next = ids.filter((c) => c !== drag.fromCategory);
    else if (!drag.fromCategory) next = [target];
    else next = ids.map((c) => (c === drag.fromCategory ? target : c));
    updateGoal.mutate({ id: drag.summary.goal.id, input: { categoryIds: next } });
  }

  return (
    <div className="goal-board">
      <header className="goal-board-head">
        <h1 className="page-title">목표</h1>
        <span className="muted small">카드를 끌어 다른 카테고리로 옮길 수 있어요.</span>
        <span className="grow" />
        <button className="ghost small-btn" onClick={() => setManaging(true)}>
          ⚙ 카테고리 관리
        </button>
        <button className="primary" onClick={() => setDialog({ mode: 'create' })}>
          + 새 목표
        </button>
      </header>

      {goals.isSuccess && goals.data.length === 0 && (
        <div className="goal-empty card">
          <h2>첫 목표를 세워보세요</h2>
          <p className="muted">
            큰 목표 → 세부목표 → 날짜별 할 일·반복 습관으로 쪼개면 매일 무엇을 할지 분명해져요.
          </p>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <div
          className="goal-board-body"
          onClickCapture={(e) => {
            if (justDragged.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          {[filled, empty].map((group, i) => (
            <div key={i} className={i ? 'goal-sections-empty' : 'goal-sections'}>
              {group.map((c) => {
                const list = activeGoals.filter((s) => inCategory(s, c.id));
                return (
                  <CategorySection
                    key={c.id || 'none'}
                    category={c}
                    count={list.length}
                    dragging={active !== null}
                  >
                    {list.map((s) => (
                      <DraggableGoalCard
                        key={s.goal.id}
                        summary={s}
                        fromCategory={c.id}
                        color={c.id ? c.color : colorOf(s.goal.categoryIds[0])}
                        milestones={milestones.data ?? []}
                        today={today}
                        onOpen={() => navigate(`/goals/${s.goal.id}`)}
                      />
                    ))}
                    {c.id && (
                      <button
                        className="goal-card add"
                        onClick={() => setDialog({ mode: 'create', categoryId: c.id })}
                        aria-label={`${c.name}에 목표 추가`}
                      >
                        + {list.length ? '목표 추가' : `${c.name} 목표 세우기`}
                      </button>
                    )}
                  </CategorySection>
                );
              })}
            </div>
          ))}
        </div>

        <DragOverlay dropAnimation={null}>
          {active && (
            <GoalCard
              summary={active.summary}
              color={active.color}
              milestones={milestones.data ?? []}
              today={today}
              overlay
            />
          )}
        </DragOverlay>
      </DndContext>

      {achieved.length > 0 && (
        <details className="achieved-section">
          <summary className="section-heading">
            🏆 달성한 목표 <span className="count">{achieved.length}</span>
          </summary>
          <div className="goal-cards">
            {achieved.map((s) => (
              <GoalCard
                key={s.goal.id}
                summary={s}
                color={colorOf(s.goal.categoryIds[0])}
                milestones={[]}
                today={today}
                onOpen={() => navigate(`/goals/${s.goal.id}`)}
              />
            ))}
          </div>
        </details>
      )}

      {dialog && <GoalDialog state={dialog} onClose={() => setDialog(null)} />}
      {managing && <LabelManagerDialog onClose={() => setManaging(false)} />}
    </div>
  );
}

function CategorySection({
  category: c,
  count,
  dragging,
  children,
}: {
  category: Pick<CategoryDto, 'id' | 'name' | 'color'>;
  count: number;
  dragging: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `cat:${c.id || 'none'}`,
    data: { categoryId: c.id },
  });
  return (
    <section
      ref={setNodeRef}
      className={`goal-section ${isOver ? 'is-over' : ''} ${dragging ? 'is-dragging' : ''} ${count ? '' : 'empty'}`}
      style={{ ['--cat-color' as string]: c.color }}
      aria-label={c.name}
    >
      <h2 className="goal-section-title">
        <span className="dot" style={{ background: c.color }} />
        {c.name}
        {count > 0 && <span className="count">{count}</span>}
      </h2>
      <div className="goal-cards">{children}</div>
    </section>
  );
}

function DraggableGoalCard(props: {
  summary: GoalSummary;
  fromCategory: string;
  color: string;
  milestones: MilestoneDto[];
  today: string;
  onOpen: () => void;
}) {
  const { summary, fromCategory, color } = props;
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: `goal:${summary.goal.id}@${fromCategory || 'none'}`,
    data: { summary, fromCategory, color } satisfies GoalDrag,
  });
  return (
    <GoalCard
      {...props}
      dragging={isDragging}
      dragRef={setNodeRef}
      dragProps={{ ...attributes, ...listeners }}
    />
  );
}

/** 목표 카드: 진행률, D-day, 세부목표·오늘 습관·남은 할 일, 다음 할 일 */
function GoalCard({
  summary,
  color,
  milestones,
  today,
  onOpen,
  dragRef,
  dragProps,
  dragging = false,
  overlay = false,
}: {
  summary: GoalSummary;
  color: string;
  milestones: MilestoneDto[];
  today: string;
  onOpen?: () => void;
  dragRef?: (el: HTMLElement | null) => void;
  dragProps?: HTMLAttributes<HTMLElement>;
  dragging?: boolean;
  overlay?: boolean;
}) {
  const { goal, progress, habits, todos } = summary;
  const dday = goal.status === 'ACTIVE' ? dDayLabel(goal.targetDate, today) : null;
  const ms = milestones.filter((m) => m.goalId === goal.id);
  const habitsToday = habits.filter((h) => h.stats.showToday);
  const openTodos = todos.filter((t) => !t.completed);
  const next = openTodos.filter((t) => t.dueAt).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))[0];

  return (
    <article
      ref={dragRef}
      {...dragProps}
      className={`goal-card ${dragging ? 'is-dragging' : ''} ${overlay ? 'is-overlay' : ''} ${goal.status === 'ACHIEVED' ? 'is-achieved' : ''}`}
      style={{ ['--goal-color' as string]: color }}
      onClick={onOpen}
      onKeyDown={(e) => {
        dragProps?.onKeyDown?.(e); // Space: 키보드로 옮기기
        if (e.key === 'Enter') onOpen?.();
      }}
      aria-label={goal.title}
    >
      <div className="goal-card-top">
        <h3>{goal.title}</h3>
        {dday && <span className={`dday ${dday.startsWith('D+') ? 'over' : ''}`}>{dday}</span>}
        {goal.status === 'ACHIEVED' && <span className="dday">🏆</span>}
      </div>
      <div className="progress">
        <div className="progress-bar">
          <span style={{ width: `${(progress.overall ?? 0) * 100}%`, background: color }} />
        </div>
        <span className="progress-pct">{pct(progress.overall)}</span>
      </div>
      <div className="goal-card-stats">
        {ms.length > 0 && (
          <span>
            세부목표{' '}
            <b>
              {ms.filter((m) => m.completed).length}/{ms.length}
            </b>
          </span>
        )}
        {habitsToday.length > 0 && (
          <span>
            오늘 습관{' '}
            <b>
              {habitsToday.filter((h) => h.stats.doneToday).length}/{habitsToday.length}
            </b>
          </span>
        )}
        {openTodos.length > 0 && (
          <span>
            남은 할 일 <b>{openTodos.length}</b>
          </span>
        )}
      </div>
      {next && (
        <p className="goal-card-next">
          다음: {next.title} <span className="muted">· {dueText(next.dueAt!)}</span>
        </p>
      )}
    </article>
  );
}
