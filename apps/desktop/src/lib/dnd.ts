import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Active,
  type Over,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

/**
 * 조금 움직여야 드래그가 시작된다. 그래서 카드 안의 체크박스·버튼 클릭은 그대로 동작한다.
 * 키보드로도 옮길 수 있다 (Space로 집고, 화살표로 옮기고, Space·Enter로 놓기).
 */
export function useDndSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Enter는 카드 열기에 쓰므로 드래그 시작은 Space만
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );
}

/** 드래그 대상·놓을 곳에 실어 보내는 데이터 */
export function dragData<T>(item: Active | Over | null | undefined): T | undefined {
  return item?.data.current as T | undefined;
}
