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
  /** Gives tests that run under jsdom Svelte's browser build, where effects run. */
  environments: { client: { resolve: { conditions: ['browser'] } } },
  test: {
    include: ['src/**/__tests__/*.test.ts'],
    exclude: ['src/**/__tests__/*.e2e.test.ts'],
  },
});
