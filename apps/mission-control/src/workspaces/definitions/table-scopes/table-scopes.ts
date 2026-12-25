import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';

/** What belongs to one person: sign-in, devices, and their own choices about workspace data. */
const personal: TableScope = { kind: 'personal' };

/** What the whole deployment shares: workspace bookkeeping, webhook deliveries, shared caches, deployment budgets and stored artifact content. */
const system: TableScope = { kind: 'system' };

/** Not scoped yet: Request workspace context. */
const requestContext: TableScope = {
  kind: 'pending',
  owner: 'Request workspace context',
};

/** Not scoped yet: Connections. */
const connections: TableScope = {
  kind: 'pending',
  owner: 'Connections',
};

/** Not scoped yet: Mentions. */
const mentions: TableScope = {
  kind: 'pending',
  owner: 'Mentions',
};

/** Not scoped yet: Objective overlays. */
const objectiveOverlays: TableScope = {
  kind: 'pending',
  owner: 'Objective overlays',
};

/** Not scoped yet: Service accounts, API keys and pairing. */
const serviceAccounts: TableScope = {
  kind: 'pending',
  owner: 'Service accounts, API keys and pairing',
};

/** Not scoped yet: Agent profiles. */
const agentProfiles: TableScope = {
  kind: 'pending',
  owner: 'Agent profiles',
};

/** Not scoped yet: Claude token loans. */
const tokenLoans: TableScope = {
  kind: 'pending',
  owner: 'Claude token loans',
};

/** Not scoped yet: Tasks and research threads. */
const tasks: TableScope = {
  kind: 'pending',
  owner: 'Tasks and research threads',
};

/** Not scoped yet: Task settings. */
const taskSettings: TableScope = {
  kind: 'pending',
  owner: 'Task settings',
};

/** Not scoped yet: Missions and notes. */
const missions: TableScope = {
  kind: 'pending',
  owner: 'Missions and notes',
};

/** Not scoped yet: Agent sessions. */
const agentSessions: TableScope = {
  kind: 'pending',
  owner: 'Agent sessions',
};

/** Not scoped yet: Needs you. */
const needsYou: TableScope = {
  kind: 'pending',
  owner: 'Needs you',
};

/** Not scoped yet: Agent questions. */
const agentQuestions: TableScope = {
  kind: 'pending',
  owner: 'Agent questions',
};

/** Not scoped yet: Artifacts. */
const artifacts: TableScope = {
  kind: 'pending',
  owner: 'Artifacts',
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

  workspace: system,
  workspace_member: system,
  setup_token: system,
  webhook_delivery: system,
  review_pick_set: system,
  mention_spend: system,
  review_pick_spend: system,
  agent_summary_spend: system,
  briefing: system,
  artifact_object: system,
  artifact_render: system,

  service_profile: requestContext,

  connection: connections,
  install_request: connections,
  connection_github_guest_credential: connections,
  connection_github_project_follow: connections,
  connection_jira_credential: connections,
  connection_jira_follow: connections,
  connection_projects_token: connections,
  connection_rate_limit_pause: connections,
  connection_repository: connections,
  github_assignment: connections,
  github_check: connections,
  github_check_rollup: connections,
  github_connection_review_bots: connections,
  github_issue: connections,
  github_pull_request: connections,
  github_pull_review_submission: connections,
  github_release: connections,
  github_repo: connections,
  github_review_bot_review: connections,
  github_review_request: connections,
  github_sync: connections,
  github_sync_request: connections,
  github_workflow_run: connections,
  objective_activity: connections,
  objective_detail: connections,
  objective_epic: connections,
  objective_initiative: connections,
  objective_placement: connections,
  objective_sync: connections,
  objective_ticket: connections,
  objective_ticket_dependency: connections,
  tracker_status_stage: connections,
  mention_sync: connections,
  ticket_link_rule: connections,
  major_break_decision: connections,

  mention: mentions,
  mention_verdict: mentions,

  objective_overlay: objectiveOverlays,
  objective_overlay_orphan: objectiveOverlays,

  apikey: serviceAccounts,
  bench_config: serviceAccounts,
  bench_state: serviceAccounts,
  bench_command: serviceAccounts,
  bench_metric_sample: serviceAccounts,
  bench_metric_rollup: serviceAccounts,

  agent_profile: agentProfiles,
  agent_profile_bench: agentProfiles,
  agent_github_app: agentProfiles,

  claude_token_loan: tokenLoans,

  task: tasks,
  research_thread: tasks,
  task_transcript_entry: tasks,
  task_chat_message: tasks,
  task_image: tasks,

  task_settings: taskSettings,
  task_bench_settings: taskSettings,

  mission_status: missions,
  mission_stop: missions,
  mission_note: missions,
  mission_note_mark: missions,

  agent_session: agentSessions,
  agent_heartbeat: agentSessions,
  agent_session_usage: agentSessions,

  needs_you_item: needsYou,

  agent_question: agentQuestions,

  artifact: artifacts,
  artifact_version: artifacts,
  artifact_comment: artifacts,
  artifact_question: artifacts,
} satisfies Record<string, TableScope>;
