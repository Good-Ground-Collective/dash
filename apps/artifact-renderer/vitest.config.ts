import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    passWithNoTests: true,
    exclude: [
      '**/node_modules/**',
      '**/*.e2e.test.ts',
      '**/*.integration.test.ts',
    ],
    testTimeout: 30_000,
  },
});
