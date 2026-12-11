import type { TaskDto } from '@todo/shared';
import { useId, useRef, useState, type PointerEvent } from 'react';
import {
  arcPath,
  DAY_MINUTES,
  formatMinutes,
  insetRange,
  minutesToAngle,
  pointToMinutes,
  polar,
  type DayPlan,
  type Segment,
} from '../lib/day-plan';

// viewBox 좌표계 (중심 0,0)
const VIEW = 272;
const R0 = 200; // 가장 바깥 줄의 중심 반지름
const LANE_GAP = 6;
const NIGHT: [number, number][] = [
  [0, 6 * 60],
  [19 * 60, DAY_MINUTES],
];

export interface ClockCenter {
  eyebrow: string;
  title?: string;
  detail?: string;
  tone?: 'accent' | 'muted';
}

interface Props {
  plan: DayPlan;
  nowMin: number | null; // 오늘이 아니면 null
  bigText: string; // 가운데 큰 글씨 (현재 시각 또는 날짜)
  center: ClockCenter;
  colorOf: (task: TaskDto) => string;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (task: TaskDto) => void;
  onCreate: (startMin: number, endMin: number) => void;
}

interface Drag {
  from: number;
  to: number;
}

function laneWidth(lanes: number) {
  return lanes === 1 ? 34 : lanes === 2 ? 24 : 18;
}

/** 24시간 원형 일정표. 일정 띠를 누르면 편집, 빈 곳을 드래그하면 그 시간대로 새 일정 */
export function DayClock(props: Props) {
  const { plan, nowMin, bigText, colorOf, hoveredId, onHover, onSelect, onCreate } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const idPrefix = useId();

  const w = laneWidth(plan.lanes);
  const laneR = (lane: number) => R0 - lane * (w + LANE_GAP);
  const trackR = R0 - ((plan.lanes - 1) * (w + LANE_GAP)) / 2;
  const trackW = plan.lanes * w + (plan.lanes - 1) * LANE_GAP + 12;
  const hourR = trackR - trackW / 2 - 18;
  const progressR = R0 + w / 2 + 16;

  function toMinutes(e: PointerEvent): number {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return pointToMinutes(p.x, p.y);
  }

  function handleDown(e: PointerEvent<SVGCircleElement>) {
    if (e.button !== 0) return;
    svgRef.current!.setPointerCapture(e.pointerId);
    const min = toMinutes(e);
    setDrag({ from: min, to: min });
  }

  function handleUp() {
    if (!drag) return;
    setDrag(null);
    const [a, b] = rangeOf(drag);
    onCreate(a, b);
  }

  // 드래그 중에는 가운데에 새 일정 시간을 보여준다.
  const center: ClockCenter = drag
    ? (() => {
        const [a, b] = rangeOf(drag);
        return { eyebrow: '새 일정', title: `${formatMinutes(a)} – ${formatMinutes(b)}`, tone: 'accent' };
      })()
    : props.center;

  return (
    <svg
      ref={svgRef}
      className={`day-clock ${drag ? 'dragging' : ''}`}
      viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
      role="img"
      aria-label="24시간 하루 일정표"
      onPointerMove={(e) => drag && setDrag({ ...drag, to: toMinutes(e) })}
      onPointerUp={handleUp}
      onPointerCancel={() => setDrag(null)}
    >
      {/* 바탕 띠: 여기를 드래그해 일정을 만든다 */}
      <circle
        className="clock-track"
        r={trackR}
        strokeWidth={trackW}
        onPointerDown={handleDown}
      />
      {NIGHT.map(([a, b]) => (
        <path
          key={a}
          className="clock-night"
          d={arcPath(a, b, trackR)}
          strokeWidth={trackW}
          pointerEvents="none"
        />
      ))}

      <HourMarks r={hourR} />

      {/* 하루 진행 링 */}
      <circle className="progress-track" r={progressR} />
      {nowMin !== null && (
        <>
          {nowMin > 1 && <path className="progress-arc" d={arcPath(0, nowMin, progressR)} />}
          <NowDot minutes={nowMin} r={progressR} />
        </>
      )}

      {plan.segments.map((s) => (
        <SegmentArc
          key={s.task.id}
          id={`${idPrefix}-${s.task.id}`}
          segment={s}
          r={laneR(s.lane)}
          width={w}
          color={colorOf(s.task)}
          past={nowMin !== null && s.endMin <= nowMin}
          hovered={hoveredId === s.task.id}
          onHover={onHover}
          onSelect={onSelect}
        />
      ))}

      {drag && <DragPreview drag={drag} r={trackR} width={trackW} />}

      <g className="clock-center" pointerEvents="none">
        <text className="center-big" y={-38}>
          {bigText}
        </text>
        <text className={`center-eyebrow ${center.tone ?? 'muted'}`} y={6}>
          {center.eyebrow}
        </text>
        {center.title && (
          <text className="center-title" y={34}>
            {truncate(center.title, 12)}
          </text>
        )}
        {center.detail && (
          <text className="center-detail" y={60}>
            {center.detail}
          </text>
        )}
      </g>
    </svg>
  );
}

