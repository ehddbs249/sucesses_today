import { QueryClient } from '@tanstack/react-query';
import { ApiError, createApiClient, type Tokens } from '@todo/api-client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AuthState {
  tokens: Tokens | null;
  setTokens: (tokens: Tokens | null) => void;
}

// TODO(tauri): 데스크톱 앱으로 감쌀 때 OS 키체인 기반 저장소로 교체
export const useAuth = create<AuthState>()(
  persist((set) => ({ tokens: null, setTokens: (tokens) => set({ tokens }) }), {
    name: 'todo-auth',
  }),
);

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export const api = createApiClient({
  baseUrl: API_URL,
  tokens: {
    get: () => useAuth.getState().tokens,
    set: (tokens) => useAuth.getState().setTokens(tokens),
  },
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 4xx는 재시도해도 결과가 같다.
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    },
  },
});
