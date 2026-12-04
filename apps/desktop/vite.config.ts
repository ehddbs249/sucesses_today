import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // shared는 Node(API)용으로 CommonJS 빌드되므로, 브라우저에서는 TS 소스를 직접 쓴다.
      '@todo/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  // Tauri 기본 설정과 맞춘 포트. 나중에 src-tauri가 이 dev 서버를 띄운다.
  server: { port: 1420, strictPort: true },
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_'],
});
