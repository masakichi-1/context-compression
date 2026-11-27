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
    // Simulation tests run whole 18-horse races; under CI load the 5 s default is too tight.
    testTimeout: 30_000,
    reporters: ['default'],
  },
});
