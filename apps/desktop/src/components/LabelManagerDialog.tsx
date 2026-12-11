import {
  ApiError,
  useCategories,
  useCreateCategory,
  useCreateTag,
  useDeleteCategory,
  useDeleteTag,
  useReorderCategories,
  useTags,
  useUpdateCategory,
  useUpdateTag,
} from '@todo/api-client';
import { categoryColors, type CategoryDto, type TagDto } from '@todo/shared';
import { useState, type FormEvent } from 'react';
import { ColorPicker } from './ColorPicker';
import { Modal } from './Modal';

function labelError(error: unknown) {
  if (error instanceof ApiError && error.status === 409) return '같은 이름이 이미 있습니다.';
  if (error instanceof ApiError && error.status === 400) return '이름은 1~30자로 입력해주세요.';
  return error ? '저장하지 못했습니다.' : null;
}

export function LabelManagerDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} className="label-manager">
      <div className="modal-body">
        <h2>카테고리·태그 관리</h2>
        <CategorySection />
        <TagSection />
        <div className="dialog-actions">
          <span className="grow" />
          <button className="primary" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CategorySection() {
  const categories = useCategories();
  const create = useCreateCategory();
  const reorder = useReorderCategories();
  const ids = categories.data?.map((c) => c.id) ?? [];
  const move = (index: number, delta: number) => {
    const next = [...ids];
    const [moved] = next.splice(index, 1);
    next.splice(index + delta, 0, moved!);
    reorder.mutate(next);
  };
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(categoryColors[1]);

  function add(e: FormEvent) {
    e.preventDefault();
    create.mutate({ name, color }, { onSuccess: () => setName('') });
  }

  return (
    <section className="label-section">
      <h3 className="section-title">
        카테고리 <span className="muted small">▲▼로 순서 변경 · 목표·할 일 화면에 이 순서로 보여요</span>
      </h3>
      <ul className="label-list">
        {categories.data?.map((c, i) => (
          <CategoryRow
            key={c.id}
            category={c}
            onUp={i > 0 ? () => move(i, -1) : undefined}
            onDown={i < ids.length - 1 ? () => move(i, 1) : undefined}
          />
        ))}
      </ul>
      <form className="label-row" onSubmit={add}>
        <ColorPicker value={color} onChange={setColor} />
        <input
          className="grow"
          placeholder="새 카테고리 (예: 업무, 개인)"
          maxLength={30}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!name.trim() || create.isPending}>
          추가
        </button>
      </form>
      {create.isError && <p className="error small">{labelError(create.error)}</p>}
    </section>
  );
}

function CategoryRow({
  category,
  onUp,
  onDown,
}: {
  category: CategoryDto;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [name, setName] = useState(category.name);
  const [confirm, setConfirm] = useState(false);

  function saveName() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === category.name) return setName(category.name);
    update.mutate(
      { id: category.id, input: { name: trimmed } },
      { onError: () => setName(category.name) },
    );
  }

  return (
    <li>
      <div className="label-row">
        <div className="reorder">
          <button type="button" className="ghost" aria-label="위로" disabled={!onUp} onClick={onUp}>
            ▲
          </button>
          <button type="button" className="ghost" aria-label="아래로" disabled={!onDown} onClick={onDown}>
            ▼
          </button>
        </div>
        <ColorPicker
          value={category.color}
          onChange={(color) => update.mutate({ id: category.id, input: { color } })}
        />
        <input
          className="grow"
          maxLength={30}
          value={name}
          aria-label="카테고리 이름"
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button
          className="danger"
          disabled={remove.isPending}
          onClick={() => (confirm ? remove.mutate(category.id) : setConfirm(true))}
          onBlur={() => setConfirm(false)}
        >
          {confirm ? '정말 삭제' : '삭제'}
        </button>
      </div>
      {update.isError && <p className="error small">{labelError(update.error)}</p>}
    </li>
  );
}

function TagSection() {
  const tags = useTags();
  const create = useCreateTag();
  const [name, setName] = useState('');

  function add(e: FormEvent) {
    e.preventDefault();
    create.mutate({ name: name.replace(/^#/, '') }, { onSuccess: () => setName('') });
  }

  return (
    <section className="label-section">
      <h3 className="section-title">태그</h3>
      <ul className="label-list">
        {tags.data?.map((t) => <TagRow key={t.id} tag={t} />)}
      </ul>
      <form className="label-row" onSubmit={add}>
        <span className="hash">#</span>
        <input
          className="grow"
          placeholder="새 태그 (예: 급함, 루틴)"
          maxLength={30}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!name.replace(/^#/, '').trim() || create.isPending}>
          추가
        </button>
      </form>
      {create.isError && <p className="error small">{labelError(create.error)}</p>}
    </section>
  );
}

function TagRow({ tag }: { tag: TagDto }) {
  const update = useUpdateTag();
  const remove = useDeleteTag();
  const [name, setName] = useState(tag.name);
  const [confirm, setConfirm] = useState(false);

  function saveName() {
    const trimmed = name.replace(/^#/, '').trim();
    if (!trimmed || trimmed === tag.name) return setName(tag.name);
    update.mutate({ id: tag.id, input: { name: trimmed } }, { onError: () => setName(tag.name) });
  }

  return (
    <li>
      <div className="label-row">
        <span className="hash">#</span>
        <input
          className="grow"
          maxLength={30}
          value={name}
          aria-label="태그 이름"
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button
          className="danger"
          disabled={remove.isPending}
          onClick={() => (confirm ? remove.mutate(tag.id) : setConfirm(true))}
          onBlur={() => setConfirm(false)}
        >
          {confirm ? '정말 삭제' : '삭제'}
        </button>
      </div>
      {update.isError && <p className="error small">{labelError(update.error)}</p>}
    </li>
  );
}
