import {
  DndContext,
  DragOverlay,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  useAddJournalEntry,
  useCategories,
  useDayTasks,
  useHabits,
  useJournal,
  useJournalSummaries,
  useRemoveJournalEntry,
  useReorderJournalEntries,
  useUpdateJournal,
  useUpdateJournalEntry,
} from '@todo/api-client';
import { addDaysKey, dateKeySchema, parseDateKey, type JournalEntryDto } from '@todo/shared';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { dragData, useDndSensors } from '../lib/dnd';
import { formatTime } from '../lib/dates';
import { useTodayKey } from '../lib/goals';
import { dayCandidates, dayRange, moveId, type Candidate, type CandidateKind } from '../lib/review';

const MOODS = [
  { value: 1, emoji: '😫', label: '힘들었어요' },
  { value: 2, emoji: '😕', label: '별로였어요' },
  { value: 3, emoji: '😐', label: '그럭저럭' },
  { value: 4, emoji: '🙂', label: '괜찮았어요' },
  { value: 5, emoji: '😄', label: '최고였어요' },
];
const moodEmoji = (mood: number | null) => MOODS.find((m) => m.value === mood)?.emoji ?? null;

const kindMeta: Record<CandidateKind, { icon: string; label: string }> = {
  done: { icon: '✅', label: '한 일' },
  missed: { icon: '⏳', label: '못 끝낸 일' },
  event: { icon: '📅', label: '일정' },
  habit: { icon: '🔁', label: '습관' },
};

const longDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
const RECENT_DAYS = 14;
const DIARY = 'diary';

