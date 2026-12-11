import { useCategories, useCreateGoal, useUpdateGoal } from '@todo/api-client';
import { metricError, type GoalDto } from '@todo/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { fromDateInput, toDateInput } from '../lib/dates';
import { Modal } from './Modal';

export type GoalDialogState =
  | { mode: 'create'; categoryId?: string | null }
  | { mode: 'edit'; goal: GoalDto };

/** 목표 만들기·고치기. 수치 목표(예: 80 → 60kg)는 선택 */
export function GoalDialog({ state, onClose }: { state: GoalDialogState; onClose: () => void }) {
  const categories = useCategories();
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const navigate = useNavigate();
  const goal = state.mode === 'edit' ? state.goal : null;

  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  // 고른 순서대로 저장하며, 첫 번째가 대표 색이 된다.
  const [categoryIds, setCategoryIds] = useState<string[]>(
    goal?.categoryIds ?? (state.mode === 'create' && state.categoryId ? [state.categoryId] : []),
  );
  const toggleCategory = (id: string) =>
    setCategoryIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const [targetDate, setTargetDate] = useState(
    goal?.targetDate ? toDateInput(new Date(goal.targetDate)) : '',
  );
  const [measured, setMeasured] = useState(goal?.startValue !== null && goal?.startValue !== undefined);
  const [unit, setUnit] = useState(goal?.unit ?? '');
  const [start, setStart] = useState(goal?.startValue?.toString() ?? '');
  const [target, setTarget] = useState(goal?.targetValue?.toString() ?? '');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const startValue = measured ? Number(start) : null;
    const targetValue = measured ? Number(target) : null;
    if (measured && (start === '' || target === '' || Number.isNaN(startValue) || Number.isNaN(targetValue))) {
      return setError('시작값과 목표값을 숫자로 입력해주세요.');
    }
    if (metricError(startValue, targetValue)) return setError('시작값과 목표값이 같을 수 없어요.');

    const input = {
      title,
      description: description.trim() || null,
      categoryIds,
      // 목표일은 그날 하루가 끝날 때까지로 본다.
      targetDate: targetDate ? fromDateInput(targetDate) : null,
      unit: measured ? unit.trim() || null : null,
      startValue,
      targetValue,
    };
    const onError = () => setError('저장하지 못했습니다.');
    if (goal) {
      update.mutate({ id: goal.id, input }, { onSuccess: onClose, onError });
    } else {
      create.mutate(input, {
        onSuccess: (created) => {
          onClose();
          navigate(`/goals/${created.id}`);
        },
        onError,
      });
    }
  }

  return (
    <Modal onClose={onClose} className="goal-dialog">
      <form className="modal-body" onSubmit={submit}>
        <h2>{goal ? '목표 편집' : '새 목표'}</h2>

        <div className="field">
          <span className="label">
            카테고리 <small className="muted">여러 개 선택 가능 · 처음 고른 것이 대표 색</small>
          </span>
          <div className="chips">
            {categories.data?.map((c) => {
              const order = categoryIds.indexOf(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`chip category-chip ${order >= 0 ? 'active' : ''}`}
                  style={order >= 0 ? { borderColor: c.color, color: c.color } : undefined}
                  aria-pressed={order >= 0}
                  onClick={() => toggleCategory(c.id)}
                >
                  <span className="dot" style={{ background: c.color }} />
                  {c.name}
                  {order >= 0 && categoryIds.length > 1 && <span className="order">{order + 1}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <label className="field">
          <span>목표</span>
          <input
            autoFocus
            required
            maxLength={100}
            placeholder="예: 내년까지 20kg 감량"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <label className="field">
          <span>목표일 (선택)</span>
          <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
        </label>

        <label className="inline">
          <input type="checkbox" checked={measured} onChange={(e) => setMeasured(e.target.checked)} />
          숫자로 진행 상황 기록하기 (체중, 공부 시간, 저축액 등)
        </label>
        {measured && (
          <div className="metric-fields">
            <label className="field">
              <span>시작</span>
              <input type="number" step="any" value={start} onChange={(e) => setStart(e.target.value)} placeholder="80" />
            </label>
            <span className="muted arrow">→</span>
            <label className="field">
              <span>목표</span>
              <input type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="60" />
            </label>
            <label className="field unit">
              <span>단위</span>
              <input maxLength={10} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg" />
            </label>
          </div>
        )}

        <label className="field">
          <span>메모 (선택)</span>
          <textarea
            rows={2}
            maxLength={2000}
            placeholder="왜 이 목표를 세웠는지 적어두면 동기부여가 돼요"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        {error && <p className="error">{error}</p>}

        <div className="dialog-actions">
          <span className="grow" />
          <button type="button" className="ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="primary" disabled={create.isPending || update.isPending}>
            {goal ? '저장' : '만들기'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
