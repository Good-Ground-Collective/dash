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
import { jiraAppConnectionFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/jira-app-connection-fixture.ts';
import { jiraServiceAccountFixture } from '#src/workspaces/__tests__/support/request-scoped/connections/jira-service-account-fixture.ts';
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
import { agentSessionFixture } from '#src/workspaces/__tests__/support/request-scoped/agents/agent-session-fixture.ts';
import { agentHeartbeatFixture } from '#src/workspaces/__tests__/support/request-scoped/agents/agent-heartbeat-fixture.ts';
import { agentSessionUsageFixture } from '#src/workspaces/__tests__/support/request-scoped/agents/agent-session-usage-fixture.ts';
import { needsYouItemFixture } from '#src/workspaces/__tests__/support/request-scoped/agents/needs-you-item-fixture.ts';
import { agentQuestionFixture } from '#src/workspaces/__tests__/support/request-scoped/agents/agent-question-fixture.ts';
import { researchThreadFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/research-thread-fixture.ts';
import { taskSettingsFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-settings-fixture.ts';
import { taskTranscriptEntryFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-transcript-entry-fixture.ts';
import { taskChatMessageFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-chat-message-fixture.ts';
import { taskSessionOptionsFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-session-options-fixture.ts';
import { taskImageFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-image-fixture.ts';
import { taskBenchSettingsFixture } from '#src/workspaces/__tests__/support/request-scoped/tasks/task-bench-settings-fixture.ts';
import { missionStatusFixture } from '#src/workspaces/__tests__/support/request-scoped/missions/mission-status-fixture.ts';
import { missionStopFixture } from '#src/workspaces/__tests__/support/request-scoped/missions/mission-stop-fixture.ts';
import { missionNoteFixture } from '#src/workspaces/__tests__/support/request-scoped/memory/mission-note-fixture.ts';
import { missionNoteMarkFixture } from '#src/workspaces/__tests__/support/request-scoped/memory/mission-note-mark-fixture.ts';
import { missionNoteResumeFixture } from '#src/workspaces/__tests__/support/request-scoped/memory/mission-note-resume-fixture.ts';
import { agentReportFixture } from '#src/workspaces/__tests__/support/request-scoped/agent-reports/agent-report-fixture.ts';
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
import { workspaceInviteFixture } from '#src/workspaces/__tests__/support/request-scoped/workspaces/workspace-invite-fixture.ts';
import { serviceProfileFixture } from '#src/workspaces/__tests__/support/request-scoped/workspaces/service-profile-fixture.ts';
import { workspaceSettingFixture } from '#src/workspaces/__tests__/support/request-scoped/workspaces/workspace-setting-fixture.ts';
import { reviewPickSetFixture } from '#src/workspaces/__tests__/support/request-scoped/review-picks/review-pick-set-fixture.ts';
import { reviewPickTriggerFixture } from '#src/workspaces/__tests__/support/request-scoped/review-picks/review-pick-trigger-fixture.ts';
import { agentSummarySpendFixture } from '#src/workspaces/__tests__/support/request-scoped/summaries/agent-summary-spend-fixture.ts';
import { mentionSpendFixture } from '#src/workspaces/__tests__/support/request-scoped/mentions/mention-spend-fixture.ts';
import { reviewPickSpendFixture } from '#src/workspaces/__tests__/support/request-scoped/review-picks/review-pick-spend-fixture.ts';
import { apikeyFixture } from '#src/workspaces/__tests__/support/request-scoped/auth/apikey-fixture.ts';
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
  jira_app_connection: jiraAppConnectionFixture,
  jira_service_account: jiraServiceAccountFixture,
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
  agent_session: agentSessionFixture,
  agent_heartbeat: agentHeartbeatFixture,
  agent_session_usage: agentSessionUsageFixture,
  needs_you_item: needsYouItemFixture,
  agent_question: agentQuestionFixture,
  research_thread: researchThreadFixture,
  task_settings: taskSettingsFixture,
  task_transcript_entry: taskTranscriptEntryFixture,
  task_chat_message: taskChatMessageFixture,
  task_image: taskImageFixture,
  task_session_options: taskSessionOptionsFixture,
  task_bench_settings: taskBenchSettingsFixture,
  mission_status: missionStatusFixture,
  mission_stop: missionStopFixture,
  mission_note: missionNoteFixture,
  mission_note_mark: missionNoteMarkFixture,
  mission_note_resume: missionNoteResumeFixture,
  agent_report: agentReportFixture,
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
  workspace_invite: workspaceInviteFixture,
  workspace_setting: workspaceSettingFixture,
  service_profile: serviceProfileFixture,
  review_pick_set: reviewPickSetFixture,
  review_pick_trigger: reviewPickTriggerFixture,
  apikey: apikeyFixture,
  agent_summary_spend: agentSummarySpendFixture,
  mention_spend: mentionSpendFixture,
  review_pick_spend: reviewPickSpendFixture,
} satisfies Record<(typeof requestScopedTables)[number], RequestScopedFixture>;
