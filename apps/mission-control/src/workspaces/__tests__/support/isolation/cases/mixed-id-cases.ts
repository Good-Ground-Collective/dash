import { AgentArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/agent-arrangements.ts';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** Calls whose main id is the caller's own, or there is none, and which name the target's in another field. */
export class MixedIdCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/artifacts',
        detail: 'by another workspace’s task',
        list: true,
        ownEmpty: 'the task is not the caller’s, so nothing matches',
        arrange: (stage) => AgentArrangements.publishingTask(stage),
        call: (t) => ({ url: `/api/artifacts?taskId=${t.id(32)}` }),
      },
      {
        route: 'GET /objectives/:id/mission',
        detail: 'own epic, in the repository of another workspace’s mission',
        refusal: {
          status: [200],
          because: 'the caller reads their own epic, which has no mission',
        },
        ownEmpty: 'no mission has reported on the caller’s epic',
        arrange: (stage) => AgentArrangements.oneRepository(stage),
        call: () => ({ url: '/objectives/E_shared/mission' }),
      },
      {
        route: 'GET /objectives/:id/mission/readiness',
        detail: 'own epic, another workspace’s agent',
        ownEmpty: 'readiness reports checks rather than names',
        refusal: { status: [404], because: 'not found' },
        call: (t, own) => ({
          url: `/objectives/E_${own.marker}/mission/readiness?agentId=${t.id(30)}`,
        }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [
      ...MixedIdCases.members(),
      ...MixedIdCases.agents(),
      ...MixedIdCases.tasks(),
      ...MixedIdCases.objectives(),
    ];
  }

  private static members(): RouteCase[] {
    const member = (t: IsolationSide, own: IsolationSide) =>
      `/api/workspaces/${own.workspaceId}/members/${t.ownerId}`;
    return [
      {
        route: 'PATCH /api/workspaces/:id/members/:userId',
        detail: 'own workspace, another workspace’s member',
        call: (t, own) => ({
          url: member(t, own),
          payload: { role: 'member' },
        }),
      },
      {
        route: 'DELETE /api/workspaces/:id/members/:userId',
        detail: 'own workspace, another workspace’s member',
        call: (t, own) => ({ url: member(t, own) }),
      },
    ];
  }

  private static agents(): RouteCase[] {
    return [
      {
        route: 'PUT /api/agent-profiles/:id/benches',
        detail: 'own agent, another workspace’s bench',
        call: (t, own) => ({
          url: `/api/agent-profiles/${own.id(30)}/benches`,
          payload: {
            benches: [{ benchId: t.id(10) }],
            defaultBenchId: t.id(10),
          },
        }),
      },
      {
        route: 'PUT /api/agent-profiles/:id/claude-tokens',
        detail: 'own agent, another workspace’s member’s token',
        call: (t, own) => ({
          url: `/api/agent-profiles/${own.id(30)}/claude-tokens`,
          payload: { tokens: [{ claudeTokenId: t.id(33), pinned: false }] },
        }),
      },
    ];
  }

  private static tasks(): RouteCase[] {
    return [
      MixedIdCases.task('bench', (t) => ({ benchId: t.id(10) })),
      MixedIdCases.task('agent', (t, own) => ({
        benchId: own.id(10),
        agentId: t.id(30),
      })),
      MixedIdCases.task('objective', (t, own) => ({
        benchId: own.id(14),
        objectiveId: `E_${t.marker}`,
      })),
      MixedIdCases.followUp('bench', (t) => ({ benchId: t.id(10) })),
      MixedIdCases.followUp('agent', (t, own) => ({
        benchId: own.id(10),
        agentId: t.id(30),
      })),
    ];
  }

  private static task(
    named: string,
    fields: (target: IsolationSide, own: IsolationSide) => object,
  ): RouteCase {
    return {
      route: 'POST /api/tasks',
      detail: `naming another workspace’s ${named}`,
      call: (t, own) => ({
        url: '/api/tasks',
        payload: {
          kind: 'research',
          question: 'what now?',
          ...fields(t, own),
        },
      }),
    };
  }

  private static followUp(
    named: string,
    fields: (target: IsolationSide, own: IsolationSide) => object,
  ): RouteCase {
    return {
      route: 'POST /api/tasks/threads/:threadId/follow-ups',
      detail: `own thread, another workspace’s ${named}`,
      call: (t, own) => ({
        url: `/api/tasks/threads/${own.id(34)}/follow-ups`,
        payload: { question: 'and then?', ...fields(t, own) },
      }),
    };
  }

  private static objectives(): RouteCase[] {
    return [
      {
        route: 'POST /objectives/:id/mission/start',
        detail: 'own epic, another workspace’s agent',
        arrange: (stage) => AgentArrangements.chattingBenches(stage),
        call: (t, own) => ({
          url: '/objectives/E_shared/mission/start',
          payload: {
            benchId: own.id(10),
            agentId: t.id(30),
            trustedLogins: ['someone'],
            baseBranch: 'main',
            ticketsInFlight: 1,
          },
        }),
      },
      {
        route: 'POST /objectives/:id/mission/prepare',
        detail: 'own epic, another workspace’s agent',
        arrange: (stage) => AgentArrangements.preparingAgent(stage),
        call: (t, own) => ({
          url: '/objectives/E_shared/mission/prepare',
          payload: { benchId: own.id(10), agentId: t.id(30) },
        }),
      },
      {
        route: 'POST /objectives/:id/mission/prepare',
        detail: 'own initiative, another workspace’s repository',
        arrange: (stage) => AgentArrangements.choosingRepository(stage),
        refusal: {
          status: [422],
          because: 'the repository is not one of the caller’s workspace',
        },
        call: (t, own) => ({
          url: '/objectives/N_shared/mission/prepare',
          payload: {
            benchId: own.id(10),
            agentId: own.id(30),
            repository: `${t.marker}-org/store`,
          },
        }),
      },
    ];
  }
}