/** 하루 회고: 그날의 카드를 끌어다 일기에 붙이고, 카드마다 평가·메모를 남긴다. */
export function ReviewPage() {
  const today = useTodayKey();
  const [params, setParams] = useSearchParams();
  const raw = params.get('date');
  const date = raw && dateKeySchema.safeParse(raw).success && raw <= today ? raw : today;
  const go = (d: string) => setParams(d === today ? {} : { date: d }, { replace: true });

  const { from, to } = dayRange(date);
  const tasks = useDayTasks(from, to);
  const habits = useHabits({ from: date, to: date });
  const journal = useJournal(date);
  const add = useAddJournalEntry(date);
  const reorder = useReorderJournalEntries(date);
  const sensors = useDndSensors();
  const [active, setActive] = useState<{ title: string; icon: string } | null>(null);

  const entries = journal.data?.date === date ? journal.data.entries : [];
  const groups = dayCandidates(tasks.data ?? [], habits.data ?? [], date, entries);
  const total = groups.done.length + groups.missed.length + groups.events.length + groups.habits.length;
  const entryIds = entries.map((e) => `entry:${e.id}`);

  function addCandidate(c: Candidate, position?: number) {
    if (c.added) return;
    add.mutate({ taskId: c.taskId, habitId: c.habitId, position });
  }

  // 회고 카드끼리는 가까운 자리로, 왼쪽 카드는 포인터가 회고 영역 안에 있을 때만 놓인다.
  const collision: CollisionDetection = (args) => {
    const fromCandidate = String(args.active.id).startsWith('cand:');
    if (!fromCandidate) {
      return closestCenter({
        ...args,
        droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith('entry:')),
      });
    }
    const hits = pointerWithin(args);
    const entryHit = hits.find((h) => String(h.id).startsWith('entry:'));
    return entryHit ? [entryHit] : hits.filter((h) => h.id === DIARY);
  };

  function onDragStart(e: DragStartEvent) {
    setActive(dragData<{ title: string; icon: string }>(e.active) ?? null);
  }

  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    const { active: a, over } = e;
    if (!over) return;
    const activeId = String(a.id);
    const overIndex = entryIds.indexOf(String(over.id));
    if (activeId.startsWith('cand:')) {
      const candidate = dragData<{ candidate: Candidate }>(a)?.candidate;
      if (candidate) addCandidate(candidate, overIndex >= 0 ? overIndex : undefined);
      return;
    }
    const fromIndex = entryIds.indexOf(activeId);
    if (fromIndex >= 0 && overIndex >= 0 && fromIndex !== overIndex) {
      reorder.mutate(moveId(entries.map((x) => x.id), fromIndex, overIndex));
    }
  }

  return (
    <div className="review-page">
      <header className="review-head">
        <div className="date-nav">
          <button className="ghost" aria-label="전날" onClick={() => go(addDaysKey(date, -1))}>
            ◀
          </button>
          <h1 className="page-title">{longDate.format(parseDateKey(date))}</h1>
          <button className="ghost" aria-label="다음날" disabled={date >= today} onClick={() => go(addDaysKey(date, 1))}>
            ▶
          </button>
          {date !== today && (
            <button className="ghost small-btn" onClick={() => go(today)}>
              오늘
            </button>
          )}
          <input
            type="date"
            value={date}
            max={today}
            aria-label="날짜 고르기"
            onChange={(e) => e.target.value && go(e.target.value)}
          />
        </div>
        <MoodPicker date={date} mood={journal.data?.date === date ? journal.data.mood : null} />
      </header>

      <RecentDays today={today} date={date} onPick={go} />

      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <div className="review-layout">
          <aside className="review-source card" aria-label="그날의 카드">
            <h2 className="section-heading">그날의 카드</h2>
            <p className="muted small">오른쪽 회고로 끌어다 놓거나 ＋를 누르세요.</p>
            {tasks.isSuccess && total === 0 && (
              <p className="empty small">
                이날은 기록된 할 일·일정이 없어요. 오른쪽에 직접 카드를 만들어도 돼요.
              </p>
            )}
            {(['done', 'missed', 'events', 'habits'] as const).map((group) => {
              const list = groups[group];
              if (!list.length) return null;
              const meta = kindMeta[list[0]!.kind];
              return (
                <section key={group} className="source-group">
                  <h3>
                    {meta.icon} {meta.label} <span className="count">{list.length}</span>
                  </h3>
                  {list.map((c) => (
                    <SourceCard key={c.key} candidate={c} onAdd={() => addCandidate(c)} />
                  ))}
                </section>
              );
            })}
          </aside>

          <Diary date={date} entries={entries} entryIds={entryIds} loading={journal.isPending} />
        </div>

        <DragOverlay dropAnimation={null}>
          {active && (
            <div className="source-card is-overlay">
              <span>{active.icon}</span> {active.title}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function MoodPicker({ date, mood }: { date: string; mood: number | null }) {
  const update = useUpdateJournal(date);
  return (
    <div className="mood-picker" role="radiogroup" aria-label="오늘의 기분">
      <span className="muted small">오늘 하루는</span>
      {MOODS.map((m) => (
        <button
          key={m.value}
          role="radio"
          aria-checked={mood === m.value}
          title={m.label}
          aria-label={m.label}
          className={`mood ${mood === m.value ? 'active' : ''}`}
          onClick={() => update.mutate({ mood: mood === m.value ? null : m.value })}
        >
          {m.emoji}
        </button>
      ))}
    </div>
  );
}

/** 최근 2주: 회고를 쓴 날은 기분과 카드 수가 보인다. */
function RecentDays({ today, date, onPick }: { today: string; date: string; onPick: (d: string) => void }) {
  const from = addDaysKey(today, -(RECENT_DAYS - 1));
  const summaries = useJournalSummaries(from, today);
  const byDate = new Map(summaries.data?.map((s) => [s.date, s]));
  const days = Array.from({ length: RECENT_DAYS }, (_, i) => addDaysKey(from, i));
  return (
    <nav className="recent-days" aria-label="최근 회고">
      {days.map((d) => {
        const s = byDate.get(d);
        const day = parseDateKey(d);
        return (
          <button
            key={d}
            className={`recent-day ${d === date ? 'active' : ''} ${s ? 'written' : ''}`}
            onClick={() => onPick(d)}
            aria-current={d === date ? 'date' : undefined}
            title={s ? `카드 ${s.entryCount}장` : '아직 안 씀'}
          >
            <span className="recent-dow">{'일월화수목금토'[day.getDay()]}</span>
            <span className="recent-date">{day.getDate()}</span>
            <span className="recent-mood">{s ? (moodEmoji(s.mood) ?? '📝') : '·'}</span>
          </button>
        );
      })}
    </nav>
  );
}

function SourceCard({ candidate: c, onAdd }: { candidate: Candidate; onAdd: () => void }) {
  const meta = kindMeta[c.kind];
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: `cand:${c.key}`,
    data: { candidate: c, title: c.title, icon: meta.icon },
    disabled: c.added,
  });
  const time = c.kind === 'event' && c.task?.startAt && !c.task.allDay ? formatTime(c.task.startAt) : null;
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`source-card ${c.kind} ${c.added ? 'added' : ''} ${isDragging ? 'is-dragging' : ''}`}
      aria-label={c.title}
    >
      <span className="source-title">
        {time && <span className="muted">{time} </span>}
        {c.title}
      </span>
      {c.added ? (
        <span className="muted small">붙임 ✓</span>
      ) : (
        <button
          className="ghost small-btn add-btn"
          aria-label={`${c.title} 회고에 추가`}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={onAdd}
        >
          ＋
        </button>
      )}
    </div>
  );
}

function Diary({
  date,
  entries,
  entryIds,
  loading,
}: {
  date: string;
  entries: JournalEntryDto[];
  entryIds: string[];
  loading: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: DIARY });
  return (
    <main className="diary">
      <section ref={setNodeRef} className={`diary-drop ${isOver ? 'is-over' : ''}`} aria-label="회고 카드">
        <h2 className="section-heading">
          회고 <span className="count">{entries.length}</span>
        </h2>
        {!loading && entries.length === 0 && (
          <div className="diary-empty">
            <p>왼쪽의 카드를 여기로 끌어오세요.</p>
            <p className="muted small">카드마다 어땠는지 별점을 주고, 느낀 점과 기억할 것을 적을 수 있어요.</p>
          </div>
        )}
        <SortableContext items={entryIds} strategy={verticalListSortingStrategy}>
          {entries.map((e) => (
            <EntryCard key={e.id} date={date} entry={e} />
          ))}
        </SortableContext>
        <FreeCardForm date={date} />
      </section>
      <DaySummary date={date} />
    </main>
  );
}

