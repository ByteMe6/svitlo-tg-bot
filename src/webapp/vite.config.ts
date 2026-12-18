import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Збірка мінізастосунка «Розклад» (ТЗ §11.1): базовий шлях /webapp/,
// бо express отдає статику з /webapp/ (src/server.ts).
export default defineConfig({
  plugins: [react()],
  base: '/webapp/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    // Розробка: проксуємо API на локальний бот.
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
});
