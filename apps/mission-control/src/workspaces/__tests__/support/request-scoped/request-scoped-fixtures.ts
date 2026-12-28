import { taskFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-fixture.ts';
import { connectionFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/connection-fixture.ts';
import { installRequestFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/install-request-fixture.ts';
import { githubGuestCredentialFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/github-guest-credential-fixture.ts';
import { jiraCredentialFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/jira-credential-fixture.ts';
import { githubProjectFollowFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/github-project-follow-fixture.ts';
import { jiraFollowFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/jira-follow-fixture.ts';
import { projectsTokenFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/projects-token-fixture.ts';
import { rateLimitPauseFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/rate-limit-pause-fixture.ts';
import { connectionRepositoryFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/connection-repository-fixture.ts';
import { jiraSiteWebhookFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/jira-site-webhook-fixture.ts';
import { objectiveFixtures } from '#src/workspaces/__tests__/support/request-scoped/objectives/objective-fixtures.ts';
import { trackerMappingFixtures } from '#src/workspaces/__tests__/support/request-scoped/tracker-mappings/tracker-mapping-fixtures.ts';
import { artifactFixture } from '#src/workspaces/__tests__/support/request-scoped/artifacts/artifact-fixture.ts';
import { artifactVersionFixture } from '#src/workspaces/__tests__/support/request-scoped/artifacts/artifact-version-fixture.ts';
import { artifactCommentFixture } from '#src/workspaces/__tests__/support/request-scoped/artifacts/artifact-comment-fixture.ts';
import { artifactQuestionFixture } from '#src/workspaces/__tests__/support/request-scoped/artifacts/artifact-question-fixture.ts';
import { artifactRenderFixture } from '#src/workspaces/__tests__/support/request-scoped/artifacts/artifact-render-fixture.ts';
import { artifactObjectFixture } from '#src/workspaces/__tests__/support/request-scoped/artifacts/artifact-object-fixture.ts';
import { githubFeedFixtures } from '#src/workspaces/__tests__/support/request-scoped/github-feed/github-feed-fixtures.ts';
import { agentProfileFixture } from '#src/workspaces/__tests__/support/request-scoped/agent-profiles/agent-profile-fixture.ts';
import { agentProfileBenchFixture } from '#src/workspaces/__tests__/support/request-scoped/agent-profiles/agent-profile-bench-fixture.ts';
import { agentGithubAppFixture } from '#src/workspaces/__tests__/support/request-scoped/agent-profiles/agent-github-app-fixture.ts';
import { claudeTokenLoanFixture } from '#src/workspaces/__tests__/support/request-scoped/agent-profiles/claude-token-loan-fixture.ts';
import { benchConfigFixture } from '#src/workspaces/__tests__/support/request-scoped/benches/bench-config-fixture.ts';
import { benchStateFixture } from '#src/workspaces/__tests__/support/request-scoped/benches/bench-state-fixture.ts';
import { benchCommandFixture } from '#src/workspaces/__tests__/support/request-scoped/benches/bench-command-fixture.ts';
import { benchMetricSampleFixture } from '#src/workspaces/__tests__/support/request-scoped/benches/bench-metric-sample-fixture.ts';
import { benchMetricRollupFixture } from '#src/workspaces/__tests__/support/request-scoped/benches/bench-metric-rollup-fixture.ts';
import { mentionFixture } from '#src/workspaces/__tests__/support/request-scoped/mentions/mention-fixture.ts';
import { mentionVerdictFixture } from '#src/workspaces/__tests__/support/request-scoped/mentions/mention-verdict-fixture.ts';
import { mentionSyncFixture } from '#src/workspaces/__tests__/support/request-scoped/mentions/mention-sync-fixture.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import type { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

/** One fixture for each request-scoped table. */
export const requestScopedFixtures = {
  task: taskFixture,
  connection: connectionFixture,
  install_request: installRequestFixture,
  connection_github_guest_credential: githubGuestCredentialFixture,
  connection_jira_credential: jiraCredentialFixture,
  connection_github_project_follow: githubProjectFollowFixture,
  connection_jira_follow: jiraFollowFixture,
  connection_projects_token: projectsTokenFixture,
  connection_rate_limit_pause: rateLimitPauseFixture,
  connection_repository: connectionRepositoryFixture,
  jira_site_webhook: jiraSiteWebhookFixture,
  ...objectiveFixtures,
  ...trackerMappingFixtures,
  artifact: artifactFixture,
  artifact_version: artifactVersionFixture,
  artifact_comment: artifactCommentFixture,
  artifact_question: artifactQuestionFixture,
  artifact_render: artifactRenderFixture,
  artifact_object: artifactObjectFixture,
  ...githubFeedFixtures,
  agent_profile: agentProfileFixture,
  agent_profile_bench: agentProfileBenchFixture,
  agent_github_app: agentGithubAppFixture,
  claude_token_loan: claudeTokenLoanFixture,
  bench_config: benchConfigFixture,
  bench_state: benchStateFixture,
  bench_command: benchCommandFixture,
  bench_metric_sample: benchMetricSampleFixture,
  bench_metric_rollup: benchMetricRollupFixture,
  mention: mentionFixture,
  mention_verdict: mentionVerdictFixture,
  mention_sync: mentionSyncFixture,
} satisfies Record<(typeof requestScopedTables)[number], RequestScopedFixture>;
