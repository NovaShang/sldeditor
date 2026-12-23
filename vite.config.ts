/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Defaults follow the clock's region; the tests run on one clock everywhere.
  test: { env: { TZ: 'Europe/Berlin' } },
  server: {
    port: 5173,
    open: true,
  },
});
