import { useUpcomingReminders } from '@todo/api-client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '../lib/notify';
import { reminderLabel } from '../lib/task-labels';

const WINDOW_MS = 6 * 60 * 60 * 1000; // 앞으로 6시간 치를 예약
const REFRESH_MS = 5 * 60 * 1000; // 5분마다 범위를 다시 잡는다
const GRACE_MS = 60 * 1000; // 앱을 막 켰을 때 1분 이내에 지나간 알림은 띄운다

/**
 * 곧 울릴 알림을 불러와 setTimeout으로 예약한다. 화면에는 아무것도 그리지 않는다.
 * 할일이 바뀌면(로컬 수정·실시간 동기화) 목록이 무효화되어 다시 예약된다.
 */
export function ReminderScheduler() {
  const [anchor, setAnchor] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setAnchor(Date.now()), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const from = useMemo(() => new Date(anchor - GRACE_MS).toISOString(), [anchor]);
  const to = useMemo(() => new Date(anchor + WINDOW_MS).toISOString(), [anchor]);
  const reminders = useUpcomingReminders(from, to);
  const fired = useRef(new Set<string>());

  useEffect(() => {
    const timers = (reminders.data ?? []).map((r) => {
      // 같은 알림이라도 시각이 바뀌면 다시 울려야 하므로 id+시각으로 구분
      const key = `${r.id}@${r.remindAt}`;
      const delay = new Date(r.remindAt).getTime() - Date.now();
      if (fired.current.has(key) || delay < -GRACE_MS) return undefined;
      return setTimeout(
        () => {
          fired.current.add(key);
          notify(r.title, reminderLabel(r.offsetMinutes));
        },
        Math.max(0, delay),
      );
    });
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [reminders.data]);

  return null;
}
