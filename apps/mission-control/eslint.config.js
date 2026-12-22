import config from '@dash/config/eslint';

export default [
  ...config,
  {
    files: ['src/integrations/module.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-syntax': 'off',
    },
  },
  {
    files: [
      'src/push/__tests__/module-*.integration.test.ts',
      'src/push/__tests__/needs-you-push-bridge-*.test.ts',
    ],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
];
