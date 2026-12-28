import type { TaskState } from '#lib/api/tasks/task-contracts.ts';

/** The `missionChat` Mission Control sends beside a mission read. */
export class SampleMissionChats {
  static in(state: TaskState) {
    return {
      threadId: 'd0000000-0000-4000-8000-000000000001',
      taskId: 'd0000000-0000-4000-8000-000000000002',
      state,
      network: 'internet' as const,
      agentId: null,
      agentName: null,
      agentHue: 'neutral' as const,
      benchId: null,
      benchName: 'Studio Mac',
      claudeTokenId: null,
      claudeTokenLabel: null,
      spendUsd: 0,
      trustedLogins: [],
      baseBranch: 'main',
      ticketsInFlight: 2,
      pausedAt: null,
      pauseRequestedAt: null,
      stopRequestedAt: null,
    };
  }
}
