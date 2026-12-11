import { useTasks } from '@todo/api-client';
import { useEffect, useState } from 'react';

function startOfTodayIso() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** 오늘 0시(로컬)의 ISO 문자열. 자정이 지나면 갱신된다. */
export function useTodayStart(): string {
  const [today, setToday] = useState(startOfTodayIso);

  useEffect(() => {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const timer = setTimeout(() => setToday(startOfTodayIso()), tomorrow.getTime() - Date.now() + 1000);
    return () => clearTimeout(timer);
  }, [today]);

  return today;
}

/**
 * 할 일 목록·사이드바·오늘 화면이 쓰는 할일: 미완료 + 오늘 완료한 것.
 * 어제 이전에 완료한 할일은 보관함(완료 탭)으로 넘어간다.
 */
export function useActiveTasks() {
  const today = useTodayStart();
  return useTasks({ kind: 'TODO', completedAfter: today });
}
