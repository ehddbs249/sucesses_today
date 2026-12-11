import type { TaskDto } from '@todo/shared';
import { describe, expect, it } from 'vitest';
import {
  arcPath,
  buildDayPlan,
  coveredMinutes,
  insetRange,
  pointToMinutes,
  sectorPath,
} from './day-plan';

const day = new Date(2026, 11, 4); // 로컬 12/4 0시

let seq = 0;
function task(fields: Partial<TaskDto>): TaskDto {
  return {
    id: `t${++seq}`,
    kind: fields.startAt ? 'EVENT' : 'TODO',
    title: 'x',
    memo: null,
    startAt: null,
    endAt: null,
    allDay: false,
    dueAt: null,
    priority: 'MEDIUM',
    urgent: false,
    completed: false,
    completedAt: null,
    categoryId: null,
    goalId: null,
    milestoneId: null,
    tagIds: [],
    reminders: [],
    createdAt: '',
    updatedAt: '',
    ...fields,
  };
}

const at = (h: number, m = 0, dayOffset = 0) =>
  new Date(2026, 11, 4 + dayOffset, h, m).toISOString();

describe('buildDayPlan', () => {
  it('converts timed tasks to minute ranges', () => {
    const plan = buildDayPlan([task({ startAt: at(9), endAt: at(10, 30) })], day);
    expect(plan.segments).toMatchObject([{ startMin: 540, endMin: 630, lane: 0, point: false }]);
  });

  it('clips tasks crossing midnight to the day', () => {
    const plan = buildDayPlan(
      [
        task({ startAt: at(23, 0, -1), endAt: at(1) }),
        task({ startAt: at(23), endAt: at(2, 0, 1) }),
      ],
      day,
    );
    expect(plan.segments.map((s) => [s.startMin, s.endMin])).toEqual([
      [0, 60],
      [1380, 1440],
    ]);
  });

  it('gives tasks without end a fixed length and marks them as points', () => {
    const plan = buildDayPlan([task({ startAt: at(14) })], day);
    expect(plan.segments[0]).toMatchObject({ startMin: 840, endMin: 870, point: true });
  });

  it('puts overlapping tasks on separate lanes and reuses free lanes', () => {
    const plan = buildDayPlan(
      [
        task({ title: 'a', startAt: at(9), endAt: at(12) }),
        task({ title: 'b', startAt: at(10), endAt: at(11) }),
        task({ title: 'c', startAt: at(11), endAt: at(13) }), // b가 끝난 줄을 재사용
        task({ title: 'd', startAt: at(12), endAt: at(14) }), // a가 끝난 줄을 재사용
      ],
      day,
    );
    expect(plan.segments.map((s) => [s.task.title, s.lane])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 1],
      ['d', 0],
    ]);
    expect(plan.lanes).toBe(2);
  });

  it('separates all-day events and ignores todos and other days', () => {
    const allDay = task({ startAt: at(0), endAt: at(0, 0, 1), allDay: true });
    const due = task({ dueAt: at(18) });
    const plan = buildDayPlan(
      [
        allDay,
        due,
        task({ dueAt: at(18, 0, 1) }),
        task({ startAt: at(9, 0, 1), endAt: at(10, 0, 1) }),
        task({}),
      ],
      day,
    );
    expect(plan.allDay).toEqual([allDay]);
    expect(plan.segments).toEqual([]);
  });
});

describe('coveredMinutes', () => {
  it('counts overlapping time once', () => {
    expect(coveredMinutes([])).toBe(0);
    expect(
      coveredMinutes([
        { startMin: 810, endMin: 1050 }, // 13:30–17:30
        { startMin: 900, endMin: 960 }, // 15:00–16:00 (안에 포함)
        { startMin: 1140, endMin: 1200 }, // 19:00–20:00
        { startMin: 1170, endMin: 1230 }, // 19:30–20:30 (일부 겹침)
      ]),
    ).toBe(240 + 90);
  });
});

describe('clock geometry', () => {
  it('maps pointer positions to snapped minutes (0 at top, clockwise)', () => {
    expect(pointToMinutes(0, -100)).toBe(0); // 12시 방향
    expect(pointToMinutes(100, 0)).toBe(360); // 3시 방향 = 06:00
    expect(pointToMinutes(0, 100)).toBe(720); // 6시 방향 = 12:00
    expect(pointToMinutes(-100, 0)).toBe(1080); // 9시 방향 = 18:00
    expect(pointToMinutes(-1, -100)).toBe(0); // 거의 한 바퀴 → 24:00은 0으로
  });

  it('insets arc ends and collapses tiny arcs to a dot', () => {
    // r=100 둘레 ≈ 628px → 1분 ≈ 0.436px, 10px ≈ 22.9분
    const wide = insetRange(0, 120, 100, 10);
    expect(wide.start).toBeCloseTo(22.92, 1);
    expect(wide.end).toBeCloseTo(97.08, 1);
    const tiny = insetRange(600, 630, 100, 20);
    expect(tiny.start).toBe(615);
  });

  it('reverses arc direction for bottom-half labels', () => {
    expect(arcPath(0, 360, 100)).toMatch(/^M 0\.00 -100\.00 A 100 100 0 0 1 100\.00 /);
    expect(arcPath(0, 360, 100, true)).toMatch(/^M 100\.00 .* 0 0 0 0\.00 -100\.00$/);
  });

  it('uses the large-arc flag only for spans over 12 hours', () => {
    expect(sectorPath(0, 600, 50, 100)).toContain(' 0 0 1 ');
    expect(sectorPath(0, 800, 50, 100)).toContain(' 0 1 1 ');
  });
});
