import { useBulkCreateTodos } from '@todo/api-client';
import type { CreateTodoInput } from '@todo/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { addDays, formatDate, fromDateInput, toDateInput } from '../lib/dates';
import { Modal } from './Modal';

type Interval = 'daily' | 'weekdays' | 'every';

const MAX_ITEMS = 100;
const END_OF_DAY_MS = (24 * 60 - 1) * 60 * 1000;

interface Planned {
  title: string;
  date: Date;
}

/** 번호 붙은 할 일을 날짜별로 만든다. 예: "{n}강 듣기" 1~20, 12/1부터 매일 */
export function planTodos(input: {
  pattern: string;
  from: number;
  to: number;
  start: Date;
  interval: Interval;
  everyDays: number;
}): Planned[] {
  const { pattern, from, to, interval } = input;
  const step = interval === 'every' ? Math.max(1, input.everyDays) : 1;
  const out: Planned[] = [];
  let date = new Date(input.start);
  for (let n = from; n <= to && out.length < MAX_ITEMS; n++) {
    // 평일만: 주말이면 월요일로 넘긴다.
    while (interval === 'weekdays' && (date.getDay() === 0 || date.getDay() === 6)) date = addDays(date, 1);
    const title = pattern.includes('{n}') ? pattern.replaceAll('{n}', String(n)) : `${pattern} ${n}`;
    out.push({ title: title.trim(), date });
    date = addDays(date, step);
  }
  return out;
}

export function BulkTodoDialog({
  milestoneId,
  goalId,
  categoryId,
  onClose,
}: {
  milestoneId: string | null;
  goalId: string;
  categoryId: string | null;
  onClose: () => void;
}) {
  const bulk = useBulkCreateTodos();
  const [pattern, setPattern] = useState('{n}강 듣기');
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(10);
  const [start, setStart] = useState(toDateInput(new Date()));
  const [interval, setGap] = useState<Interval>('daily');
  const [everyDays, setEveryDays] = useState(2);

  const planned = useMemo(
    () =>
      start && from <= to
        ? planTodos({ pattern, from, to, start: fromDateInput(start), interval, everyDays })
        : [],
    [pattern, from, to, start, interval, everyDays],
  );
  const tooMany = to - from + 1 > MAX_ITEMS;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!planned.length) return;
    const items: CreateTodoInput[] = planned.map((p) => ({
      kind: 'TODO',
      title: p.title,
      dueAt: new Date(p.date.getTime() + END_OF_DAY_MS),
      ...(milestoneId ? { milestoneId } : { goalId }),
      categoryId,
    }));
    bulk.mutate(items, { onSuccess: onClose });
  }

  const last = planned[planned.length - 1];

  return (
    <Modal onClose={onClose} className="bulk-dialog">
      <form className="modal-body" onSubmit={submit}>
        <h2>여러 개 한 번에 추가</h2>
        <p className="muted small">강의·챕터처럼 번호가 붙는 할 일을 날짜별로 나눠 만들어요.</p>

        <label className="field">
          <span>
            제목 <small className="muted">— {'{n}'} 자리에 번호가 들어가요</small>
          </span>
          <input required maxLength={180} value={pattern} onChange={(e) => setPattern(e.target.value)} />
        </label>

        <div className="field-row">
          <label className="field grow">
            <span>번호</span>
            <div className="range-inputs">
              <input type="number" min={0} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
              <span className="muted">~</span>
              <input type="number" min={from} value={to} onChange={(e) => setTo(Number(e.target.value))} />
            </div>
          </label>
          <label className="field grow">
            <span>시작일</span>
            <input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
        </div>

        <div className="field">
          <span className="label">간격</span>
          <div className="segmented">
            {(
              [
                ['daily', '매일'],
                ['weekdays', '평일만'],
                ['every', 'N일마다'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={interval === value ? 'active' : ''}
                onClick={() => setGap(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {interval === 'every' && (
            <label className="inline small">
              <input
                type="number"
                min={1}
                max={30}
                value={everyDays}
                onChange={(e) => setEveryDays(Number(e.target.value))}
                className="tiny-input"
              />
              일마다
            </label>
          )}
        </div>

        <div className="bulk-preview">
          {tooMany ? (
            <p className="error small">한 번에 {MAX_ITEMS}개까지 만들 수 있어요.</p>
          ) : planned.length === 0 ? (
            <p className="muted small">번호와 시작일을 확인해주세요.</p>
          ) : (
            <>
              <ul>
                {planned.slice(0, 3).map((p) => (
                  <li key={p.title + p.date.toISOString()}>
                    <span className="muted">{formatDate(p.date.toISOString())}</span> {p.title}
                  </li>
                ))}
                {planned.length > 3 && <li className="muted">…</li>}
              </ul>
              <p className="small">
                총 <strong>{planned.length}개</strong>
                {last && <> · 마지막 {formatDate(last.date.toISOString())}</>}
              </p>
            </>
          )}
        </div>

        {bulk.isError && <p className="error small">만들지 못했습니다.</p>}

        <div className="dialog-actions">
          <span className="grow" />
          <button type="button" className="ghost" onClick={onClose}>
            취소
          </button>
          <button className="primary" type="submit" disabled={!planned.length || tooMany || bulk.isPending}>
            {planned.length}개 만들기
          </button>
        </div>
      </form>
    </Modal>
  );
}
