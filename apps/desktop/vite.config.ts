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
  // Tauri(src-tauri/tauri.conf.json의 devUrl)와 맞춘 포트. Rust 빌드 결과물은 감시하지 않는다.
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_'],
});
