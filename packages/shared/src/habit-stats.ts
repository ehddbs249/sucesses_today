import type { HabitDto } from './goal';

// 습관 통계와 목표 진행률. 서버와 클라이언트가 같은 규칙을 쓰도록 순수 함수로 둔다.
// 날짜는 모두 사용자 기준 'YYYY-MM-DD' 문자열로 다룬다.

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function addDaysKey(key: string, days: number): string {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

/** 그 주의 월요일 */
export function weekStartKey(key: string): string {
  const dow = parseDateKey(key).getDay(); // 0=일
  return addDaysKey(key, -((dow + 6) % 7));
}

type HabitLike = Pick<HabitDto, 'frequency' | 'weekdays' | 'timesPerWeek' | 'createdAt'>;

/** 그날 해야 하는 날인가 (주 N회는 요일 제한이 없으므로 매일 가능) */
export function isScheduledOn(habit: HabitLike, key: string): boolean {
  if (habit.frequency === 'WEEKDAYS') return habit.weekdays.includes(parseDateKey(key).getDay());
  return true;
}

export interface HabitStats {
  doneToday: boolean;
  /** 오늘 체크 목록에 보여줄지: 오늘 해야 하는 날이거나 이미 했거나 */
  showToday: boolean;
  streak: number;
  streakUnit: '일' | '주';
  /** 최근 4주 수행률 0~1. 판단할 기간이 없으면 null */
  rate: number | null;
  /** 주 N회: 이번 주 한 횟수 */
  weekCount: number;
}

const WINDOW_DAYS = 28;
const MAX_LOOKBACK = 400;

export function habitStats(habit: HabitLike, logs: Iterable<string>, today: string): HabitStats {
  const done = new Set(logs);
  const created = toDateKey(new Date(habit.createdAt));
  const doneToday = done.has(today);

  if (habit.frequency === 'WEEKLY') {
    const target = habit.timesPerWeek ?? 1;
    const countWeek = (start: string) => {
      let n = 0;
      for (let i = 0; i < 7; i++) if (done.has(addDaysKey(start, i))) n++;
      return n;
    };
    const thisWeek = weekStartKey(today);
    const weekCount = countWeek(thisWeek);

    // 이번 주는 아직 진행 중이라 목표를 채웠을 때만 센다.
    let streak = 0;
    let week = weekCount >= target ? thisWeek : addDaysKey(thisWeek, -7);
    for (let i = 0; i < MAX_LOOKBACK / 7 && addDaysKey(week, 6) >= created; i++) {
      if (countWeek(week) < target) break;
      streak++;
      week = addDaysKey(week, -7);
    }

    let sum = 0;
    let weeks = 0;
    for (let i = 1; i <= 4; i++) {
      const start = addDaysKey(thisWeek, -7 * i);
      if (addDaysKey(start, 6) < created) break;
      sum += Math.min(countWeek(start), target) / target;
      weeks++;
    }
    if (weekCount >= target) {
      sum += 1;
      weeks++;
    }

    return {
      doneToday,
      showToday: doneToday || weekCount < target,
      streak,
      streakUnit: '주',
      rate: weeks ? sum / weeks : null,
      weekCount,
    };
  }

  // 매일 / 요일 지정: 해야 하는 날을 연속으로 지킨 날 수. 오늘은 아직 안 했어도 끊긴 것으로 보지 않는다.
  let streak = 0;
  let day = doneToday ? today : addDaysKey(today, -1);
  for (let i = 0; i < MAX_LOOKBACK && day >= created; i++) {
    if (isScheduledOn(habit, day)) {
      if (!done.has(day)) break;
      streak++;
    }
    day = addDaysKey(day, -1);
  }

  let due = 0;
  let hit = 0;
  const windowStart = addDaysKey(today, -(WINDOW_DAYS - 1));
  for (let d = windowStart > created ? windowStart : created; d <= today; d = addDaysKey(d, 1)) {
    if (!isScheduledOn(habit, d)) continue;
    if (d === today && !doneToday) continue; // 오늘은 아직 기회가 남아 있다
    due++;
    if (done.has(d)) hit++;
  }

  return {
    doneToday,
    showToday: doneToday || isScheduledOn(habit, today),
    streak,
    streakUnit: '일',
    rate: due ? hit / due : null,
    weekCount: 0,
  };
}

export interface GoalProgress {
  /** 수치 목표 진행률 0~1 (수치 목표가 없으면 null) */
  metric: number | null;
  /** 세부목표 달성률 0~1: 한 번짜리는 완료 여부, 습관은 최근 수행률의 평균 */
  subgoals: number | null;
  /** 대표 진행률: 수치가 있으면 수치, 없으면 세부목표 */
  overall: number | null;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function goalProgress(input: {
  startValue: number | null;
  targetValue: number | null;
  currentValue: number | null;
  todos: { completed: boolean }[];
  habitRates: (number | null)[];
}): GoalProgress {
  const { startValue, targetValue, currentValue } = input;
  const metric =
    startValue !== null && targetValue !== null && startValue !== targetValue
      ? clamp01(((currentValue ?? startValue) - startValue) / (targetValue - startValue))
      : null;

  const items = [
    ...input.todos.map((t) => (t.completed ? 1 : 0)),
    ...input.habitRates.filter((r): r is number => r !== null),
  ];
  const subgoals = items.length ? items.reduce((a, b) => a + b, 0) / items.length : null;

  return { metric, subgoals, overall: metric ?? subgoals };
}

/** 목표일까지 남은 일수 (지났으면 음수) */
export function daysUntil(targetDate: string, today: string): number {
  const ms = parseDateKey(toDateKey(new Date(targetDate))).getTime() - parseDateKey(today).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}
