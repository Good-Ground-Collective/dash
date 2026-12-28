/**
 * The `inherits` tables that have no row-level security policy yet. A table leaves the list when it
 * gets its policy and none joins it, so a new table needs a policy from the start. The list is
 * deleted once it is empty.
 */
export const rowSecurityExemptions: readonly string[] = [
  'tracker_mapping_stage_value',
  'tracker_mapping_priority_value',
  'tracker_mapping_seen_value',
  'apikey',
  'bench_config',
  'bench_state',
  'bench_command',
  'bench_metric_sample',
  'bench_metric_rollup',
  'agent_profile_bench',
  'agent_github_app',
  'claude_token_loan',
  'task_transcript_entry',
  'task_chat_message',
  'task_image',
  'task_bench_settings',
  'mission_stop',
  'agent_question',
  'artifact_object',
  'artifact_render',
  'artifact_version',
  'artifact_comment',
  'artifact_question',
];
