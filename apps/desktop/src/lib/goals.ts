import { useHabits } from '@todo/api-client';
import {
  addDaysKey,
  daysUntil,
  goalProgress,
  habitStats,
  toDateKey,
  type GoalDto,
  type HabitDto,
  type HabitStats,
  type TaskDto,
} from '@todo/shared';
import { useMemo } from 'react';
import { useTodayStart } from './today';

/** 연속 기록 계산에 쓰는 과거 기록 범위 */
export const HABIT_LOOKBACK_DAYS = 180;

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
export const weekdayName = (dow: number) => WEEKDAY_NAMES[dow]!;
/** 월요일부터 보여준다 */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** 오늘 날짜 'YYYY-MM-DD'. 자정이 지나면 바뀐다. */
export function useTodayKey(): string {
  const todayIso = useTodayStart();
  return useMemo(() => toDateKey(new Date(todayIso)), [todayIso]);
}

/** 모든(또는 한 목표의) 습관과 최근 기록 */
export function useHabitsWithHistory(goalId?: string) {
  const today = useTodayKey();
  return useHabits({ from: addDaysKey(today, -HABIT_LOOKBACK_DAYS), to: today, goalId });
}

export function frequencyLabel(h: Pick<HabitDto, 'frequency' | 'weekdays' | 'timesPerWeek'>) {
  if (h.frequency === 'DAILY') return '매일';
  if (h.frequency === 'WEEKLY') return `주 ${h.timesPerWeek}회`;
  const days = WEEKDAY_ORDER.filter((d) => h.weekdays.includes(d));
  if (days.length === 5 && !days.includes(0) && !days.includes(6)) return '평일';
  return days.map(weekdayName).join('·');
}

export function pct(ratio: number | null | undefined): string {
  return ratio === null || ratio === undefined ? '–' : `${Math.round(ratio * 100)}%`;
}

export function dDayLabel(targetDate: string | null, today: string): string | null {
  if (!targetDate) return null;
  const days = daysUntil(targetDate, today);
  if (days === 0) return 'D-Day';
  return days > 0 ? `D-${days}` : `D+${-days}`;
}

export function formatValue(value: number, unit: string | null) {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded}${unit ?? ''}`;
}

export interface GoalSummary {
  goal: GoalDto;
  habits: { habit: HabitDto; stats: HabitStats }[];
  todos: TaskDto[];
  progress: ReturnType<typeof goalProgress>;
}

/** 목표 하나의 습관 통계·세부 할 일·진행률을 모은다. */
export function summarizeGoal(
  goal: GoalDto,
  habits: HabitDto[],
  todos: TaskDto[],
  today: string,
): GoalSummary {
  const own = habits
    .filter((h) => h.goalId === goal.id)
    .map((habit) => ({ habit, stats: habitStats(habit, habit.logs, today) }));
  const ownTodos = todos.filter((t) => t.goalId === goal.id);
  return {
    goal,
    habits: own,
    todos: ownTodos,
    progress: goalProgress({
      startValue: goal.startValue,
      targetValue: goal.targetValue,
      currentValue: goal.currentValue,
      todos: ownTodos,
      habitRates: own.map((h) => h.stats.rate),
    }),
  };
}