function rangeOf(drag: Drag): [number, number] {
  const a = Math.min(drag.from, drag.to);
  const b = Math.max(drag.from, drag.to);
  // 클릭만 했으면 1시간짜리
  return a === b ? [a, Math.min(a + 60, DAY_MINUTES)] : [a, b];
}

function HourMarks({ r }: { r: number }) {
  return (
    <g pointerEvents="none">
      {Array.from({ length: 24 }, (_, h) => {
        const p = polar(r, minutesToAngle(h * 60));
        if (h % 3 !== 0) return <circle key={h} className="hour-dot" cx={p.x} cy={p.y} r={1.6} />;
        return (
          <text key={h} className={`hour ${h % 6 === 0 ? 'major' : ''}`} x={p.x} y={p.y}>
            {h}
          </text>
        );
      })}
    </g>
  );
}

/** 대략적인 글자 폭: 한글·전각은 1em, 그 외 0.6em */
function textWidth(text: string, fontSize: number) {
  let em = 0;
  for (const ch of text) em += ch.charCodeAt(0) > 0x1100 ? 1 : 0.6;
  return em * fontSize;
}

function SegmentArc({
  id,
  segment: s,
  r,
  width,
  color,
  past,
  hovered,
  onHover,
  onSelect,
}: {
  id: string;
  segment: Segment;
  r: number;
  width: number;
  color: string;
  past: boolean;
  hovered: boolean;
  onHover: (id: string | null) => void;
  onSelect: (task: TaskDto) => void;
}) {
  // 둥근 끝이 옆 일정과 붙지 않게 양 끝을 줄인다.
  const { start, end } = insetRange(s.startMin, s.endMin, r, width / 2 + 2);
  const d = arcPath(start, end, r);

  // 띠를 따라 휘어지는 제목. 아래쪽 반원은 거꾸로 그려 글자가 뒤집히지 않게 한다.
  const fontSize = width >= 30 ? 13 : 11;
  const available = ((end - start) / DAY_MINUTES) * 2 * Math.PI * r;
  const showLabel = width >= 18 && textWidth(s.task.title, fontSize) + 6 <= available;
  const mid = (s.startMin + s.endMin) / 2;
  const bottomHalf = mid > DAY_MINUTES / 4 && mid < (DAY_MINUTES * 3) / 4;

  const classes = [
    'seg',
    s.task.completed && 'is-done',
    past && 'is-past',
    s.point && 'is-point',
    hovered && 'is-hovered',
  ].filter(Boolean);

  return (
    <g
      className={classes.join(' ')}
      onPointerEnter={() => onHover(s.task.id)}
      onPointerLeave={() => onHover(null)}
      onClick={() => onSelect(s.task)}
    >
      <path className="seg-arc" d={d} stroke={color} strokeWidth={width} />
      {showLabel && (
        <>
          <path id={id} d={arcPath(start, end, r, bottomHalf)} fill="none" stroke="none" />
          <text className="seg-label" fontSize={fontSize}>
            <textPath href={`#${id}`} startOffset="50%">
              {s.task.title}
            </textPath>
          </text>
        </>
      )}
    </g>
  );
}

function DragPreview({ drag, r, width }: { drag: Drag; r: number; width: number }) {
  const [a, b] = rangeOf(drag);
  return (
    <path className="drag-preview" d={arcPath(a, b, r)} strokeWidth={width} pointerEvents="none" />
  );
}

function NowDot({ minutes, r }: { minutes: number; r: number }) {
  const p = polar(r, minutesToAngle(minutes));
  return (
    <g className="now-dot" pointerEvents="none">
      <circle className="halo" cx={p.x} cy={p.y} r={11} />
      <circle className="core" cx={p.x} cy={p.y} r={5.5} />
    </g>
  );
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;
}
