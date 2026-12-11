import { describe, expect, it } from 'vitest';
import { toDateInput } from '../lib/dates';
import { planTodos } from './BulkTodoDialog';

const start = new Date(2026, 11, 4); // 금요일
const dates = (items: { date: Date }[]) => items.map((i) => toDateInput(i.date));

describe('planTodos', () => {
  it('numbers titles and assigns consecutive days', () => {
    const items = planTodos({ pattern: '{n}강 듣기', from: 1, to: 3, start, interval: 'daily', everyDays: 1 });
    expect(items.map((i) => i.title)).toEqual(['1강 듣기', '2강 듣기', '3강 듣기']);
    expect(dates(items)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06']);
  });

  it('skips weekends for weekdays only', () => {
    const items = planTodos({ pattern: 'Ch.{n}', from: 1, to: 4, start, interval: 'weekdays', everyDays: 1 });
    expect(dates(items)).toEqual(['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09']);
  });

  it('supports every N days and appends the number when {n} is missing', () => {
    const items = planTodos({ pattern: '모의고사', from: 1, to: 3, start, interval: 'every', everyDays: 3 });
    expect(items.map((i) => i.title)).toEqual(['모의고사 1', '모의고사 2', '모의고사 3']);
    expect(dates(items)).toEqual(['2026-12-04', '2026-12-07', '2026-12-10']);
  });

  it('caps at 100 items', () => {
    expect(planTodos({ pattern: '{n}', from: 1, to: 500, start, interval: 'daily', everyDays: 1 })).toHaveLength(100);
  });
});
