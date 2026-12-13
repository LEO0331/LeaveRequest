import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import compression from 'vite-plugin-compression';

export default defineConfig({
  plugins: [
    react(),
    compression({
      algorithm: 'gzip',
      ext: '.gz',
      threshold: 10240
    }),
    compression({
      algorithm: 'brotliCompress',
      ext: '.br',
      threshold: 10240
    })
  ],
  base: '/LeaveRequest/',
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.spec.ts', 'src/**/*.spec.tsx'],
    exclude: ['tests/e2e/**'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/app-layer.ts', 'src/lib/constants.ts', 'src/lib/csv.ts', 'src/lib/date.ts', 'src/lib/validation.ts', 'src/domain/commands.ts', 'src/lib/storage.ts'],
      reportsDirectory: 'coverage-ci',
      reporter: ['text', 'json-summary', 'html'],
      thresholds: { lines: 80, statements: 80, branches: 75, functions: 85 }
    }
  }
});
