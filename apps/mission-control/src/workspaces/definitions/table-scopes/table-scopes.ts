import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';

/** What belongs to one person: sign-in, devices, briefings, and their own choices about workspace data. */
const personal: TableScope = { kind: 'personal' };

/**
 * What the whole deployment shares: workspace bookkeeping, webhook deliveries, the installs of
 * the Dash app for Jira, and shared caches.
 */
const system: TableScope = { kind: 'system' };

/** A connection's repositories, follows, tokens and everything read through it belong to the connection's workspace. */
const throughConnection: TableScope = {
  kind: 'inherits',
  through: 'connection_id',
  parent: 'connection',
};

/** An artifact's versions, comments and questions belong to the artifact's workspace. */
const throughArtifact: TableScope = {
  kind: 'inherits',
  through: 'artifact_id',
  parent: 'artifact',
};

/** What a bench reports and what is asked of it belongs to the workspace of its service account. */
const benchRecords: TableScope = {
  kind: 'inherits',
  through: 'service_profile_id',
  parent: 'service_profile',
};

/** An agent's benches, GitHub App and lent Claude tokens belong to the workspace of the agent. A lent token stays its owner's, and a run may use only those its starter lent. */
const throughAgentProfile: TableScope = {
  kind: 'inherits',
  through: 'agent_profile_id',
  parent: 'agent_profile',
};

/** A task's chat messages and images belong to the task's workspace. */
const throughTask: TableScope = {
  kind: 'inherits',
  through: 'task_id',
  parent: 'task',
};

/** A mapping's stage rows, priority rows and seen values belong to the mapping's workspace. */
const throughTrackerMapping: TableScope = {
  kind: 'inherits',
  through: 'mapping_id',
  parent: 'tracker_mapping',
};

/** The scope of every table in the database's `public` schema. A new table is classed here when it is added. */
export const tableScopes = {
  user: personal,
  session: personal,
  account: personal,
  verification: personal,
  passkey: personal,
  recovery_code: personal,
  device_token: personal,
  device_code: personal,
  linked_account: personal,
  github_watch_rule: personal,
  github_watch_override: personal,
  github_review_snooze: personal,
  user_objectives_setting: personal,
  user_summary_setting: personal,
  user_presence: personal,
  push_subscription: personal,
  apns_registration: personal,
  claude_token: personal,
  needs_you_item_dismissal: personal,
  briefing: personal,

  workspace: system,
  workspace_member: system,
  setup_token: system,
  webhook_delivery: system,
  jira_app_install: system,

  workspace_invite: { kind: 'workspace' },
  workspace_setting: { kind: 'workspace' },
  mention_spend: { kind: 'workspace' },
  review_pick_spend: { kind: 'workspace' },
  agent_summary_spend: { kind: 'workspace' },

  service_profile: { kind: 'workspace' },

  connection: { kind: 'workspace' },
  install_request: { kind: 'workspace' },
  connection_github_guest_credential: { kind: 'workspace' },
  connection_github_project_follow: throughConnection,
  connection_jira_credential: { kind: 'workspace' },
  connection_jira_follow: throughConnection,
  jira_app_connection: { kind: 'workspace' },
  jira_service_account: { kind: 'workspace' },
  jira_site_webhook: { kind: 'workspace' },
  connection_projects_token: throughConnection,
  connection_rate_limit_pause: throughConnection,
  connection_repository: throughConnection,
  github_assignment: throughConnection,
  github_check: throughConnection,
  github_check_rollup: throughConnection,
  github_connection_review_bots: throughConnection,
  github_issue: throughConnection,
  github_pull_request: throughConnection,
  github_pull_review_submission: { kind: 'workspace' },
  github_release: throughConnection,
  github_repo: throughConnection,
  github_review_bot_review: throughConnection,
  github_review_request: throughConnection,
  github_sync: throughConnection,
  github_sync_request: throughConnection,
  github_workflow_run: throughConnection,
  objective_activity: throughConnection,
  objective_detail: throughConnection,
  objective_epic: throughConnection,
  objective_initiative: throughConnection,
  objective_placement: throughConnection,
  objective_sync: throughConnection,
  objective_ticket: throughConnection,
  objective_ticket_dependency: throughConnection,
  mention_sync: throughConnection,
  ticket_link_rule: throughConnection,
  major_break_decision: throughConnection,

  mention: { kind: 'workspace' },
  mention_verdict: {
    kind: 'inherits',
    through: 'mention_id',
    parent: 'mention',
  },

  tracker_mapping: { kind: 'workspace' },
  tracker_mapping_stage_value: throughTrackerMapping,
  tracker_mapping_priority_value: throughTrackerMapping,
  tracker_mapping_seen_value: throughTrackerMapping,

  review_pick_set: { kind: 'workspace' },
  review_pick_trigger: { kind: 'workspace' },

  objective_overlay: { kind: 'workspace' },
  objective_overlay_orphan: { kind: 'workspace' },

  apikey: {
    kind: 'inherits',
    through: 'reference_id',
    parent: 'service_profile',
  },
  bench_config: {
    kind: 'inherits',
    through: 'principal_id',
    parent: 'service_profile',
  },
  bench_state: benchRecords,
  bench_command: benchRecords,
  bench_metric_sample: { kind: 'workspace' },
  bench_metric_rollup: benchRecords,

  agent_profile: { kind: 'workspace' },
  agent_profile_bench: throughAgentProfile,
  agent_github_app: throughAgentProfile,

  claude_token_loan: throughAgentProfile,

  task: { kind: 'workspace' },
  research_thread: { kind: 'workspace' },
  task_transcript_entry: { kind: 'workspace' },
  task_chat_message: throughTask,
  task_image: throughTask,
  task_session_options: { kind: 'workspace' },

  task_settings: { kind: 'workspace' },
  task_bench_settings: {
    kind: 'inherits',
    through: 'bench_id',
    parent: 'service_profile',
  },

  mission_status: { kind: 'workspace' },
  mission_stop: {
    kind: 'inherits',
    through: 'reported_by',
    parent: 'service_profile',
  },
  mission_note: { kind: 'workspace' },
  mission_note_mark: { kind: 'workspace' },
  mission_note_resume: { kind: 'workspace' },

  agent_report: { kind: 'workspace' },

  agent_session: { kind: 'workspace' },
  agent_heartbeat: { kind: 'workspace' },
  agent_session_usage: { kind: 'workspace' },

  needs_you_item: { kind: 'workspace' },

  agent_question: {
    kind: 'inherits',
    through: 'reported_by',
    parent: 'service_profile',
  },

  artifact: { kind: 'workspace' },
  artifact_object: {
    kind: 'inherits',
    through: 'service_profile_id',
    parent: 'service_profile',
  },
  artifact_render: {
    kind: 'inherits',
    through: 'version_id',
    parent: 'artifact_version',
  },
  artifact_version: throughArtifact,
  artifact_comment: throughArtifact,
  artifact_question: throughArtifact,
} satisfies Record<string, TableScope>;
