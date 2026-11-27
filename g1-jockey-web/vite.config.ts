/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    // The lazily loaded 3D chunk is dominated by three.js (~700 KB minified).
    chunkSizeWarningLimit: 800,
  },
  test: {
    include: ['src/tests/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
  },
});
