import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    alias: {
      '$app/forms': fileURLToPath(
        new URL(
          './src/lib/shell/__tests__/support/app-forms.ts',
          import.meta.url,
        ),
      ),
      '$app/env/public': fileURLToPath(
        new URL(
          './src/lib/shell/__tests__/support/app-env-public.ts',
          import.meta.url,
        ),
      ),
      '$app/navigation': fileURLToPath(
        new URL(
          './src/lib/shell/__tests__/support/app-navigation.ts',
          import.meta.url,
        ),
      ),
    },
  },
  test: {
    include: ['src/**/__tests__/*.test.ts'],
    exclude: ['src/**/__tests__/*.e2e.test.ts'],
  },
});
