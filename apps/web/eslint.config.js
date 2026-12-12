import config from '@dash/config/eslint';

/** The files whose sibling-source naming is not checked: the rule only recognises .ts/.js sources, `*-ui` folders hold .svelte components, and e2e tests have no sibling source. */
const unmatchedSourceTests = [
  '**/*.e2e.test.ts',
  'src/lib/*-ui/__tests__/*.test.ts',
];

export default [
  { ignores: ['build/**'] },
  ...config,
  {
    files: unmatchedSourceTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
];
