import config from '@dash/config/eslint';

/**
 * The golden-fixture generators for the iOS app. Each records what the API routes send, across several source
 * files, so none is named after a source file.
 */
const iosFixtureGenerators = [
  'src/agents/contracts/__tests__/ios-needs-you-fixtures.test.ts',
  'src/objectives/__tests__/ios-objectives-fixtures.test.ts',
];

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
    files: ['src/push/__tests__/module-*.integration.test.ts'],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: ['src/tasks/__tests__/bench-state-workspaces.integration.test.ts'],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: ['src/agents/__tests__/needs-you-workspaces.test.ts'],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: iosFixtureGenerators,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
];
