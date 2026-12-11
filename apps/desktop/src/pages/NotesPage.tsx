import { useCategories, useGoals, useNotes } from '@todo/api-client';
import type { NoteDto } from '@todo/shared';
import { useDeferredValue, useState } from 'react';
import { NoteCard, NoteComposer } from '../components/Notes';

const dayTitle = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });

/** 모든 목표의 기록을 한곳에서: 검색, 카테고리·목표별로 거르기 */
export function NotesPage() {
  const categories = useCategories();
  const goals = useGoals();
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [goalId, setGoalId] = useState('');
  const q = useDeferredValue(query.trim());

  const notes = useNotes({
    q: q || undefined,
    categoryId: categoryId || undefined,
    goalId: goalId || undefined,
  });
  const items = notes.data?.pages.flatMap((p) => p.items) ?? [];
  const pinned = items.filter((n) => n.pinned);
  const groups = groupByDay(items.filter((n) => !n.pinned));
  const filtered = Boolean(q || categoryId || goalId);

  // 카테고리를 바꾸면 그 카테고리에 없는 목표 선택은 풀어준다.
  const goalOptions = (goals.data ?? []).filter((g) => !categoryId || g.categoryIds.includes(categoryId));

  return (
    <div className="notes-page">
      <header className="notes-header">
        <div>
          <h1 className="page-title">기록</h1>
          <p className="muted small">목표·세부목표에 남긴 메모와 회고를 한곳에서 봐요.</p>
        </div>
        <input
          className="search"
          type="search"
          placeholder="제목·내용 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>

      <div className="notes-filters">
        <div className="chips">
          <button className={`chip ${categoryId === '' ? 'active' : ''}`} onClick={() => setCategoryId('')}>
            전체
          </button>
          {categories.data?.map((c) => (
            <button
              key={c.id}
              className={`chip category-chip ${categoryId === c.id ? 'active' : ''}`}
              onClick={() => {
                setCategoryId(categoryId === c.id ? '' : c.id);
                setGoalId('');
              }}
            >
              <span className="dot" style={{ background: c.color }} />
              {c.name}
            </button>
          ))}
        </div>
        <select value={goalId} onChange={(e) => setGoalId(e.target.value)} aria-label="목표로 거르기">
          <option value="">모든 목표</option>
          {goalOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {g.status === 'ACHIEVED' ? '🏆 ' : ''}
              {g.title}
            </option>
          ))}
        </select>
      </div>

      <NoteComposer key={goalId} goalId={goalId || undefined} />

      {notes.isPending && <p className="muted">불러오는 중…</p>}
      {notes.isSuccess && items.length === 0 && (
        <p className="empty">
          {filtered ? '조건에 맞는 기록이 없어요.' : '아직 기록이 없어요. 위에서 첫 기록을 남겨보세요.'}
        </p>
      )}

      {pinned.length > 0 && (
        <section className="note-group">
          <h2 className="note-group-title">📌 고정</h2>
          <div className="note-list">
            {pinned.map((n) => (
              <NoteCard key={n.id} note={n} showGoal />
            ))}
          </div>
        </section>
      )}

      {groups.map(([day, list]) => (
        <section key={day} className="note-group">
          <h2 className="note-group-title">{dayTitle.format(new Date(day))}</h2>
          <div className="note-list">
            {list.map((n) => (
              <NoteCard key={n.id} note={n} showGoal />
            ))}
          </div>
        </section>
      ))}

      {notes.hasNextPage && (
        <button className="more" onClick={() => notes.fetchNextPage()} disabled={notes.isFetchingNextPage}>
          {notes.isFetchingNextPage ? '불러오는 중…' : '더 보기'}
        </button>
      )}
    </div>
  );
}

/** 쓴 날(로컬)별로 묶는다. 입력은 이미 최신 순이다. */
function groupByDay(notes: NoteDto[]): [string, NoteDto[]][] {
  const groups = new Map<string, NoteDto[]>();
  for (const n of notes) {
    const d = new Date(n.createdAt);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString();
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  return [...groups];
}
