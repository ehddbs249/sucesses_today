import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { goalKeys } from './goal-hooks';
import { queryKeys } from './hooks';
import { journalKeys } from './journal-hooks';

export interface RealtimeOptions {
  url: string;
  queryClient: QueryClient;
  getAccessToken: () => string | undefined;
  /** 서버가 토큰을 거절해 끊었을 때, 다시 붙기 전에 토큰을 갱신할 기회를 준다. */
  refreshToken: () => Promise<unknown>;
  onAccountDeleted: () => void;
}

const RETRY_MS = 5000;

/**
 * 서버의 변경 알림을 받아 해당 쿼리를 무효화한다. (데이터는 REST로 다시 불러온다)
 * 끊겼다가 다시 연결되면 놓친 변경이 있을 수 있으므로 전부 다시 불러온다.
 */
export function connectRealtime(options: RealtimeOptions): () => void {
  const { queryClient: qc } = options;
  let connectedOnce = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const socket = io(options.url, {
    transports: ['websocket'],
    auth: (cb) => cb({ token: options.getAccessToken() }),
  });

  socket.on('connect', () => {
    if (connectedOnce) void qc.invalidateQueries();
    connectedOnce = true;
  });
  socket.on('tasks.changed', () => qc.invalidateQueries({ queryKey: queryKeys.tasks }));
  socket.on('categories.changed', () => qc.invalidateQueries({ queryKey: queryKeys.categories }));
  socket.on('tags.changed', () => qc.invalidateQueries({ queryKey: queryKeys.tags }));
  socket.on('goals.changed', () => qc.invalidateQueries({ queryKey: goalKeys.all }));
  socket.on('habits.changed', () => qc.invalidateQueries({ queryKey: goalKeys.habits }));
  socket.on('notes.changed', () => qc.invalidateQueries({ queryKey: goalKeys.notes }));
  socket.on('journals.changed', () => qc.invalidateQueries({ queryKey: journalKeys.all }));
  socket.on('account.deleted', options.onAccountDeleted);

  // 서버가 끊은 경우(토큰 만료 등)는 socket.io가 자동 재접속하지 않으므로 직접 붙는다.
  socket.on('disconnect', (reason) => {
    if (reason !== 'io server disconnect') return;
    retry = setTimeout(async () => {
      await options.refreshToken().catch(() => undefined);
      if (options.getAccessToken()) socket.connect();
    }, RETRY_MS);
  });

  return () => {
    clearTimeout(retry);
    socket.removeAllListeners();
    socket.disconnect();
  };
}

/** 로그인 상태(enabled) 동안 실시간 동기화를 유지한다. */
export function useRealtimeSync(enabled: boolean, options: RealtimeOptions) {
  // 콜백이 매 렌더 바뀌어도 재연결하지 않도록 최신 옵션을 ref로 참조한다.
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!enabled) return;
    return connectRealtime({
      url: latest.current.url,
      queryClient: latest.current.queryClient,
      getAccessToken: () => latest.current.getAccessToken(),
      refreshToken: () => latest.current.refreshToken(),
      onAccountDeleted: () => latest.current.onAccountDeleted(),
    });
  }, [enabled]);
}
