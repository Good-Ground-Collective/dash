import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  test: {
    include: ['src/**/__tests__/*.test.ts'],
    exclude: ['src/**/__tests__/*.e2e.test.ts'],
  },
});
