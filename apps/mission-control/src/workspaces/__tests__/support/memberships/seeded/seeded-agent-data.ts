import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s benches, agents and tasks. */
export class SeededAgentData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededAgentData.benches(rows),
      ...SeededAgentData.agents(rows),
      ...SeededAgentData.tasks(rows),
    ];
  }

  private static benches(rows: SeededRows): string[] {
    const bench = { service_profile_id: rows.id(10) };
    const at = '2026-01-01T00:00:00Z';
    return [
      rows.insert('bench_config', { principal_id: rows.id(10) }),
      rows.insert('bench_state', { ...bench, last_reported_at: at }),
      rows.insert('bench_command', {
        ...bench,
        harness_id: 'claude',
        requested_by_user_id: rows.ownerId,
      }),
      rows.insert('bench_metric_sample', {
        ...bench,
        sampled_at: at,
        cpu_percent: 1,
        memory_used_bytes: 1,
        memory_total_bytes: 2,
        disks: '[]',
        disk_used_bytes: 1,
        network_bytes_in: 1,
        network_bytes_out: 1,
      }),
      rows.insert('bench_metric_rollup', {
        ...bench,
        bucket_start: at,
        sample_count: 1,
        cpu_percent_average: 1,
        cpu_percent_maximum: 1,
        memory_used_average: 1,
        memory_used_maximum: 1,
        disk_used_average: 1,
        disk_used_maximum: 1,
        network_in_average: 1,
        network_in_maximum: 1,
        network_out_average: 1,
        network_out_maximum: 1,
      }),
    ];
  }

  private static agents(rows: SeededRows): string[] {
    const { workspaceId, ownerId, memberId, tag } = rows;
    const profileId = rows.id(30);
    return [
      rows.insert('agent_profile', {
        id: profileId,
        owner_user_id: ownerId,
        name: 'reviewer',
        workspace_id: workspaceId,
      }),
      rows.insert('agent_profile_bench', {
        agent_profile_id: profileId,
        bench_id: rows.id(10),
      }),
      rows.insert('agent_github_app', {
        agent_profile_id: profileId,
        app_id: `app-${tag}`,
        slug: `app-${tag}`,
        installation_id: `installation-${tag}`,
        sealed_private_key: 'sealed',
        bot_login: 'bot',
        checked_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      rows.insert('claude_token', {
        id: rows.id(33),
        owner_user_id: memberId,
        label: tag,
        sealed_token: 'sealed',
        last_four: 'AAAA',
      }),
      rows.insert('claude_token_loan', {
        claude_token_id: rows.id(33),
        agent_profile_id: profileId,
        lender_user_id: memberId,
      }),
    ];
  }

  private static tasks(rows: SeededRows): string[] {
    const { workspaceId, ownerId, memberId, tag } = rows;
    const threadId = rows.id(31);
    const taskId = rows.id(32);
    return [
      rows.insert('research_thread', {
        id: threadId,
        owner_user_id: ownerId,
        title: 'Why?',
        workspace_id: workspaceId,
      }),
      rows.insert('task', {
        id: taskId,
        thread_id: threadId,
        origin: 'new',
        owner_user_id: ownerId,
        author_user_id: memberId,
        bench_name: 'studio',
        service_profile_id: rows.id(10),
        kind: 'chat',
        question: 'Why?',
        workspace_id: workspaceId,
      }),
      rows.insert('task_transcript_entry', {
        task_id: taskId,
        seq: 1,
        role: 'agent',
        text: 'Because.',
      }),
      rows.insert('task_chat_message', {
        task_id: taskId,
        seq: 1,
        text: 'Go on',
        author_user_id: memberId,
      }),
      rows.insert('task_image', {
        owner_user_id: ownerId,
        task_id: taskId,
        sha256: 'sha',
        media_type: 'image/png',
        bytes: 1,
        object_key: `image-${tag}`,
      }),
      rows.insert('task_settings', {
        owner_user_id: ownerId,
        workspace_id: workspaceId,
        default_bench_id: rows.id(10),
      }),
      rows.insert('task_bench_settings', {
        bench_id: rows.id(10),
        updated_by: memberId,
        task_time_limit_minutes: 30,
        chat_silence_limit_minutes: 30,
        chat_idle_timeout_minutes: 30,
      }),
    ];
  }
}
