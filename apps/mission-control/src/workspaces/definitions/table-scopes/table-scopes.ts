import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';

/** What belongs to one person: sign-in, devices, briefings, and their own choices about workspace data. */
const personal: TableScope = { kind: 'personal' };

/** What the whole deployment shares: workspace bookkeeping, webhook deliveries, shared caches and deployment budgets. */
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

/** Parking, progress, priority and due dates stop being one person's view and become the same for every member. */
const objectiveOverlays: TableScope = {
  kind: 'pending',
  owner: 'Objective overlays',
};

/** What a bench reports and what is asked of it belongs to the workspace of its service account. */
const benchRecords: TableScope = {
  kind: 'inherits',
  through: 'service_profile_id',
  parent: 'service_profile',
};

/** An agent's benches and GitHub App belong to the workspace of the agent. */
const throughAgentProfile: TableScope = {
  kind: 'inherits',
  through: 'agent_profile_id',
  parent: 'agent_profile',
};

/** The token stays its owner's, and a run may use only those its starter lent to the agent. */
const tokenLoans: TableScope = {
  kind: 'pending',
  owner: 'Claude token loans',
};

/** A task's transcript, chat messages and images belong to the task's workspace. */
const throughTask: TableScope = {
  kind: 'inherits',
  through: 'task_id',
  parent: 'task',
};

/** A default bench will be chosen per person in each workspace, and a bench's limit will bind every member's work on it. */
const taskSettings: TableScope = {
  kind: 'pending',
  owner: 'Task settings',
};

/** Status and handoffs follow the workspace of the reporting agent, with one open mission per objective in each. */
const missions: TableScope = {
  kind: 'pending',
  owner: 'Missions and notes',
};

/** Agent items will show to the workspace they came from, and a person's own items only while that workspace is active. */
const needsYou: TableScope = {
  kind: 'pending',
  owner: 'Needs you',
};

/** Any member of the asking agent's workspace may read and answer, and nobody outside it. */
const agentQuestions: TableScope = {
  kind: 'pending',
  owner: 'Agent questions',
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
  review_pick_trigger: personal,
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
  review_pick_set: system,
  mention_spend: system,
  review_pick_spend: system,
  agent_summary_spend: system,

  workspace_invite: { kind: 'workspace' },

  service_profile: { kind: 'workspace' },

  connection: { kind: 'workspace' },
  install_request: { kind: 'workspace' },
  connection_github_guest_credential: { kind: 'workspace' },
  connection_github_project_follow: throughConnection,
  connection_jira_credential: { kind: 'workspace' },
  connection_jira_follow: throughConnection,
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
  tracker_status_stage: throughConnection,
  tracker_field_choice: throughConnection,
  tracker_priority_value: throughConnection,
  mention_sync: throughConnection,
  ticket_link_rule: throughConnection,
  major_break_decision: throughConnection,

  mention: { kind: 'workspace' },
  mention_verdict: {
    kind: 'inherits',
    through: 'mention_id',
    parent: 'mention',
  },

  objective_overlay: objectiveOverlays,
  objective_overlay_orphan: objectiveOverlays,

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
  bench_metric_sample: benchRecords,
  bench_metric_rollup: benchRecords,

  agent_profile: { kind: 'workspace' },
  agent_profile_bench: throughAgentProfile,
  agent_github_app: throughAgentProfile,

  claude_token_loan: tokenLoans,

  task: { kind: 'workspace' },
  research_thread: { kind: 'workspace' },
  task_transcript_entry: throughTask,
  task_chat_message: throughTask,
  task_image: throughTask,

  task_settings: taskSettings,
  task_bench_settings: taskSettings,

  mission_status: missions,
  mission_stop: missions,
  mission_note: missions,
  mission_note_mark: missions,

  agent_session: { kind: 'workspace' },
  agent_heartbeat: { kind: 'workspace' },
  agent_session_usage: { kind: 'workspace' },

  needs_you_item: needsYou,

  agent_question: agentQuestions,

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
