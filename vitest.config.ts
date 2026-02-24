import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/core/**', 'src/ai/**'],
      exclude: ['src/ui/**', 'src/adapters/**'],
    },
  },
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core'),
      '@ai': resolve(__dirname, 'src/ai'),
      '@flow': resolve(__dirname, 'src/flow'),
      '@adapters': resolve(__dirname, 'src/adapters'),
      '@ui': resolve(__dirname, 'src/ui'),
    },
  },
});
