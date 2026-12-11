import {
  useCreateNote,
  useDeleteNote,
  useGoals,
  useMilestones,
  useUpdateNote,
} from '@todo/api-client';
import type { NoteDto } from '@todo/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';

const dateTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'short',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/**
 * 기록 쓰기. 목표가 정해져 있으면(goalId) 목표 선택을 숨기고 세부목표만 고른다.
 * 처음에는 한 줄로 접혀 있다가 누르면 펼쳐진다.
 */
export function NoteComposer({
  goalId: fixedGoalId,
  milestoneId: defaultMilestoneId = '',
}: {
  goalId?: string;
  milestoneId?: string;
}) {
  const create = useCreateNote();
  const goals = useGoals(fixedGoalId ? undefined : 'ACTIVE');
  const [open, setOpen] = useState(false);
  const [goalId, setGoalId] = useState(fixedGoalId ?? '');
  const [milestoneId, setMilestoneId] = useState(defaultMilestoneId);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [pinned, setPinned] = useState(false);
  const milestones = useMilestones(goalId, Boolean(goalId));

  // 세부목표 카드에서 "기록"을 누르면 그 세부목표가 미리 선택된다.
  const [lastDefault, setLastDefault] = useState(defaultMilestoneId);
  if (defaultMilestoneId !== lastDefault) {
    setLastDefault(defaultMilestoneId);
    setMilestoneId(defaultMilestoneId);
    if (defaultMilestoneId) setOpen(true);
  }

  function reset() {
    setTitle('');
    setContent('');
    setPinned(false);
    setOpen(false);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!goalId || !content.trim()) return;
    create.mutate(
      { goalId, milestoneId: milestoneId || null, title: title.trim() || null, content, pinned },
      { onSuccess: reset },
    );
  }

  if (!open) {
    return (
      <button className="note-composer collapsed" onClick={() => setOpen(true)}>
        ✏️ 기록 남기기 — 오늘 한 것, 배운 것, 느낀 점…
      </button>
    );
  }

  return (
    <form className="note-composer card" onSubmit={submit}>
      <div className="note-composer-row">
        {!fixedGoalId && (
          <select
            required
            value={goalId}
            onChange={(e) => {
              setGoalId(e.target.value);
              setMilestoneId('');
            }}
            aria-label="목표"
          >
            <option value="">목표 선택</option>
            {goals.data?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        )}
        {goalId && (milestones.data?.length ?? 0) > 0 && (
          <select value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)} aria-label="세부목표">
            <option value="">목표 전체에 대한 기록</option>
            {milestones.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        )}
      </div>
      <input
        className="note-title-input"
        placeholder="제목 (선택)"
        maxLength={100}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <textarea
        autoFocus
        required
        rows={4}
        maxLength={20000}
        placeholder="내용을 적어주세요"
        value={content}
        onChange={(e) => setContent(e.target.value)}
      />
      <div className="note-composer-actions">
        <label className="inline small">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
          📌 위에 고정
        </label>
        <span className="grow" />
        <button type="button" className="ghost" onClick={reset}>
          취소
        </button>
        <button type="submit" className="primary" disabled={!goalId || !content.trim() || create.isPending}>
          저장
        </button>
      </div>
    </form>
  );
}

const LONG_NOTE = 280;

/** 기록 한 장. showGoal이면 어느 목표의 기록인지 표시한다 (기록 모아보기용). */
export function NoteCard({ note, showGoal = false }: { note: NoteDto; showGoal?: boolean }) {
  const update = useUpdateNote();
  const remove = useDeleteNote();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [title, setTitle] = useState(note.title ?? '');
  const [content, setContent] = useState(note.content);

  function save(e: FormEvent) {
    e.preventDefault();
    update.mutate(
      { id: note.id, input: { title: title.trim() || null, content } },
      { onSuccess: () => setEditing(false) },
    );
  }

  const long = note.content.length > LONG_NOTE;
  const body = long && !expanded ? `${note.content.slice(0, LONG_NOTE)}…` : note.content;

  return (
    <article className={`note-card card ${note.pinned ? 'is-pinned' : ''}`}>
      <header className="note-head">
        <div className="note-meta">
          {showGoal && (
            <Link to={`/goals/${note.goalId}`} className="note-goal">
              🎯 {note.goalTitle}
            </Link>
          )}
          {note.milestoneTitle && <span className="note-milestone">{note.milestoneTitle}</span>}
          <time className="muted" dateTime={note.createdAt}>
            {dateTime.format(new Date(note.createdAt))}
          </time>
        </div>
        <div className="note-actions">
          <button
            className={`ghost small-btn ${note.pinned ? 'pinned' : ''}`}
            aria-pressed={note.pinned}
            title={note.pinned ? '고정 해제' : '위에 고정'}
            onClick={() => update.mutate({ id: note.id, input: { pinned: !note.pinned } })}
          >
            📌
          </button>
          {!editing && (
            <button className="ghost small-btn" onClick={() => setEditing(true)}>
              수정
            </button>
          )}
          <button
            className="ghost small-btn danger"
            onBlur={() => setConfirm(false)}
            onClick={() => (confirm ? remove.mutate(note.id) : setConfirm(true))}
          >
            {confirm ? '정말 삭제' : '삭제'}
          </button>
        </div>
      </header>

      {editing ? (
        <form className="note-edit" onSubmit={save}>
          <input placeholder="제목 (선택)" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea required rows={5} maxLength={20000} value={content} onChange={(e) => setContent(e.target.value)} />
          <div className="note-composer-actions">
            <span className="grow" />
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
              취소
            </button>
            <button type="submit" className="primary" disabled={!content.trim() || update.isPending}>
              저장
            </button>
          </div>
        </form>
      ) : (
        <>
          {note.title && <h3 className="note-title">{note.title}</h3>}
          <p className="note-content">{body}</p>
          {long && (
            <button className="ghost small-btn" onClick={() => setExpanded((v) => !v)}>
              {expanded ? '접기' : '더 보기'}
            </button>
          )}
        </>
      )}
    </article>
  );
}
