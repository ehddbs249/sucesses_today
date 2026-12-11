import type { TaskDto } from '@todo/shared';

export const DAY_MINUTES = 24 * 60;
/** 종료 시각이 없는 일정은 이 길이로 그린다. */
export const POINT_MINUTES = 30;
/** 너무 짧은 일정도 눌러볼 수 있게 최소 길이를 둔다. */
const MIN_VISIBLE_MINUTES = 15;
const MAX_LANES = 4;
const MINUTE_MS = 60 * 1000;

export interface Segment {
  task: TaskDto;
  startMin: number; // 0 ~ 1440 (그날 0시 기준)
  endMin: number;
  lane: number; // 0 = 바깥 줄
  point: boolean; // 종료 시각 없음
}

export interface DayPlan {
  segments: Segment[];
  lanes: number;
  allDay: TaskDto[];
}

export function startOfDay(d: Date): Date {
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  return day;
}

export function addDaysTo(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

/** 하루 일정표: 그날과 겹치는 일정을 분 단위 조각으로 자르고, 겹치면 줄을 나눈다. (할일은 제외) */
export function buildDayPlan(tasks: TaskDto[], dayStart: Date): DayPlan {
  const dayEnd = addDaysTo(dayStart, 1);
  const minutesOf = (d: Date) => (d.getTime() - dayStart.getTime()) / MINUTE_MS;

  const raw: Omit<Segment, 'lane'>[] = [];
  const allDay: TaskDto[] = [];

  for (const task of tasks) {
    if (task.kind === 'EVENT' && task.startAt) {
      const start = new Date(task.startAt);
      const end = task.endAt
        ? new Date(task.endAt)
        : new Date(start.getTime() + (task.allDay ? DAY_MINUTES : POINT_MINUTES) * MINUTE_MS);
      if (end <= dayStart || start >= dayEnd) continue;

      if (task.allDay) {
        allDay.push(task);
        continue;
      }
      const startMin = Math.max(0, minutesOf(start));
      const endMin = Math.min(DAY_MINUTES, Math.max(minutesOf(end), startMin + MIN_VISIBLE_MINUTES));
      raw.push({ task, startMin, endMin, point: !task.endAt });
    }
  }

  // 시작 순으로 놓으며 비어 있는 첫 줄에 배치 (구간 그래프 색칠과 같은 탐욕법)
  raw.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const laneEnds: number[] = [];
  const segments = raw.map((s) => {
    let lane = laneEnds.findIndex((end) => end <= s.startMin);
    if (lane === -1) {
      lane = Math.min(laneEnds.length, MAX_LANES - 1);
    }
    laneEnds[lane] = Math.max(laneEnds[lane] ?? 0, s.endMin);
    return { ...s, lane };
  });

  return { segments, lanes: Math.max(1, laneEnds.length), allDay };
}

/** 일정이 차지하는 실제 시간(겹치는 구간은 한 번만 센다) */
export function coveredMinutes(segments: Pick<Segment, 'startMin' | 'endMin'>[]): number {
  const sorted = [...segments].sort((a, b) => a.startMin - b.startMin);
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const s of sorted) {
    if (s.startMin > curEnd) {
      total += curEnd - curStart;
      curStart = s.startMin;
      curEnd = s.endMin;
    } else {
      curEnd = Math.max(curEnd, s.endMin);
    }
  }
  return total + (curEnd - curStart);
}

// ---------- 원형 시계 기하 ----------

/** 분 → 각도(라디안). 0시가 12시 방향, 시계 방향으로 증가 */
export function minutesToAngle(min: number): number {
  return (min / DAY_MINUTES) * 2 * Math.PI;
}

export function polar(r: number, angle: number): { x: number; y: number } {
  return { x: r * Math.sin(angle), y: -r * Math.cos(angle) };
}

/** 도넛 조각 SVG path. 시작~끝 분, 안쪽·바깥 반지름 */
export function sectorPath(startMin: number, endMin: number, rInner: number, rOuter: number) {
  // 정확히 한 바퀴면 시작점과 끝점이 같아 호가 사라지므로 살짝 줄인다.
  const span = Math.min(endMin - startMin, DAY_MINUTES - 0.01);
  const a0 = minutesToAngle(startMin);
  const a1 = minutesToAngle(startMin + span);
  const large = span > DAY_MINUTES / 2 ? 1 : 0;
  const o0 = polar(rOuter, a0);
  const o1 = polar(rOuter, a1);
  const i1 = polar(rInner, a1);
  const i0 = polar(rInner, a0);
  const f = (n: number) => n.toFixed(2);
  return [
    `M ${f(o0.x)} ${f(o0.y)}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${f(o1.x)} ${f(o1.y)}`,
    `L ${f(i1.x)} ${f(i1.y)}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${f(i0.x)} ${f(i0.y)}`,
    'Z',
  ].join(' ');
}

const f2 = (n: number) => n.toFixed(2);

/** 반지름 r 위의 호(선) path. stroke로 그린다. reverse면 끝→시작 방향(아래쪽 글자가 뒤집히지 않게) */
export function arcPath(startMin: number, endMin: number, r: number, reverse = false) {
  const span = Math.min(endMin - startMin, DAY_MINUTES - 0.01);
  const a0 = minutesToAngle(startMin);
  const a1 = minutesToAngle(startMin + span);
  const large = span > DAY_MINUTES / 2 ? 1 : 0;
  const [from, to] = reverse ? [polar(r, a1), polar(r, a0)] : [polar(r, a0), polar(r, a1)];
  return `M ${f2(from.x)} ${f2(from.y)} A ${r} ${r} 0 ${large} ${reverse ? 0 : 1} ${f2(to.x)} ${f2(to.y)}`;
}

/** 둥근 끝(linecap)이 옆 조각과 붙지 않도록 양 끝을 줄인 구간. 너무 짧으면 가운데 점 하나 */
export function insetRange(startMin: number, endMin: number, r: number, insetPx: number) {
  const insetMin = (insetPx / (2 * Math.PI * r)) * DAY_MINUTES;
  if (endMin - startMin <= insetMin * 2) {
    const mid = (startMin + endMin) / 2;
    return { start: mid, end: mid + 0.01 };
  }
  return { start: startMin + insetMin, end: endMin - insetMin };
}

/** 시계 중심 기준 좌표 → 분 (snap 단위로 반올림) */
export function pointToMinutes(x: number, y: number, snap = 15): number {
  let angle = Math.atan2(x, -y);
  if (angle < 0) angle += 2 * Math.PI;
  const min = (angle / (2 * Math.PI)) * DAY_MINUTES;
  return (Math.round(min / snap) * snap) % DAY_MINUTES;
}

export function formatMinutes(min: number): string {
  const m = Math.round(min);
  const h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h && m) return `${h}시간 ${m}분`;
  return h ? `${h}시간` : `${m}분`;
}
