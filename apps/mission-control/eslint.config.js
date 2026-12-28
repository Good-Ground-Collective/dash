import config, { providerBoundarySyntax } from '@dash/config/eslint';

const systemDatabaseMessage =
  "`database.system` reads as the tables' owner, which row-level security does not limit. Run a workspace's queries in `database.inWorkspace(workspaceId, ...)`. A caller that needs the owner joins `systemDatabaseCallers` in eslint.config.js.";

const systemDatabaseSyntax = [
  {
    selector:
      "MemberExpression[property.name='system'][object.property.name='database']",
    message: systemDatabaseMessage,
  },
  {
    selector:
      "MemberExpression[property.name='system'][object.name='database']",
    message: systemDatabaseMessage,
  },
];

/**
 * The only files outside tests that may use `database.system`.
 *
 * - `migrate.ts`: migrations create and alter the tables, which only their owner may do.
 * - `cli.ts`: the break-glass command restores a person's access from outside any workspace.
 * - `auth-store.ts`: Better Auth reads users, sessions and API keys before a workspace is known.
 * - `service-principal-repository.ts`: an API key names its service principal before its
 *   workspace is known.
 * - `device-token-repository.ts`: a device token is looked up to find who is calling, before a
 *   workspace is known.
 * - `viewer-time-zone-reader.ts`: a person's time zone belongs to the person, not to any one
 *   workspace.
 * - `workspace-repository.ts`: membership checks decide which workspace a caller may name.
 * - `workspace-invite-repository.ts`: an invite is opened by someone who is not yet in its
 *   workspace.
 * - `github-record-reader.ts`: the sweeps choose which connections to read across every
 *   workspace.
 * - `sync-request-repository.ts`: GitHub reports a change before any workspace is known, and the
 *   sweeps and follow-up reads look for it by connection.
 * - `major-break-decision-repository.ts`: retention prunes a person's decisions in every
 *   workspace.
 * - `pull-review-submission-repository.ts`: a person uses an idempotency key once across all
 *   their workspaces.
 * - `review-snooze-repository.ts`: a snooze belongs to a person, not to any one workspace.
 * - `watched-checks-repository.ts`: what a person watches belongs to them, not to any one
 *   workspace.
 */
export const systemDatabaseCallers = [
  'src/migrate.ts',
  'src/cli.ts',
  'src/auth/repositories/auth-store/auth-store.ts',
  'src/auth/repositories/service-principals/service-principal-repository.ts',
  'src/auth/repositories/device-tokens/device-token-repository.ts',
  'src/auth/repositories/viewer-time-zones/viewer-time-zone-reader.ts',
  'src/workspaces/repositories/workspaces/workspace-repository.ts',
  'src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts',
  'src/github-feed/repositories/github-records/github-record-reader.ts',
  'src/github-feed/repositories/sync-requests/sync-request-repository.ts',
  'src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts',
  'src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts',
  'src/github-feed/repositories/review-snoozes/review-snooze-repository.ts',
  'src/github-feed/repositories/watched-checks/watched-checks-repository.ts',
];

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

/**
 * Covers the row-level security of every table whose requests run under it, declared across
 * several table files, so it is named for that list and not after one of them.
 */
const requestScopedTablesTests = [
  'src/workspaces/__tests__/request-scoped-tables.integration.test.ts',
];

/**
 * Covers the row-level security of every connection child table, declared across several
 * table files, so it is named for that behaviour and not after one of them.
 */
const connectionRowSecurityTests = [
  'src/github-feed/__tests__/connection-row-security.integration.test.ts',
];

/**
 * Covers the row-level security of one child table for each kind of parent, declared across
 * several table files, so it is named for that behaviour and not after one of them.
 */
const childRowSecurityTests = [
  'src/workspaces/__tests__/child-row-security.integration.test.ts',
];

/**
 * Covers the links that must stay inside one workspace, declared across several table files and one
 * migration, so it is named for that behaviour and not after one of them.
 */
const sameWorkspaceLinkTests = [
  'src/workspaces/__tests__/same-workspace-links.integration.test.ts',
];

export default [
  ...config,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        providerBoundarySyntax,
        ...systemDatabaseSyntax,
      ],
    },
  },
  {
    files: [...systemDatabaseCallers, 'src/**/__tests__/**'],
    rules: {
      'no-restricted-syntax': ['error', providerBoundarySyntax],
    },
  },
  {
    files: connectionRowSecurityTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: requestScopedTablesTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: childRowSecurityTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
  {
    files: sameWorkspaceLinkTests,
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
    },
  },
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
      'no-restricted-syntax': ['error', ...systemDatabaseSyntax],
    },
  },
  {
    files: [
      'src/platform/services/database/__tests__/system-database-boundary.test.ts',
    ],
    rules: {
      'preflight/test-file-naming': ['error', { matchSource: 'off' }],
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
      'src/tasks/__tests__/task-network.test.ts',
      'src/tasks/__tests__/task-queue-personal-bench.integration.test.ts',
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