const sourceIcon = (e: JournalEntryDto) =>
  e.source === 'HABIT' ? '🔁' : e.source === 'FREE' ? '✏️' : e.taskKind === 'EVENT' ? '📅' : e.completed ? '✅' : '⏳';

function EntryCard({ date, entry: e }: { date: string; entry: JournalEntryDto }) {
  const update = useUpdateJournalEntry(date);
  const remove = useRemoveJournalEntry(date);
  const categories = useCategories();
  const color = categories.data?.find((c) => c.id === e.categoryId)?.color;
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: `entry:${e.id}`,
    data: { title: e.title, icon: sourceIcon(e) },
  });

  const save = (input: Partial<Pick<JournalEntryDto, 'note' | 'remember' | 'title'>>) => {
    const changed = Object.entries(input).some(([k, v]) => e[k as keyof typeof input] !== v);
    if (changed) update.mutate({ id: e.id, input });
  };

  return (
    <article
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ...(color ? { ['--card-color' as string]: color } : {}),
      }}
      className={`entry-card card ${isDragging ? 'is-dragging' : ''}`}
      aria-label={`회고 카드: ${e.title}`}
    >
      <header className="entry-head">
        <button className="drag-handle ghost" aria-label="순서 옮기기" {...attributes} {...listeners}>
          ⋮⋮
        </button>
        <span className="entry-icon" aria-hidden="true">
          {sourceIcon(e)}
        </span>
        {e.source === 'FREE' ? (
          <input
            className="entry-title-input"
            defaultValue={e.title}
            maxLength={200}
            aria-label="카드 제목"
            onBlur={(ev) => ev.target.value.trim() && save({ title: ev.target.value.trim() })}
          />
        ) : (
          <h3 className={`entry-title ${e.sourceDeleted ? 'deleted' : ''}`}>{e.title}</h3>
        )}
        {e.goalTitle && e.goalId && (
          <Link className="entry-goal" to={`/goals/${e.goalId}`}>
            🎯 {e.goalTitle}
            {e.milestoneTitle && ` · ${e.milestoneTitle}`}
          </Link>
        )}
        <span className="grow" />
        <Stars value={e.rating} onChange={(rating) => update.mutate({ id: e.id, input: { rating } })} />
        <button className="ghost small-btn" aria-label={`${e.title} 회고에서 빼기`} onClick={() => remove.mutate(e.id)}>
          ✕
        </button>
      </header>
      <div className="entry-body">
        <label className="entry-field">
          <span>어땠나요?</span>
          <textarea
            rows={2}
            maxLength={5000}
            placeholder="잘 된 점, 아쉬운 점, 느낀 점"
            defaultValue={e.note}
            onBlur={(ev) => save({ note: ev.target.value })}
          />
        </label>
        <label className="entry-field remember">
          <span>📌 기억할 것</span>
          <textarea
            rows={2}
            maxLength={5000}
            placeholder="다음에 꼭 기억할 것, 배운 것"
            defaultValue={e.remember}
            onBlur={(ev) => save({ remember: ev.target.value })}
          />
        </label>
      </div>
    </article>
  );
}

function Stars({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <div className="stars" role="radiogroup" aria-label="평가" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}점`}
          className={`star ${n <= shown ? 'on' : ''}`}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(value === n ? null : n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function FreeCardForm({ date }: { date: string }) {
  const add = useAddJournalEntry(date);
  const [title, setTitle] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    add.mutate({ title: title.trim() }, { onSuccess: () => setTitle('') });
  }
  return (
    <form className="free-card" onSubmit={submit}>
      <input
        placeholder="+ 할 일 목록에 없던 것도 카드로 (예: 친구와 저녁, 산책)"
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button type="submit" className="ghost" disabled={!title.trim() || add.isPending}>
        추가
      </button>
    </form>
  );
}

/** 하루 총평. 다른 날로 넘어가면 그날의 내용으로 바뀐다. */
function DaySummary({ date }: { date: string }) {
  const journal = useJournal(date);
  const update = useUpdateJournal(date);
  const ready = journal.data?.date === date;
  return (
    <section className="day-summary card">
      <h2 className="section-heading">하루 총평</h2>
      {ready && (
        <textarea
          key={`${date}:${journal.data!.updatedAt ?? 'new'}`}
          rows={4}
          maxLength={20000}
          placeholder="오늘 하루를 한마디로 정리해보세요. 내일의 나에게 남기는 말도 좋아요."
          defaultValue={journal.data!.content}
          onBlur={(e) => e.target.value !== journal.data!.content && update.mutate({ content: e.target.value })}
        />
      )}
    </section>
  );
}
