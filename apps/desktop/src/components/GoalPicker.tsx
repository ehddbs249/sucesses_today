import { useAllMilestones, useCategories, useGoals } from '@todo/api-client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

const PANEL_WIDTH = 280;
const PANEL_MAX_HEIGHT = 340;

/** 버튼 아래(자리가 없으면 위)에 띄운다. 스크롤 영역 안의 카드에서도 잘리지 않게 body에 그린다. */
function panelPosition(button: HTMLElement): CSSProperties {
  const r = button.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left, window.innerWidth - PANEL_WIDTH - 8));
  return r.bottom + PANEL_MAX_HEIGHT + 8 > window.innerHeight && r.top > PANEL_MAX_HEIGHT
    ? { left, bottom: window.innerHeight - r.top + 4 }
    : { left, top: r.bottom + 4 };
}

export interface GoalLink {
  goalId: string | null;
  milestoneId: string | null;
}

/** 목표·세부목표 이름과 색. 목표 화면 밖(할 일 보드, 회고)에서 카드에 붙일 때 쓴다. */
export function useGoalLookup() {
  const goals = useGoals();
  const milestones = useAllMilestones();
  const categories = useCategories();
  return {
    goals: goals.data ?? [],
    milestones: milestones.data ?? [],
    goalTitle: (id: string | null) => goals.data?.find((g) => g.id === id)?.title ?? null,
    milestoneTitle: (id: string | null) => milestones.data?.find((m) => m.id === id)?.title ?? null,
    goalColor: (id: string | null) => {
      const categoryId = goals.data?.find((g) => g.id === id)?.categoryIds[0];
      return categories.data?.find((c) => c.id === categoryId)?.color ?? 'var(--accent)';
    },
  };
}

/**
 * "이 할 일은 어느 목표의 어느 세부목표인가"를 고르는 작은 팝오버.
 * 처음엔 목표 없이 적어두고 나중에 정해도 된다.
 */
export function GoalPicker({
  value,
  onChange,
  compact = false,
}: {
  value: GoalLink;
  onChange: (link: GoalLink) => void;
  compact?: boolean;
}) {
  const lookup = useGoalLookup();
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const open = position !== null;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggle = () =>
    setPosition(open || !buttonRef.current ? null : panelPosition(buttonRef.current));

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      [buttonRef.current, panelRef.current].some((el) => el?.contains(target as Node));
    const onMouseDown = (e: MouseEvent) => !inside(e.target) && setPosition(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPosition(null);
    // 뒤쪽이 스크롤되면 버튼과 떨어지므로 닫는다. (패널 안 스크롤은 제외)
    const onScroll = (e: Event) =>
      !panelRef.current?.contains(e.target as Node) && setPosition(null);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  const goalTitle = lookup.goalTitle(value.goalId);
  const milestoneTitle = lookup.milestoneTitle(value.milestoneId);
  const pick = (link: GoalLink) => {
    onChange(link);
    setPosition(null);
  };
  const active = lookup.goals.filter((g) => g.status === 'ACTIVE');

  return (
    <div className={`goal-picker ${compact ? 'compact' : ''}`}>
      <button
        ref={buttonRef}
        type="button"
        className={`link-chip ${goalTitle ? 'set' : 'unset'}`}
        style={
          goalTitle ? { ['--chip-color' as string]: lookup.goalColor(value.goalId) } : undefined
        }
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
        onPointerDown={(e) => e.stopPropagation()} // 카드 드래그가 시작되지 않게
      >
        🎯{' '}
        {goalTitle
          ? milestoneTitle
            ? `${goalTitle} · ${milestoneTitle}`
            : goalTitle
          : '목표 정하기'}
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="goal-picker-panel card"
            style={position}
            role="listbox"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="picker-option none"
              onClick={() => pick({ goalId: null, milestoneId: null })}
            >
              목표 없음
            </button>
            {active.length === 0 && <p className="muted small">진행 중인 목표가 없어요.</p>}
            {active.map((g) => {
              const ms = lookup.milestones.filter((m) => m.goalId === g.id && !m.completed);
              return (
                <div key={g.id} className="picker-goal">
                  <button
                    type="button"
                    role="option"
                    aria-selected={value.goalId === g.id && !value.milestoneId}
                    className="picker-option goal"
                    onClick={() => pick({ goalId: g.id, milestoneId: null })}
                  >
                    <span className="dot" style={{ background: lookup.goalColor(g.id) }} />
                    {g.title}
                  </button>
                  {ms.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      aria-selected={value.milestoneId === m.id}
                      className="picker-option milestone"
                      onClick={() => pick({ goalId: g.id, milestoneId: m.id })}
                    >
                      └ {m.title}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
