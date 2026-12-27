import config from '@dash/config/eslint';

/**
 * The golden-fixture generators for the iOS app. Each records what the API routes send, across several source
 * files, so none is named after a source file.
 */
const iosFixtureGenerators = [
  'src/agents/contracts/__tests__/ios-needs-you-fixtures.test.ts',
  'src/objectives/__tests__/ios-objectives-fixtures.test.ts',
];

/** Covers what Needs you shows and changes across two workspaces, which is spread over several source files, so it is named for that behaviour and not after one of them. */
const needsYouWorkspaceTest =
  'src/agents/__tests__/needs-you-workspaces.test.ts';

/** Cover what a person in two workspaces reads and what their runs do in each, which is spread over several source files, so they are named for that behaviour and not after one of them. */
const briefingWorkspaceTests = [
  'src/briefing/__tests__/module-workspace-routes.test.ts',
  'src/briefing/__tests__/module-workspace-runs.integration.test.ts',
];

/** Cover what one workspace can see, hear or change of another across every route and live event, so they are named for that behaviour and not after one source file. */
const workspaceIsolationTests = [
  'src/workspaces/__tests__/workspace-isolation.integration.test.ts',
  'src/workspaces/__tests__/workspace-live-isolation.integration.test.ts',
  'src/workspaces/__tests__/workspace-scenario-isolation.integration.test.ts',
];

export default [
  ...config,
  {
    files: workspaceIsolationTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: ['src/integrations/module.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-syntax': 'off',
    },
  },
  {
    files: briefingWorkspaceTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: ['src/push/__tests__/module-*.integration.test.ts'],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: [
      'src/tasks/__tests__/bench-admission.integration.test.ts',
      'src/tasks/__tests__/bench-login-fallback.integration.test.ts',
      'src/tasks/__tests__/bench-login-fallback.test.ts',
      'src/tasks/__tests__/bench-state-workspaces.integration.test.ts',
      'src/tasks/__tests__/colleague-chat-questions.test.ts',
      'src/tasks/__tests__/colleague-task-access.test.ts',
      'src/tasks/__tests__/colleague-token-privacy.test.ts',
      'src/tasks/__tests__/task-queue-personal-bench.integration.test.ts',
      'src/tasks/__tests__/task-row-security.integration.test.ts',
    ],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: [needsYouWorkspaceTest],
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
