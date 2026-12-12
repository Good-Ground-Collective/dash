import config from '@dash/config/eslint';

export default [
  { ignores: ['build/**'] },
  ...config,
  {
    // The rule only recognises .ts/.js sources, but `*-ui` folders hold .svelte components, and e2e tests have no sibling source.
    files: ['**/*.e2e.test.ts', 'src/lib/*-ui/__tests__/*.test.ts'],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
];
