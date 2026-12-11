import { describe, expect, it } from 'vitest';
import type { HabitDto } from './goal';
import { addDaysKey, daysUntil, goalProgress, habitStats, weekStartKey } from './habit-stats';

// 2026-12-04는 금요일
const TODAY = '2026-12-04';
const created = (key: string) => new Date(`${key}T09:00:00`).toISOString();

function habit(fields: Partial<HabitDto>): HabitDto {
  return {
    id: 'h',
    goalId: 'g',
    milestoneId: null,
    title: 'x',
    frequency: 'DAILY',
    weekdays: [],
    timesPerWeek: null,
    createdAt: created('2026-11-01'),
    logs: [],
    ...fields,
  };
}

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, i) => addDaysKey(from, i));

describe('date keys', () => {
  it('finds the monday of the week', () => {
    expect(weekStartKey('2026-12-04')).toBe('2026-11-30'); // 금 → 월
    expect(weekStartKey('2026-12-06')).toBe('2026-11-30'); // 일요일은 그 주의 끝
    expect(weekStartKey('2026-11-30')).toBe('2026-11-30');
  });

  it('crosses month boundaries', () => {
    expect(addDaysKey('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDaysKey('2027-01-01', -1)).toBe('2026-12-31');
  });
});

describe('habitStats - daily', () => {
  it('counts the streak up to today, not breaking it before today is done', () => {
    const logs = days('2026-11-28', 6); // 11/28 ~ 12/03
    const pending = habitStats(habit({}), logs, TODAY);
    expect(pending).toMatchObject({ doneToday: false, showToday: true, streak: 6, streakUnit: '일' });

    const doneToday = habitStats(habit({}), [...logs, TODAY], TODAY);
    expect(doneToday.streak).toBe(7);
  });

  it('breaks the streak on a missed day', () => {
    const stats = habitStats(habit({}), ['2026-12-01', '2026-12-03'], TODAY);
    expect(stats.streak).toBe(1);
  });

  it('computes the rate over the last 28 days since creation, excluding an undone today', () => {
    const h = habit({ createdAt: created('2026-11-25') }); // 11/25 ~ 12/03 = 9일
    const stats = habitStats(h, days('2026-11-25', 6), TODAY);
    expect(stats.rate).toBeCloseTo(6 / 9);
    expect(habitStats(habit({ createdAt: created(TODAY) }), [], TODAY).rate).toBeNull();
  });
});

describe('habitStats - weekdays', () => {
  const mwf = habit({ frequency: 'WEEKDAYS', weekdays: [1, 3, 5] }); // 월수금

  it('only counts scheduled days for streak and visibility', () => {
    // 11/23(월) 25(수) 27(금) 30(월) 12/2(수) — 주말·화목은 건너뜀
    const logs = ['2026-11-23', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-02'];
    const stats = habitStats(mwf, logs, TODAY);
    expect(stats.streak).toBe(5);
    expect(stats.showToday).toBe(true); // 금요일
    expect(habitStats(mwf, logs, '2026-12-05').showToday).toBe(false); // 토요일
  });
});

describe('habitStats - weekly', () => {
  const thrice = habit({ frequency: 'WEEKLY', timesPerWeek: 3, createdAt: created('2026-11-02') });

  it('counts this week and keeps showing until the target is met', () => {
    const stats = habitStats(thrice, ['2026-11-30', '2026-12-02'], TODAY);
    expect(stats).toMatchObject({ weekCount: 2, showToday: true, streakUnit: '주' });
    const met = habitStats(thrice, ['2026-11-30', '2026-12-01', '2026-12-02'], TODAY);
    expect(met.showToday).toBe(false);
  });

  it('counts consecutive weeks that met the target', () => {
    const logs = [
      ...days('2026-11-16', 3), // 11/16 주: 3회 ✓
      ...days('2026-11-23', 3), // 11/23 주: 3회 ✓
      '2026-11-30', // 이번 주: 1회 (진행 중)
    ];
    expect(habitStats(thrice, logs, TODAY).streak).toBe(2);
    expect(habitStats(thrice, [...logs, '2026-12-01', '2026-12-02'], TODAY).streak).toBe(3);
  });
});

describe('goalProgress', () => {
  it('uses the metric when present (works for decreasing targets)', () => {
    const p = goalProgress({
      startValue: 80,
      targetValue: 60,
      currentValue: 73,
      todos: [{ completed: true }, { completed: false }],
      habitRates: [0.5, null],
    });
    expect(p.metric).toBeCloseTo(0.35);
    expect(p.subgoals).toBeCloseTo((1 + 0 + 0.5) / 3);
    expect(p.overall).toBeCloseTo(0.35);
  });

  it('falls back to sub-goals and clamps the metric', () => {
    expect(
      goalProgress({ startValue: null, targetValue: null, currentValue: null, todos: [{ completed: true }], habitRates: [] }),
    ).toEqual({ metric: null, subgoals: 1, overall: 1 });
    expect(
      goalProgress({ startValue: 80, targetValue: 60, currentValue: 55, todos: [], habitRates: [] }).metric,
    ).toBe(1);
    expect(
      goalProgress({ startValue: 0, targetValue: 10, currentValue: null, todos: [], habitRates: [] }),
    ).toEqual({ metric: 0, subgoals: null, overall: 0 });
  });
});

describe('daysUntil', () => {
  it('counts calendar days to the target date', () => {
    expect(daysUntil(new Date('2026-12-31T00:00:00').toISOString(), TODAY)).toBe(27);
    expect(daysUntil(new Date('2026-12-01T23:00:00').toISOString(), TODAY)).toBe(-3);
  });
});
