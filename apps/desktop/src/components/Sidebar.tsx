import { useCategories, useTags } from '@todo/api-client';
import { useEffect, useState } from 'react';
import { useFilter } from '../filter';
import { useActiveTasks } from '../lib/today';
import { LabelManagerDialog } from './LabelManagerDialog';

export function Sidebar() {
  const categories = useCategories();
  const tags = useTags();
  const tasks = useActiveTasks();
  const { categoryId, tagId, setCategory, setTag } = useFilter();
  const [managing, setManaging] = useState(false);

  // 선택 중이던 카테고리·태그가 삭제되면 필터를 해제한다.
  useEffect(() => {
    if (
      categoryId &&
      categoryId !== 'none' &&
      categories.data &&
      !categories.data.some((c) => c.id === categoryId)
    ) {
      setCategory(null);
    }
  }, [categories.data, categoryId, setCategory]);
  useEffect(() => {
    if (tagId && tags.data && !tags.data.some((t) => t.id === tagId)) setTag(null);
  }, [tags.data, tagId, setTag]);

  const open = (tasks.data ?? []).filter((t) => !t.completed);
  const countFor = (id: string | null) => open.filter((t) => t.categoryId === id).length;

  return (
    <aside className="sidebar">
      <div className="sidebar-section">
        <h3 className="sidebar-title">카테고리</h3>
        <button
          className={`sidebar-item ${categoryId === null ? 'active' : ''}`}
          onClick={() => setCategory(null)}
        >
          <span className="dot all" />
          전체
          <span className="sidebar-count">{open.length}</span>
        </button>
        {categories.data?.map((c) => (
          <button
            key={c.id}
            className={`sidebar-item ${categoryId === c.id ? 'active' : ''}`}
            onClick={() => setCategory(categoryId === c.id ? null : c.id)}
          >
            <span className="dot" style={{ background: c.color }} />
            <span className="sidebar-label">{c.name}</span>
            <span className="sidebar-count">{countFor(c.id)}</span>
          </button>
        ))}
        <button
          className={`sidebar-item ${categoryId === 'none' ? 'active' : ''}`}
          onClick={() => setCategory(categoryId === 'none' ? null : 'none')}
        >
          <span className="dot none" />
          <span className="sidebar-label muted">카테고리 없음</span>
          <span className="sidebar-count">{countFor(null)}</span>
        </button>
      </div>

      <div className="sidebar-section">
        <h3 className="sidebar-title">태그</h3>
        {tags.data?.length === 0 && <p className="muted small">아직 태그가 없습니다.</p>}
        <div className="chips">
          {tags.data?.map((t) => (
            <button
              key={t.id}
              className={`chip ${tagId === t.id ? 'active' : ''}`}
              onClick={() => setTag(tagId === t.id ? null : t.id)}
            >
              #{t.name}
            </button>
          ))}
        </div>
      </div>

      <button className="ghost manage" onClick={() => setManaging(true)}>
        카테고리·태그 관리
      </button>
      {managing && <LabelManagerDialog onClose={() => setManaging(false)} />}
    </aside>
  );
}
