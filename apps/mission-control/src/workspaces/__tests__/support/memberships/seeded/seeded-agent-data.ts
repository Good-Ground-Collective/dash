import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s benches, agents and tasks. */
export class SeededAgentData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededAgentData.benches(rows),
      ...SeededAgentData.agents(rows),
      ...SeededAgentData.tasks(rows),
      ...SeededAgentData.taskSettings(rows),
    ];
  }

  private static benches(rows: SeededRows): string[] {
    const bench = { serviceProfileId: rows.id(10) };
    const at = '2026-01-01T00:00:00Z';
    return [
      rows.insert('bench_config', { principalId: rows.id(10) }),
      rows.insert('bench_state', { ...bench, lastReportedAt: at }),
      rows.insert('bench_command', {
        ...bench,
        harnessId: 'claude',
        requestedByUserId: rows.ownerId,
      }),
      rows.insert('bench_metric_sample', {
        ...bench,
        workspaceId: rows.workspaceId,
        sampledAt: at,
        cpuPercent: 1,
        memoryUsedBytes: 1,
        memoryTotalBytes: 2,
        disks: '[]',
        diskUsedBytes: 1,
        networkBytesIn: 1,
        networkBytesOut: 1,
      }),
      rows.insert('bench_metric_rollup', {
        ...bench,
        bucketStart: at,
        sampleCount: 1,
        cpuPercentAverage: 1,
        cpuPercentMaximum: 1,
        memoryUsedAverage: 1,
        memoryUsedMaximum: 1,
        diskUsedAverage: 1,
        diskUsedMaximum: 1,
        networkInAverage: 1,
        networkInMaximum: 1,
        networkOutAverage: 1,
        networkOutMaximum: 1,
      }),
    ];
  }

  private static agents(rows: SeededRows): string[] {
    const { workspaceId, ownerId, memberId, tag } = rows;
    const profileId = rows.id(30);
    return [
      rows.insert('agent_profile', {
        id: profileId,
        ownerUserId: ownerId,
        name: 'reviewer',
        workspaceId: workspaceId,
      }),
      rows.insert('agent_profile_bench', {
        agentProfileId: profileId,
        benchId: rows.id(10),
      }),
      rows.insert('agent_github_app', {
        agentProfileId: profileId,
        appId: `app-${tag}`,
        slug: `app-${tag}`,
        installationId: `installation-${tag}`,
        sealedPrivateKey: 'sealed',
        botLogin: 'bot',
        checkedAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      }),
      rows.insert('claude_token', {
        id: rows.id(33),
        ownerUserId: memberId,
        label: tag,
        sealedToken: 'sealed',
        lastFour: 'AAAA',
      }),
      rows.insert('claude_token_loan', {
        claudeTokenId: rows.id(33),
        agentProfileId: profileId,
        lenderUserId: memberId,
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
        ownerUserId: ownerId,
        title: 'Why?',
        workspaceId: workspaceId,
      }),
      rows.insert('task', {
        id: taskId,
        threadId: threadId,
        origin: 'new',
        ownerUserId: ownerId,
        authorUserId: memberId,
        benchName: 'studio',
        serviceProfileId: rows.id(10),
        kind: 'chat',
        question: 'Why?',
        workspaceId: workspaceId,
      }),
      rows.insert('task_transcript_entry', {
        workspaceId: workspaceId,
        taskId: taskId,
        seq: 1,
        role: 'agent',
        text: 'Because.',
      }),
      rows.insert('task_chat_message', {
        taskId: taskId,
        seq: 1,
        text: 'Go on',
        authorUserId: memberId,
      }),
      rows.insert('task_session_options', {
        taskId: taskId,
        workspaceId: workspaceId,
        models: '[]',
        commands: '[]',
        reportedAt: '2026-01-01T00:00:00Z',
      }),
      rows.insert('task_image', {
        ownerUserId: ownerId,
        taskId: taskId,
        sha256: 'sha',
        mediaType: 'image/png',
        bytes: 1,
        objectKey: `image-${tag}`,
      }),
    ];
  }

  private static taskSettings(rows: SeededRows): string[] {
    const { workspaceId, ownerId, memberId } = rows;
    return [
      rows.insert('task_settings', {
        ownerUserId: ownerId,
        workspaceId: workspaceId,
        defaultBenchId: rows.id(10),
      }),
      rows.insert('task_bench_settings', {
        benchId: rows.id(10),
        updatedBy: memberId,
        taskTimeLimitMinutes: 30,
        chatSilenceLimitMinutes: 30,
        chatIdleTimeoutMinutes: 30,
      }),
    ];
  }
}
