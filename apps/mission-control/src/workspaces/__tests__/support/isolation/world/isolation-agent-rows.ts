import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

const at = '2026-01-01T00:00:00Z';

/** One side's benches, agents and tasks. */
export class IsolationAgentRows {
  static statements(side: IsolationSide): string[] {
    return [
      ...IsolationAgentRows.accounts(side),
      ...IsolationAgentRows.benches(side),
      ...IsolationAgentRows.profiles(side),
      ...IsolationAgentRows.tasks(side),
    ];
  }

  private static accounts(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    return [10, 11, 14].flatMap((number) => [
      rows.insert('user', {
        id: side.id(number),
        name: `${marker} service ${number}`,
        email: `${marker}-service-${number}@example.com`,
        kind: 'service',
      }),
      rows.insert('service_profile', {
        principalId: side.id(number),
        ownerUserId: ownerId,
        workspaceId,
        description: `${marker} service`,
        ...IsolationAgentRows.account(number, marker),
      }),
      rows.insert('apikey', {
        id: side.id(number + 80),
        referenceId: side.id(number),
        key: `key-${marker}-${number}`,
        start: marker,
        name: `${marker} key`,
      }),
    ]);
  }

  private static account(number: number, marker: string) {
    if (number === 11) {
      return { agentName: 'reviewer' };
    }
    return {
      benchId: number === 10 ? 'studio' : `${marker}-mac`,
      scopes: '{bench:tasks}',
    };
  }

  private static benches(side: IsolationSide): string[] {
    const { rows, marker, ownerId } = side;
    const bench = { serviceProfileId: side.id(10) };
    return [
      ...[10, 14].flatMap((number) => [
        rows.insert('bench_config', { principalId: side.id(number) }),
        rows.insert('bench_state', {
          serviceProfileId: side.id(number),
          lastReportedAt: at,
        }),
      ]),
      rows.insert('bench_command', {
        ...bench,
        harnessId: `${marker}-harness`,
        requestedByUserId: ownerId,
      }),
      rows.insert('bench_metric_sample', {
        ...bench,
        workspaceId: side.workspaceId,
        sampledAt: at,
        cpuPercent: 1,
        memoryUsedBytes: 1,
        memoryTotalBytes: 2,
        disks: JSON.stringify([
          { mount: `/${marker}`, usedBytes: 1, totalBytes: 2 },
        ]),
        diskUsedBytes: 1,
        networkBytesIn: 1,
        networkBytesOut: 1,
      }),
    ];
  }

  private static profiles(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    return [
      rows.insert('agent_profile', {
        id: side.id(30),
        ownerUserId: ownerId,
        name: 'reviewer',
        persona: `${marker} persona`,
        workspaceId,
      }),
      rows.insert('agent_profile_bench', {
        agentProfileId: side.id(30),
        benchId: side.id(10),
      }),
      rows.insert('claude_token', {
        id: side.id(33),
        ownerUserId: ownerId,
        label: `${marker} token`,
        sealedToken: 'sealed',
        lastFour: 'AAAA',
      }),
      rows.insert('claude_token_loan', {
        claudeTokenId: side.id(33),
        agentProfileId: side.id(30),
        lenderUserId: ownerId,
      }),
    ];
  }

  private static tasks(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    return [31, 34].flatMap((threadNumber) => {
      const threadId = side.id(threadNumber);
      const taskId = side.id(threadNumber + 1 === 32 ? 32 : 35);
      return [
        rows.insert('research_thread', {
          id: threadId,
          ownerUserId: ownerId,
          title: `${marker} thread`,
          scopeKind: 'epic',
          scopeId: threadNumber === 34 ? `E_${marker}` : '2',
          repository: `${marker}-org/store`,
          workspaceId,
        }),
        rows.insert('task', {
          id: taskId,
          threadId,
          origin: 'new',
          ownerUserId: ownerId,
          authorUserId: ownerId,
          benchName: 'studio',
          serviceProfileId: side.id(10),
          kind: threadNumber === 31 ? 'chat' : 'research',
          state: threadNumber === 31 ? 'running' : 'failed',
          question: `${marker} question`,
          lastSeq: 1,
          workspaceId,
          ...IsolationAgentRows.mission(threadNumber, marker),
        }),
        rows.insert('task_transcript_entry', {
          workspaceId,
          taskId,
          seq: 1,
          role: 'owner',
          text: `${marker} transcript`,
        }),
        rows.insert('task_session_options', {
          taskId,
          workspaceId,
          models: '[]',
          commands: JSON.stringify([
            {
              name: `${marker}-command`,
              description: '',
              argumentHint: '',
              aliases: [],
            },
          ]),
          reportedAt: '2026-01-01T00:00:00Z',
        }),
        rows.insert('task_chat_message', {
          taskId,
          seq: 1,
          text: `${marker} message`,
          authorUserId: ownerId,
        }),
      ];
    });
  }

  private static mission(threadNumber: number, marker: string) {
    if (threadNumber !== 31) {
      return {};
    }
    return {
      missionObjectiveId: `E_${marker}`,
      missionScopeKind: 'epic',
      missionScopeId: '2',
      missionSettings: JSON.stringify({
        trustedLogins: [`${marker}-hub`],
        baseBranch: 'main',
        ticketsInFlight: 1,
      }),
    };
  }
}
