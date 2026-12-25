import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';

/** What belongs to one person: sign-in, devices, briefings, and their own choices about workspace data. */
const personal: TableScope = { kind: 'personal' };

/** What the whole deployment shares: workspace bookkeeping, webhook deliveries, shared caches and deployment budgets. */
const system: TableScope = { kind: 'system' };

/** Every caller will act in one workspace. Agents and benches get theirs from the principal they sign in as. */
const requestContext: TableScope = {
  kind: 'pending',
  owner: 'Request workspace context',
};

/** A GitHub installation, guest token or Jira site will join one workspace, taking its credentials, follows and everything read through it along. */
const connections: TableScope = {
  kind: 'pending',
  owner: 'Connections',
};

/** A mention will belong to the workspace of the connection that read it, and reach only that workspace's members. */
const mentions: TableScope = {
  kind: 'pending',
  owner: 'Mentions',
};

/** Parking, progress, priority and due dates stop being one person's view and become the same for every member. */
const objectiveOverlays: TableScope = {
  kind: 'pending',
  owner: 'Objective overlays',
};

/** Principals pass from their creator to the workspace, with their keys and paired benches. Bench ids and agent names become unique per workspace. */
const serviceAccounts: TableScope = {
  kind: 'pending',
  owner: 'Service accounts, API keys and pairing',
};

/** Agents become a shared resource that any member can run, not only the person who created them. */
const agentProfiles: TableScope = {
  kind: 'pending',
  owner: 'Agent profiles',
};

/** The token stays its owner's, and a run may use only those its starter lent to the agent. */
const tokenLoans: TableScope = {
  kind: 'pending',
  owner: 'Claude token loans',
};

/** Work becomes the workspace's while still recording who started it, and runs only on that workspace's benches. */
const tasks: TableScope = {
  kind: 'pending',
  owner: 'Tasks and research threads',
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

/** Each report will keep the workspace of the agent that sent it, since the reporter alone cannot be relied on to recover it later. */
const agentSessions: TableScope = {
  kind: 'pending',
  owner: 'Agent sessions',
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

/** Every member will read and comment on what the workspace's agents publish, not only the publisher's owner. */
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
  briefing: personal,

  workspace: system,
  workspace_member: system,
  setup_token: system,
  webhook_delivery: system,
  review_pick_set: system,
  mention_spend: system,
  review_pick_spend: system,
  agent_summary_spend: system,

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
  tracker_field_choice: connections,
  tracker_priority_value: connections,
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
  artifact_object: artifacts,
  artifact_render: artifacts,
  artifact_version: artifacts,
  artifact_comment: artifacts,
  artifact_question: artifacts,
} satisfies Record<string, TableScope>;
