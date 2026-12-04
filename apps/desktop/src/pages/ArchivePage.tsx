import { useArchive, useDeleteTask, useUpdateTask } from '@todo/api-client';
import type { TaskDto } from '@todo/shared';
import { useDeferredValue, useState } from 'react';
import { formatDate } from '../lib/dates';
import { useTodayStart } from '../lib/today';

/** 어제 이전에 완료한 할일 보관함. 최근 완료 순, 검색과 더 보기 지원 */
export function ArchivePage() {
  const today = useTodayStart();
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim());
  const archive = useArchive({ before: today, q: q || undefined });

  const items = archive.data?.pages.flatMap((p) => p.items) ?? [];
  const groups = groupByDay(items);

  return (
    <div className="list-page">
      <div className="archive-header">
        <h2 className="page-title">지난 완료</h2>
        <input
          className="search"
          type="search"
          placeholder="제목·메모 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <p className="muted small">오늘 완료한 할일은 목록 탭에 있고, 하루가 지나면 이곳으로 옮겨집니다.</p>

      {archive.isPending && <p className="muted">불러오는 중…</p>}
      {archive.isError && <p className="error">보관함을 불러오지 못했습니다.</p>}
      {archive.isSuccess && items.length === 0 && (
        <p className="empty">{q ? '검색 결과가 없습니다.' : '지난 완료 항목이 없습니다.'}</p>
      )}

      {groups.map(([day, tasks]) => (
        <section key={day}>
          <h3 className="section-title">{formatDate(day)}</h3>
          <ul className="task-list">
            {tasks.map((t) => (
              <ArchiveRow key={t.id} task={t} />
            ))}
          </ul>
        </section>
      ))}

      {archive.hasNextPage && (
        <button
          className="more"
          onClick={() => archive.fetchNextPage()}
          disabled={archive.isFetchingNextPage}
        >
          {archive.isFetchingNextPage ? '불러오는 중…' : '더 보기'}
        </button>
      )}
    </div>
  );
}

function ArchiveRow({ task }: { task: TaskDto }) {
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const [confirm, setConfirm] = useState(false);

  return (
    <li className="task-row is-done">
      <span className="task-main static">
        <span className="task-title">{task.title}</span>
        {task.memo && <span className="task-meta">{task.memo}</span>}
      </span>
      <button
        className="ghost"
        disabled={update.isPending}
        onClick={() => update.mutate({ id: task.id, input: { completed: false } })}
      >
        되돌리기
      </button>
      <button
        className="ghost danger"
        disabled={remove.isPending}
        onClick={() => (confirm ? remove.mutate(task.id) : setConfirm(true))}
        onBlur={() => setConfirm(false)}
      >
        {confirm ? '정말 삭제' : '삭제'}
      </button>
    </li>
  );
}

/** 완료한 날(로컬 기준)별로 묶는다. 입력은 이미 최근 완료 순이다. */
function groupByDay(tasks: TaskDto[]): [string, TaskDto[]][] {
  const groups = new Map<string, TaskDto[]>();
  for (const t of tasks) {
    const d = new Date(t.completedAt!);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString();
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups];
}
